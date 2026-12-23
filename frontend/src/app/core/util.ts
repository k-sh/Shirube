import { HttpErrorResponse } from '@angular/common/http';
import type { IconName } from '../shared/icon.component';
import { KIND_ICON } from '../shared/kind-icon';
import type { KnowledgeSelection, SearchRange, ThoughtStep } from './models';

/**
 * API のエラーから、画面に出すメッセージを取り出す。
 *
 * @param err - 発生したエラー
 * @returns API が返したメッセージ(項目ごとの誤りがあれば続けて書く)。なければ状況に応じた既定の文
 */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { error?: { message?: string; details?: Array<{ path: string; message: string }> } } | null;
    const e = body?.error;
    if (e?.message) {
      return e.details?.length ? `${e.message}: ${e.details.map((d) => `${d.path} ${d.message}`).join(' / ')}` : e.message;
    }
    return err.status === 0 ? 'サーバに接続できません' : `エラーが発生しました (${err.status})`;
  }
  return err instanceof Error ? err.message : 'エラーが発生しました';
}

export function readCookie(name: string, cookie: string = document.cookie): string | undefined {
  const hit = cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(name + '='));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : undefined;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * 日時を、利用者の端末の時刻で `YYYY/MM/DD HH:mm`(秒を付けるなら `:ss` も)の形にする。
 *
 * @param iso - ISO 8601 の日時
 * @param withSeconds - 秒まで出すか
 * @returns 整形した日時。読めない日時は空文字
 */
export function formatDateTime(iso: string, withSeconds = false): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const p = (n: number): string => String(n).padStart(2, '0');
  const time = `${p(d.getHours())}:${p(d.getMinutes())}${withSeconds ? `:${p(d.getSeconds())}` : ''}`;
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${time}`;
}

/**
 * かかった時間を、1 分未満は小数 1 桁の秒(`12.3 秒`)、1 分以上は分と 2 桁の秒(`1 分 05 秒`)にする。
 *
 * @param ms - 時間(ミリ秒)。負の値は 0 とする
 * @returns 整形した時間(四捨五入して 60.0 秒になるものは `1 分 00 秒`)
 */
export function formatDuration(ms: number): string {
  const tenths = Math.round(Math.max(0, ms) / 100);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)} 秒`;
  const secs = Math.round(Math.max(0, ms) / 1000);
  return `${Math.floor(secs / 60)} 分 ${String(secs % 60).padStart(2, '0')} 秒`;
}

/**
 * ナレッジパスを、ナレッジの名前とナレッジ内の相対パスに分ける。
 *
 * @param path - ナレッジパス(先頭がナレッジの名前)
 * @returns 先頭の名前と残り。空のパスでは名前は null
 */
export function splitKnowledgePath(path: string): { kb: string | null; rel: string } {
  if (!path) return { kb: null, rel: '' };
  const i = path.indexOf('/');
  return i < 0 ? { kb: path, rel: '' } : { kb: path.slice(0, i), rel: path.slice(i + 1) };
}

/**
 * ナレッジ画面でファイルを開くときの URL のクエリを作る。
 *
 * @param path - root からの相対パス
 * @param root - ナレッジか原本か
 * @param sheet - Excel で最初に開くシート(番号またはシート名)
 * @returns ルーターに渡すクエリ
 */
export function knowledgeQuery(path: string, root: 'knowledge' | 'originals' = 'knowledge', sheet?: string): Record<string, string> {
  const q: Record<string, string> = root === 'knowledge' ? { path } : { root, path };
  if (sheet) q['sheet'] = sheet;
  return q;
}

/** 原本の拡張子ごとの種類(名前とアイコン) */
const ORIGINAL_KINDS: { exts: string[]; label: string; icon: IconName }[] = [
  { exts: ['xlsx', 'xlsm', 'xls'], label: '原本 Excel', icon: KIND_ICON['excel'] },
  { exts: ['pdf'], label: '原本 PDF', icon: KIND_ICON['pdf'] },
  { exts: ['docx', 'doc'], label: '原本 Word', icon: KIND_ICON['word'] },
  { exts: ['pptx', 'ppt'], label: '原本 PowerPoint', icon: KIND_ICON['powerpoint'] },
];

