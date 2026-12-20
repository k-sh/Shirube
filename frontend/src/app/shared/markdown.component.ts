import { Component, effect, ElementRef, inject, input, output, ViewEncapsulation } from '@angular/core';
import { Router } from '@angular/router';
import DOMPurify from 'dompurify';
import GithubSlugger from 'github-slugger';
import { marked, type Token } from 'marked';
import { appUrl, basePath } from '../core/base-path';
import { safeDecode } from '../core/util';
import { HighlightService } from './highlight.service';
import { MermaidService } from './mermaid.service';

/** knowledge: スキームを許可した URI 判定(DOMPurify 既定 + knowledge) */
const ALLOWED_URI = /^(?:(?:https?|mailto|knowledge):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

/** 描画しないフロントマター(先頭の --- で囲まれた部分。Windows のエディタが付ける先頭の BOM ごと除く) */
const FRONT_MATTER = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/;
/** 描画と見出しの位置の計算で同じにする marked の設定 */
const MARKED_OPTIONS = { gfm: true, breaks: false } as const;
const HTML_HEADING = /<h[1-6][\s>/]/gi;
/** 見出しの位置を探すときに除く HTML(コメント・中身を描画しない要素)。改行の数は保つ */
const HTML_NOT_CONTENT = [/<!--[\s\S]*?-->/g, /<(script|style|template|textarea|title|noscript|xmp|iframe|noembed|noframes)\b[\s\S]*?(<\/\1\s*>|$)/gi];
/** 開始タグ(引用符で囲んだ属性値は `>` を含んでもよい)。属性値の除去はタグの中だけで行い、本文の「'」「"」には触れない */
const HTML_TAG = /<[a-z][^"'>]*(?:(?:"[^"]*"|'[^']*')[^"'>]*)*/gi;
const QUOTED = /"[^"]*"|'[^']*'/g;

const newlines = (s: string): number => s.split('\n').length - 1;
const blank = (s: string, re: RegExp): string => s.replace(re, (m) => '\n'.repeat(newlines(m)));

/**
 * MarkdownComponent が描画する h1〜h6 それぞれが始まる行(1 始まり、文書の順)。
 * 描画と同じフロントマターの除去・marked の字句解析を使い、最上位のブロックごとに描画と同じ marked → DOMPurify で
 * 実際にできる見出しの数を数える(`<script>` の中の `<h2>` などは数えない)。各見出しの行は、ブロック内の
 * `heading` トークン(引用・リストの中を含む)と HTML の `<h1>`〜`<h6>` の位置から求める。
 * 行は検索(サーバ)と同じく `\n` で数える(marked は単独の CR も改行として解析するため、その行を検索の行に直す)。
 * 同じ内容の計算は最後の結果を使い回す(検索結果から続けて移動するたびに全体を描画し直さない)。
 *
 * @param md - Markdown の本文
 * @returns 見出しが始まる行番号(1 始まり)の並び
 */
export function markdownHeadingLines(md: string): number[] {
  if (headingCache?.md !== md) headingCache = { md, lines: computeHeadingLines(md) };
  return headingCache.lines;
}

let headingCache: { md: string; lines: number[] } | undefined;

function computeHeadingLines(md: string): number[] {
  // 描画と同じく、元の文字列からフロントマターを除く
  const fm = FRONT_MATTER.exec(md)?.[0] ?? '';
  const tokens = marked.lexer(md.slice(fm.length), MARKED_OPTIONS);
  // marked の行(\r\n・\r・\n で区切る)→ 検索の行(\n で区切る)
  const searchLine = [1];
  for (const m of md.matchAll(/\r\n|\r|\n/g)) searchLine.push(searchLine.at(-1)! + (m[0] === '\r' ? 0 : 1));
  // ブロック内の見出しらしき位置(描画で消えるものを含みうる)
  const candidates = (list: Token[], start: number, out: number[]): void => {
    let line = start;
    for (const t of list) {
      if (t.type === 'heading') out.push(line);
      else if (t.type === 'html') {
        const raw = HTML_NOT_CONTENT.reduce(blank, t.raw).replace(HTML_TAG, (tag) => blank(tag, QUOTED));
        for (const m of raw.matchAll(HTML_HEADING)) out.push(line + newlines(raw.slice(0, m.index)));
      } else if (t.type === 'list') candidates(t['items'] as Token[], line, out);
      else if ('tokens' in t && t.tokens) candidates(t.tokens, line, out);
      line += newlines(t.raw);
    }
  };
  const lines: number[] = [];
  let line = newlines(fm.replace(/\r\n|\r/g, '\n')) + 1;
  for (const t of tokens) {
    if (t.type !== 'space') {
      const html = marked.parser(Object.assign([t], { links: tokens.links }), MARKED_OPTIONS);
      // template の中は画像の読み込みなどが起きない(描画と同じサニタイズで、実際にできる見出しを数える)
      const box = document.createElement('template');
      box.innerHTML = DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP: ALLOWED_URI });
      const count = box.content.querySelectorAll('h1, h2, h3, h4, h5, h6').length;
      const found: number[] = [];
      if (count) candidates([t], line, found);
      // 位置が見つからない見出し(表のセルの中など)は、ブロックの先頭の行とする
      for (let i = 0; i < count; i++) lines.push(searchLine[(found[i] ?? line) - 1]);
    }
    line += newlines(t.raw);
  }
  return lines;
}

