import { Injectable } from '@angular/core';
import DOMPurify from 'dompurify';

/** highlight.js のうち使う部分 */
export interface HighlightApi {
  highlight(code: string, options: { language: string; ignoreIllegals: boolean }): { value: string };
}

/** 色分けする最大の文字数(これを超えると色分けしない) */
export const MAX_HIGHLIGHT_CHARS = 512 * 1024;

/** 言語名(コードブロックの言語名・表示形式)→ highlight.js の言語 */
const ALIASES: Record<string, string> = {
  c: 'c',
  h: 'c',
  makefile: 'makefile',
  make: 'makefile',
  mk: 'makefile',
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'typescript',
  yaml: 'yaml',
  yml: 'yaml',
  json: 'json',
  sql: 'sql',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  powershell: 'powershell',
  ps1: 'powershell',
  batch: 'dos',
  bat: 'dos',
  cmd: 'dos',
  dos: 'dos',
  zsh: 'bash',
  javascript: 'javascript',
  js: 'javascript',
  python: 'python',
  py: 'python',
  xml: 'xml',
  html: 'xml',
};

/**
 * コードブロックの言語名を、highlight.js の言語名にする(大文字小文字は区別しない)。
 *
 * @param lang - コードブロックの言語名(別名も可)
 * @returns highlight.js の言語名。対応していなければ undefined
 */
export function resolveLanguage(lang: string): string | undefined {
  return ALIASES[lang.toLowerCase()];
}

/**
 * highlight.js のコアと対応言語だけを読み込む。
 *
 * @returns 対応言語を登録した highlight.js
 */
async function loadHighlight(): Promise<HighlightApi> {
  const [core, c, makefile, typescript, yaml, json, sql, bash, javascript, python, xml, powershell, dos] = await Promise.all([
    import('highlight.js/lib/core'),
    import('highlight.js/lib/languages/c'),
    import('highlight.js/lib/languages/makefile'),
    import('highlight.js/lib/languages/typescript'),
    import('highlight.js/lib/languages/yaml'),
    import('highlight.js/lib/languages/json'),
    import('highlight.js/lib/languages/sql'),
    import('highlight.js/lib/languages/bash'),
    import('highlight.js/lib/languages/javascript'),
    import('highlight.js/lib/languages/python'),
    import('highlight.js/lib/languages/xml'),
    import('highlight.js/lib/languages/powershell'),
    import('highlight.js/lib/languages/dos'),
  ]);
  const hljs = core.default;
  const langs = { c, makefile, typescript, yaml, json, sql, bash, javascript, python, xml, powershell, dos };
  for (const [name, mod] of Object.entries(langs)) hljs.registerLanguage(name, mod.default);
  return hljs;
}

/** コードの色分け(highlight.js を初回に遅延ロードする) */
@Injectable({ providedIn: 'root' })
export class HighlightService {
  private api: Promise<HighlightApi> | undefined;
  /** テストで差し替え可能なローダ */
  loader: () => Promise<HighlightApi> = loadHighlight;

  /**
   * コードを色分けした HTML にする。
   *
   * @param code - コード
   * @param lang - コードブロックの言語名
   * @returns 色分け済みの HTML(span のみ)。対応外の言語・大きすぎる入力・失敗は null
   */
  async highlight(code: string, lang: string): Promise<string | null> {
    const language = resolveLanguage(lang);
    if (!language || code.length > MAX_HIGHLIGHT_CHARS) return null;
    try {
      this.api ??= this.loader();
      const html = (await this.api).highlight(code, { language, ignoreIllegals: true }).value;
      return DOMPurify.sanitize(html, { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'] });
    } catch {
      this.api = undefined;
      return null;
    }
  }
}
