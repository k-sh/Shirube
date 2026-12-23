import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter, Router, type ParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { KnowledgeService } from '../../core/knowledge.service';
import type { AppConfig, KnowledgeConfig, KnowledgeFile, TreeEntry } from '../../core/models';
import { createIconSvg, ICONS, type IconName } from '../../shared/icon.component';
import { MermaidService } from '../../shared/mermaid.service';
import { KnowledgeSearchComponent } from './knowledge-search.component';
import { KnowledgePage } from './knowledge.page';
import { makeSheet } from '../../testing-sheet';

const dir = (path: string): TreeEntry => ({ name: path.split('/').pop() as string, path, type: 'dir' });
const fileE = (path: string, kind: TreeEntry['kind'] = 'markdown'): TreeEntry => ({ name: path.split('/').pop() as string, path, type: 'file', kind, size: 1 });
const view = (extra: Partial<KnowledgeFile>): KnowledgeFile => ({
  root: 'knowledge',
  path: 'a/b.md',
  name: 'b.md',
  kind: 'markdown',
  size: 10,
  rawUrl: '/raw',
  ...extra,
});

describe('KnowledgePage', () => {
  let svc: Record<string, ReturnType<typeof vi.fn>>;
  let query: BehaviorSubject<ParamMap>;
  let fragment: BehaviorSubject<string | null>;
  let config: ReturnType<typeof signal<AppConfig>>;
  const tree: Record<string, TreeEntry[]> = {
    a: [dir('a/sub'), dir('a/z'), fileE('a/b.md'), fileE('a/top.txt', 'text')],
    'a/sub': [fileE('a/sub/c.png', 'image')],
    'a/z': [],
    k2: [dir('k2/d'), fileE('k2/b.md')],
    'k2/d': [fileE('k2/d/x.md')],
  };

  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    // jsdom には ResizeObserver が無い(HTML・Office の表示部品が使う)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    query = new BehaviorSubject(convertToParamMap({}));
    fragment = new BehaviorSubject<string | null>(null);
    config = signal<AppConfig>({ title: 'T', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [], knowledge: { names: ['a'] } });
    svc = {
      tree: vi.fn(async (p: string) => tree[p]),
      file: vi.fn(async (root: string, path: string) => view({ root: root as 'knowledge', path })),
      rawUrl: vi.fn((root: string, path: string, dl: boolean) => `/raw?${root}&${path}&${dl}`),
      search: vi.fn(async () => ({ mode: 'content', files: [], totalMatches: 0, skippedLarge: 0, scanned: 0, elapsedMs: 0 })),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: KnowledgeService, useValue: svc },
        { provide: ActivatedRoute, useValue: { queryParamMap: query, fragment } },
        { provide: MermaidService, useValue: { render: vi.fn() } },
        { provide: AuthService, useValue: { config } },
      ],
    });
  });

  async function create() {
    const f = TestBed.createComponent(KnowledgePage);
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  it('ルート一覧を表示し、ディレクトリを展開・折りたたみ', async () => {
    const { c, f, el } = await create();
    expect(el.textContent).toContain('左の一覧からファイルを選んでください。');
    expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/z', 'a/b.md', 'a/top.txt']);
    expect(c.icon(c.nodes()[0])).toBe('folder');
    expect(c.icon({ ...c.nodes()[0], expanded: true })).toBe('folder-open');
    expect(c.icon(c.nodes()[3])).toBe('file');
    expect(c.icon({ name: 'x', path: 'x', type: 'file' })).toBe('file');
    expect(c.icon({ name: 'x.xlsx', path: 'x.xlsx', type: 'file', kind: 'excel' })).toBe('file-spreadsheet');
    await c.toggle(c.nodes()[0]);
    await c.toggle(c.nodes()[1]);
    expect(c.nodes().map((n) => [n.path, n.depth])).toEqual([
      ['a/sub', 0],
      ['a/sub/c.png', 1],
      ['a/z', 0],
      ['a/b.md', 0],
      ['a/top.txt', 0],
    ]);
    await f.whenStable();
    expect(el.querySelectorAll('[data-testid=tree-file]').length).toBe(3);
    await c.toggle(c.nodes()[0]);
    expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/z', 'a/b.md', 'a/top.txt']);
    await c.toggle(c.nodes()[2]); // ファイルは何もしない
    expect(svc['tree']).toHaveBeenCalledTimes(2);
    // 末尾のディレクトリを折りたたむ
    await c.toggle(c.nodes()[1]);
    await c.toggle(c.nodes()[1]);
    expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/z', 'a/b.md', 'a/top.txt']);
  });

  it('展開の読み込み中に続けて押す・自動展開と重なっても、子を二重に入れない', async () => {
    const { c } = await create();
    let release!: () => void;
    svc['tree'].mockImplementationOnce(async (p: string) => {
      await new Promise<void>((r) => (release = r));
      return tree[p];
    });
    const a = c.nodes()[0];
    const first = c.toggle(a);
    const second = c.toggle(a);
    // 検索結果などから a/sub の下のファイルを開いたときの自動展開
    query.next(convertToParamMap({ path: 'a/sub/c.png' }));
    release();
    await Promise.all([first, second]);
    await vi.waitFor(() => expect(c.file()?.path).toBe('a/sub/c.png'));
    expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/sub/c.png', 'a/z', 'a/b.md', 'a/top.txt']);
    expect(svc['tree']).toHaveBeenCalledTimes(2);
  });

  it('子の読み込み中に親が畳まれたら、子は入れない', async () => {
    const { c } = await create();
    svc['tree'].mockImplementation(async (p: string) => (p === 'a/sub' ? [dir('a/sub/d'), fileE('a/sub/c.png', 'image')] : (tree[p] ?? [])));
    await c.toggle(c.nodes()[0]);
    let release!: () => void;
    svc['tree'].mockImplementationOnce(async () => {
      await new Promise<void>((r) => (release = r));
      return [fileE('a/sub/d/e.md')];
    });
    const sub = c.toggle(c.nodes()[1]);
    await c.toggle(c.nodes()[0]); // a/sub を畳む
    release();
    await sub;
    expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/z', 'a/b.md', 'a/top.txt']);
  });

  describe('サイドバーの開閉(knowledge-view 12)', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => localStorage.clear());
    const btn = (el: HTMLElement, id: 'sidebar-open' | 'sidebar-close'): HTMLButtonElement => el.querySelector(`[data-testid=${id}]`) as HTMLButtonElement;

    it('検索のタブの行に閉じるボタンを出し、押すと帯に畳んで開くボタンだけを出す。ツリーの展開・検索の入力・ファイルの表示は残り、フォーカスが移る', async () => {
      const { f, c, el } = await create();
      await c.toggle(c.nodes()[0]);
      const q = el.querySelector('[data-testid=search-q]') as HTMLInputElement;
      q.value = '残る語';
      q.dispatchEvent(new Event('input'));
      expect(btn(el, 'sidebar-close').closest('.search-head')?.querySelector('[data-testid=search-mode-content]')).not.toBeNull();
      expect(btn(el, 'sidebar-close').getAttribute('aria-expanded')).toBe('true');
      const fileCalls = svc['file'].mock.calls.length;
      btn(el, 'sidebar-close').click();
      await f.whenStable();
      expect(c.sidebarOpen()).toBe(false);
      expect(el.querySelector('aside')?.classList).toContain('collapsed');
      expect((el.querySelector('.sidebar-body') as HTMLElement).hidden).toBe(true);
      expect((el.querySelector('.sidebar-rail') as HTMLElement).hidden).toBe(false);
      expect(btn(el, 'sidebar-open').getAttribute('aria-expanded')).toBe('false');
      await vi.waitFor(() => expect(document.activeElement).toBe(btn(el, 'sidebar-open')));
      expect(localStorage.getItem('knowledge-compass.sidebar.knowledge')).toBe('closed');
      btn(el, 'sidebar-open').click();
      await f.whenStable();
      expect(c.sidebarOpen()).toBe(true);
      await vi.waitFor(() => expect(document.activeElement).toBe(btn(el, 'sidebar-close')));
      expect((el.querySelector('[data-testid=search-q]') as HTMLInputElement).value).toBe('残る語');
      expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/sub/c.png', 'a/z', 'a/b.md', 'a/top.txt']);
      expect(svc['file'].mock.calls.length).toBe(fileCalls);
    });

    it('未登録のナレッジ(検索欄なし)でも、先頭の右端に閉じるボタンを出す。チャット画面とは別のキーに保存する', async () => {
      config.update((cfg) => ({ ...cfg, knowledge: { names: ['a', 'k2'] } }));
      query.next(convertToParamMap({ kb: 'zzz' }));
      const { f, c, el } = await create();
      expect(c.kbMissing()).toBe(true);
      expect(el.querySelector('app-knowledge-search')).toBeNull();
      expect(btn(el, 'sidebar-close').closest('.sidebar-head')).not.toBeNull();
      btn(el, 'sidebar-close').click();
      await f.whenStable();
      expect(localStorage.getItem('knowledge-compass.sidebar.knowledge')).toBe('closed');
      expect(localStorage.getItem('knowledge-compass.sidebar.chat')).toBeNull();
    });

    it('保存した閉じた状態で始まる', async () => {
      localStorage.setItem('knowledge-compass.sidebar.knowledge', 'closed');
      const { c, el } = await create();
      expect(c.sidebarOpen()).toBe(false);
      expect((el.querySelector('.sidebar-rail') as HTMLElement).hidden).toBe(false);
    });
  });

  describe('ツリーの読み直し(knowledge-view 11)', () => {
    const paths = (c: KnowledgePage): string[] => c.nodes().map((n) => n.path);
    const button = (el: HTMLElement): HTMLButtonElement => el.querySelector('[data-testid=tree-reload]') as HTMLButtonElement;

    it('開いていたディレクトリを開いたまま読み直し、増えた項目を入れて消えた項目を外す。ファイルの表示と URL は変えない', async () => {
      query.next(convertToParamMap({ path: 'a/sub/c.png' }));
      const { c, f, el } = await create();
      await vi.waitFor(() => expect(c.file()?.path).toBe('a/sub/c.png'));
      await f.whenStable();
      expect(paths(c)).toEqual(['a/sub', 'a/sub/c.png', 'a/z', 'a/b.md', 'a/top.txt']);
      expect(button(el).title).toBe('一覧を読み直す');
      expect(button(el).getAttribute('aria-label')).toBe('一覧を読み直す');
      // 裏で a/sub にファイルが増え、a/z と a/top.txt が消え、a/new ができた
      const latest: Record<string, TreeEntry[]> = {
        a: [dir('a/new'), dir('a/sub'), fileE('a/b.md')],
        'a/sub': [fileE('a/sub/added.md'), fileE('a/sub/c.png', 'image')],
      };
      let release!: () => void;
      svc['tree'].mockImplementationOnce(async (p: string) => {
        await new Promise<void>((r) => (release = r));
        return latest[p];
      });
      svc['tree'].mockImplementation(async (p: string) => latest[p]);
      const fileCalls = svc['file'].mock.calls.length;
      const nav = vi.spyOn(TestBed.inject(Router), 'navigate');
      button(el).click();
      await f.whenStable();
      // 読み直し中は押せず、アイコンを回す
      expect(c.reloading()).toBe(true);
      expect(button(el).disabled).toBe(true);
      expect(button(el).classList).toContain('busy');
      expect(button(el).getAttribute('aria-busy')).toBe('true');
      // 読み直し中にもう一度呼んでも読まない
      await c.reloadTree();
      expect(svc['tree']).toHaveBeenCalledTimes(3);
      release();
      await vi.waitFor(() => expect(c.reloading()).toBe(false));
      await f.whenStable();
      expect(c.nodes().map((n) => [n.path, n.depth, n.expanded])).toEqual([
        ['a/new', 0, false],
        ['a/sub', 0, true],
        ['a/sub/added.md', 1, false],
        ['a/sub/c.png', 1, false],
        ['a/b.md', 0, false],
      ]);
      expect(svc['tree']).not.toHaveBeenCalledWith('a/new');
      expect(button(el).disabled).toBe(false);
      expect(button(el).classList).not.toContain('busy');
      // 選択中のファイルの強調を保ち、ファイルは読み直さず、URL も変えない
      expect(el.querySelector('[data-testid=tree-file].active')?.textContent).toContain('c.png');
      expect(svc['file'].mock.calls.length).toBe(fileCalls);
      expect(c.file()?.path).toBe('a/sub/c.png');
      expect(nav).not.toHaveBeenCalled();
      expect(el.querySelector('[data-testid=tree-announce]')?.textContent?.trim()).toBe('一覧を読み直しました');
    });

    it('失敗したらそれまでのツリーを残してエラーを出し、次に読み直せたらエラーを消す', async () => {
      const { c, f, el } = await create();
      await c.toggle(c.nodes()[0]);
      const before = c.nodes();
      svc['tree'].mockRejectedValueOnce(new Error('読み直し失敗'));
      await c.reloadTree();
      await f.whenStable();
      expect(c.nodes()).toBe(before);
      expect(c.treeError()).toBe('読み直し失敗');
      expect(c.treeAnnounce()).toBe('');
      expect(el.querySelector('.tree-body [role=alert]')?.textContent).toContain('読み直し失敗');
      expect(button(el).disabled).toBe(false);
      await c.reloadTree();
      expect(c.treeError()).toBe('');
      expect(paths(c)).toEqual(['a/sub', 'a/sub/c.png', 'a/z', 'a/b.md', 'a/top.txt']);
      expect(c.treeAnnounce()).toBe('一覧を読み直しました');
    });

    it('読み直しの間に開き直したディレクトリの子を二重に入れない', async () => {
      const { c } = await create();
      await c.toggle(c.nodes()[0]);
      const pending: Array<() => void> = [];
      svc['tree'].mockImplementation(async (p: string) => {
        await new Promise<void>((r) => pending.push(r));
        return tree[p];
      });
      const reload = c.reloadTree();
      await c.toggle(c.nodes()[0]); // a/sub を畳む
      const expand = c.toggle(c.nodes()[0]); // もう一度開く(子の読み込み中)
      // 読み直し(ルート → a/sub)を先に終える
      pending.shift()!();
      await vi.waitFor(() => expect(pending).toHaveLength(2));
      pending.pop()!();
      await reload;
      pending.shift()!();
      await expand;
      expect(paths(c)).toEqual(['a/sub', 'a/sub/c.png', 'a/z', 'a/b.md', 'a/top.txt']);
    });
  });

  it('一覧取得の失敗を表示', async () => {
    svc['tree'].mockRejectedValueOnce(new Error('一覧失敗'));
    const { c, f, el } = await create();
    expect(c.treeError()).toBe('一覧失敗');
    await f.whenStable();
    expect(el.textContent).toContain('一覧失敗');
    expect(el.textContent).not.toContain('ファイルがありません');
    svc['tree'].mockRejectedValueOnce(new Error('展開失敗'));
    await c.toggle({ ...dir('a'), depth: 0, expanded: false, loaded: false });
    expect(c.treeError()).toBe('展開失敗');
    // 次に展開できたらエラーは消える
    svc['tree'].mockResolvedValueOnce([]);
    await c.toggle({ ...dir('a'), depth: 0, expanded: false, loaded: false });
    expect(c.treeError()).toBe('');
  });

  it('空のナレッジ', async () => {
    svc['tree'].mockResolvedValueOnce([]);
    const { el } = await create();
    expect(el.textContent).toContain('ファイルがありません');
  });

  it('クエリでファイルを開き、祖先ディレクトリを展開・選択表示', async () => {
    const { c, f, el } = await create();
    query.next(convertToParamMap({ path: 'a/sub/c.png' }));
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(svc['file']).toHaveBeenCalledWith('knowledge', 'a/sub/c.png');
    expect(c.nodes().map((n) => n.path)).toContain('a/sub/c.png');
    expect(c.isSelected(c.nodes().find((n) => n.path === 'a/sub/c.png')!)).toBe(true);
    expect(c.isSelected(c.nodes()[0])).toBe(false);
    expect(el.querySelector('[data-testid=viewer-title]')?.textContent).toBe('b.md');
    expect(c.baseDir()).toBe('a/sub');
    // 展開済みの祖先はそのまま
    const calls = svc['tree'].mock.calls.length;
    await c.open('knowledge', 'a/b.md');
    await new Promise((r) => setTimeout(r, 0));
    expect(svc['tree'].mock.calls.length).toBe(calls);
    // 存在しないディレクトリは展開を中断
    await c.open('knowledge', 'nope/x.md');
    // クエリ無しでリセット
    query.next(convertToParamMap({}));
    expect(c.file()).toBeNull();
    expect(c.selected()).toBeNull();
    expect(c.isSelected(c.nodes()[0])).toBe(false);
  });

  it('原本 Excel を root=originals で開く(ツリーは展開しない)', async () => {
    svc['file'].mockResolvedValue(view({ root: 'originals', path: 'a/o.xlsx', name: 'o.xlsx', kind: 'excel', sheets: [makeSheet('S', [['v']])] }));
    const { c, f, el } = await create();
    query.next(convertToParamMap({ root: 'originals', path: 'a/o.xlsx', sheet: '1' }));
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(svc['file']).toHaveBeenCalledWith('originals', 'a/o.xlsx');
    expect(el.textContent).toContain('原本: a ・ o.xlsx');
    expect(el.querySelector('app-excel-view td')?.textContent).toBe('v');
    expect(c.baseDir()).toBeNull();
    expect(c.sheet()).toBe('1');
    expect(c.download(c.file()!)).toBe('/raw?originals&a/o.xlsx&true');
  });

  it.each([
    [{ kind: 'markdown', content: '# 見出し', original: 'o/b.xlsx', originalSheet: '集計' }, 'app-markdown h1'],
    [{ kind: 'markdown', content: undefined }, 'app-markdown'],
    [{ kind: 'text', content: 'TEXT' }, '[data-testid=text-view]'],
    [{ kind: 'text', format: 'c', content: 'int x;' }, 'app-text-view .text-view[data-format=c]'],
    [{ kind: 'text', format: 'csv', content: 'a,b\n1,2\n' }, 'app-csv-view [data-testid=csv-table]'],
    [{ kind: 'text', format: 'tsv', content: 'a\tb\n1\t2\n' }, 'app-csv-view [data-testid=csv-table]'],
    [{ kind: 'image' }, '[data-testid=image-view]'],
    [{ kind: 'html', htmlUrl: '/api/knowledge/html/knowledge/a/b.html', content: '<p>x</p>' }, 'app-html-view iframe'],
    [{ kind: 'word', preview: { ok: false, reason: '旧形式' } }, 'app-office-view [data-testid=office-error]'],
    [{ kind: 'powerpoint', preview: { ok: false, reason: '旧形式' } }, 'app-office-view [data-testid=office-error]'],
    [{ kind: 'pdf', preview: { ok: false, reason: '大きすぎます' } }, 'app-pdf-view [data-testid=pdf-error]'],
    [{ kind: 'excel', sheets: undefined }, '.viewer-body p.muted'],
    [{ kind: 'excel', sheets: undefined, preview: { ok: false, reason: '壊れています' } }, '[data-testid=excel-unavailable]'],
    [{ kind: 'other' }, '[data-testid=unsupported]'],
  ] as Array<[Partial<KnowledgeFile>, string]>)('種別ごとの表示 %o', async (extra, selector) => {
    svc['file'].mockResolvedValue(view(extra));
    const { c, f, el } = await create();
    await c.open('knowledge', 'a/b.md');
    await f.whenStable();
    expect(el.querySelector(selector)).not.toBeNull();
    expect(!!el.querySelector('[data-testid=viewer-original]')).toBe(!!extra.original);
    if (extra.originalSheet)
      expect(el.querySelector('[data-testid=viewer-original]')?.getAttribute('href')).toContain(`sheet=${encodeURIComponent(extra.originalSheet)}`);
  });

  it.each([
    ['o/b.xlsx', '集計', '原本 Excel を表示', 'file-spreadsheet'],
    ['o/手順.pdf', undefined, '原本 PDF を表示', 'book-open-text'],
    ['o/図.png', undefined, '原本を表示', 'file'],
  ] as Array<[string, string | undefined, string, IconName]>)('原本の種類をボタンに出す %s', async (original, originalSheet, text, icon) => {
    svc['file'].mockResolvedValue(view({ kind: 'markdown', content: '# x', original, ...(originalSheet ? { originalSheet } : {}) }));
    const { c, f, el } = await create();
    await c.open('knowledge', 'a/b.md');
    await f.whenStable();
    const a = el.querySelector('[data-testid=viewer-original]');
    expect(a?.textContent?.trim()).toBe(text);
    expect(a?.querySelector('app-icon')?.innerHTML).toBe(createIconSvg(document, ICONS[icon], 16).outerHTML);
    expect(a?.getAttribute('href')).toContain(`path=${encodeURIComponent(original)}`);
  });

  it('表示形式名を見出し情報に出し、TSV はタブで区切る', async () => {
    svc['file'].mockResolvedValue(view({ kind: 'text', format: 'tsv', content: 'a\tb\n1\t2\n' }));
    const { c, f, el } = await create();
    await c.open('knowledge', 'a/b.tsv');
    await f.whenStable();
    expect(el.querySelector('[data-testid=viewer-format]')?.textContent).toBe('TSV');
    expect(Array.from(el.querySelectorAll('[data-testid=csv-table] th')).map((t) => t.textContent)).toEqual(['a', 'b']);
    svc['file'].mockResolvedValue(view({ kind: 'text', content: 'x' }));
    await c.open('knowledge', 'a/c.txt');
    await f.whenStable();
    expect(el.querySelector('[data-testid=viewer-format]')).toBeNull();
    expect(el.querySelector('app-text-view .text-view')?.getAttribute('data-format')).toBe('plain');
  });

  it.each([
    [{ kind: 'html', htmlUrl: '/api/knowledge/html/knowledge/a/b.html' }, 'HTML'],
    [{ kind: 'word', preview: { ok: false } }, 'Word'],
    [{ kind: 'powerpoint', preview: { ok: false } }, 'PowerPoint'],
    [{ kind: 'pdf', preview: { ok: false } }, 'PDF'],
    [{ kind: 'text', format: 'xml', content: '<a/>' }, 'XML'],
  ] as Array<[Partial<KnowledgeFile>, string]>)('種類名・表示形式名 %o', async (extra, label) => {
    svc['file'].mockResolvedValue(view(extra));
    const { c, f, el } = await create();
    await c.open('knowledge', 'a/b');
    await f.whenStable();
    expect(el.querySelector('[data-testid=viewer-format]')?.textContent).toBe(label);
  });

  it('読み込み失敗・古い応答は無視', async () => {
    const { c } = await create();
    svc['file'].mockRejectedValueOnce(new Error('見つかりません'));
    await c.open('knowledge', 'x.md');
    expect(c.error()).toBe('見つかりません');
    expect(c.loading()).toBe(false);
    // 続けて開いたとき、先に終わった古い読み込みは内容・エラー・読み込み中の解除のどれにも使わない
    let resolve!: (v: KnowledgeFile) => void;
    let reject!: (e: unknown) => void;
    let resolveSecond!: (v: KnowledgeFile) => void;
    svc['file'].mockReturnValueOnce(new Promise((r) => (resolve = r)));
    svc['file'].mockReturnValueOnce(new Promise((r) => (resolveSecond = r)));
    const p = c.open('knowledge', 'first.md');
    const second = c.open('knowledge', 'second.md');
    resolve(view({ path: 'first.md' }));
    await p;
    expect(c.file()).toBeNull();
    expect(c.loading()).toBe(true);
    resolveSecond(view({ path: 'second.md' }));
    await second;
    expect(c.file()?.path).toBe('second.md');
    expect(c.loading()).toBe(false);
    svc['file'].mockReturnValueOnce(new Promise((_r, j) => (reject = j)));
    svc['file'].mockReturnValueOnce(new Promise((r) => (resolveSecond = r)));
    const failing = c.open('knowledge', 'a.md');
    const next = c.open('knowledge', 'b.log');
    reject(new Error('見つかりません'));
    await failing;
    expect(c.error()).toBe('');
    expect(c.loading()).toBe(true);
    resolveSecond(view({ path: 'b.log' }));
    await next;
    expect(c.file()?.path).toBe('b.log');
  });

  it('URL からファイルの指定が無くなったら、読み込み中のファイルの結果は使わない', async () => {
    const { c } = await create();
    let resolve!: (v: KnowledgeFile) => void;
    svc['file'].mockReturnValueOnce(new Promise((r) => (resolve = r)));
    query.next(convertToParamMap({ path: 'slow.md' }));
    query.next(convertToParamMap({}));
    expect(c.loading()).toBe(false);
    resolve(view({ path: 'slow.md' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(c.file()).toBeNull();
    expect(c.selected()).toBeNull();
  });

  it('404 / 400 は「ファイルが見つかりません」、その他の HTTP エラーは API のメッセージを表示する', async () => {
    const { c, f, el } = await create();
    for (const status of [404, 400]) {
      svc['file'].mockRejectedValueOnce(new HttpErrorResponse({ status, error: { error: { message: 'パスが不正です' } } }));
      await c.open('knowledge', 'none.md');
      expect(c.error()).toBe('ファイルが見つかりません');
    }
    await f.whenStable();
    expect(el.querySelector('[data-testid=viewer-error]')?.textContent).toContain('ファイルが見つかりません');
    expect(el.querySelector('[data-testid=viewer-title]')).toBeNull();
    svc['file'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: '内部エラー' } } }));
    await c.open('knowledge', 'x.md');
    expect(c.error()).toBe('内部エラー');
  });

  it('検索結果の表示中はツリーを隠し(展開状態は保つ)、クリアで戻す(knowledge-view 8.2、8.3)', async () => {
    const { c, f, el } = await create();
    await c.toggle(c.nodes()[0]);
    await f.whenStable();
    const body = el.querySelector('.tree-body') as HTMLElement;
    expect(body.hidden).toBe(false);
    const input = el.querySelector('[data-testid=search-q]') as HTMLInputElement;
    input.value = 'x';
    input.dispatchEvent(new Event('input'));
    (el.querySelector('[data-testid=search-form]') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(svc['search']).toHaveBeenCalled();
    expect(body.hidden).toBe(true);
    expect(el.querySelector('[data-testid=search-empty]')).not.toBeNull();
    (el.querySelector('[data-testid=search-clear]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(body.hidden).toBe(false);
    expect(c.nodes().find((n) => n.path === 'a/sub')?.expanded).toBe(true);
  });

  it('URL の line をテキストの表示に渡し、不正な値は無視する(knowledge-view 8.7)', async () => {
    Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView'];
    svc['file'].mockImplementation(async (root: string, path: string) =>
      view({ root: root as 'knowledge', path, name: 't.txt', kind: 'text', format: 'plain', content: 'a\nb\nc' }),
    );
    const { c, f, el } = await create();
    query.next(convertToParamMap({ path: 'a/t.txt', line: '2' }));
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(c.line()).toBe(2);
    expect(el.querySelector('[data-testid=line-hit]')?.getAttribute('data-line')).toBe('2');
    // 行だけが変わったときは開き直さない
    query.next(convertToParamMap({ path: 'a/t.txt', line: '3' }));
    await f.whenStable();
    expect(svc['file']).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[data-testid=line-hit]')?.getAttribute('data-line')).toBe('3');
    // 表示中の行をもう一度選ぶと(URL は変わらない)もう一度その行へ移動し、別の行・ファイル・読み込み中は何もしない
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    c.rejump({ path: 'a/t.txt', line: 3 });
    expect(c.jumpSeq()).toBe(1);
    await f.whenStable();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect((scroll.mock.contexts[0] as HTMLElement).dataset['line']).toBe('3');
    c.rejump({ path: 'a/t.txt', line: 2 });
    c.rejump({ path: 'u.txt', line: 3 });
    c.loading.set(true);
    c.rejump({ path: 'a/t.txt', line: 3 });
    c.loading.set(false);
    c.file.set(view({ root: 'originals', path: 'a/t.txt', kind: 'text', content: 'a\nb\nc' }));
    c.rejump({ path: 'a/t.txt', line: 3 });
    expect(c.jumpSeq()).toBe(1);
    for (const bad of ['abc', '0', '-1', '1.5']) {
      query.next(convertToParamMap({ path: 'a/t.txt', line: bad }));
      expect(c.line()).toBeNull();
    }
    c.file.set(null);
    c.rejump({ path: 'a/t.txt', line: 3 });
    expect(c.jumpSeq()).toBe(1);
  });

  describe('章へのスクロール', () => {
    let scroll: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll as unknown as Element['scrollIntoView'];
      svc['file'].mockImplementation(async (root: string, path: string) =>
        view({ root: root as 'knowledge', path, content: '# 概要\n\n本文\n\n## 手順\n\n[同じ](#手順)' }),
      );
    });

    async function openWith(f: { whenStable(): Promise<unknown> }, params: Record<string, string>, frag: string | null) {
      fragment.next(frag);
      query.next(convertToParamMap(params));
      await new Promise((r) => setTimeout(r, 0));
      await f.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }

    it('章付き URL で開くと描画完了後にその章へ、章が無い・見つからないときは先頭を表示する', async () => {
      const { c, f } = await create();
      await openWith(f, { path: 'a/b.md' }, '手順');
      expect(scroll).toHaveBeenCalledTimes(1);
      expect((scroll.mock.contexts[0] as HTMLElement).textContent).toBe('手順');
      expect(c.fragment()).toBe('手順');

      const viewer = f.nativeElement.querySelector('[data-testid=knowledge-viewer]') as HTMLElement;
      viewer.scrollTop = 50;
      fragment.next('無い章');
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(viewer.scrollTop).toBe(0);
    });

    it('章の指定だけが変わったときは開き直さずにスクロールし、ファイルが変わったときだけ開き直す', async () => {
      const { f } = await create();
      await openWith(f, { path: 'a/b.md' }, null);
      expect(svc['file']).toHaveBeenCalledTimes(1);
      expect(scroll).not.toHaveBeenCalled();
      await openWith(f, { path: 'a/b.md' }, '概要');
      expect(svc['file']).toHaveBeenCalledTimes(1);
      expect((scroll.mock.contexts[0] as HTMLElement).tagName).toBe('H1');
      await openWith(f, { path: 'a/other.md' }, '概要');
      expect(svc['file']).toHaveBeenCalledTimes(2);
      expect(scroll).toHaveBeenCalledTimes(2);
    });

    it('line を指定すると直前の見出しへ、行だけの変化でも開き直さずに移動し、章の指定を優先する(knowledge-view 8.7)', async () => {
      const { f } = await create();
      await openWith(f, { path: 'a/b.md', line: '7' }, null);
      expect((scroll.mock.contexts.at(-1) as HTMLElement).textContent).toBe('手順');
      await openWith(f, { path: 'a/b.md', line: '2' }, null);
      expect(svc['file']).toHaveBeenCalledTimes(1);
      expect((scroll.mock.contexts.at(-1) as HTMLElement).textContent).toBe('概要');
      const viewer = f.nativeElement.querySelector('[data-testid=knowledge-viewer]') as HTMLElement;
      // 見出しより前の行は先頭を表示する
      svc['file'].mockImplementation(async (root: string, path: string) => view({ root: root as 'knowledge', path, content: '本文\n\n# 後' }));
      await openWith(f, { path: 'a/c.md', line: '1' }, null);
      viewer.scrollTop = 40;
      await openWith(f, { path: 'a/c.md', line: '2' }, null);
      expect(viewer.scrollTop).toBe(0);
      // 章の指定があれば章を優先する
      await openWith(f, { path: 'a/c.md', line: '1' }, '後');
      expect((scroll.mock.contexts.at(-1) as HTMLElement).textContent).toBe('後');
    });

    it('検索結果で表示中の行を選び直すと、Markdown はもう一度直前の見出しへ移動する', async () => {
      const { f } = await create();
      await openWith(f, { path: 'a/b.md', line: '7' }, null);
      scroll.mockClear();
      // 検索欄の jump から呼ばれる
      const search = f.debugElement.query(By.directive(KnowledgeSearchComponent)).componentInstance as KnowledgeSearchComponent;
      search.jump.emit({ path: 'a/b.md', line: 7 });
      expect((scroll.mock.contexts.at(-1) as HTMLElement).textContent).toBe('手順');
      // 章リンクで URL に章が付いた後でも、選び直した行の見出しへ移動する
      fragment.next('概要');
      scroll.mockClear();
      search.jump.emit({ path: 'a/b.md', line: 7 });
      expect((scroll.mock.contexts.at(-1) as HTMLElement).textContent).toBe('手順');
    });

    it('Markdown 以外・読み込み中・行が変わらないときはスクロールしない', async () => {
      svc['file'].mockImplementation(async (root: string, path: string) => view({ root: root as 'knowledge', path, kind: 'image' }));
      const { c, f } = await create();
      await openWith(f, { path: 'a/x.png' }, null);
      await openWith(f, { path: 'a/x.png', line: '2' }, null);
      expect(scroll).not.toHaveBeenCalled();
      // Markdown の描画前は先頭を表示する
      c.file.set(view({ content: '# a' }));
      query.next(convertToParamMap({ path: 'a/x.png', line: '5' }));
      expect(scroll).not.toHaveBeenCalled();
      // 描画済みの Markdown でも、読み込み中や行が同じなら移動しない
      await f.whenStable();
      scroll.mockClear();
      query.next(convertToParamMap({ path: 'a/x.png', line: '5' }));
      c.loading.set(true);
      query.next(convertToParamMap({ path: 'a/x.png', line: '3' }));
      expect(scroll).not.toHaveBeenCalled();
    });

    it('同じファイル内の章リンクは URL に章を残してスクロールする', async () => {
      const { c, f } = await create();
      await openWith(f, { path: 'a/b.md' }, null);
      const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const link = f.nativeElement.querySelector('a[data-anchor-link]') as HTMLAnchorElement;
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 0));
      expect(nav).toHaveBeenCalledWith([], expect.objectContaining({ queryParamsHandling: 'preserve', fragment: '手順' }));
      expect((scroll.mock.contexts[0] as HTMLElement).textContent).toBe('手順');
      expect(svc['file']).toHaveBeenCalledTimes(1);
      void c;
    });
  });

  describe('ナレッジの切替', () => {
    const nested: KnowledgeConfig = { names: ['a', 'k2'] };
    const setNested = (): void => config.update((c) => ({ ...c, knowledge: nested }));
    const select = (el: HTMLElement): HTMLSelectElement | null => el.querySelector('[data-testid="kb-select"]');
    const settle = async (f: { whenStable(): Promise<unknown> }): Promise<void> => {
      await f.whenStable();
      await new Promise((r) => setTimeout(r, 0));
      await f.whenStable();
    };

    it('ナレッジが 1 つなら選択欄を出さず、そのナレッジのツリーを読む', async () => {
      const { c, el } = await create();
      expect(select(el)).toBeNull();
      expect(svc['tree']).toHaveBeenCalledWith('a');
      expect(c.kb()).toBe('a');
      expect(c.rootDir()).toBe('a');
    });

    it('URL にナレッジがなければ最初のナレッジを表示し、選択欄で選ぶと ?kb=<名前> に移る', async () => {
      setNested();
      const { c, f, el } = await create();
      expect(svc['tree']).toHaveBeenCalledWith('a');
      expect(svc['tree']).not.toHaveBeenCalledWith('');
      expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/z', 'a/b.md', 'a/top.txt']);
      const sel = select(el) as HTMLSelectElement;
      expect([...sel.options].map((o) => o.value)).toEqual(['a', 'k2']);
      expect(sel.value).toBe('a');
      expect(el.querySelector('label[for="kb-select"]')?.textContent).toContain('ナレッジ');
      const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      sel.value = 'k2';
      sel.dispatchEvent(new Event('change'));
      expect(nav).toHaveBeenCalledWith(['/knowledge'], { queryParams: { kb: 'k2' } });
      query.next(convertToParamMap({ kb: 'k2' }));
      await settle(f);
      expect(c.kb()).toBe('k2');
      expect(c.nodes().map((n) => n.path)).toEqual(['k2/d', 'k2/b.md']);
      expect(select(el)?.value).toBe('k2');
      // 検索は選択中のナレッジで行う
      expect((f.debugElement.query(By.directive(KnowledgeSearchComponent)).componentInstance as KnowledgeSearchComponent).kb()).toBe('k2');
    });

    it('ファイルの URL ではそのファイルのナレッジを選び、名前とナレッジ内の相対パスを出す', async () => {
      setNested();
      query.next(convertToParamMap({ path: 'k2/d/x.md' }));
      const { c, f, el } = await create();
      await settle(f);
      expect(c.kb()).toBe('k2');
      expect(c.rootDir()).toBe('k2');
      expect(svc['tree']).not.toHaveBeenCalledWith('a');
      expect(c.nodes().map((n) => n.path)).toEqual(['k2/d', 'k2/d/x.md', 'k2/b.md']);
      expect(el.querySelector('.viewer-meta')?.textContent).toContain('ナレッジ: k2 ・ d/x.md');
      expect(el.querySelector('app-markdown')).not.toBeNull();
      // 原本もナレッジパスで、先頭がナレッジの名前
      query.next(convertToParamMap({ root: 'originals', path: 'a/o.xlsx' }));
      await settle(f);
      expect(c.kb()).toBe('a');
      expect(el.querySelector('.viewer-meta')?.textContent).toContain('原本: a ・ o.xlsx');
    });

    it('未登録のナレッジは「ナレッジが見つかりません」と選択欄を出し、ツリー・ファイルを読まない', async () => {
      setNested();
      query.next(convertToParamMap({ kb: 'zzz' }));
      const { c, f, el } = await create();
      expect(c.kbMissing()).toBe(true);
      expect(el.querySelector('[data-testid="kb-missing"]')?.textContent).toContain('ナレッジが見つかりません');
      expect(select(el)).not.toBeNull();
      expect(svc['tree']).not.toHaveBeenCalled();
      expect(el.textContent).not.toContain('左の一覧からファイルを選んでください。');
      expect(el.querySelector('[data-testid="tree-file"], app-knowledge-search')).toBeNull();
      query.next(convertToParamMap({ path: 'zzz/a.md' }));
      await settle(f);
      expect(svc['file']).not.toHaveBeenCalled();
      expect(c.kbMissing()).toBe(true);
      // 登録済みのナレッジに戻すとツリーを読む
      query.next(convertToParamMap({ kb: 'k2' }));
      await settle(f);
      expect(c.kbMissing()).toBe(false);
      expect(c.nodes().map((n) => n.path)).toEqual(['k2/d', 'k2/b.md']);
    });

    it('ログイン後に設定が届いたら、選択中のナレッジのツリーに読み直し、開いているファイルを示す', async () => {
      config.update(({ knowledge: _k, ...rest }) => rest);
      query.next(convertToParamMap({ path: 'k2/d/x.md' }));
      const { c, f } = await create();
      expect(svc['tree']).not.toHaveBeenCalled();
      expect(c.kbNames()).toEqual([]);
      setNested();
      await settle(f);
      expect(svc['tree']).toHaveBeenCalledWith('k2');
      expect(c.nodes().map((n) => n.path)).toEqual(['k2/d', 'k2/d/x.md', 'k2/b.md']);
    });

    it('切り替える前のナレッジのツリーの結果(成功・失敗)は使わない', async () => {
      setNested();
      const pending: Array<{ resolve: (v: TreeEntry[]) => void; reject: (e: unknown) => void }> = [];
      svc['tree'].mockImplementation(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
      const { c, f } = await create();
      query.next(convertToParamMap({ kb: 'k2' }));
      await settle(f);
      query.next(convertToParamMap({ kb: 'a' }));
      await settle(f);
      expect(pending).toHaveLength(3);
      pending[0].resolve(tree['a']);
      pending[1].reject(new Error('x'));
      await settle(f);
      expect(c.nodes()).toEqual([]);
      expect(c.treeError()).toBe('');
      pending[2].resolve(tree['a']);
      await settle(f);
      expect(c.nodes().map((n) => n.path)).toEqual(['a/sub', 'a/z', 'a/b.md', 'a/top.txt']);
    });

    it('読み直しの間にナレッジを切り替えたら、読み直しの結果(成功・失敗)は使わない。未登録のナレッジでは読み直さない', async () => {
      setNested();
      const { c, f } = await create();
      const pending: Array<{ resolve: (v: TreeEntry[]) => void; reject: (e: unknown) => void }> = [];
      svc['tree'].mockImplementation((p: string) =>
        p === 'a' ? new Promise((resolve, reject) => pending.push({ resolve, reject })) : Promise.resolve(tree[p]),
      );
      const first = c.reloadTree();
      query.next(convertToParamMap({ kb: 'k2' }));
      await settle(f);
      pending[0].resolve(tree['a']);
      await first;
      expect(c.nodes().map((n) => n.path)).toEqual(['k2/d', 'k2/b.md']);
      expect(c.treeAnnounce()).toBe('');
      query.next(convertToParamMap({ kb: 'a' }));
      // ルートの読み込み(pending[1])の後に読み直し(pending[2])を始め、k2 に切り替えてから失敗させる
      const second = c.reloadTree();
      query.next(convertToParamMap({ kb: 'k2' }));
      await settle(f);
      pending[2].reject(new Error('x'));
      await second;
      expect(c.treeError()).toBe('');
      expect(c.reloading()).toBe(false);
      query.next(convertToParamMap({ kb: 'zzz' }));
      await settle(f);
      const calls = svc['tree'].mock.calls.length;
      await c.reloadTree();
      expect(svc['tree'].mock.calls.length).toBe(calls);
    });

    it('ツリーの読み込みに失敗したらエラーを出す', async () => {
      setNested();
      svc['tree'].mockRejectedValueOnce(new Error('x'));
      const { c } = await create();
      expect(c.treeError()).not.toBe('');
    });
  });
});
