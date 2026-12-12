import fs from 'node:fs';
import path from 'node:path';
import { isVisibleInside, realRoot, toRel } from '../safe-path';
import { classifyFile, type FileKind, type FormatRule, MAX_TEXT_BYTES, type TextFormat } from '../text-format';

/** 検索の種類: 全文 / ファイル名(knowledge-qa-system 21) */
export type SearchMode = 'content' | 'name';

export interface SearchParams {
  q: string;
  mode: SearchMode;
  /** 検索語を正規表現として扱う(false は部分一致) */
  regex: boolean;
  /** 英字の大文字・小文字を区別する(検索語とディレクトリの条件の両方) */
  caseSensitive: boolean;
  /** ディレクトリの絞り込み(上位ディレクトリのいずれかが一致するファイルだけを対象にする) */
  dir?: string;
  dirRegex: boolean;
}

/** 文字列内の一致位置 [開始, 終了)(UTF-16 の位置) */
export type Range = [number, number];

export interface LineMatch {
  /** 1 始まりの行番号 */
  line: number;
  text: string;
  ranges: Range[];
  /** 行の先頭・末尾を切り詰めたか */
  before: boolean;
  after: boolean;
}

export interface SearchHit {
  path: string;
  name: string;
  kind: FileKind;
  format?: TextFormat;
  /** ファイル名検索: name 内の一致位置 */
  ranges?: Range[];
  /** 全文検索: 一致した行の数(返さなかった行も含む) */
  matchCount?: number;
  /** 全文検索: 一致した行(上限まで) */
  matches?: LineMatch[];
}

/** 打ち切りの理由(depth: 階層の上限より深いディレクトリを辿らなかった。結果はそれ以外のすべて) */
export type TruncatedReason = 'files' | 'matches' | 'time' | 'scan' | 'depth';

export interface SearchStats {
  /** 走査したファイルの数 */
  scanned: number;
  /** サイズの上限を超えて全文検索しなかったファイルの数 */
  skippedLarge: number;
}

export interface SearchDone extends SearchStats {
  truncated?: TruncatedReason;
}

export interface SearchResult extends SearchDone {
  mode: SearchMode;
  files: SearchHit[];
  totalMatches: number;
  elapsedMs: number;
}

/** 検索の上限(21.7、21.8、21.9) */
export const SEARCH_LIMITS = {
  maxQueryLength: 256,
  maxDirLength: 256,
  maxFiles: 200,
  maxMatchesPerFile: 50,
  maxMatches: 1000,
  maxRangesPerLine: 20,
  maxFileBytes: MAX_TEXT_BYTES,
  maxScanFiles: 20_000,
  maxDepth: 20,
  lineMaxChars: 240,
  lineContext: 80,
  softTimeMs: 5000,
  hardTimeMs: 7000,
  maxConcurrent: 4,
  /** 1 人あたりの 1 分間の検索回数 */
  ratePerMinute: 60,
};
export type SearchLimits = typeof SEARCH_LIMITS;

/** 全文検索で読む種類 */
const TEXT_KINDS: FileKind[] = ['markdown', 'text', 'html'];
/** 全文検索で経過時間を確かめる行の間隔 */
const TIME_CHECK_LINES = 1000;

/** 検索語・ディレクトリの条件の誤り(field で欄を示す) */
export class SearchInputError extends Error {
  constructor(
    readonly field: 'q' | 'dir',
    message: string,
  ) {
    super(message);
  }
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(source: string, regex: boolean, caseSensitive: boolean, field: 'q' | 'dir', global: boolean): RegExp {
  const pattern = regex ? source : escapeRegExp(source);
  const flags = `${global ? 'g' : ''}${caseSensitive ? '' : 'i'}`;
  try {
    // u: 補助漢字・絵文字を 1 文字として扱い、\p{…} を使えるようにする
    return new RegExp(pattern, `${flags}u`);
  } catch {
    // grep などで使う書き方(`\_`・`\<`・単独の `{`)は u では誤りになるため、u なしでも試す
    try {
      return new RegExp(pattern, flags);
    } catch (e) {
      // V8 の文言「Invalid regular expression: /…/flags: 理由」から理由だけを取り出す
      const reason = (e as Error).message.split(': ').pop() as string;
      throw new SearchInputError(field, `正規表現が正しくありません: ${reason}`);
    }
  }
}

/** 検索語とディレクトリの条件から正規表現を作る(照合はしない) */
export function buildRegExps(p: SearchParams): { query: RegExp; dir?: RegExp } {
  const query = compile(p.q, p.regex, p.caseSensitive, 'q', true);
  return p.dir ? { query, dir: compile(p.dir, p.dirRegex, p.caseSensitive, 'dir', false) } : { query };
}

/**
 * ファイルの上位ディレクトリ(`a/b/c.md` なら `a`、`a/b`)のいずれかが条件に一致するか(21.5)。
 * 各ディレクトリは `a/b` のほか、区切りを付けた `a/b/`・`/a/b/` でも照合する
 * (`code/logs/`・`/logs`・`^system1/` のように区切りを含めた指定でも一致させる)
 */
export function dirMatches(rel: string, dir: RegExp): boolean {
  const parts = rel.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join('/');
    if (dir.test(p) || dir.test(`${p}/`) || dir.test(`/${p}/`)) return true;
  }
  return false;
}