function isRelative(url: string): boolean {
  return !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url);
}

/**
 * ディレクトリからの相対パスを、ルートからのパスにする(".." は rootDir より上に出さない)。
 *
 * @param baseDir - 基準のディレクトリ(ルートからのパス。ルートは空文字)
 * @param rel - 相対パス
 * @param rootDir - ".." で出られない上限のディレクトリ(baseDir はこの中にある。ナレッジの名前)
 * @returns 正規化したルートからのパス
 */
export function joinPath(baseDir: string, rel: string, rootDir = ''): string {
  const out: string[] = baseDir ? baseDir.split('/') : [];
  const floor = rootDir ? rootDir.split('/').length : 0;
  for (const seg of rel.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length > floor) out.pop();
    } else out.push(seg);
  }
  return out.join('/');
}

/**
 * リンク先をパスと章に分ける。
 *
 * @param href - リンク先('path#章' の形)
 * @returns パスとデコードした章の組。章がなければ章は空文字
 */
function splitFragment(href: string): [string, string] {
  const i = href.indexOf('#');
  return i < 0 ? [href, ''] : [href.slice(0, i), safeDecode(href.slice(i + 1))];
}

/**
 * Markdown を安全に HTML 化して表示する。
 * - marked → DOMPurify でサニタイズ
 * - ```mermaid ブロックを図に変換(失敗時はコードのまま + エラー表示)
 * - 言語名付きのコードブロックを色分けする(対応外・失敗時はそのまま)
 * - knowledge://path(#章)リンクはナレッジビューアへ遷移
 * - baseDir 指定時(ナレッジ閲覧)は相対リンク・相対画像をナレッジ API に解決し、同じファイル内の #章 リンクは anchorClick で通知する
 * - 見出しと <a id> / <a name> に章の名前の目印(data-anchor)を付ける。id 属性は DOM clobbering を避けるため付けない
 */
@Component({
  selector: 'app-markdown',
  templateUrl: './markdown.component.html',
  styleUrl: './markdown.component.css',
  encapsulation: ViewEncapsulation.None,
  host: { class: 'markdown-body', '(click)': 'onClick($event)' },
})
export class MarkdownComponent {
  readonly content = input('');
  /** ナレッジファイル表示時のディレクトリ(相対パス解決用) */
  readonly baseDir = input<string | null>(null);
  /** 相対リンク・相対画像の ".." で出られない上限のディレクトリ(ナレッジの名前) */
  readonly rootDir = input('');
  /** 描画(mermaid を含む)が完了するたびに発行する */
  readonly renderComplete = output<void>();
  /** 同じファイル内の章リンクが押された(デコード済みの章の名前) */
  readonly anchorClick = output<string>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly mermaid = inject(MermaidService);
  private readonly highlighter = inject(HighlightService);
  /** 最新の描画完了を待つ(テスト用) */
  rendered: Promise<void> = Promise.resolve();
  private renderSeq = 0;

  constructor() {
    effect(() => {
      const seq = ++this.renderSeq;
      this.rendered = this.render(this.content(), this.baseDir(), this.rootDir()).then(() => {
        if (seq === this.renderSeq) this.renderComplete.emit();
      });
    });
  }

