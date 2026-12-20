import fs from 'node:fs';
import path from 'node:path';

/** テキストファイルの表示形式 */
export const TEXT_FORMATS = ['plain', 'c', 'makefile', 'typescript', 'yaml', 'json', 'sql', 'xml', 'shell', 'powershell', 'batch', 'csv', 'tsv'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];
/** 規則で選べる表示形式(Markdown・HTML を含む) */
export const RULE_FORMATS = [...TEXT_FORMATS, 'markdown', 'html'] as const;
export type RuleFormat = (typeof RULE_FORMATS)[number];

export interface FormatRule {
  type: 'ext' | 'name' | 'dir';
  value: string;
  format: RuleFormat;
}

/** ファイルの種類(ツリーのアイコン・表示方法の選択に使う) */
export type FileKind = 'markdown' | 'text' | 'html' | 'image' | 'excel' | 'word' | 'powerpoint' | 'pdf' | 'other';

/** 拡張子で決まる種類(画像・Excel・Word・PowerPoint・PDF は表示形式の規則の対象外) */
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
  '.pdf': 'pdf',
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
  '.sh': 'shell',
  '.ps1': 'powershell',
  '.bat': 'batch',
  '.cmd': 'batch',
};

const DEFAULT_NAME: Record<string, TextFormat> = {
  makefile: 'makefile',
  gnumakefile: 'makefile',
};

const MARKDOWN_EXTS = ['.md', '.markdown'];
const HTML_EXTS = ['.html', '.htm'];

/** テキストとして読む(表示・全文検索する)ファイルのサイズの上限(バイト。2MB) */
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** 内容による判定で読む先頭のバイト数 */
export const SNIFF_BYTES = 4096;

function toResult(format: RuleFormat): FormatResult {
  if (format === 'markdown' || format === 'html') return { kind: format };
  return { kind: 'text', format };
}

/**
 * 表示形式の規則がファイルに当てはまるかを判定する。
 *
 * @param rule - 判定する規則
 * @param name - ファイル名(画面に出る名前)
 * @param rel - ナレッジ内の相対パス
 * @param useDir - ディレクトリの規則を使うか(ナレッジ内のファイルのときだけ true)
 * @returns 規則が当てはまれば true
 */
function matches(rule: FormatRule, name: string, rel: string, useDir: boolean): boolean {
  if (rule.type === 'ext') return path.extname(name).toLowerCase() === rule.value;
  if (rule.type === 'name') return name.toLowerCase() === rule.value.toLowerCase();
  return useDir && rel.startsWith(`${rule.value}/`);
}

/**
 * 規則と既定の表から表示形式を決める(規則が優先。規則は上から順に評価する)。
 *
 * @param name - ファイル名(画面に出る名前)
 * @param rel - ナレッジ内の相対パス
 * @param rules - 管理設定の表示形式の規則
 * @param useDir - ディレクトリの規則を使うか(ナレッジ内のファイルのときだけ true)
 * @returns 表示形式。規則にも既定の表にも当てはまらなければ undefined
 */
export function formatByName(name: string, rel: string, rules: FormatRule[], useDir: boolean): FormatResult | undefined {
  const rule = rules.find((r) => matches(r, name, rel, useDir));
  if (rule) return toResult(rule.format);
  const ext = path.extname(name).toLowerCase();
  if (MARKDOWN_EXTS.includes(ext)) return { kind: 'markdown' };
  if (HTML_EXTS.includes(ext)) return { kind: 'html' };
  const format = DEFAULT_EXT[ext] ?? DEFAULT_NAME[name.toLowerCase()];
  return format ? { kind: 'text', format } : undefined;
}

/**
 * ファイルの先頭部分が UTF-8 のテキストかを判定する(末尾で切れた多バイト文字は除いて判定する)。
 *
 * @param buf - ファイルの先頭部分
 * @returns NUL を含まず、UTF-8 として読めれば true
 */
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

/**
 * ファイルの先頭(SNIFF_BYTES バイト)を読んで、テキストかを内容で判定する。
 *
 * @param full - ファイルの絶対パス
 * @returns テキストなら true。読めないファイルは false
 */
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
 * ファイルの種類と表示形式を判定する。ナレッジ画面と検索で同じ判定を使う。
 * 拡張子で決まる種類(画像・Excel・Office)→ 表示形式の規則 → 既定の表 → 内容 の順に決める。
 *
 * @param name - ファイル名(画面に出る名前。リンクならリンクの名前)
 * @param rel - ナレッジ内の相対パス
 * @param full - 内容を読むときに使う絶対パス
 * @param rules - 管理設定の表示形式の規則
 * @param useDir - ディレクトリの規則を使うか(ナレッジ内のファイルのときだけ true)
 * @returns 種類と、テキストなら表示形式
 */
export function classifyFile(name: string, rel: string, full: string, rules: FormatRule[], useDir: boolean): Classified {
  const byExt = EXT_KIND[path.extname(name).toLowerCase()];
  if (byExt) return { kind: byExt };
  const hit = formatByName(name, rel, rules, useDir);
  if (hit) return hit;
  return sniffFile(full) ? { kind: 'text', format: 'plain' } : { kind: 'other' };
}