/** 行内の一致位置(長さ 0 の一致は数えない。max か所まで) */
export function matchLine(line: string, re: RegExp, max: number): Range[] {
  const ranges: Range[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m[0].length === 0) {
      // 長さ 0 の一致は次の文字(サロゲートペアは 2 単位)へ進める
      re.lastIndex = m.index + ((line.codePointAt(m.index) ?? 0) > 0xffff ? 2 : 1);
      if (re.lastIndex > line.length) break;
      continue;
    }
    ranges.push([m.index, m.index + m[0].length]);
    if (ranges.length >= max) break;
  }
  return ranges;
}

const isHighSurrogate = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;
const isLowSurrogate = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;

/** 長い行を最初の一致の周辺に切り詰め、一致位置を切り詰め後の位置に直す */
export function clipLine(text: string, ranges: Range[], maxChars: number, context: number): Omit<LineMatch, 'line'> {
  if (text.length <= maxChars) return { text, ranges, before: false, after: false };
  let start = Math.max(0, ranges[0][0] - context);
  let end = Math.min(text.length, start + maxChars);
  start = Math.max(0, end - maxChars);
  // サロゲートペアの途中で切らない
  if (start > 0 && isLowSurrogate(text.charCodeAt(start))) start++;
  if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) end--;
  const clipped = ranges
    .filter(([s, e]) => e > start && s < end)
    .map(([s, e]): Range => [Math.max(s, start) - start, Math.min(e, end) - start]);
  return { text: text.slice(start, end), ranges: clipped, before: start > 0, after: end < text.length };
}

interface WalkedFile {
  /** 実パス */
  full: string;
  /** ナレッジ内の相対パス(リンクは辿った名前のまま) */
  rel: string;
  name: string;
  size: number;
}

/**
 * ナレッジをツリーと同じ規則・順序で辿る(隠しファイル・ルート外へのリンクを除く。ディレクトリが先、名前順)。
 * リンクの循環対策として、辿っている途中の上位ディレクトリ(実パス)と同じディレクトリには入らない。
 * 同じディレクトリを指すリンクと実体は、ツリーと同じくどちらも辿る。
 * 読めないディレクトリ・途中で消えたファイルは飛ばす(1 か所の問題で検索全体を失敗させない)
 */
function* walk(
  rootReal: string,
  dir: string,
  depth: number,
  maxDepth: number,
  ancestors: Set<string>,
  skipped: { deep: boolean },
): Generator<WalkedFile> {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // 権限がない・途中で消えた
  }
  const items: { name: string; logical: string; real: string; isDir: boolean; size: number }[] = [];
  for (const d of entries) {
    if (d.name.startsWith('.')) continue;
    const logical = path.join(dir, d.name);
    let real: string;
    let st: fs.Stats;
    try {
      real = fs.realpathSync(logical);
      st = fs.statSync(real);
    } catch {
      continue; // 壊れたシンボリックリンク・途中で消えたファイル
    }
    if (!isVisibleInside(rootReal, real)) continue; // ルート外・隠しディレクトリ内を指すリンク
    if (st.isDirectory() || st.isFile()) items.push({ name: d.name, logical, real, isDir: st.isDirectory(), size: st.size });
  }
  items.sort((a, b) => Number(a.isDir ? 0 : 1) - Number(b.isDir ? 0 : 1) || a.name.localeCompare(b.name, 'ja'));
  for (const item of items) {
    if (!item.isDir) {
      yield { full: item.real, rel: toRel(rootReal, item.logical), name: item.name, size: item.size };
    } else if (ancestors.has(item.real)) {
      continue; // リンクの循環
    } else if (depth >= maxDepth) {
      skipped.deep = true; // 深すぎて辿らなかったことを結果で知らせる
    } else {
      ancestors.add(item.real);
      yield* walk(rootReal, item.logical, depth + 1, maxDepth, ancestors, skipped);
      ancestors.delete(item.real);
    }
  }
}

