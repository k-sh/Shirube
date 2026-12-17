import { Component, DestroyRef, effect, ElementRef, inject, InjectionToken, input, signal, viewChild } from '@angular/core';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeFile } from '../../core/models';
import { errorMessage } from '../../core/util';

/** PDF.js のページの大きさ・座標の変換 */
export interface PdfViewport {
  width: number;
  height: number;
  scale: number;
  convertToViewportPoint(x: number, y: number): number[];
}
/** PDF.js の描画の実行(止められる) */
export interface PdfRenderTask {
  promise: Promise<void>;
  cancel(): void;
}
/** PDF.js のリンクの注釈 */
export interface PdfAnnotation {
  subtype: string;
  rect: number[];
  url?: string | null;
  dest?: unknown;
}
/** PDF.js のページ */
export interface PdfPage {
  getViewport(options: { scale: number }): PdfViewport;
  render(options: { canvas: HTMLCanvasElement; viewport: PdfViewport }): PdfRenderTask;
  getTextContent(): Promise<unknown>;
  getAnnotations(options: { intent: string }): Promise<PdfAnnotation[]>;
  cleanup(): void;
}
/** PDF.js の文書 */
export interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  getDestination(name: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}
export interface PdfLoadingTask {
  promise: Promise<PdfDocument>;
  destroy(): Promise<void>;
}
/** pdfjs-dist のうち使う部分 */
export interface PdfLib {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(options: Record<string, unknown>): PdfLoadingTask;
  TextLayer: new (options: { textContentSource: unknown; container: HTMLElement; viewport: PdfViewport }) => { render(): Promise<unknown>; cancel(): void };
}

/** 表示ライブラリの読み込み(PDF を開いたときに動的 import する) */
export const PDF_LOADER = new InjectionToken<() => Promise<PdfLib>>('PDF_LOADER', {
  providedIn: 'root',
  factory: () => () => import('pdfjs-dist') as unknown as Promise<PdfLib>,
});

/** 実寸(PDF の 1pt を CSS の px にする倍率) */
export const PDF_TO_CSS_UNITS = 96 / 72;
/** ページ枠の左右の余白(px。`.pdf-view` の padding と合わせる) */
export const PDF_VIEW_PADDING = 16;
/** 同時に描くページの数 */
export const PDF_MAX_ACTIVE = 2;
/** 描いたままにするページの数(超えたら表示から遠いものを消す) */
export const PDF_MAX_RENDERED = 30;
/** 幅の変化から合わせ直すまでの待ち(ms) */
export const PDF_RESIZE_DELAY_MS = 150;
/** 1 ページの canvas の画素数の上限 */
export const PDF_MAX_CANVAS_PIXELS = 16_000_000;

const FAILED = '表示できませんでした。ダウンロードしてご確認ください';
const PASSWORD = 'パスワード付きの PDF は表示できません。ダウンロードしてご確認ください';
const PAGE_FAILED = 'このページを表示できませんでした';

interface Frame {
  el: HTMLElement;
  /** 描いた内容(なければ未描画) */
  content?: HTMLElement;
  task?: PdfRenderTask;
  textLayer?: { cancel(): void };
  page?: PdfPage;
  /** 描画の連番(古い描画の結果を捨てる) */
  token: number;
  visible: boolean;
  queued: boolean;
}

