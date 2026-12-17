import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeFile } from '../../core/models';
import {
  isPasswordError,
  PDF_LOADER,
  PDF_MAX_ACTIVE,
  PDF_MAX_CANVAS_PIXELS,
  PDF_MAX_RENDERED,
  PDF_RESIZE_DELAY_MS,
  PDF_TO_CSS_UNITS,
  type PdfAnnotation,
  type PdfLib,
  type PdfPage,
  PdfViewComponent,
} from './pdf-view.component';

const file = (extra: Partial<KnowledgeFile> = {}): KnowledgeFile => ({
  root: 'knowledge',
  path: 'a/x.pdf',
  name: 'x.pdf',
  kind: 'pdf',
  size: 1,
  rawUrl: '/api/knowledge/raw?root=knowledge&path=a%2Fx.pdf',
  preview: { ok: true },
  ...extra,
});

/**
 * style の長さ(px)を数値で返す(jsdom は小数を丸めるため、文字列では比べない)。
 *
 * @param value - `12.5px` の形の値
 * @returns 数値
 */
function px(value: string): number {
  return parseFloat(value);
}

/** マイクロタスクを使い切る */
async function tick(times = 40): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

interface FakePage {
  getViewport: PdfPage['getViewport'];
  render: ReturnType<typeof vi.fn>;
  getTextContent: ReturnType<typeof vi.fn>;
  getAnnotations: ReturnType<typeof vi.fn>;
  cleanup: ReturnType<typeof vi.fn>;
}

function makePage(options: { w?: number; h?: number; annotations?: PdfAnnotation[]; renderError?: Error } = {}): FakePage {
  const { w = 600, h = 800, annotations = [], renderError } = options;
  return {
    getViewport: ({ scale }) => ({
      width: w * scale,
      height: h * scale,
      scale,
      // PDF の座標(左下が原点)を画面の座標(左上が原点)へ
      convertToViewportRectangle: (r: number[]) => [r[0] * scale, (h - r[1]) * scale, r[2] * scale, (h - r[3]) * scale],
    }),
    render: vi.fn(() => ({ promise: renderError ? Promise.reject(renderError) : Promise.resolve(), cancel: vi.fn() })),
    getTextContent: vi.fn().mockResolvedValue({ items: [] }),
    getAnnotations: vi.fn().mockResolvedValue(annotations),
    cleanup: vi.fn(),
  };
}

interface Fake {
  lib: PdfLib;
  pages: FakePage[];
  getDocument: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  textLayers: Array<{ cancel: ReturnType<typeof vi.fn> }>;
  getDestination: ReturnType<typeof vi.fn>;
  getPageIndex: ReturnType<typeof vi.fn>;
}

function makeFake(pages: FakePage[], opts: { openError?: unknown; pageGate?: Promise<void>; textGate?: Promise<void> } = {}): Fake {
  const destroy = vi.fn().mockResolvedValue(undefined);
  const getDestination = vi.fn();
  const getPageIndex = vi.fn();
  const textLayers: Fake['textLayers'] = [];
  let pageCalls = 0;
  const getDocument = vi.fn(() => ({
    promise: opts.openError
      ? Promise.reject(opts.openError)
      : Promise.resolve({
          numPages: pages.length,
          // 最初の呼び出し(開くときの大きさの取得)は待たせず、描くときの呼び出しだけ待たせる
          getPage: (n: number) => (opts.pageGate && ++pageCalls > 1 ? opts.pageGate.then(() => pages[n - 1]) : Promise.resolve(pages[n - 1])),
          getDestination,
          getPageIndex,
        }),
    destroy,
  }));
  class TextLayer {
    readonly cancel = vi.fn();
    constructor(readonly options: { container: HTMLElement }) {
      textLayers.push(this);
    }
    render(): Promise<void> {
      this.options.container.append(document.createElement('span'));
      return opts.textGate ?? Promise.resolve();
    }
  }
  const lib = { GlobalWorkerOptions: { workerSrc: '' }, getDocument, TextLayer } as unknown as PdfLib;
  return { lib, pages, getDocument, destroy, textLayers, getDestination, getPageIndex };
}

