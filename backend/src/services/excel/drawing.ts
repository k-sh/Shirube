import type JSZip from 'jszip';
import { freeform, type FreeformPath } from './custom-geometry';
import { child, readPart, readRels, type XmlNode } from './ooxml';

/** 図形を固定するセルの位置(0 始まり。ずれは EMU) */
export interface CellAnchor {
  col: number;
  colOff: number;
  row: number;
  rowOff: number;
}

/** 固定した枠の中の位置(枠の大きさに対する比率)。グループの中の図形に使う */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextRun {
  text: string;
  bold?: true;
  italic?: true;
  size?: number;
  color?: string;
}

export interface Paragraph {
  align: 'left' | 'center' | 'right';
  runs: TextRun[];
}

export type ShapeKind =
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'line'
  | 'diamond'
  | 'triangle'
  | 'rightArrow'
  | 'leftArrow'
  | 'upArrow'
  | 'downArrow'
  | 'chevron'
  | 'homePlate'
  | 'chart'
  | 'preset'
  | 'freeform'
  | 'unsupported';

/** 図形の見た目 */
export interface ShapeLook {
  kind: ShapeKind;
  /** kind が 'preset' のときの図形の名前 */
  preset?: string;
  /** 図形の形の調整値(kind が 'preset' か太矢印のとき) */
  adj?: Record<string, number>;
  /** kind が 'freeform' のときの道筋 */
  paths?: FreeformPath[];
  fill?: string;
  line?: string;
  lineWidth?: number;
  dashed?: true;
  flipH?: true;
  flipV?: true;
  headArrow?: true;
  tailArrow?: true;
  rotation?: number;
  /** 描けないもの(グラフなど)の名前 */
  label?: string;
  vAlign?: 'top' | 'middle' | 'bottom';
  paragraphs?: Paragraph[];
}

export interface DrawingItem {
  from?: CellAnchor;
  to?: CellAnchor;
  /** 1 セル固定・絶対位置の大きさ(EMU) */
  ext?: { cx: number; cy: number };
  pos?: { x: number; y: number };
  box: Box;
  shape?: ShapeLook;
  /** 90 度前後の回転で、固定位置の枠の縦横が入れ替わっている */
  swap?: true;
  /** グループの中の画像(zip の中のパス) */
  media?: string;
  /** グラフの部品(zip の中のパス) */
  chart?: string;
  /** 枠の左上からの位置と大きさ(EMU)。SmartArt の中の図形に使う */
  offset?: { x: number; y: number; cx: number; cy: number };
  /** グループの中の SmartArt の、枠そのものの大きさ(EMU)。グループの拡大・縮小の計算に使う */
  frame?: { cx: number; cy: number };
}

/** 1 シートの図形の上限 */
export const MAX_SHAPES = 500;
/** 1 シートの SmartArt の上限 */
const MAX_DIAGRAMS = 50;

const KINDS: Record<string, ShapeKind> = {
  rect: 'rect',
  roundRect: 'roundRect',
  ellipse: 'ellipse',
  line: 'line',
  straightConnector1: 'line',
  diamond: 'diamond',
  triangle: 'triangle',
  rightArrow: 'rightArrow',
  leftArrow: 'leftArrow',
  upArrow: 'upArrow',
  downArrow: 'downArrow',
  chevron: 'chevron',
  homePlate: 'homePlate',
  wedgeRoundRectCallout: 'roundRect',
  wedgeEllipseCallout: 'ellipse',
  flowChartDecision: 'diamond',
  flowChartAlternateProcess: 'roundRect',
  flowChartConnector: 'ellipse',
};

/** 画面の側で形を組み立てる図形(カギ線・曲線のコネクタ、星、フローチャート) */
const PRESETS = new Set([
  ...[2, 3, 4, 5].flatMap((n) => [`bentConnector${n}`, `curvedConnector${n}`]),
  ...[4, 5, 6, 7, 8, 10, 12, 16, 24, 32].map((n) => `star${n}`),
  ...[
    'InputOutput',
    'PredefinedProcess',
    'InternalStorage',
    'Document',
    'Multidocument',
    'Terminator',
    'Preparation',
    'ManualInput',
    'ManualOperation',
    'OffpageConnector',
    'PunchedCard',
    'PunchedTape',
    'SummingJunction',
    'Or',
    'Collate',
    'Sort',
    'Extract',
    'Merge',
    'OfflineStorage',
    'OnlineStorage',
    'Delay',
    'MagneticTape',
    'MagneticDisk',
    'MagneticDrum',
    'Display',
  ].map((n) => `flowChart${n}`),
]);

