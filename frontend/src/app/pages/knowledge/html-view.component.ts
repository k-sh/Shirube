import { Component, computed, DestroyRef, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { Router } from '@angular/router';
import type { KnowledgeFile, KnowledgeRoot } from '../../core/models';
import { knowledgeQuery } from '../../core/util';
import { TextViewComponent } from './text-view.component';

export const HTML_URL_PREFIX = '/api/knowledge/html/';

/** HTML の表示用 URL から、ナレッジのルートとパス(デコード済み)を取り出す */
export function parseHtmlUrl(url: URL, origin: string): { root: KnowledgeRoot; path: string } | null {
  if (url.origin !== origin || !url.pathname.startsWith(HTML_URL_PREFIX)) return null;
  const [root, ...rest] = url.pathname.slice(HTML_URL_PREFIX.length).split('/');
  if ((root !== 'knowledge' && root !== 'originals') || !rest.length) return null;
  try {
    return { root, path: rest.map(decodeURIComponent).join('/') };
  } catch {
    return null;
  }
}

/**
 * HTML の表示(knowledge-view 6)。スクリプトを許可しない枠(sandbox="allow-same-origin")に表示し、
 * 枠の高さを文書に合わせ、リンクの押下は画面側で処理する。
 */
@Component({
  selector: 'app-html-view',
  imports: [TextViewComponent],
  template: `
    <div class="sheet-tabs" role="tablist" aria-label="表示の切替">
      <button type="button" role="tab" [class.active]="mode() === 'view'" [attr.aria-selected]="mode() === 'view'" (click)="mode.set('view')" data-testid="html-mode-view">表示</button>
      <button
        type="button"
        role="tab"
        [class.active]="mode() === 'source'"
        [attr.aria-selected]="mode() === 'source'"
        [disabled]="file().content === undefined"
        [attr.title]="file().content === undefined ? '大きいファイルのためソースは表示できません' : null"
        (click)="mode.set('source')"
        data-testid="html-mode-source"
      >
        ソース
      </button>
    </div>
    <iframe
      #frame
      class="html-frame"
      [hidden]="mode() !== 'view'"
      sandbox="allow-same-origin"
      referrerpolicy="no-referrer"
      [title]="file().name"
      [src]="src()"
      (load)="onLoad()"
      data-testid="html-frame"
    ></iframe>
    @if (mode() === 'source') {
      <app-text-view [content]="file().content ?? ''" format="xml" />
    }
  `,
})
export class HtmlViewComponent {
  readonly file = input.required<KnowledgeFile>();
  readonly mode = signal<'view' | 'source'>('view');
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly frame = viewChild.required<ElementRef<HTMLIFrameElement>>('frame');
  private observer: ResizeObserver | undefined;

  /** 表示用 URL(サーバの HTML 配信口のものだけを許す) */
  readonly src = computed<SafeResourceUrl | null>(() => {
    const url = this.file().htmlUrl;
    return url?.startsWith(HTML_URL_PREFIX) ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.observer?.disconnect());
  }

  onLoad(): void {
    const frame = this.frame().nativeElement;
    const doc = frame.contentDocument;
    this.observer?.disconnect();
    if (!doc?.documentElement) return;
    const fit = (): void => {
      frame.style.height = `${doc.documentElement.scrollHeight}px`;
    };
    fit();
    this.observer = new ResizeObserver(fit);
    this.observer.observe(doc.documentElement);
    doc.addEventListener('click', (e) => this.onClick(e, doc));
  }

  /** 枠の中のリンクの押下を処理する(既定の動作はさせない) */
  onClick(e: Event, doc: Document): void {
    const a = (e.target as Element | null)?.closest?.('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') as string;
    if (href.startsWith('#')) {
      const name = decodeURIComponent(href.slice(1));
      const target = doc.getElementById(name) ?? doc.getElementsByName(name)[0];
      target?.scrollIntoView({ block: 'start' });
      return;
    }
    let url: URL;
    try {
      url = new URL(href, doc.baseURI);
    } catch {
      return;
    }
    const hit = parseHtmlUrl(url, location.origin);
    if (hit) {
      const fragment = url.hash ? decodeURIComponent(url.hash.slice(1)) : undefined;
      void this.router.navigate(['/knowledge'], { queryParams: knowledgeQuery(hit.path, hit.root), fragment });
    } else if (url.protocol === 'http:' || url.protocol === 'https:') {
      window.open(url.href, '_blank', 'noopener,noreferrer');
    }
  }
}