/** PDF の表示 */
@Component({
  selector: 'app-pdf-view',
  template: `
    @if (loading()) {
      <p class="progress" data-testid="pdf-loading"><span class="spinner" aria-hidden="true"></span>読み込み中…</p>
    }
    @if (error()) {
      <p class="error banner" role="alert" data-testid="pdf-error">{{ error() }}</p>
    }
    <div #container class="pdf-view" [hidden]="!shown()" data-testid="pdf-view"></div>
  `,
})
export class PdfViewComponent {
  readonly file = input.required<KnowledgeFile>();
  readonly loading = signal(false);
  readonly error = signal('');
  readonly shown = signal(false);
  private readonly svc = inject(KnowledgeService);
  private readonly loader = inject(PDF_LOADER);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
  private seq = 0;
  private doc: PdfDocument | undefined;
  private lib: PdfLib | undefined;
  private task: PdfLoadingTask | undefined;
  private frames: Frame[] = [];
  /** 最初のページの実寸の幅(ページの大きさがわかるまでの仮の大きさ) */
  private firstWidth = 0;
  private firstHeight = 0;
  private io: IntersectionObserver | undefined;
  private ro: ResizeObserver | undefined;
  private resizeTimer: ReturnType<typeof setTimeout> | undefined;
  private active = 0;
  private lastWidth = 0;
  /** 最新の読み込みの完了を待つ(テスト用) */
  rendered: Promise<void> = Promise.resolve();

  constructor() {
    effect(() => {
      const file = this.file();
      this.rendered = this.open(file);
    });
    inject(DestroyRef).onDestroy(() => this.cleanup());
  }

  private cleanup(): void {
    this.seq++;
    clearTimeout(this.resizeTimer);
    this.io?.disconnect();
    this.ro?.disconnect();
    this.io = this.ro = undefined;
    for (const f of this.frames) {
      f.task?.cancel();
      f.textLayer?.cancel();
    }
    this.frames = [];
    this.active = 0;
    void this.task?.destroy();
    this.task = undefined;
    this.doc = undefined;
    this.container().nativeElement.replaceChildren();
  }