/** 配色の名前 → テーマ番号 */
const SCHEME: Record<string, number> = {
  lt1: 0,
  bg1: 0,
  dk1: 1,
  tx1: 1,
  lt2: 2,
  bg2: 2,
  dk2: 3,
  tx2: 3,
  accent1: 4,
  accent2: 5,
  accent3: 6,
  accent4: 7,
  accent5: 8,
  accent6: 9,
  hlink: 10,
  folHlink: 11,
};

/**
 * 色の指定(srgbClr・schemeClr・sysClr)と明るさの補正を、CSS の色にする。
 *
 * @param parent - 色の要素を子に持つ要素
 * @param theme - テーマの色
 * @returns '#rrggbb'。指定がなければ undefined
 */
export function drawingColor(parent: XmlNode | undefined, theme: string[]): string | undefined {
  const node = parent?.children.find((c) => c.name.endsWith('Clr'));
  if (!node) return undefined;
  const hex = node.name === 'schemeClr' ? theme[SCHEME[node.attrs.val]] : (node.attrs.lastClr ?? node.attrs.val);
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined;
  const ratio = (name: string): number | undefined => {
    const v = child(node, name)?.attrs.val;
    return v === undefined ? undefined : Number(v) / 100000;
  };
  const mod = ratio('lumMod') ?? ratio('shade') ?? ratio('tint') ?? 1;
  const off = ratio('lumOff') ?? (ratio('tint') === undefined ? 0 : 1 - mod);
  const rgb = [0, 2, 4].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * mod + 255 * off))));
  return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * 図形の文字を読む。
 *
 * @param body - txBody の要素
 * @param theme - テーマの色
 * @param color - 文字の色の指定がないときの色
 * @returns 段落。文字がなければ undefined
 */
function paragraphs(body: XmlNode | undefined, theme: string[], color: string | undefined): Paragraph[] | undefined {
  const out = (body?.children ?? [])
    .filter((c) => c.name === 'p')
    .map((p): Paragraph => {
      const align = child(p, 'pPr')?.attrs.algn;
      const runs = p.children
        .filter((c) => c.name === 'r' || c.name === 'fld' || c.name === 'br')
        .map((r): TextRun => {
          const pr = child(r, 'rPr');
          const run: TextRun = { text: r.name === 'br' ? '\n' : (child(r, 't')?.text ?? '') };
          if (pr?.attrs.b === '1') run.bold = true;
          if (pr?.attrs.i === '1') run.italic = true;
          if (pr?.attrs.sz) run.size = Number(pr.attrs.sz) / 100;
          const c = drawingColor(child(pr, 'solidFill'), theme) ?? color;
          if (c) run.color = c;
          return run;
        });
      return { align: align === 'ctr' ? 'center' : align === 'r' ? 'right' : 'left', runs };
    });
  return out.some((p) => p.runs.some((r) => r.text)) ? out : undefined;
}

/**
 * 図形(sp・cxnSp)の見た目を読む。
 *
 * @param node - 図形の要素
 * @param theme - テーマの色
 * @returns 見た目
 */