  private async render(md: string, baseDir: string | null, rootDir: string): Promise<void> {
    const host = this.el.nativeElement;
    const body = md.replace(FRONT_MATTER, '');
    const html = marked.parse(body, { ...MARKED_OPTIONS, async: false });
    host.innerHTML = DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP: ALLOWED_URI });

    this.markAnchors(host);
    host.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') as string;
      if (href.startsWith('knowledge://')) {
        const [path, anchor] = splitFragment(href.slice('knowledge://'.length));
        this.markKnowledge(a, safeDecode(path), anchor);
      } else if (baseDir !== null && href.startsWith('#') && href.length > 1) {
        a.setAttribute('data-anchor-link', safeDecode(href.slice(1)));
      } else if (baseDir !== null && isRelative(href)) {
        const [path, anchor] = splitFragment(href);
        this.markKnowledge(a, joinPath(baseDir, safeDecode(path), rootDir), anchor);
      } else if (href.startsWith('/api/')) {
        a.setAttribute('href', appUrl(href));
      } else if (/^https?:/i.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });
    host.querySelectorAll('img[src]').forEach((img) => {
      const src = img.getAttribute('src') as string;
      if (src.startsWith('knowledge://')) {
        img.setAttribute('src', appUrl(`/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(safeDecode(src.slice(12)))}`));
      } else if (baseDir !== null && isRelative(src)) {
        img.setAttribute('src', appUrl(`/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(joinPath(baseDir, safeDecode(src), rootDir))}`));
      } else if (src.startsWith('/api/')) {
        // 保存済みの本文の URL(根拠の画像・生成したファイル)は、保存した値を変えずに、表示するときにサブパスの下へ向ける
        img.setAttribute('src', appUrl(src));
      }
      img.setAttribute('loading', 'lazy');
    });

    const blocks = Array.from(host.querySelectorAll('pre > code.language-mermaid'));
    for (const code of blocks) {
      const pre = code.parentElement as HTMLElement;
      try {
        const svg = await this.mermaid.render(code.textContent as string);
        const div = document.createElement('div');
        div.className = 'mermaid-diagram';
        div.innerHTML = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } });
        pre.replaceWith(div);
      } catch (e) {
        const err = document.createElement('div');
        err.className = 'mermaid-error';
        err.textContent = `図を描画できませんでした: ${(e as Error).message}`;
        pre.after(err);
      }
    }
    await this.highlightBlocks(host);
  }

  /**
   * 言語名付きのコードブロック(mermaid を除く)を色分けする。
   *
   * @param host - 描画結果を入れた要素
   */
  private async highlightBlocks(host: HTMLElement): Promise<void> {
    const codes = Array.from(host.querySelectorAll<HTMLElement>('pre > code[class*="language-"]'));
    await Promise.all(
      codes.map(async (code) => {
        const lang = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1] as string;
        if (lang === 'mermaid') return;
        const html = await this.highlighter.highlight(code.textContent as string, lang);
        if (html === null) return;
        code.innerHTML = html;
        code.classList.add('hljs');
      }),
    );
  }

  /**
   * 見出しに GitHub と同じ規則の章の名前を、<a id> / <a name> にはその値を data-anchor として付ける。
   *
   * @param host - 描画結果を入れた要素
   */
  private markAnchors(host: HTMLElement): void {
    const slugger = new GithubSlugger();
    host.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
      h.setAttribute('data-anchor', slugger.slug(h.textContent as string));
      h.removeAttribute('id');
    });
    host.querySelectorAll('a[id], a[name]').forEach((a) => {
      a.setAttribute('data-anchor', (a.getAttribute('id') || a.getAttribute('name')) as string);
      a.removeAttribute('id');
      a.removeAttribute('name');
    });
  }

  /**
   * 章の名前に一致する目印の要素を探す。
   *
   * @param name - 章の名前(パーセントエンコード可)
   * @returns 目印の要素。見つからなければ null
   */
  findAnchor(name: string): HTMLElement | null {
    const decoded = safeDecode(name);
    for (const el of Array.from(this.el.nativeElement.querySelectorAll<HTMLElement>('[data-anchor]'))) {
      if (el.getAttribute('data-anchor') === decoded) return el;
    }
    return null;
  }

  /**
   * 描画済みの見出し(h1〜h6)を、文書での順番で取得する。
   *
   * @param index - 見出しの順番(0 始まり)
   * @returns 見出しの要素。範囲外は null
   */
  headingAt(index: number): HTMLElement | null {
    if (index < 0) return null;
    return this.el.nativeElement.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')[index] ?? null;
  }

  private markKnowledge(a: Element, path: string, anchor = ''): void {
    a.setAttribute('href', `${basePath()}/knowledge?path=${encodeURIComponent(path)}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`);
    a.setAttribute('data-knowledge-path', path);
    if (anchor) a.setAttribute('data-knowledge-anchor', anchor);
    a.classList.add('knowledge-link');
  }

  onClick(ev: MouseEvent): void {
    const a = (ev.target as HTMLElement).closest('a[data-knowledge-path], a[data-anchor-link]');
    if (!a || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    const anchorLink = a.getAttribute('data-anchor-link');
    if (anchorLink !== null) {
      this.anchorClick.emit(anchorLink);
      return;
    }
    const fragment = a.getAttribute('data-knowledge-anchor') ?? undefined;
    void this.router.navigate(['/knowledge'], { queryParams: { path: a.getAttribute('data-knowledge-path') }, fragment });
  }
}