  private async open(file: KnowledgeFile): Promise<void> {
    this.cleanup();
    const seq = this.seq;
    this.error.set('');
    this.shown.set(false);
    if (!file.preview?.ok) {
      this.loading.set(false);
      this.error.set(file.preview?.reason ?? FAILED);
      return;
    }
    this.loading.set(true);
    try {
      const data = await this.svc.rawBuffer(file.rawUrl);
      if (seq !== this.seq) return;
      const lib = await this.loader();
      if (seq !== this.seq) return;
      const base = document.baseURI;
      lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', base).href;
      const task = lib.getDocument({
        data: new Uint8Array(data),
        cMapUrl: new URL('pdfjs/cmaps/', base).href,
        cMapPacked: true,
        standardFontDataUrl: new URL('pdfjs/standard_fonts/', base).href,
        wasmUrl: new URL('pdfjs/wasm/', base).href,
        isEvalSupported: false,
        enableXfa: false,
      });
      this.task = task;
      const doc = await task.promise;
      if (seq !== this.seq) return;
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (seq !== this.seq) return;
      this.lib = lib;
      this.doc = doc;
      this.firstWidth = first.width;
      this.firstHeight = first.height;
      this.buildFrames(doc.numPages);
      this.shown.set(true);
    } catch (e) {
      if (seq !== this.seq) return;
      this.error.set(isPasswordError(e) ? PASSWORD : `${FAILED}(${errorMessage(e)})`);
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }

  /**
   * ページの枠を並べ、見えた枠から描く準備をする。
   *
   * @param count - ページ数
   */
  private buildFrames(count: number): void {
    const box = this.container().nativeElement;
    this.lastWidth = this.availableWidth();
    this.io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const frame = this.frames.find((f) => f.el === e.target) as Frame;
          frame.visible = e.isIntersecting;
          if (e.isIntersecting) this.enqueue(frame);
        }
        this.evict();
      },
      { rootMargin: '100% 0px' },
    );
    for (let n = 1; n <= count; n++) {
      const el = document.createElement('div');
      el.className = 'pdf-page';
      el.dataset['page'] = String(n);
      const label = document.createElement('span');
      label.className = 'page-number';
      label.textContent = `${n} / ${count}`;
      el.append(label);
      const frame: Frame = { el, token: 0, visible: false, queued: false };
      this.frames.push(frame);
      box.append(el);
      this.sizeFrame(frame, this.firstWidth, this.firstHeight);
      this.io.observe(el);
    }
    this.ro = new ResizeObserver(() => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.onResize(), PDF_RESIZE_DELAY_MS);
    });
    this.ro.observe(this.host.nativeElement);
  }

  /**
   * ページを置ける幅(表示領域の幅から余白を引いたもの)。
   *
   * @returns 幅(px)
   */
  private availableWidth(): number {
    return this.host.nativeElement.clientWidth - 2 * PDF_VIEW_PADDING;
  }

  /**
   * 表示領域の幅に合わせた倍率(実寸より大きくはしない)。
   *
   * @param pageWidth - ページの実寸の幅(pt)
   * @returns 倍率(CSS の px / pt)
   */
  private scaleFor(pageWidth: number): number {
    const available = this.availableWidth();
    return available > 0 ? Math.min(PDF_TO_CSS_UNITS, available / pageWidth) : PDF_TO_CSS_UNITS;
  }

  private sizeFrame(frame: Frame, pageWidth: number, pageHeight: number): void {
    const scale = this.scaleFor(pageWidth);
    frame.el.style.width = `${pageWidth * scale}px`;
    frame.el.style.height = `${pageHeight * scale}px`;
  }

  private onResize(): void {
    const width = this.availableWidth();
    if (width === this.lastWidth) return;
    this.lastWidth = width;
    for (const f of this.frames) {
      this.discard(f);
      if (f.visible) this.enqueue(f);
      else if (f.page) this.sizeFrame(f, ...this.pageSize(f.page));
      else this.sizeFrame(f, this.firstWidth, this.firstHeight);
    }
  }

  private pageSize(page: PdfPage): [number, number] {
    const vp = page.getViewport({ scale: 1 });
    return [vp.width, vp.height];
  }

  private enqueue(frame: Frame): void {
    if (frame.content || frame.queued) return;
    frame.queued = true;
    this.pump();
  }

  /** 待っている枠のうち、先頭のものから描く(同時に描くのは PDF_MAX_ACTIVE ページまで) */
  private pump(): void {
    const seq = this.seq;
    while (this.active < PDF_MAX_ACTIVE) {
      const next = this.frames.find((f) => f.queued && f.visible);
      if (!next) {
        // 見えなくなった枠の待ちは捨てる
        for (const f of this.frames) if (f.queued && !f.visible) f.queued = false;
        return;
      }
      next.queued = false;
      this.active++;
      void this.renderFrame(next, seq).finally(() => {
        if (seq !== this.seq) return;
        this.active--;
        this.pump();
      });
    }
  }

  private async renderFrame(frame: Frame, seq: number): Promise<void> {
    const token = ++frame.token;
    const stale = (): boolean => seq !== this.seq || token !== frame.token;
    const lib = this.lib as PdfLib;
    const n = this.frames.indexOf(frame) + 1;
    try {
      const page = await (this.doc as PdfDocument).getPage(n);
      if (stale()) return;
      frame.page = page;
      const [pageWidth, pageHeight] = this.pageSize(page);
      const scale = this.scaleFor(pageWidth);
      this.sizeFrame(frame, pageWidth, pageHeight);
      const viewport = page.getViewport({ scale });
      const layer = document.createElement('div');
      layer.className = 'pdf-content';
      const canvas = document.createElement('canvas');
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(PDF_MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const render = page.render({ canvas, viewport });
      frame.task = render;
      await render.promise;
      if (stale()) return;
      const text = document.createElement('div');
      text.className = 'textLayer';
      text.style.setProperty('--total-scale-factor', String(scale));
      const content = await page.getTextContent();
      if (stale()) return;
      const textLayer = new lib.TextLayer({ textContentSource: content, container: text, viewport });
      frame.textLayer = textLayer;
      layer.append(canvas, text);
      await textLayer.render();
      if (stale()) return;
      const links = document.createElement('div');
      links.className = 'pdf-links';
      for (const a of await page.getAnnotations({ intent: 'display' })) this.addLink(links, a, viewport);
      if (stale()) return;
      layer.append(links);
      this.discard(frame, false);
      frame.el.append(layer);
      frame.content = layer;
      this.evict();
    } catch (e) {
      // 止めた描画は失敗として扱わない(作り直しのため)
      if (stale()) return;
      this.discard(frame, false);
      const note = document.createElement('p');
      note.className = 'pdf-page-error';
      note.textContent = PAGE_FAILED;
      frame.el.append(note);
      frame.content = note;
    }
  }

  /**
   * リンクの注釈を、ページ上の位置に透明なリンクとして置く。
   * http / https は新しいタブで開き、文書内の宛先はそのページへスクロールする。それ以外は置かない。
   *
   * @param box - リンクを入れる要素
   * @param annotation - 注釈
   * @param viewport - 描くときのページの大きさ
   */
  private addLink(box: HTMLElement, annotation: PdfAnnotation, viewport: PdfViewport): void {
    if (annotation.subtype !== 'Link') return;
    const a = document.createElement('a');
    a.className = 'pdf-link';
    if (annotation.url) {
      if (!/^https?:\/\//i.test(annotation.url)) return;
      a.href = annotation.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    } else if (annotation.dest) {
      const dest = annotation.dest;
      a.href = '#';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        void this.goTo(dest);
      });
    } else {
      return;
    }
    const [x1, y1] = viewport.convertToViewportPoint(annotation.rect[0], annotation.rect[1]);
    const [x2, y2] = viewport.convertToViewportPoint(annotation.rect[2], annotation.rect[3]);
    a.style.left = `${Math.min(x1, x2)}px`;
    a.style.top = `${Math.min(y1, y2)}px`;
    a.style.width = `${Math.abs(x2 - x1)}px`;
    a.style.height = `${Math.abs(y2 - y1)}px`;
    box.append(a);
  }

  /**
   * 文書内の宛先のページへスクロールする。
   *
   * @param dest - 宛先(名前、または先頭がページの参照の配列)
   */
  private async goTo(dest: unknown): Promise<void> {
    const seq = this.seq;
    const doc = this.doc as PdfDocument;
    try {
      const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[]);
      if (seq !== this.seq || !resolved) return;
      const ref = resolved[0];
      const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref);
      if (seq !== this.seq) return;
      this.frames[index]?.el.scrollIntoView({ block: 'start' });
    } catch {
      // 宛先が壊れているときは何もしない
    }
  }

  /**
   * 描いたページが多すぎるとき、見えているページから遠いものの描画を消して枠だけに戻す。
   */
  private evict(): void {
    const drawn = this.frames.map((f, i) => ({ f, i })).filter((x) => x.f.content);
    if (drawn.length <= PDF_MAX_RENDERED) return;
    const visible = this.frames.map((f, i) => (f.visible ? i : -1)).filter((i) => i >= 0);
    const dist = (i: number): number => (visible.length ? Math.min(...visible.map((v) => Math.abs(v - i))) : 0);
    drawn.sort((a, b) => dist(b.i) - dist(a.i));
    for (const { f } of drawn.slice(0, drawn.length - PDF_MAX_RENDERED)) this.discard(f);
  }

  /**
   * ページの描画を消す(枠は残す)。
   *
   * @param frame - 枠
   * @param release - ページの内部の資源も解放するか
   */
  private discard(frame: Frame, release = true): void {
    frame.token++;
    frame.task?.cancel();
    frame.textLayer?.cancel();
    frame.task = frame.textLayer = undefined;
    frame.content?.remove();
    frame.content = undefined;
    if (release) frame.page?.cleanup();
  }
}

/**
 * パスワード付きの PDF を開こうとしたときの例外かを調べる。
 *
 * @param e - 例外
 * @returns パスワード付きなら true
 */
export function isPasswordError(e: unknown): boolean {
  return (e as { name?: string } | null)?.name === 'PasswordException';
}