/**
 * 原本のパスの拡張子から、ボタン・リンクに出す種類の名前とアイコンを決める。
 *
 * @param path - 原本のパス
 * @returns 種類の名前(例「原本 PDF」。対応外の拡張子は「原本」)、開くボタンの文言(例「原本 PDF を表示」「原本を表示」)とアイコン
 */
export function originalKind(path: string): { label: string; action: string; icon: IconName } {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const hit = ORIGINAL_KINDS.find((k) => k.exts.includes(ext));
  return hit ? { label: hit.label, action: `${hit.label} を表示`, icon: hit.icon } : { label: '原本', action: '原本を表示', icon: KIND_ICON['other'] };
}

/**
 * テキストをクリップボードへコピーする。
 * Clipboard API は安全なコンテキスト(HTTPS / localhost)でしか使えないため、
 * HTTP での運用でも動くよう、使えない・失敗した場合は選択範囲 + execCommand で代替する。
 *
 * @param text - コピーする文字列
 * @param doc - 代替の方法で使う document(テストで差し替える)
 * @returns コピーできれば true
 */
export async function copyText(text: string, doc: Document = document): Promise<boolean> {
  const clipboard = doc.defaultView?.isSecureContext ? doc.defaultView.navigator.clipboard : undefined;
  if (clipboard) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // 権限拒否などは代替手段へ
    }
  }
  const ta = doc.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  doc.body.appendChild(ta);
  ta.select();
  try {
    return doc.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

/**
 * URL のパーセントエンコードを戻す。
 *
 * @param s - エンコードされた文字列
 * @returns デコードした文字列。不正なエスケープ(`%` の単独など)を含むときは元の文字列
 */
export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * 一覧を 1 行 1 件の文字列にする。
 *
 * @param list - 一覧
 * @returns 改行でつないだ文字列
 */
export function toLines(list: string[]): string {
  return list.join('\n');
}

/**
 * 1 行 1 件の文字列を一覧にする(各行の前後の空白を除き、空行は除く)。
 *
 * @param text - 1 行 1 件の文字列
 * @returns 一覧
 */
export function fromLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

/** 文字列の一部分(hit は検索語に一致した部分) */
export interface TextPart {
  text: string;
  hit: boolean;
}

/**
 * 一致位置で文字列を分ける(範囲は並べ替え・重なりの統合・文字列の範囲への切り詰めを行う)。
 *
 * @param text - 分ける文字列(一致した行・名前など)
 * @param ranges - 一致位置。[開始, 終了) の文字位置(0 始まり)の組
 * @returns 一致した部分かどうかの印を付けた、文字列の断片の並び
 */
export function splitRanges(text: string, ranges: SearchRange[] = []): TextPart[] {
  const merged: SearchRange[] = [];
  const sorted = ranges
    .map(([s, e]): SearchRange => [Math.max(0, s), Math.min(text.length, e)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const parts: TextPart[] = [];
  let pos = 0;
  for (const [s, e] of merged) {
    if (s > pos) parts.push({ text: text.slice(pos, s), hit: false });
    parts.push({ text: text.slice(s, e), hit: true });
    pos = e;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), hit: false });
  return parts;
}

/**
 * 思考の過程を、調査(ナレッジ・まとめ)ごとに分ける。調査が 1 つのときは、名前のない 1 組になる。
 *
 * @param steps - 受け取った順の思考の過程
 * @returns 最初に現れた順の組
 */
export function thoughtGroups(steps: ThoughtStep[]): Array<{ knowledge: string; steps: ThoughtStep[] }> {
  const groups = new Map<string, ThoughtStep[]>();
  for (const step of steps) {
    const key = step.knowledge ?? '';
    groups.set(key, [...(groups.get(key) ?? []), step]);
  }
  return [...groups].map(([knowledge, list]) => ({ knowledge, steps: list }));
}

/**
 * 調べたナレッジの表示(追加で調べたもの・調べられなかったものに印を付ける)。
 *
 * @param k - 回答の記録
 * @returns 表示する文言
 */
export function knowledgeChips(k: KnowledgeSelection): string[] {
  const failed = k.failed ?? [];
  return [...new Set([...k.names, ...failed])].map((name) =>
    failed.includes(name) ? `${name}(調べられませんでした)` : k.added?.includes(name) ? `${name}(追加で調査)` : name,
  );
}