interface ContentMatch {
  matchCount: number;
  matches: LineMatch[];
  timedOut: boolean;
}

/** ファイルの内容を行ごとに照合する(返す行は show 行まで、一致行はすべて数える) */
function searchText(content: string, re: RegExp, show: number, limits: SearchLimits, timeUp: () => boolean): ContentMatch {
  const text = content.startsWith('﻿') ? content.slice(1) : content;
  const lines = text.split('\n');
  const matches: LineMatch[] = [];
  let matchCount = 0;
  for (let i = 0; i < lines.length; i++) {
    if (i > 0 && i % TIME_CHECK_LINES === 0 && timeUp()) return { matchCount, matches, timedOut: true };
    const line = lines[i].endsWith('\r') ? lines[i].slice(0, -1) : lines[i];
    const ranges = matchLine(line, re, limits.maxRangesPerLine);
    if (!ranges.length) continue;
    matchCount++;
    if (matches.length < show) matches.push({ line: i + 1, ...clipLine(line, ranges, limits.lineMaxChars, limits.lineContext) });
  }
  return { matchCount, matches, timedOut: false };
}

/**
 * 検索を実行する(Worker の中で動く。21.2〜21.5、21.7、21.8、21.10)。
 * 一致したファイルを見つけるたびに emit(hit, 件数)し、各ファイルの照合の前に emit(null, 件数)で途中の件数を知らせる
 * (照合が長引いて親が停止したときも、それまでの件数を返せるようにする)。打ち切りの理由と件数を返す
 */
export function runSearch(
  root: string,
  p: SearchParams,
  rules: FormatRule[],
  limits: SearchLimits,
  emit: (hit: SearchHit | null, stats: SearchStats) => void,
  now: () => number = Date.now,
): SearchDone {
  const started = now();
  const timeUp = (): boolean => now() - started > limits.softTimeMs;
  const { query, dir } = buildRegExps(p);
  const rootReal = realRoot(root);
  const stats: SearchStats = { scanned: 0, skippedLarge: 0 };
  const stop = (truncated: TruncatedReason): SearchDone => ({ ...stats, truncated });
  let files = 0;
  let shown = 0;

  const skipped = { deep: false };
  for (const f of walk(rootReal, rootReal, 0, limits.maxDepth, new Set([rootReal]), skipped)) {
    if (stats.scanned >= limits.maxScanFiles) return stop('scan');
    if (timeUp()) return stop('time');
    stats.scanned++;
    if (dir && !dirMatches(f.rel, dir)) continue;
    emit(null, { ...stats });

    if (p.mode === 'name') {
      const ranges = matchLine(f.name, query, limits.maxRangesPerLine);
      if (!ranges.length) continue;
      if (files >= limits.maxFiles) return stop('files');
      emit({ path: f.rel, name: f.name, ...classifyFile(f.name, f.rel, f.full, rules, true), ranges }, { ...stats });
      files++;
      continue;
    }

    const classified = classifyFile(f.name, f.rel, f.full, rules, true);
    if (!TEXT_KINDS.includes(classified.kind)) continue;
    if (f.size > limits.maxFileBytes) {
      stats.skippedLarge++;
      continue;
    }
    const remaining = limits.maxMatches - shown;
    const show = Math.min(limits.maxMatchesPerFile, remaining);
    let content: string;
    try {
      content = fs.readFileSync(f.full, 'utf8');
    } catch {
      continue; // 権限がない・途中で消えた
    }
    const r = searchText(content, query, show, limits, timeUp);
    if (r.matchCount > 0) {
      if (files >= limits.maxFiles) return stop('files');
      if (show === 0) return stop('matches');
      emit({ path: f.rel, name: f.name, ...classified, matchCount: r.matchCount, matches: r.matches }, { ...stats });
      files++;
      shown += r.matches.length;
      // 全体の行数の上限で返す行が減った(ファイルごとの上限ではない)
      if (r.matchCount > r.matches.length && remaining < limits.maxMatchesPerFile) return stop('matches');
    }
    if (r.timedOut) return stop('time');
  }
  return skipped.deep ? stop('depth') : { ...stats };
}

/** Worker に渡す条件 */
export interface SearchWorkerData {
  root: string;
  params: SearchParams;
  rules: FormatRule[];
  limits: SearchLimits;
}

/** Worker から届くメッセージ */
export type SearchWorkerMessage =
  | { type: 'file'; hit: SearchHit; stats: SearchStats }
  | { type: 'progress'; stats: SearchStats }
  | { type: 'done'; done: SearchDone };
