import { Component, effect, ElementRef, inject, input, output } from '@angular/core';
import { Router } from '@angular/router';
import DOMPurify from 'dompurify';
import GithubSlugger from 'github-slugger';
import { marked } from 'marked';
import { HighlightService } from './highlight.service';
import { MermaidService } from './mermaid.service';

/** knowledge: スキームを許可した URI 判定(DOMPurify 既定 + knowledge) */
const ALLOWED_URI = /^(?:(?:https?|mailto|knowledge):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

function isRelative(url: string): boolean {
  return !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url);
}

/** baseDir 相対のパスを正規化(".." はルートより上に出さない) */
export function joinPath(baseDir: string, rel: string): string {
  const out: string[] = baseDir ? baseDir.split('/') : [];
  for (const seg of rel.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

/** 'path#章' を [path, デコード済みの章] に分ける */
function splitFragment(href: string): [string, string] {
  const i = href.indexOf('#');
  return i < 0 ? [href, ''] : [href.slice(0, i), safeDecode(href.slice(i + 1))];
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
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
  template: '',
  host: { class: 'markdown-body', '(click)': 'onClick($event)' },
})
export class MarkdownComponent {
  readonly content = input('');
  /** ナレッジファイル表示時のディレクトリ(相対パス解決用) */
  readonly baseDir = input<string | null>(null);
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
      this.rendered = this.render(this.content(), this.baseDir()).then(() => {
        if (seq === this.renderSeq) this.renderComplete.emit();
      });
    });
  }

  private async render(md: string, baseDir: string | null): Promise<void> {
    const host = this.el.nativeElement;
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    const html = marked.parse(body, { async: false, gfm: true, breaks: false });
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
        this.markKnowledge(a, joinPath(baseDir, safeDecode(path)), anchor);
      } else if (/^https?:/i.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });
    host.querySelectorAll('img[src]').forEach((img) => {
      const src = img.getAttribute('src') as string;
      if (src.startsWith('knowledge://')) {
        img.setAttribute('src', `/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(safeDecode(src.slice(12)))}`);
      } else if (baseDir !== null && isRelative(src)) {
        img.setAttribute('src', `/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(joinPath(baseDir, safeDecode(src)))}`);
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

  /** 言語名付きのコードブロック(mermaid を除く)を色分けする */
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

  /** 見出しに GitHub と同じ規則の章の名前を、<a id> / <a name> にはその値を data-anchor として付ける */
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

  /** 章の名前(パーセントエンコード可)に一致する目印の要素を返す */
  findAnchor(name: string): HTMLElement | null {
    const decoded = safeDecode(name);
    for (const el of Array.from(this.el.nativeElement.querySelectorAll<HTMLElement>('[data-anchor]'))) {
      if (el.getAttribute('data-anchor') === decoded) return el;
    }
    return null;
  }

  private markKnowledge(a: Element, path: string, anchor = ''): void {
    a.setAttribute('href', `/knowledge?path=${encodeURIComponent(path)}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`);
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
