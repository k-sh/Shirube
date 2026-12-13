import { Component, DestroyRef, effect, ElementRef, inject, InjectionToken, input, signal, viewChild } from '@angular/core';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeFile } from '../../core/models';
import { errorMessage } from '../../core/util';

/** docx-preview のうち使う部分 */
export interface WordLib {
  renderAsync(data: ArrayBuffer, body: HTMLElement, style?: HTMLElement, options?: Record<string, unknown>): Promise<unknown>;
}
/** @aiden0z/pptx-renderer のうち使う部分 */
export interface PowerPointLib {
  RECOMMENDED_ZIP_LIMITS: unknown;
  PptxViewer: { open(data: ArrayBuffer, container: HTMLElement, options: Record<string, unknown>): Promise<{ destroy(): void }> };
}
export interface OfficeLoaders {
  word: () => Promise<WordLib>;
  powerpoint: () => Promise<PowerPointLib>;
}

/** 表示ライブラリの読み込み(ファイルを開いたときに動的 import する) */
export const OFFICE_LOADERS = new InjectionToken<OfficeLoaders>('OFFICE_LOADERS', {
  providedIn: 'root',
  factory: () => ({
    word: () => import('docx-preview') as unknown as Promise<WordLib>,
    powerpoint: () => import('@aiden0z/pptx-renderer') as unknown as Promise<PowerPointLib>,
  }),
});

export const WORD_OPTIONS = {
  inWrapper: true,
  ignoreWidth: false,
  ignoreHeight: false,
  ignoreFonts: false,
  breakPages: true,
  renderHeaders: true,
  renderFooters: true,
  renderFootnotes: true,
  renderEndnotes: true,
  experimental: false,
  useBase64URL: false,
};

/** .docx-wrapper の左右の余白(px) */
export const WRAPPER_PADDING = 16;

const FAILED = '表示できませんでした。ダウンロードしてご確認ください';

/**
 * http / https のリンクかを調べる。
 *
 * @param href - リンク先(相対 URL はこの画面の URL を基準にする)
 * @returns http / https なら true
 */
export function isWebLink(href: string): boolean {
  try {
    const url = new URL(href, location.href);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 描画結果のリンクを、http / https だけ新しいタブで開けるようにし、それ以外は無効にする。
 *
 * @param root - 描画結果を入れた要素
 */
export function sanitizeLinks(root: HTMLElement): void {
  root.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') as string;
    if (href.startsWith('#')) return; // 文書内の移動(脚注など)
    if (isWebLink(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else {
      a.removeAttribute('href');
    }
  });
}

/** Word・PowerPoint の表示 */
@Component({
  selector: 'app-office-view',
  template: `
    @if (loading()) {
      <p class="progress" data-testid="office-loading"><span class="spinner" aria-hidden="true"></span>読み込み中…</p>
    }
    @if (error()) {
      <p class="error banner" role="alert" data-testid="office-error">{{ error() }}</p>
    }
    <!-- 文書内のリンクのクリックをまとめて受ける(リンク自体はフォーカスでき、Enter でもクリックが届く) -->
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
    <div #container class="office-view" [attr.data-kind]="file().kind" (click)="onClick($event)" data-testid="office-view"></div>
  `,
})
export class OfficeViewComponent {
  readonly file = input.required<KnowledgeFile>();
  readonly loading = signal(false);
  readonly error = signal('');
  private readonly svc = inject(KnowledgeService);
  private readonly loaders = inject(OFFICE_LOADERS);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
  private viewer: { destroy(): void } | undefined;
  private observer: ResizeObserver | undefined;
  private seq = 0;
  /** 最新の描画の完了を待つ(テスト用) */
  rendered: Promise<void> = Promise.resolve();

  constructor() {
    effect(() => {
      const file = this.file();
      this.rendered = this.render(file);
    });
    inject(DestroyRef).onDestroy(() => this.cleanup());
  }

  private cleanup(): void {
    this.viewer?.destroy();
    this.viewer = undefined;
    this.observer?.disconnect();
    this.observer = undefined;
  }

  private async render(file: KnowledgeFile): Promise<void> {
    const seq = ++this.seq;
    const box = this.container().nativeElement;
    this.cleanup();
    box.replaceChildren();
    box.style.removeProperty('zoom');
    this.error.set('');
    if (!file.preview?.ok) {
      this.loading.set(false);
      this.error.set(file.preview?.reason ?? FAILED);
      return;
    }
    this.loading.set(true);
    try {
      const data = await this.svc.rawBuffer(file.rawUrl);
      if (seq !== this.seq) return;
      if (file.kind === 'word') {
        const lib = await this.loaders.word();
        await lib.renderAsync(data, box, undefined, WORD_OPTIONS);
      } else {
        const lib = await this.loaders.powerpoint();
        const viewer = await lib.PptxViewer.open(data, box, { zipLimits: lib.RECOMMENDED_ZIP_LIMITS, externalMedia: 'block' });
        if (seq !== this.seq) return viewer.destroy();
        this.viewer = viewer;
        this.numberSlides(box);
      }
      if (seq !== this.seq) return;
      sanitizeLinks(box);
      this.fitWidth(box);
      this.observer = new ResizeObserver(() => this.fitWidth(box));
      this.observer.observe(this.host.nativeElement);
    } catch (e) {
      if (seq !== this.seq) return;
      sanitizeLinks(box);
      this.error.set(`${FAILED}(${errorMessage(e)})`);
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }

  /**
   * スライドの左上に番号(1 始まり)を重ねる。
   *
   * @param box - 描画結果を入れた要素
   */
  private numberSlides(box: HTMLElement): void {
    box.querySelectorAll<HTMLElement>('[data-slide-index]').forEach((slide) => {
      if (slide.querySelector(':scope > .slide-number')) return;
      const label = document.createElement('span');
      label.className = 'slide-number';
      label.textContent = String(Number(slide.getAttribute('data-slide-index')) + 1);
      slide.prepend(label);
    });
  }

  /**
   * ページが表示幅より広ければ、表示幅に合わせて縮小する(PowerPoint はライブラリが幅に合わせる)。
   *
   * @param box - 描画結果を入れた要素
   */
  private fitWidth(box: HTMLElement): void {
    if (this.file().kind !== 'word') return;
    box.style.removeProperty('zoom');
    const available = this.host.nativeElement.clientWidth;
    // ページの幅 + 左右の余白(.docx-wrapper の padding。styles.css と合わせる)
    const widest = Math.max(0, ...Array.from(box.querySelectorAll<HTMLElement>('section.docx')).map((p) => p.offsetWidth)) + 2 * WRAPPER_PADDING;
    if (available > 0 && widest > available) box.style.zoom = String(available / widest);
  }

  /**
   * 描画後に追加されたリンクも含め、押下時に安全なリンクかを確かめる。
   *
   * @param e - 押下のイベント
   */
  onClick(e: MouseEvent): void {
    const a = (e.target as Element).closest('a');
    if (!a) return;
    const href = a.getAttribute('href');
    if (href?.startsWith('#')) return;
    if (!href || !isWebLink(href)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
}
