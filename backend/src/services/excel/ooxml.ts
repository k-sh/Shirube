import type JSZip from 'jszip';
import { SaxesParser } from 'saxes';

/** XML の要素。名前と属性名は、名前空間の接頭辞を除いたもの */
export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

/** 読み込む XML の部品の大きさの上限(展開後) */
export const MAX_XML_BYTES = 10 * 1024 * 1024;

const local = (name: string): string => name.slice(name.indexOf(':') + 1);

/**
 * XML を要素の木にする。
 *
 * @param xml - XML の文字列
 * @returns 一番上の要素
 */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  const parser = new SaxesParser();
  parser.on('opentag', (tag) => {
    const node: XmlNode = { name: local(tag.name), attrs: {}, children: [], text: '' };
    for (const [key, value] of Object.entries(tag.attributes)) node.attrs[local(key)] = String(value);
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  });
  parser.on('text', (text) => {
    stack[stack.length - 1].text += text;
  });
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(xml).close();
  return root.children[0];
}

/**
 * 子の要素を、名前をたどって探す(最初に見つかったもの)。
 *
 * @param node - 起点
 * @param path - 要素の名前の並び
 * @returns 要素。なければ undefined
 */
export function child(node: XmlNode | undefined, ...path: string[]): XmlNode | undefined {
  return path.reduce<XmlNode | undefined>((n, name) => n?.children.find((c) => c.name === name), node);
}

/**
 * zip の中の XML の部品を読む。
 *
 * @param zip - ブックの zip
 * @param name - 部品のパス
 * @returns 一番上の要素。部品がない・大きすぎるときは undefined
 */
export async function readPart(zip: JSZip, name: string): Promise<XmlNode | undefined> {
  const file = zip.file(name);
  if (!file) return undefined;
  const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  if (size > MAX_XML_BYTES) return undefined;
  return parseXml(await file.async('string'));
}

/**
 * 部品の関連(rels)を、ID から zip の中のパスへの対応にする。
 *
 * @param zip - ブックの zip
 * @param part - 部品のパス
 * @returns 関連の ID → 種類とパス
 */
export async function readRels(zip: JSZip, part: string): Promise<Map<string, { type: string; target: string }>> {
  const slash = part.lastIndexOf('/');
  const dir = part.slice(0, slash);
  const rels = await readPart(zip, `${dir}/_rels/${part.slice(slash + 1)}.rels`);
  return new Map(
    (rels?.children ?? []).map((r) => {
      const segments = r.attrs.Target.startsWith('/') ? [] : dir.split('/');
      for (const s of r.attrs.Target.split('/')) {
        if (s === '..') segments.pop();
        else if (s && s !== '.') segments.push(s);
      }
      return [r.attrs.Id, { type: r.attrs.Type, target: segments.join('/') }];
    }),
  );
}

/**
 * シートの名前から、図形と画像の部品(drawing)のパスを調べる。
 *
 * @param zip - ブックの zip
 * @returns シートの名前 → drawing のパス
 */
export async function drawingPaths(zip: JSZip): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const workbook = await readPart(zip, 'xl/workbook.xml');
  const rels = await readRels(zip, 'xl/workbook.xml');
  for (const sheet of child(workbook, 'sheets')?.children ?? []) {
    const part = rels.get(sheet.attrs.id)?.target;
    if (!part) continue;
    const drawing = [...(await readRels(zip, part)).values()].find((r) => r.type.endsWith('/drawing'));
    if (drawing) out.set(sheet.attrs.name, drawing.target);
  }
  return out;
}

/** テーマの色の名前(Excel のテーマ番号順) */
const THEME_ORDER = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];

/**
 * ファイルのテーマの色を読む。
 *
 * @param zip - ブックの zip
 * @param fallback - テーマがないときの色(テーマ番号順の 'RRGGBB')
 * @returns テーマ番号順の 'RRGGBB'
 */
export async function themeColors(zip: JSZip, fallback: string[]): Promise<string[]> {
  const scheme = child(await readPart(zip, 'xl/theme/theme1.xml'), 'themeElements', 'clrScheme');
  return THEME_ORDER.map((name, i) => {
    const color = child(scheme, name)?.children[0];
    const value = color?.attrs.lastClr ?? color?.attrs.val;
    return value && /^[0-9a-f]{6}$/i.test(value) ? value : fallback[i];
  });
}

/**
 * 印刷範囲の指定を読む。exceljs は複数の範囲の先頭しか返さないため、ブックから直接読む。
 *
 * @param zip - ブックの zip
 * @returns シートの名前 → 範囲(`A1:C10,H1:J10` の形)
 */
export async function printAreas(zip: JSZip): Promise<Map<string, string>> {
  const workbook = await readPart(zip, 'xl/workbook.xml');
  const sheets = child(workbook, 'sheets')?.children ?? [];
  const out = new Map<string, string>();
  for (const name of child(workbook, 'definedNames')?.children ?? []) {
    const sheet = sheets[Number(name.attrs.localSheetId)]?.attrs.name;
    if (name.attrs.name !== '_xlnm.Print_Area' || !sheet) continue;
    // シート名の部分(引用符で囲んだ名前には、カンマなども入る)を除く
    const area = name.text.replace(/'(?:[^']|'')*'!|[^,'!]+!/g, '');
    const before = out.get(sheet);
    out.set(sheet, before ? `${before},${area}` : area);
  }
  return out;
}