function shapeLook(node: XmlNode, theme: string[]): ShapeLook {
  const pr = child(node, 'spPr');
  const style = child(node, 'style');
  const geometry = child(pr, 'prstGeom');
  const prst = geometry?.attrs.prst ?? 'rect';
  const look: ShapeLook = { kind: KINDS[prst] ?? 'rect' };
  if (PRESETS.has(prst)) {
    look.kind = 'preset';
    look.preset = prst;
  }
  // 太矢印は、軸の太さと矢じりの長さの調整値も使う
  if (PRESETS.has(prst) || /^(right|left|up|down)Arrow$/.test(prst)) {
    const adj = (child(geometry, 'avLst')?.children ?? []).flatMap((gd) => {
      const value = /^val (-?\d+)$/.exec(gd.attrs.fmla ?? '');
      return value ? [[gd.attrs.name, Number(value[1])] as const] : [];
    });
    if (adj.length) look.adj = Object.fromEntries(adj);
  }
  const custom = child(pr, 'custGeom');
  const ext = child(pr, 'xfrm', 'ext');
  const paths = custom && freeform(custom, { cx: Number(ext?.attrs.cx ?? 0), cy: Number(ext?.attrs.cy ?? 0) });
  if (paths) {
    look.kind = 'freeform';
    look.paths = paths;
  }
  const connector = look.kind === 'line' || /^(bent|curved)Connector/.test(look.preset ?? '');
  const fill = child(pr, 'noFill')
    ? undefined
    : (drawingColor(child(pr, 'solidFill') ?? child(pr, 'gradFill', 'gsLst', 'gs'), theme) ?? drawingColor(child(style, 'fillRef'), theme));
  if (fill && !connector) look.fill = fill;
  const ln = child(pr, 'ln');
  const line = child(ln, 'noFill') ? undefined : (drawingColor(child(ln, 'solidFill'), theme) ?? drawingColor(child(style, 'lnRef'), theme));
  if (line) {
    look.line = line;
    look.lineWidth = Math.max(1, Math.round(Number(ln?.attrs.w ?? 9525) / 9525));
  }
  if ((child(ln, 'prstDash')?.attrs.val ?? 'solid') !== 'solid') look.dashed = true;
  if ((child(ln, 'headEnd')?.attrs.type ?? 'none') !== 'none') look.headArrow = true;
  if ((child(ln, 'tailEnd')?.attrs.type ?? 'none') !== 'none') look.tailArrow = true;
  const xfrm = child(pr, 'xfrm');
  if (xfrm?.attrs.flipH === '1') look.flipH = true;
  if (xfrm?.attrs.flipV === '1') look.flipV = true;
  if (xfrm?.attrs.rot) look.rotation = Math.round(Number(xfrm.attrs.rot) / 60000);
  const body = child(node, 'txBody');
  const text = paragraphs(body, theme, drawingColor(child(style, 'fontRef'), theme));
  if (text) {
    look.paragraphs = text;
    const anchor = child(body, 'bodyPr')?.attrs.anchor;
    look.vAlign = anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top';
  }
  return look;
}

/**
 * グループの中の要素が、グループの枠のどこにあるかを計算する。
 *
 * @param group - グループの xfrm
 * @param node - 中の要素
 * @param box - グループの枠
 * @returns 中の要素の枠
 */
function inGroup(group: XmlNode | undefined, node: XmlNode, box: Box): Box {
  const xfrm = child(node, node.name === 'grpSp' ? 'grpSpPr' : 'spPr', 'xfrm') ?? child(node, 'xfrm');
  const num = (parent: XmlNode | undefined, name: string, attr: string): number => Number(child(parent, name)?.attrs[attr] ?? 0);
  const width = num(group, 'chExt', 'cx');
  const height = num(group, 'chExt', 'cy');
  if (!xfrm || !width || !height) return box;
  return {
    x: box.x + (box.w * (num(xfrm, 'off', 'x') - num(group, 'chOff', 'x'))) / width,
    y: box.y + (box.h * (num(xfrm, 'off', 'y') - num(group, 'chOff', 'y'))) / height,
    w: (box.w * num(xfrm, 'ext', 'cx')) / width,
    h: (box.h * num(xfrm, 'ext', 'cy')) / height,
  };
}

/**
 * セルの固定位置を読む。
 *
 * @param node - from か to の要素
 * @returns 固定位置
 */
function cellAnchor(node: XmlNode | undefined): CellAnchor | undefined {
  if (!node) return undefined;
  const num = (name: string): number => Number(child(node, name)?.text ?? 0);
  return { col: num('col'), colOff: num('colOff'), row: num('row'), rowOff: num('rowOff') };
}

/** SmartArt の中の図形 */
interface DiagramShape {
  shape: ShapeLook;
  offset: NonNullable<DrawingItem['offset']>;
}

/**
 * SmartArt の、Excel が保存した描画(配置済みの図形)を読む。
 *
 * @param zip - ブックの zip
 * @param rels - drawing の部品の関連
 * @param data - SmartArt のデータの部品のパス
 * @param theme - テーマの色
 * @returns 図形。描画が保存されていなければ空
 */
async function diagramShapes(zip: JSZip, rels: Map<string, { target: string }>, data: string, theme: string[]): Promise<DiagramShape[]> {
  const ext = child(await readPart(zip, data), 'extLst')?.children.find((e) => child(e, 'dataModelExt'));
  const drawing = rels.get(child(ext, 'dataModelExt')?.attrs.relId ?? '')?.target;
  if (!drawing) return [];
  const tree = child(await readPart(zip, drawing), 'spTree');
  return (tree?.children ?? [])
    .filter((c) => c.name === 'sp')
    .slice(0, MAX_SHAPES)
    .map((sp) => {
      const xfrm = child(sp, 'spPr', 'xfrm');
      const num = (name: string, attr: string): number => Number(child(xfrm, name)?.attrs[attr] ?? 0);
      return { shape: shapeLook(sp, theme), offset: { x: num('off', 'x'), y: num('off', 'y'), cx: num('ext', 'cx'), cy: num('ext', 'cy') } };
    });
}

