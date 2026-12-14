import { AppError } from '../errors';
import type { MessageRepository } from '../repositories/message.repository';
import { toPublicSession, type PublicSession, type SessionRepository, type SessionRow } from '../repositories/session.repository';

/** 検索語の長さの上限(文字) */
export const HISTORY_QUERY_MAX = 200;
/** 検索語を空白で区切った語の数の上限 */
export const HISTORY_TERMS_MAX = 10;
/** 返すセッションの数の上限 */
export const HISTORY_SESSIONS_MAX = 30;
/** セッションごとに返す一致した質問の数の上限 */
export const HISTORY_MATCHES_PER_SESSION = 3;
/** 一致箇所の周辺の本文の長さ(文字) */
export const HISTORY_SNIPPET_LENGTH = 100;
/** 周辺の本文で、最初の一致箇所の前に残す長さ(文字) */
export const HISTORY_SNIPPET_LEAD = 20;

/** 文字列内の一致位置 [開始, 終了)(UTF-16 の位置) */
export type SearchRange = [number, number];

export interface HistoryMatch {
  messageId: number;
  createdAt: string;
  /** 改行を空白にした 1 行。HISTORY_SNIPPET_LENGTH 文字まで */
  text: string;
  /** 先頭を切ったか */
  before: boolean;
  /** 末尾を切ったか */
  after: boolean;
  ranges: SearchRange[];
}

export interface HistoryResult {
  session: PublicSession;
  /** セッション名の中の一致位置(名前が一致しなければ空) */
  titleRanges: SearchRange[];
  /** 一致した質問の件数 */
  matchCount: number;
  /** 一致した質問(新しい順に HISTORY_MATCHES_PER_SESSION 件まで) */
  matches: HistoryMatch[];
}

export interface HistorySearchResult {
  results: HistoryResult[];
  /** HISTORY_SESSIONS_MAX 件で打ち切ったか */
  truncated: boolean;
}

/**
 * 検索語を語に分ける。
 *
 * @param query - 検索語
 * @returns 空白(全角の空白を含む)で区切った語
 * @throws AppError VALIDATION: 空白だけ・HISTORY_QUERY_MAX 文字を超える・語の数が HISTORY_TERMS_MAX を超える
 */
export function parseHistoryQuery(query: string): string[] {
  const q = query.trim();
  if (!q) throw new AppError('VALIDATION', '検索語を入力してください');
  if (q.length > HISTORY_QUERY_MAX) throw new AppError('VALIDATION', `検索語は ${HISTORY_QUERY_MAX} 文字以内で入力してください`);
  const terms = q.split(/\s+/);
  if (terms.length > HISTORY_TERMS_MAX) throw new AppError('VALIDATION', `検索語は ${HISTORY_TERMS_MAX} 語以内で入力してください`);
  return terms;
}

/**
 * 英字(ASCII)だけを小文字にする。SQLite の LIKE と同じ規則で照合し、長さを変えないため。
 *
 * @param s - 文字列
 * @returns 英字を小文字にした文字列
 */
function foldAscii(s: string): string {
  return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/**
 * 各語の一致位置をすべて求める。
 *
 * @param text - 探す対象の文字列
 * @param terms - 語
 * @returns 一致位置(開始位置の順)
 */
export function findRanges(text: string, terms: string[]): SearchRange[] {
  const folded = foldAscii(text);
  const ranges: SearchRange[] = [];
  for (const term of terms) {
    const t = foldAscii(term);
    for (let i = folded.indexOf(t); i >= 0; i = folded.indexOf(t, i + t.length)) ranges.push([i, i + t.length]);
  }
  return ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * 位置がサロゲートペアの後半かを返す。
 *
 * @param s - 文字列
 * @param i - 位置
 * @returns 後半(低位サロゲート)なら true
 */
function isLowSurrogate(s: string, i: number): boolean {
  const c = s.charCodeAt(i);
  return c >= 0xdc00 && c <= 0xdfff;
}

/**
 * 質問の本文から、最初の一致箇所の周辺を 1 行で切り出す。
 *
 * @param content - 質問の本文
 * @param terms - 語
 * @returns 周辺の本文と、その中の一致位置
 */
export function snippet(content: string, terms: string[]): Pick<HistoryMatch, 'text' | 'before' | 'after' | 'ranges'> {
  const line = content.replace(/\r\n|\r|\n/g, ' ');
  const all = findRanges(line, terms);
  const first = all.length ? all[0][0] : 0;
  let start = Math.max(0, Math.min(first - HISTORY_SNIPPET_LEAD, line.length - HISTORY_SNIPPET_LENGTH));
  let end = Math.min(line.length, start + HISTORY_SNIPPET_LENGTH);
  // サロゲートペアを割らない
  if (start > 0 && isLowSurrogate(line, start)) start--;
  if (end < line.length && isLowSurrogate(line, end)) end++;
  const ranges = all.map(([s, e]): SearchRange => [Math.max(s, start) - start, Math.min(e, end) - start]).filter(([s, e]) => e > s);
  return { text: line.slice(start, end), before: start > 0, after: end < line.length, ranges };
}

/**
 * 利用者自身の質問履歴とセッション名を検索する。
 *
 * @param repos - セッションとメッセージのリポジトリ
 * @param repos.sessions - セッションのリポジトリ
 * @param repos.messages - メッセージのリポジトリ
 * @param userId - 利用者の ID
 * @param terms - 語(parseHistoryQuery の結果)
 * @returns セッションごとの結果(新しい順に HISTORY_SESSIONS_MAX 件まで)
 */
export function searchHistory(repos: { sessions: SessionRepository; messages: MessageRepository }, userId: number, terms: string[]): HistorySearchResult {
  const sessions = new Map<string, SessionRow>(repos.sessions.listByUser(userId).map((s) => [s.id, s]));
  const entries = new Map<string, { row: SessionRow; key: string; result: HistoryResult }>();
  const entry = (row: SessionRow) => {
    let e = entries.get(row.id);
    if (!e) {
      e = { row, key: '', result: { session: toPublicSession(row), titleRanges: [], matchCount: 0, matches: [] } };
      entries.set(row.id, e);
    }
    return e;
  };
  // 新しい順に来るため、最初の一致がそのセッションの最新の一致になる
  for (const q of repos.messages.searchQuestions(userId, terms)) {
    // 質問は利用者のセッションに限って取り出すため、必ず一覧にある
    const e = entry(sessions.get(q.session_id)!);
    if (!e.key) e.key = q.created_at;
    e.result.matchCount++;
    if (e.result.matches.length < HISTORY_MATCHES_PER_SESSION) {
      e.result.matches.push({ messageId: q.id, createdAt: q.created_at, ...snippet(q.content, terms) });
    }
  }
  for (const row of repos.sessions.searchTitles(userId, terms)) {
    const e = entry(row);
    e.result.titleRanges = findRanges(row.title, terms);
    if (!e.key) e.key = row.updated_at;
  }
  const sorted = [...entries.values()].sort(
    (a, b) => b.key.localeCompare(a.key) || b.row.created_at.localeCompare(a.row.created_at) || b.row.id.localeCompare(a.row.id),
  );
  return { results: sorted.slice(0, HISTORY_SESSIONS_MAX).map((e) => e.result), truncated: sorted.length > HISTORY_SESSIONS_MAX };
}