@Component({ imports: [PdfViewComponent], template: `<app-pdf-view [file]="file()" />` })
class Host {
  readonly file = signal(file());
}

describe('PdfViewComponent', () => {
  let intersect: (index: number, visible: boolean) => void;
  let observed: Element[];
  let resizeCb: () => void;
  let ioDisconnect: ReturnType<typeof vi.fn>;
  let roDisconnect: ReturnType<typeof vi.fn>;
  let rawBuffer: ReturnType<typeof vi.fn>;
  let fake: Fake;

  beforeEach(() => {
    observed = [];
    ioDisconnect = vi.fn();
    roDisconnect = vi.fn();
    let ioCb: (entries: Array<Partial<IntersectionObserverEntry>>) => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof ioCb) {
          ioCb = cb;
        }
        observe(el: Element): void {
          observed.push(el);
        }
        disconnect = ioDisconnect;
      },
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resizeCb = cb;
        }
        observe(): void {}
        disconnect = roDisconnect;
      },
    );
    intersect = (index, visible) => ioCb([{ target: observed[index], isIntersecting: visible }]);
    rawBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(8));
    fake = makeFake([makePage(), makePage(), makePage()]);
    TestBed.configureTestingModule({
      providers: [
        { provide: KnowledgeService, useValue: { rawBuffer } },
        { provide: PDF_LOADER, useValue: () => Promise.resolve(fake.lib) },
      ],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function create(f: KnowledgeFile = file(), width = 0) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.file.set(f);
    const hostEl = fixture.nativeElement.querySelector('app-pdf-view') as HTMLElement;
    if (width) Object.defineProperty(hostEl, 'clientWidth', { configurable: true, value: width });
    fixture.detectChanges();
    const c = fixture.debugElement.children[0].componentInstance as PdfViewComponent;
    await c.rendered;
    await tick();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, c, el, hostEl, frames: () => Array.from(el.querySelectorAll<HTMLElement>('.pdf-page')) };
  }

  it('事前確認に失敗した PDF は理由を出し、読み込まない', async () => {
    const { el } = await create(file({ preview: { ok: false, reason: 'ファイルが大きすぎて表示できません' } }));
    expect(el.querySelector('[data-testid="pdf-error"]')?.textContent).toContain('ファイルが大きすぎて表示できません');
    expect(rawBuffer).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="pdf-loading"]')).toBeNull();
  });

  it('事前確認の結果も理由もなければ既定の案内を出す', async () => {
    const { el } = await create(file({ preview: undefined }));
    expect(el.querySelector('[data-testid="pdf-error"]')?.textContent).toContain('表示できませんでした。ダウンロードしてご確認ください');
  });

  it('取得中は「読み込み中…」を出す', async () => {
    let resolve!: (b: ArrayBuffer) => void;
    rawBuffer.mockReturnValue(new Promise<ArrayBuffer>((r) => (resolve = r)));
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="pdf-loading"]')?.textContent).toContain('読み込み中…');
    resolve(new ArrayBuffer(8));
    await tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="pdf-loading"]')).toBeNull();
  });

  it('ページの枠を並べ、「n / 総数」を付ける。ライブラリの設定はアプリの配信先を向く', async () => {
    const { frames, c } = await create();
    expect(frames().map((f) => f.querySelector('.page-number')?.textContent)).toEqual(['1 / 3', '2 / 3', '3 / 3']);
    const o = fake.getDocument.mock.calls[0][0] as Record<string, unknown>;
    expect(o['isEvalSupported']).toBe(false);
    expect(o['enableXfa']).toBe(false);
    expect(o['cMapPacked']).toBe(true);
    for (const key of ['cMapUrl', 'standardFontDataUrl', 'wasmUrl'])
      expect(String(o[key])).toContain(`${document.baseURI}pdfjs/`.replace(/\/pdfjs\/$/, '/pdfjs/'));
    expect(o['data']).toBeInstanceOf(Uint8Array);
    expect(fake.lib.GlobalWorkerOptions.workerSrc).toBe(new URL('pdfjs/pdf.worker.min.mjs', document.baseURI).href);
    expect(c.shown()).toBe(true);
    // まだ見えていないので描かない
    expect(fake.pages[0].render).not.toHaveBeenCalled();
  });

  it('見えた枠から描く: canvas・文字の層・リンクの層を重ねる。同時に描くのは 2 ページまで', async () => {
    const { frames, fixture } = await create();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    for (const p of fake.pages) p.render.mockImplementation(() => ({ promise: gate, cancel: vi.fn() }));
    intersect(0, true);
    intersect(1, true);
    intersect(2, true);
    await tick();
    expect(fake.pages.map((p) => p.render.mock.calls.length)).toEqual([1, 1, 0]);
    expect(PDF_MAX_ACTIVE).toBe(2);
    release();
    await tick();
    expect(fake.pages[2].render).toHaveBeenCalledTimes(1);
    fixture.detectChanges();
    const first = frames()[0];
    expect(first.querySelector('canvas')).not.toBeNull();
    expect(first.querySelector('.textLayer span')).not.toBeNull();
    expect(first.querySelector('.pdf-links')).not.toBeNull();
    expect((first.querySelector('.textLayer') as HTMLElement).style.getPropertyValue('--total-scale-factor')).toBe(String(PDF_TO_CSS_UNITS));
    // 描いたページは重ねて描かない
    intersect(0, true);
    await tick();
    expect(fake.pages[0].render).toHaveBeenCalledTimes(1);
  });

  it('見えなくなった枠の待ちは捨てる', async () => {
    const { frames } = await create();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    for (const p of fake.pages) p.render.mockImplementation(() => ({ promise: gate, cancel: vi.fn() }));
    intersect(0, true);
    intersect(1, true);
    intersect(2, true);
    intersect(2, false);
    await tick();
    release();
    await tick();
    expect(fake.pages[2].render).not.toHaveBeenCalled();
    expect(frames()[2].querySelector('canvas')).toBeNull();
  });

  it('表示領域の幅に合わせて縮小し、実寸より大きくはしない。ページの大きさは描いたときに合わせる', async () => {
    fake = makeFake([makePage({ w: 600, h: 800 }), makePage({ w: 300, h: 400 })]);
    const { frames } = await create(file(), 432); // ページを置ける幅 400px
    // 仮の大きさ(最初のページの幅 600pt を 400px に縮小)
    expect(frames()[0].style.width).toBe(`${400}px`);
    expect(frames()[1].style.width).toBe(`${400}px`);
    intersect(1, true);
    await tick();
    // 2 ページ目は 300pt。実寸(96/72 倍 = 400px)で止まる
    expect(px(frames()[1].style.width)).toBeCloseTo(300 * PDF_TO_CSS_UNITS, 2);
    expect(px(frames()[1].style.height)).toBeCloseTo(400 * PDF_TO_CSS_UNITS, 2);
    expect(px((frames()[1].querySelector('canvas') as HTMLCanvasElement).style.width)).toBeCloseTo(300 * PDF_TO_CSS_UNITS, 2);
  });

  it('canvas の画素数が上限を超えるときは解像度を下げる', async () => {
    fake = makeFake([makePage({ w: 6000, h: 6000 })]);
    const { frames } = await create(file(), 8032 + 32);
    intersect(0, true);
    await tick();
    const canvas = frames()[0].querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(PDF_MAX_CANVAS_PIXELS);
    expect(canvas.width).toBeGreaterThan(0);
  });

  describe('リンク', () => {
    const rect = [10, 700, 110, 720];
    const annotations: PdfAnnotation[] = [
      { subtype: 'Link', rect, url: 'https://example.com/a' },
      { subtype: 'Link', rect, url: 'javascript:alert(1)' },
      { subtype: 'Link', rect, url: '//evil.example/x' },
      { subtype: 'Link', rect: [110, 720, 10, 700], dest: [{ num: 9, gen: 0 }, { name: 'Fit' }] },
      { subtype: 'Link', rect, dest: 'chapter' },
      { subtype: 'Link', rect, dest: [2, { name: 'Fit' }] },
      { subtype: 'Link', rect },
      { subtype: 'Widget', rect, url: 'https://example.com/w' },
    ];

    async function withLinks() {
      fake = makeFake([makePage({ annotations }), makePage(), makePage()]);
      const ctx = await create();
      intersect(0, true);
      await tick();
      ctx.fixture.detectChanges();
      return { ...ctx, links: () => Array.from(ctx.frames()[0].querySelectorAll<HTMLAnchorElement>('a.pdf-link')) };
    }

    it('http / https は新しいタブで開き、危険なもの・種類の違う注釈・宛先のないものは置かない', async () => {
      const { links } = await withLinks();
      expect(links()).toHaveLength(4);
      const web = links()[0];
      expect(web.getAttribute('href')).toBe('https://example.com/a');
      expect(web.target).toBe('_blank');
      expect(web.rel).toBe('noopener noreferrer');
      expect(px(web.style.left)).toBeCloseTo(10 * PDF_TO_CSS_UNITS, 2);
      expect(px(web.style.width)).toBeCloseTo(100 * PDF_TO_CSS_UNITS, 2);
      expect(px(web.style.height)).toBeCloseTo(20 * PDF_TO_CSS_UNITS, 2);
      // 座標が逆向きの矩形も同じ位置・大きさにする
      expect(links()[1].style.left).toBe(web.style.left);
      expect(links()[1].style.width).toBe(web.style.width);
      expect(links()[1].hasAttribute('target')).toBe(false);
    });

    it('文書内の宛先: ページの参照からそのページへスクロールする', async () => {
      const { links, frames } = await withLinks();
      const scroll = frames().map(() => vi.fn((_o?: unknown) => undefined));
      frames().forEach((f, i) => (f.scrollIntoView = scroll[i]));
      fake.getPageIndex.mockResolvedValue(2);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      links()[1].dispatchEvent(click);
      await tick();
      expect(click.defaultPrevented).toBe(true);
      expect(fake.getPageIndex).toHaveBeenCalledWith({ num: 9, gen: 0 });
      expect(scroll[2]).toHaveBeenCalledWith({ block: 'start' });
    });

    it('名前付きの宛先は名前を解決する。ページ番号が直接入っていれば参照を引かない', async () => {
      const { links, frames } = await withLinks();
      const scroll = frames().map(() => vi.fn((_o?: unknown) => undefined));
      frames().forEach((f, i) => (f.scrollIntoView = scroll[i]));
      fake.getDestination.mockResolvedValue([{ num: 3, gen: 0 }, { name: 'XYZ' }]);
      fake.getPageIndex.mockResolvedValue(1);
      links()[2].click();
      await tick();
      expect(fake.getDestination).toHaveBeenCalledWith('chapter');
      expect(scroll[1]).toHaveBeenCalledTimes(1);
      links()[3].click();
      await tick();
      expect(scroll[2]).toHaveBeenCalledTimes(1);
      expect(fake.getPageIndex).toHaveBeenCalledTimes(1);
    });

    it('宛先が見つからない・壊れている・範囲外のときは何もしない', async () => {
      const { links, frames } = await withLinks();
      const scroll = frames().map(() => vi.fn((_o?: unknown) => undefined));
      frames().forEach((f, i) => (f.scrollIntoView = scroll[i]));
      fake.getDestination.mockResolvedValueOnce(null);
      links()[2].click();
      await tick();
      fake.getPageIndex.mockRejectedValueOnce(new Error('bad ref'));
      links()[1].click();
      await tick();
      fake.getPageIndex.mockResolvedValueOnce(99);
      links()[1].click();
      await tick();
      expect(scroll.every((s) => s.mock.calls.length === 0)).toBe(true);
    });

    it('宛先を引いている間に別のファイルへ変わったら、移動しない', async () => {
      const { links, frames, fixture } = await withLinks();
      const scroll = vi.fn((_o?: unknown) => undefined);
      frames()[2].scrollIntoView = scroll;
      let resolve!: (n: number) => void;
      fake.getPageIndex.mockReturnValue(new Promise<number>((r) => (resolve = r)));
      links()[1].click();
      await tick();
      fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
      fixture.detectChanges();
      resolve(2);
      await tick();
      expect(scroll).not.toHaveBeenCalled();
    });
  });

  it('パスワード付きの PDF は専用の案内を出す', async () => {
    fake = makeFake([], { openError: Object.assign(new Error('No password given'), { name: 'PasswordException' }) });
    const { el, c } = await create();
    expect(el.querySelector('[data-testid="pdf-error"]')?.textContent).toContain('パスワード付きの PDF は表示できません');
    expect(c.shown()).toBe(false);
    expect(isPasswordError(new Error('x'))).toBe(false);
    expect(isPasswordError(null)).toBe(false);
    expect(isPasswordError({ name: 'PasswordException' })).toBe(true);
  });

  it('開けなかった PDF は理由を添えた案内を出す', async () => {
    fake = makeFake([], { openError: new Error('Invalid PDF structure') });
    const { el } = await create();
    expect(el.querySelector('[data-testid="pdf-error"]')?.textContent).toContain('表示できませんでした。ダウンロードしてご確認ください(Invalid PDF structure)');
  });

  it('取得に失敗したときも案内を出す', async () => {
    rawBuffer.mockRejectedValue(new Error('500'));
    const { el } = await create();
    expect(el.querySelector('[data-testid="pdf-error"]')).not.toBeNull();
  });

  it('一部のページが描けないときは、そのページの枠に案内を出し、ほかのページは表示する', async () => {
    fake = makeFake([makePage({ renderError: new Error('bad stream') }), makePage()]);
    const { frames } = await create();
    intersect(0, true);
    intersect(1, true);
    await tick();
    expect(frames()[0].querySelector('.pdf-page-error')?.textContent).toBe('このページを表示できませんでした');
    expect(frames()[0].querySelector('canvas')).toBeNull();
    expect(frames()[1].querySelector('canvas')).not.toBeNull();
    // 案内を出したページは、重ねて描き直さない
    intersect(0, true);
    await tick();
    expect(fake.pages[0].render).toHaveBeenCalledTimes(1);
  });

  it('止めた描画は失敗として扱わない(別のファイルへ変わった)', async () => {
    fake = makeFake([makePage({ renderError: new Error('cancelled') })]);
    const { fixture, frames } = await create();
    let reject!: (e: Error) => void;
    fake.pages[0].render.mockImplementation(() => ({ promise: new Promise<void>((_, r) => (reject = r)), cancel: vi.fn() }));
    intersect(0, true);
    await tick();
    const oldFrame = frames()[0];
    fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
    fixture.detectChanges();
    reject(new Error('cancelled'));
    await tick();
    expect(oldFrame.querySelector('.pdf-page-error')).toBeNull();
  });

  it('ページの内容を取っている間に別のファイルへ変わったら、古い結果を捨てる', async () => {
    const { fixture, frames } = await create();
    let resolve!: (v: unknown) => void;
    fake.pages[0].getTextContent.mockReturnValue(new Promise((r) => (resolve = r)));
    intersect(0, true);
    await tick();
    const oldFrame = frames()[0];
    fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
    fixture.detectChanges();
    resolve({ items: [] });
    await tick();
    expect(oldFrame.querySelector('canvas')).toBeNull();
    // 古くなった結果では、文字の層を作らない
    expect(fake.textLayers).toHaveLength(0);
  });

  it.each(['page', 'text', 'annotations'] as const)('描いている途中(%s の待ち)で別のファイルへ変わったら、古い結果を捨てる', async (stage) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fake = makeFake([makePage()], stage === 'page' ? { pageGate: gate } : stage === 'text' ? { textGate: gate } : {});
    if (stage === 'annotations') fake.pages[0].getAnnotations.mockReturnValue(gate.then(() => []));
    const { fixture, frames } = await create();
    intersect(0, true);
    await tick();
    const oldFrame = frames()[0];
    fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
    fixture.detectChanges();
    release();
    await tick();
    expect(oldFrame.querySelector('.pdf-content')).toBeNull();
  });

  it('devicePixelRatio が取れないときは等倍で描く', async () => {
    vi.stubGlobal('devicePixelRatio', 0);
    const { frames } = await create();
    intersect(0, true);
    await tick();
    const canvas = frames()[0].querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(Math.floor(600 * PDF_TO_CSS_UNITS));
  });

  it('描き終わる前に表示から外れて消された枠の古い結果は捨てる', async () => {
    const { frames, c } = await create();
    let release!: () => void;
    fake.pages[0].render.mockImplementation(() => ({ promise: new Promise<void>((r) => (release = r)), cancel: vi.fn() }));
    intersect(0, true);
    await tick();
    // 幅が変わって描き直しになる(古い描画は捨てる)
    Object.defineProperty((c as unknown as { host: { nativeElement: HTMLElement } }).host.nativeElement, 'clientWidth', { configurable: true, value: 232 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    resizeCb();
    vi.advanceTimersByTime(PDF_RESIZE_DELAY_MS);
    vi.useRealTimers();
    release();
    await tick();
    expect(frames()[0].querySelectorAll('canvas').length).toBeLessThanOrEqual(1);
  });

  it('幅が変わったら、落ち着いてから合わせ直す。幅が同じなら何もしない', async () => {
    fake = makeFake([makePage(), makePage()]);
    const { hostEl, frames } = await create(file(), 632); // ページを置ける幅 600px
    intersect(0, true);
    await tick();
    const first = fake.pages[0].render.mock.calls.length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    resizeCb();
    resizeCb();
    vi.advanceTimersByTime(PDF_RESIZE_DELAY_MS);
    await tick();
    expect(fake.pages[0].render.mock.calls.length).toBe(first); // 幅は同じ
    Object.defineProperty(hostEl, 'clientWidth', { configurable: true, value: 332 }); // 300px
    resizeCb();
    vi.advanceTimersByTime(PDF_RESIZE_DELAY_MS - 1);
    expect(frames()[0].style.width).toBe('600px');
    vi.advanceTimersByTime(1);
    await tick();
    vi.useRealTimers();
    expect(fake.pages[0].cleanup).toHaveBeenCalled();
    expect(fake.pages[0].render.mock.calls.length).toBe(first + 1);
    expect(frames()[0].style.width).toBe('300px');
    // 見えていなかったページの枠も、新しい幅で大きさを合わせる(まだ読んでいないページは最初のページの大きさ)
    expect(frames()[1].style.width).toBe('300px');
  });

  it('一度読んだページは、見えていなくても幅の変化で枠の大きさを合わせ直す', async () => {
    fake = makeFake([makePage({ w: 600 }), makePage({ w: 300 })]);
    const { hostEl, frames } = await create(file(), 1032);
    intersect(1, true);
    await tick();
    intersect(1, false);
    expect(px(frames()[1].style.width)).toBeCloseTo(300 * PDF_TO_CSS_UNITS, 2);
    Object.defineProperty(hostEl, 'clientWidth', { configurable: true, value: 232 }); // 200px
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    resizeCb();
    vi.advanceTimersByTime(PDF_RESIZE_DELAY_MS);
    vi.useRealTimers();
    await tick();
    expect(frames()[1].style.width).toBe('200px');
    expect(frames()[1].querySelector('canvas')).toBeNull();
  });

  it('描いたページが多すぎるときは、見えているページから遠いものの描画を消す', async () => {
    const count = PDF_MAX_RENDERED + 2;
    fake = makeFake(Array.from({ length: count }, () => makePage()));
    const { frames } = await create();
    for (let i = 0; i < count; i++) {
      intersect(i, true);
      await tick();
      if (i < count - 1) intersect(i, false);
    }
    const drawn = frames().filter((f) => f.querySelector('canvas'));
    expect(drawn).toHaveLength(PDF_MAX_RENDERED);
    // いちばん遠い(先頭の)ページから消える
    expect(frames()[0].querySelector('canvas')).toBeNull();
    expect(frames()[1].querySelector('canvas')).toBeNull();
    expect(frames()[count - 1].querySelector('canvas')).not.toBeNull();
    expect(fake.pages[0].cleanup).toHaveBeenCalled();
  });

  it('見えているページがないときも、描いたページが上限を超えたら消す', async () => {
    const count = PDF_MAX_RENDERED + 1;
    fake = makeFake(Array.from({ length: count }, () => makePage()));
    const { frames } = await create();
    for (let i = 0; i < count; i++) {
      // 描き終わる前に見えなくなる(描き終わったときには見えているページがない)
      intersect(i, true);
      intersect(i, false);
      await tick();
    }
    expect(frames().filter((f) => f.querySelector('canvas')).length).toBeLessThanOrEqual(PDF_MAX_RENDERED);
  });

  it('ファイルが変わったら、前の描画・観測・文書を片付ける', async () => {
    const { fixture, frames } = await create();
    intersect(0, true);
    await tick();
    const old = frames();
    fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
    fixture.detectChanges();
    await tick();
    expect(ioDisconnect).toHaveBeenCalled();
    expect(roDisconnect).toHaveBeenCalled();
    expect(fake.destroy).toHaveBeenCalled();
    expect(fake.textLayers[0].cancel).toHaveBeenCalled();
    expect(old[0].isConnected).toBe(false);
  });

  it('画面を離れたら片付ける', async () => {
    const { fixture } = await create();
    fixture.destroy();
    expect(ioDisconnect).toHaveBeenCalled();
    expect(fake.destroy).toHaveBeenCalled();
  });

  it('読み込み中に別のファイルへ変わったら、古い読み込みの結果を捨てる', async () => {
    let resolve!: (b: ArrayBuffer) => void;
    rawBuffer.mockReturnValueOnce(new Promise<ArrayBuffer>((r) => (resolve = r)));
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const c = fixture.debugElement.children[0].componentInstance as PdfViewComponent;
    const first = c.rendered;
    fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
    fixture.detectChanges();
    await c.rendered;
    await tick();
    resolve(new ArrayBuffer(8));
    await first;
    await tick();
    expect(fake.getDocument).toHaveBeenCalledTimes(1);
  });

  it('ライブラリの読み込み中・文書を開いている間・最初のページを読んでいる間に変わっても、古い結果を捨てる', async () => {
    const stages = ['loader', 'document', 'page'] as const;
    for (const stage of stages) {
      TestBed.resetTestingModule();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const f = makeFake([makePage()]);
      const loader = stage === 'loader' ? () => gate.then(() => f.lib) : () => Promise.resolve(f.lib);
      if (stage === 'document') {
        f.getDocument.mockImplementation(() => ({
          promise: gate.then(() => ({ numPages: 1, getPage: () => Promise.resolve(makePage()) })),
          destroy: f.destroy,
        }));
      }
      if (stage === 'page') {
        f.getDocument.mockImplementation(() => ({ promise: Promise.resolve({ numPages: 1, getPage: () => gate.then(() => makePage()) }), destroy: f.destroy }));
      }
      TestBed.configureTestingModule({
        providers: [
          { provide: KnowledgeService, useValue: { rawBuffer } },
          { provide: PDF_LOADER, useValue: loader },
        ],
      });
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const c = fixture.debugElement.children[0].componentInstance as PdfViewComponent;
      await tick();
      fixture.componentInstance.file.set(file({ path: `b-${stage}.pdf` }));
      fixture.detectChanges();
      release();
      await c.rendered;
      await tick();
      fixture.detectChanges();
      // 古い読み込みの結果で枠が重複して作られていない
      expect(fixture.nativeElement.querySelectorAll('.pdf-page').length).toBeLessThanOrEqual(1);
      observed = [];
    }
  });

  it('PDF.js の例外が古い読み込みのものなら、案内を出さない', async () => {
    let reject!: (e: Error) => void;
    fake = makeFake([makePage()]);
    fake.getDocument.mockImplementationOnce(() => ({ promise: new Promise((_, r) => (reject = r)), destroy: fake.destroy }));
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const c = fixture.debugElement.children[0].componentInstance as PdfViewComponent;
    await tick();
    fixture.componentInstance.file.set(file({ path: 'b.pdf' }));
    fixture.detectChanges();
    reject(new Error('Invalid PDF'));
    await c.rendered;
    await tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="pdf-error"]')).toBeNull();
  });

  it('既定のローダはライブラリを動的に読み込む', async () => {
    TestBed.resetTestingModule();
    const lib = await TestBed.inject(PDF_LOADER)();
    expect(typeof lib.getDocument).toBe('function');
    expect(typeof lib.TextLayer).toBe('function');
  });
});