/**
 * drawing の部品から、図形・グラフなどの枠・グループの中の画像を読む。
 * グループの外の画像は、セルの読み込み(exceljs)の側で扱うため含めない。
 *
 * @param zip - ブックの zip
 * @param part - drawing のパス
 * @param theme - テーマの色
 * @returns 図形と画像(描く順)
 */
export async function readDrawing(zip: JSZip, part: string, theme: string[]): Promise<DrawingItem[]> {
  const root = await readPart(zip, part);
  const rels = await readRels(zip, part);
  const out: DrawingItem[] = [];
  // SmartArt は別の部品を読むため、先に読んでおく
  const diagrams = new Map<string, DiagramShape[]>();
  const find = async (node: XmlNode): Promise<void> => {
    const id = node.name === 'relIds' ? node.attrs.dm : undefined;
    const data = id ? rels.get(id)?.target : undefined;
    if (data && !diagrams.has(id!) && diagrams.size < MAX_DIAGRAMS)
      // 壊れた SmartArt があっても、ほかの図形は表示する
      diagrams.set(id!, await diagramShapes(zip, rels, data, theme).catch(() => []));
    for (const c of node.children) await find(c);
  };
  if (root) await find(root);
  const visit = (node: XmlNode, anchor: Omit<DrawingItem, 'box'>, box: Box, grouped: boolean): void => {
    if (out.length >= MAX_SHAPES) return;
    // Excel で非表示にした図形(名前などの要素 nv…Pr の cNvPr に指定がある)は描かない
    if (node.children.some((c) => c.name.startsWith('nv') && child(c, 'cNvPr')?.attrs.hidden === '1')) return;
    if (node.name === 'sp' || node.name === 'cxnSp') {
      const shape = shapeLook(node, theme);
      const turn = (((shape.rotation ?? 0) % 180) + 180) % 180;
      out.push({ ...anchor, box, shape, ...(!grouped && turn >= 45 && turn < 135 ? { swap: true as const } : {}) });
    } else if (node.name === 'graphicFrame') {
      const data = child(node, 'graphic', 'graphicData');
      const uri = data?.attrs.uri ?? '';
      const label = uri.includes('chart') ? 'グラフ' : uri.includes('diagram') ? 'SmartArt' : 'オブジェクト';
      const chart = uri.endsWith('/chart') ? rels.get(child(data, 'chart')?.attrs.id ?? '')?.target : undefined;
      const parts = diagrams.get(child(data, 'relIds')?.attrs.dm ?? '');
      const size = child(node, 'xfrm', 'ext');
      const own = grouped && size ? { frame: { cx: Number(size.attrs.cx), cy: Number(size.attrs.cy) } } : {};
      if (parts?.length) for (const p of parts.slice(0, MAX_SHAPES - out.length)) out.push({ ...anchor, box, ...own, ...p });
      else out.push({ ...anchor, box, shape: { kind: 'unsupported', label }, ...(chart ? { chart } : {}) });
    } else if (node.name === 'pic' && grouped) {
      const media = rels.get(child(node, 'blipFill', 'blip')?.attrs.embed ?? '')?.target;
      if (media) out.push({ ...anchor, box, media });
    } else if (node.name === 'grpSp') {
      const xfrm = child(node, 'grpSpPr', 'xfrm');
      for (const c of node.children) visit(c, anchor, inGroup(xfrm, c, box), true);
    } else if (node.name === 'AlternateContent') {
      // 新しい形式の図は Choice、読めないアプリ向けの代わりは Fallback にある
      const choice = child(node, 'Choice');
      const branch = choice?.children.some((c) => c.name === 'graphicFrame') ? choice : (child(node, 'Fallback') ?? choice);
      for (const c of branch?.children ?? []) visit(c, anchor, box, grouped);
    }
  };
  for (const a of root?.children ?? []) {
    const size = child(a, 'ext');
    const pos = child(a, 'pos');
    const anchor: Omit<DrawingItem, 'box'> = {
      from: cellAnchor(child(a, 'from')),
      to: cellAnchor(child(a, 'to')),
      ...(size ? { ext: { cx: Number(size.attrs.cx), cy: Number(size.attrs.cy) } } : {}),
      ...(pos ? { pos: { x: Number(pos.attrs.x), y: Number(pos.attrs.y) } } : {}),
    };
    for (const c of a.children) visit(c, anchor, { x: 0, y: 0, w: 1, h: 1 }, false);
  }
  return out;
}
