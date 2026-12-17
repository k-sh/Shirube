import { Component, computed, DestroyRef, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { appUrl, basePath } from '../../core/base-path';
import type { KnowledgeFile, KnowledgeRoot } from '../../core/models';
import { knowledgeQuery, safeDecode } from '../../core/util';
import { TextViewComponent } from './text-view.component';

export const HTML_URL_PREFIX = '/api/knowledge/html/';

/**
 * HTML の表示用配信口の URL から、ナレッジのルートとパスを取り出す。
 *
 * @param url - 調べる URL
 * @param origin - この画面のオリジン(別のオリジンの URL は対象外)
 * @returns ルートとデコードしたパス。表示用配信口の URL でなければ null
 */
export function parseHtmlUrl(url: URL, origin: string): { root: KnowledgeRoot; path: string } | null {
  const prefix = basePath() + HTML_URL_PREFIX;
  if (url.origin !== origin || !url.pathname.startsWith(prefix)) return null;
  const [root, ...rest] = url.pathname.slice(prefix.length).split('/');
  if ((root !== 'knowledge' && root !== 'originals') || !rest.length) return null;
  try {
    return { root, path: rest.map(decodeURIComponent).join('/') };
  } catch {
    return null;
  }
}

/**
 * HTML の表示。スクリプトを許可しない枠(sandbox="allow-same-origin")に表示し、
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
    <!-- ソースはソースのあるファイルでだけ選べ、ファイルが変わると表示に戻る -->
    @if (mode() === 'source') {
      <app-text-view [content]="file().content!" format="xml" [line]="line()" [jump]="jump()" />
    }
  `,
})
export class HtmlViewComponent {
  readonly file = input.required<KnowledgeFile>();
  /** 強調する行(ソースがあれば「ソース」に切り替える) */
  readonly line = input<number | null>(null);
  /** 同じ行の選び直しの連番(変わるたびに表示を選び直して行へ移動する) */
  readonly jump = input(0);
  readonly mode = signal<'view' | 'source'>('view');
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly frame = viewChild.required<ElementRef<HTMLIFrameElement>>('frame');
  private observer: ResizeObserver | undefined;

  /** 表示用 URL(サーバの HTML 配信口のものだけを許す) */
  readonly src = computed<SafeResourceUrl | null>(() => {
    const url = this.file().htmlUrl;
    return url?.startsWith(HTML_URL_PREFIX) ? this.sanitizer.bypassSecurityTrustResourceUrl(appUrl(url)) : null;
  });

  constructor() {
    // 別のファイル・行に移ったら表示を選び直す(行の指定があってソースがあればソース、なければ表示)
    effect(() => {
      this.jump();
      const hasSource = this.file().content !== undefined;
      this.mode.set(this.line() && hasSource ? 'source' : 'view');
    });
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

  /**
   * 枠の中のリンクの押下を処理する(既定の動作はさせない)。
   * 文書内の章へはスクロールし、ナレッジ内のファイルはナレッジ画面で、外部の URL は新しいタブで開く。
   *
   * @param e - 押下のイベント
   * @param doc - 枠の中の文書
   */
  onClick(e: Event, doc: Document): void {
    const a = (e.target as Element | null)?.closest?.('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') as string;
    if (href.startsWith('#')) {
      const name = safeDecode(href.slice(1));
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
      const fragment = url.hash ? safeDecode(url.hash.slice(1)) : undefined;
      void this.router.navigate(['/knowledge'], { queryParams: knowledgeQuery(hit.path, hit.root), fragment });
    } else if (url.protocol === 'http:' || url.protocol === 'https:') {
      window.open(url.href, '_blank', 'noopener,noreferrer');
    }
  }
}
