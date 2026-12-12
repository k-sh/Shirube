import fs from 'node:fs';
import path from 'node:path';

/** テキストファイルの表示形式(要件 19) */
export const TEXT_FORMATS = ['plain', 'c', 'makefile', 'typescript', 'yaml', 'json', 'sql', 'xml', 'csv', 'tsv'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];
/** 規則で選べる表示形式(Markdown・HTML を含む) */
export const RULE_FORMATS = [...TEXT_FORMATS, 'markdown', 'html'] as const;
export type RuleFormat = (typeof RULE_FORMATS)[number];

export interface FormatRule {
  type: 'ext' | 'name' | 'dir';
  value: string;
  format: RuleFormat;
}

/** ファイルの種類(要件 13.2) */
export type FileKind = 'markdown' | 'text' | 'html' | 'image' | 'excel' | 'word' | 'powerpoint' | 'other';

/** 拡張子で決まる種類(画像・Excel・Word・PowerPoint は表示形式の規則の対象外) */
export const EXT_KIND: Record<string, FileKind> = {
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.svg': 'image',
  '.bmp': 'image',
  '.xlsx': 'excel',
  '.xlsm': 'excel',
  '.xls': 'excel',
  '.docx': 'word',
  '.doc': 'word',
  '.pptx': 'powerpoint',
  '.ppt': 'powerpoint',
};

/** 種類と表示形式 */
export interface Classified {
  kind: FileKind;
  format?: TextFormat;
}

/** 判定結果(Markdown・HTML か、表示形式付きのテキスト) */
export type FormatResult = { kind: 'markdown' } | { kind: 'html' } | { kind: 'text'; format: TextFormat };

const DEFAULT_EXT: Record<string, TextFormat> = {
  '.c': 'c',
  '.h': 'c',
  '.mk': 'makefile',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.json': 'json',
  '.sql': 'sql',
  '.csv': 'csv',
  '.tsv': 'tsv',
  '.txt': 'plain',
  '.log': 'plain',
  '.xml': 'xml',
};

const DEFAULT_NAME: Record<string, TextFormat> = {
  makefile: 'makefile',
  gnumakefile: 'makefile',
};

const MARKDOWN_EXTS = ['.md', '.markdown'];
const HTML_EXTS = ['.html', '.htm'];

/** テキストとして読む(表示・全文検索する)ファイルの上限 */
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** 内容による判定で読む先頭のバイト数 */
export const SNIFF_BYTES = 4096;

function toResult(format: RuleFormat): FormatResult {
  if (format === 'markdown' || format === 'html') return { kind: format };
  return { kind: 'text', format };
}

/** 規則の一致判定。rel はナレッジ内の相対パス(root が knowledge のときだけディレクトリの規則を使う) */
function matches(rule: FormatRule, name: string, rel: string, useDir: boolean): boolean {
  if (rule.type === 'ext') return path.extname(name).toLowerCase() === rule.value;
  if (rule.type === 'name') return name.toLowerCase() === rule.value.toLowerCase();
  return useDir && rel.startsWith(`${rule.value}/`);
}

/** 規則と既定の表で決まる表示形式(決まらなければ undefined) */
export function formatByName(name: string, rel: string, rules: FormatRule[], useDir: boolean): FormatResult | undefined {
  const rule = rules.find((r) => matches(r, name, rel, useDir));
  if (rule) return toResult(rule.format);
  const ext = path.extname(name).toLowerCase();
  if (MARKDOWN_EXTS.includes(ext)) return { kind: 'markdown' };
  if (HTML_EXTS.includes(ext)) return { kind: 'html' };
  const format = DEFAULT_EXT[ext] ?? DEFAULT_NAME[name.toLowerCase()];
  return format ? { kind: 'text', format } : undefined;
}

/** 先頭部分が UTF-8 のテキストか(NUL を含まない。末尾で切れた多バイト文字は除いて判定する) */
export function looksLikeText(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let cut = 0; cut <= Math.min(3, buf.length); cut++) {
    try {
      decoder.decode(buf.subarray(0, buf.length - cut));
      return true;
    } catch {
      // 末尾の多バイト文字が途中で切れている可能性があるので、短くして再判定する
    }
  }
  return false;
}

/** ファイルの先頭を読んで内容で判定する */
export function sniffFile(full: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(full, 'r');
  } catch {
    // 読めない(権限なし・途中で消えた)ファイルはテキストと判定しない(一覧・検索を止めない)
    return false;
  }
  try {
    const buf = Buffer.alloc(SNIFF_BYTES);
    const n = fs.readSync(fd, buf, 0, SNIFF_BYTES, 0);
    return looksLikeText(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * 種類と表示形式を判定する(画像・Excel・Office → 規則 → 既定 → 内容。要件 19)。
 * ナレッジ画面・検索で同じ判定を使う(19.6)。useDir はナレッジ内のファイルのとき true
 */
export function classifyFile(name: string, rel: string, full: string, rules: FormatRule[], useDir: boolean): Classified {
  const byExt = EXT_KIND[path.extname(name).toLowerCase()];
  if (byExt) return { kind: byExt };
  const hit = formatByName(name, rel, rules, useDir);
  if (hit) return hit;
  return sniffFile(full) ? { kind: 'text', format: 'plain' } : { kind: 'other' };
}
