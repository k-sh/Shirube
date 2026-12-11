import { Component, effect, ElementRef, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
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
 * - knowledge://path リンクはナレッジビューアへ遷移
 * - baseDir 指定時(ナレッジ閲覧)は相対リンク・相対画像をナレッジ API に解決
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

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly mermaid = inject(MermaidService);
  /** 最新の描画完了を待つ(テスト用) */
  rendered: Promise<void> = Promise.resolve();

  constructor() {
    effect(() => {
      this.rendered = this.render(this.content(), this.baseDir());
    });
  }

  private async render(md: string, baseDir: string | null): Promise<void> {
    const host = this.el.nativeElement;
    const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    const html = marked.parse(body, { async: false, gfm: true, breaks: false });
    host.innerHTML = DOMPurify.sanitize(html, { ALLOWED_URI_REGEXP: ALLOWED_URI });

    host.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') as string;
      if (href.startsWith('knowledge://')) {
        this.markKnowledge(a, safeDecode(href.slice('knowledge://'.length)));
      } else if (baseDir !== null && isRelative(href)) {
        this.markKnowledge(a, joinPath(baseDir, safeDecode(href.split('#')[0])));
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
  }

  private markKnowledge(a: Element, path: string): void {
    a.setAttribute('href', `/knowledge?path=${encodeURIComponent(path)}`);
    a.setAttribute('data-knowledge-path', path);
    a.classList.add('knowledge-link');
  }

  onClick(ev: MouseEvent): void {
    const a = (ev.target as HTMLElement).closest('a[data-knowledge-path]');
    if (!a || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    void this.router.navigate(['/knowledge'], { queryParams: { path: a.getAttribute('data-knowledge-path') } });
  }
}
