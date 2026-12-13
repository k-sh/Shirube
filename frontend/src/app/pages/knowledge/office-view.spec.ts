import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeFile } from '../../core/models';
import { HighlightService } from '../../shared/highlight.service';
import { HTML_URL_PREFIX, HtmlViewComponent, parseHtmlUrl } from './html-view.component';
import { isWebLink, OFFICE_LOADERS, OfficeViewComponent, sanitizeLinks, WORD_OPTIONS, WRAPPER_PADDING } from './office-view.component';

const base = (extra: Partial<KnowledgeFile>): KnowledgeFile => ({
  root: 'knowledge',
  path: 'a/x',
  name: 'x',
  kind: 'html',
  size: 1,
  rawUrl: '/api/knowledge/raw?root=knowledge&path=a%2Fx',
  ...extra,
});

describe('parseHtmlUrl / isWebLink / sanitizeLinks', () => {
  const o = 'http://h';
  it('parseHtmlUrl', () => {
    expect(parseHtmlUrl(new URL(`http://h${HTML_URL_PREFIX}knowledge/a/${encodeURIComponent('手順.html')}`), o)).toEqual({
      root: 'knowledge',
      path: 'a/手順.html',
    });
    expect(parseHtmlUrl(new URL(`http://h${HTML_URL_PREFIX}originals/b.html`), o)).toEqual({ root: 'originals', path: 'b.html' });
    expect(parseHtmlUrl(new URL(`http://x${HTML_URL_PREFIX}knowledge/a.html`), o)).toBeNull();
    expect(parseHtmlUrl(new URL('http://h/api/knowledge/raw'), o)).toBeNull();
    expect(parseHtmlUrl(new URL(`http://h${HTML_URL_PREFIX}etc/passwd`), o)).toBeNull();
    expect(parseHtmlUrl(new URL(`http://h${HTML_URL_PREFIX}knowledge`), o)).toBeNull();
    expect(parseHtmlUrl(new URL(`http://h${HTML_URL_PREFIX}knowledge/%E0%A4%A`), o)).toBeNull();
  });

  it('isWebLink と sanitizeLinks', () => {
    expect(isWebLink('https://example.com')).toBe(true);
    expect(isWebLink('javascript:alert(1)')).toBe(false);
    expect(isWebLink('http://[')).toBe(false);
    const div = document.createElement('div');
    div.innerHTML = '<a href="https://e.com">e</a><a href="javascript:alert(1)">j</a><a href="#fn1">f</a><a href="file:///etc">f</a>';
    sanitizeLinks(div);
    const a = div.querySelectorAll('a');
    expect(a[0].getAttribute('target')).toBe('_blank');
    expect(a[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(a[1].hasAttribute('href')).toBe(false);
    expect(a[2].getAttribute('href')).toBe('#fn1');
    expect(a[3].hasAttribute('href')).toBe(false);
  });
});

@Component({ imports: [HtmlViewComponent], template: `<app-html-view [file]="file()" [line]="line()" [jump]="jump()" />` })
class HtmlHost {
  readonly jump = signal(0);
  readonly file = signal(base({ htmlUrl: `${HTML_URL_PREFIX}knowledge/a/x.html`, content: '<p>x</p>' }));
  readonly line = signal<number | null>(null);
}

describe('HtmlViewComponent', () => {
  let observed: Array<() => void>;
  beforeEach(() => {
    observed = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly cb: () => void) {
          observed.push(cb);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: HighlightService, useValue: { highlight: vi.fn().mockResolvedValue(null) } }] });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function create() {
    const f = TestBed.createComponent(HtmlHost);
    await f.whenStable();
    const c = f.debugElement.children[0].componentInstance as HtmlViewComponent;
    return { f, c, el: f.nativeElement as HTMLElement };
  }

  it('line を指定するとソースに切り替えて該当行を強調し、ソースが無ければ表示のまま(knowledge-view 8.7)', async () => {
    Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView'];
    const { f, c, el } = await create();
    f.componentInstance.file.set(base({ htmlUrl: `${HTML_URL_PREFIX}knowledge/a/big.html` }));
    f.componentInstance.line.set(1);
    await f.whenStable();
    expect(c.mode()).toBe('view');
    f.componentInstance.file.set(base({ htmlUrl: `${HTML_URL_PREFIX}knowledge/a/x.html`, content: '<p>x</p>' }));
    await f.whenStable();
    await f.whenStable();
    expect(c.mode()).toBe('source');
    expect(el.querySelector('[data-testid=line-hit]')?.getAttribute('data-line')).toBe('1');
    // 「表示」に切り替えた後に同じ行を選び直す(jump が変わる)と、ソースに戻す
    c.mode.set('view');
    await f.whenStable();
    f.componentInstance.jump.set(1);
    await f.whenStable();
    expect(c.mode()).toBe('source');
    // 行の指定の無い別のファイルに移ると表示に戻る
    f.componentInstance.line.set(null);
    f.componentInstance.file.set(base({ htmlUrl: `${HTML_URL_PREFIX}knowledge/a/y.html`, content: '<p>y</p>' }));
    await f.whenStable();
    expect(c.mode()).toBe('view');
  });

  it('sandbox の枠に表示し、表示とソースを切り替える。サーバの配信口以外の URL は使わない', async () => {
    const { f, el } = await create();
    const frame = el.querySelector('iframe') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('src')).toBe(`${HTML_URL_PREFIX}knowledge/a/x.html`);
    expect(frame.title).toBe('x');
    (el.querySelector('[data-testid=html-mode-source]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(frame.hidden).toBe(true);
    expect(el.querySelector('[data-testid=text-view]')?.textContent).toBe('<p>x</p>');
    (el.querySelector('[data-testid=html-mode-view]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(frame.hidden).toBe(false);
    // ソース表示のまま別のファイルに切り替えると表示に戻る(内容の無い 2MB 超のファイルも壊れない)
    (el.querySelector('[data-testid=html-mode-source]') as HTMLButtonElement).click();
    await f.whenStable();
    f.componentInstance.file.set(base({ htmlUrl: `${HTML_URL_PREFIX}knowledge/a/big.html` }));
    await f.whenStable();
    expect(frame.hidden).toBe(false);
    expect(el.querySelector('[data-testid=text-view]')).toBeNull();
    f.componentInstance.file.set(base({ htmlUrl: 'https://evil.example/x.html' }));
    await f.whenStable();
    expect(frame.getAttribute('src') ?? '').not.toContain('evil');
    expect((el.querySelector('[data-testid=html-mode-source]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('読み込み後に高さを文書に合わせ、リンクを処理する', async () => {
    const { c, el } = await create();
    const frame = el.querySelector('iframe') as HTMLIFrameElement;
    const doc = document.implementation.createHTMLDocument('x');
    doc.body.innerHTML =
      '<a id="self" href="#%E7%AB%A0">章</a><h2 id="章">章</h2><a id="int" href="b.html#%E5%BE%8C">内部</a><a id="ext" href="https://e.com/">外部</a>' +
      '<a id="js" href="javascript:alert(1)">js</a><a id="bad" href="http://[">bad</a><a name="nm"></a><a id="nmlink" href="#nm">n</a><span id="plain">p</span>';
    Object.defineProperty(doc, 'baseURI', { value: `${location.origin}${HTML_URL_PREFIX}knowledge/a/x.html` });
    Object.defineProperty(doc.documentElement, 'scrollHeight', { value: 1234, configurable: true });
    Object.defineProperty(frame, 'contentDocument', { value: doc, configurable: true });
    c.onLoad();
    expect(frame.style.height).toBe('1234px');
    Object.defineProperty(doc.documentElement, 'scrollHeight', { value: 2000 });
    observed[0]();
    expect(frame.style.height).toBe('2000px');

    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const scroll = vi.fn();
    (doc.getElementById('章') as HTMLElement).scrollIntoView = scroll;
    const nm = doc.getElementsByName('nm')[0] as HTMLElement;
    nm.scrollIntoView = vi.fn();
    const click = (id: string): MouseEvent => {
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      (doc.getElementById(id) as HTMLElement).dispatchEvent(ev);
      return ev;
    };
    expect(click('self').defaultPrevented).toBe(true);
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    click('nmlink');
    expect(nm.scrollIntoView).toHaveBeenCalled();
    click('int');
    expect(nav).toHaveBeenCalledWith(['/knowledge'], { queryParams: { path: 'a/b.html' }, fragment: '後' });
    click('ext');
    expect(open).toHaveBeenCalledWith('https://e.com/', '_blank', 'noopener,noreferrer');
    open.mockClear();
    nav.mockClear();
    expect(click('js').defaultPrevented).toBe(true);
    click('bad');
    expect(open).not.toHaveBeenCalled();
    expect(nav).not.toHaveBeenCalled();
    expect(click('plain').defaultPrevented).toBe(false);
    // 章付きでないナレッジ内リンク
    doc.body.insertAdjacentHTML('beforeend', '<a id="int2" href="../c.html">c</a>');
    click('int2');
    expect(nav).toHaveBeenCalledWith(['/knowledge'], { queryParams: { path: 'c.html' }, fragment: undefined });
    // 不正なパーセントエスケープでも例外にせず、そのままの名前で探す
    doc.body.insertAdjacentHTML('beforeend', '<a id="pct" href="#100%">p</a><h3 id="100%">p</h3><a id="pctint" href="d.html#50%">d</a>');
    const pct = doc.getElementById('100%') as HTMLElement;
    pct.scrollIntoView = vi.fn();
    click('pct');
    expect(pct.scrollIntoView).toHaveBeenCalled();
    click('pctint');
    expect(nav).toHaveBeenLastCalledWith(['/knowledge'], { queryParams: { path: 'a/d.html' }, fragment: '50%' });
    // 文書が無い場合は何もしない
    Object.defineProperty(frame, 'contentDocument', { value: null });
    c.onLoad();
    open.mockRestore();
  });
});

@Component({ imports: [OfficeViewComponent], template: `<app-office-view [file]="file()" />` })
class OfficeHost {
  readonly file = signal(base({ kind: 'word', preview: { ok: true } }));
}

describe('OfficeViewComponent', () => {
  let raw: ReturnType<typeof vi.fn>;
  let word: { renderAsync: ReturnType<typeof vi.fn> };
  let viewer: { destroy: ReturnType<typeof vi.fn> };
  let ppt: { RECOMMENDED_ZIP_LIMITS: object; PptxViewer: { open: ReturnType<typeof vi.fn> } };
  let resize: Array<() => void>;
  beforeEach(() => {
    resize = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize.push(cb);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    raw = vi.fn().mockResolvedValue(new ArrayBuffer(4));
    word = {
      renderAsync: vi.fn(async (_d: ArrayBuffer, box: HTMLElement) => {
        box.innerHTML = '<div class="docx-wrapper"><section class="docx">本文<a href="javascript:x()">j</a><a href="https://e.com">e</a></section></div>';
      }),
    };
    viewer = { destroy: vi.fn() };
    ppt = {
      RECOMMENDED_ZIP_LIMITS: { max: 1 },
      PptxViewer: {
        open: vi.fn(async (_d: ArrayBuffer, box: HTMLElement) => {
          box.innerHTML = '<div data-slide-index="0">a</div><div data-slide-index="1"><span class="slide-number">x</span>b</div>';
          return viewer;
        }),
      },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: KnowledgeService, useValue: { rawBuffer: raw } },
        { provide: OFFICE_LOADERS, useValue: { word: async () => word, powerpoint: async () => ppt } },
      ],
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function create(file?: KnowledgeFile) {
    const f = TestBed.createComponent(OfficeHost);
    if (file) f.componentInstance.file.set(file);
    await f.whenStable();
    const c = f.debugElement.children[0].componentInstance as OfficeViewComponent;
    await c.rendered;
    await f.whenStable();
    return { f, c, el: f.nativeElement as HTMLElement };
  }

  it('Word を描画し、リンクを制限し、表示幅に合わせて縮小する', async () => {
    const { f, c, el } = await create();
    expect(raw).toHaveBeenCalledWith('/api/knowledge/raw?root=knowledge&path=a%2Fx');
    expect(word.renderAsync).toHaveBeenCalledWith(expect.any(ArrayBuffer), expect.any(HTMLElement), undefined, WORD_OPTIONS);
    const box = el.querySelector('[data-testid=office-view]') as HTMLElement;
    expect(box.textContent).toContain('本文');
    expect(box.querySelectorAll('a')[0].hasAttribute('href')).toBe(false);
    expect(box.querySelectorAll('a')[1].getAttribute('target')).toBe('_blank');
    expect(el.querySelector('[data-testid=office-loading]')).toBeNull();
    // 幅合わせ
    const host = el.querySelector('app-office-view') as HTMLElement;
    Object.defineProperty(host, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(box.querySelector('section.docx') as HTMLElement, 'offsetWidth', { value: 768 });
    resize[0]();
    expect(Number(box.style.zoom)).toBeCloseTo(400 / (768 + 2 * WRAPPER_PADDING));
    Object.defineProperty(host, 'clientWidth', { value: 2000 });
    resize[0]();
    expect(box.style.zoom).toBe('');
    // クリックの確認
    const click = (a: Element | null, href?: string): MouseEvent => {
      if (a && href !== undefined) a.setAttribute('href', href);
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      (a ?? box).dispatchEvent(ev);
      return ev;
    };
    const link = box.querySelectorAll('a')[1];
    expect(click(link).defaultPrevented).toBe(false);
    expect(click(link, '#x').defaultPrevented).toBe(false);
    expect(click(link, 'javascript:y()').defaultPrevented).toBe(true);
    expect(click(box.querySelectorAll('a')[0]).defaultPrevented).toBe(true);
    expect(click(null).defaultPrevented).toBe(false);
    void c;
    void f;
  });

  it('PowerPoint を外部メディアを読まない設定で描画し、スライドに番号を付ける。切り替え・破棄で後片付けする', async () => {
    const { f, el } = await create(base({ kind: 'powerpoint', preview: { ok: true } }));
    expect(ppt.PptxViewer.open).toHaveBeenCalledWith(expect.any(ArrayBuffer), expect.any(HTMLElement), { zipLimits: { max: 1 }, externalMedia: 'block' });
    expect(Array.from(el.querySelectorAll('.slide-number')).map((s) => s.textContent)).toEqual(['1', 'x']);
    const box = el.querySelector('[data-testid=office-view]') as HTMLElement;
    resize[0]();
    expect(box.style.zoom).toBe('');
    f.componentInstance.file.set(base({ kind: 'word', preview: { ok: true } }));
    await f.whenStable();
    expect(viewer.destroy).toHaveBeenCalledTimes(1);
    f.destroy();
  });

  it('事前確認の失敗・取得や描画の失敗では案内を出し、描画済みの部分は残す', async () => {
    const pre = await create(base({ kind: 'word', preview: { ok: false, reason: 'ファイルが大きすぎて表示できません' } }));
    expect(pre.el.querySelector('[data-testid=office-error]')?.textContent).toBe('ファイルが大きすぎて表示できません');
    expect(raw).not.toHaveBeenCalled();
    const none = await create(base({ kind: 'word' }));
    expect(none.el.querySelector('[data-testid=office-error]')?.textContent).toContain('表示できませんでした');
    word.renderAsync.mockImplementationOnce(async (_d: ArrayBuffer, box: HTMLElement) => {
      box.innerHTML = '<section class="docx">途中まで<a href="javascript:x()">j</a></section>';
      throw new Error('壊れた表');
    });
    const partial = await create();
    expect(partial.el.querySelector('[data-testid=office-error]')?.textContent).toContain('壊れた表');
    expect(partial.el.querySelector('[data-testid=office-view]')?.textContent).toContain('途中まで');
    expect(partial.el.querySelector('[data-testid=office-view] a')?.hasAttribute('href')).toBe(false);
  });

  it('古い描画の結果は捨てる', async () => {
    let resolveRaw!: (b: ArrayBuffer) => void;
    raw.mockImplementationOnce(() => new Promise((r) => (resolveRaw = r)));
    let resolveOpen!: (v: unknown) => void;
    const f = TestBed.createComponent(OfficeHost);
    await f.whenStable();
    // 1 回目(取得待ち)の途中で PowerPoint に切り替え、その描画も途中で Word に切り替える
    ppt.PptxViewer.open.mockImplementationOnce(() => new Promise((r) => (resolveOpen = r)));
    f.componentInstance.file.set(base({ kind: 'powerpoint', preview: { ok: true }, path: 'p' }));
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    f.componentInstance.file.set(base({ kind: 'word', preview: { ok: true }, path: 'w' }));
    await f.whenStable();
    const c = f.debugElement.children[0].componentInstance as OfficeViewComponent;
    await c.rendered;
    resolveRaw(new ArrayBuffer(1));
    resolveOpen(viewer);
    await new Promise((r) => setTimeout(r, 0));
    expect(viewer.destroy).toHaveBeenCalled();
    expect(word.renderAsync).toHaveBeenCalledTimes(1);
    // Word の描画中に切り替えた場合も、古い結果の後処理をしない
    let resolveRender!: () => void;
    word.renderAsync.mockImplementationOnce(() => new Promise<void>((r) => (resolveRender = r)));
    f.componentInstance.file.set(base({ kind: 'word', preview: { ok: true }, path: 'w1' }));
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    f.componentInstance.file.set(base({ kind: 'word', preview: { ok: false, reason: '後' }, path: 'w1b' }));
    await f.whenStable();
    resolveRender();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(f.nativeElement.querySelector('[data-testid=office-error]')?.textContent).toBe('後');
    // 古い描画の失敗は表示しない
    let rejectRaw!: (e: Error) => void;
    raw.mockImplementationOnce(() => new Promise((_r, j) => (rejectRaw = j)));
    f.componentInstance.file.set(base({ kind: 'word', preview: { ok: true }, path: 'w2' }));
    await f.whenStable();
    f.componentInstance.file.set(base({ kind: 'word', preview: { ok: true }, path: 'w3' }));
    await f.whenStable();
    rejectRaw(new Error('old'));
    await c.rendered;
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(f.nativeElement.querySelector('[data-testid=office-error]')).toBeNull();
  });

  it('既定のローダはライブラリを動的に読み込む', async () => {
    TestBed.resetTestingModule();
    const loaders = TestBed.inject(OFFICE_LOADERS);
    expect(typeof (await loaders.word()).renderAsync).toBe('function');
    expect(typeof (await loaders.powerpoint()).PptxViewer.open).toBe('function');
  });
});
