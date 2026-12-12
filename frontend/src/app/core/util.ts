import { HttpErrorResponse } from '@angular/common/http';

/** API エラーから表示用メッセージを取り出す */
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

/** ナレッジビューアへのルーティング用クエリ */
export function knowledgeQuery(path: string, root: 'knowledge' | 'originals' = 'knowledge', sheet?: string): Record<string, string> {
  const q: Record<string, string> = root === 'knowledge' ? { path } : { root, path };
  if (sheet) q['sheet'] = sheet;
  return q;
}

/**
 * テキストをクリップボードへコピーする。
 * Clipboard API は安全なコンテキスト(HTTPS / localhost)でしか使えないため、
 * 社内の HTTP 運用でも動くよう、使えない・失敗した場合は選択範囲 + execCommand で代替する。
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

/** URL のパーセントエンコードを戻す。不正なエスケープ(`%` の単独など)はそのまま返す */
export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
