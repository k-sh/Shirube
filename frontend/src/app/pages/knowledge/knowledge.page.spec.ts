import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, type ParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeFile, TreeEntry } from '../../core/models';
import { MermaidService } from '../../shared/mermaid.service';
import { KnowledgePage } from './knowledge.page';

const dir = (path: string): TreeEntry => ({ name: path.split('/').pop() as string, path, type: 'dir' });
const fileE = (path: string, kind: TreeEntry['kind'] = 'markdown'): TreeEntry => ({ name: path.split('/').pop() as string, path, type: 'file', kind, size: 1 });
const view = (extra: Partial<KnowledgeFile>): KnowledgeFile => ({ root: 'knowledge', path: 'a/b.md', name: 'b.md', kind: 'markdown', size: 10, rawUrl: '/raw', ...extra });

describe('KnowledgePage', () => {
  let svc: Record<string, ReturnType<typeof vi.fn>>;
  let query: BehaviorSubject<ParamMap>;
  const tree: Record<string, TreeEntry[]> = {
    '': [dir('a'), dir('z'), fileE('top.txt', 'text')],
    a: [dir('a/sub'), fileE('a/b.md')],
    'a/sub': [fileE('a/sub/c.png', 'image')],
    z: [],
  };

  beforeEach(() => {
    query = new BehaviorSubject(convertToParamMap({}));
    svc = {
      tree: vi.fn(async (p: string) => tree[p]),
      file: vi.fn(async (root: string, path: string) => view({ root: root as 'knowledge', path })),
      rawUrl: vi.fn((root: string, path: string, dl: boolean) => `/raw?${root}&${path}&${dl}`),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: KnowledgeService, useValue: svc },
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
        { provide: MermaidService, useValue: { render: vi.fn() } },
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
    expect(el.textContent).toContain('ナレッジブラウザ');
    expect(c.nodes().map((n) => n.path)).toEqual(['a', 'z', 'top.txt']);
    expect(c.icon(c.nodes()[0])).toBe('📁');
    expect(c.icon(c.nodes()[2])).toBe('📄');
    expect(c.icon({ name: 'x', path: 'x', type: 'file' })).toBe('📦');
    await c.toggle(c.nodes()[0]);
    await c.toggle(c.nodes()[1]);
    expect(c.nodes().map((n) => [n.path, n.depth])).toEqual([
      ['a', 0],
      ['a/sub', 1],
      ['a/sub/c.png', 2],
      ['a/b.md', 1],
      ['z', 0],
      ['top.txt', 0],
    ]);
    await f.whenStable();
    expect(el.querySelectorAll('[data-testid=tree-file]').length).toBe(3);
    await c.toggle(c.nodes()[0]);
    expect(c.nodes().map((n) => n.path)).toEqual(['a', 'z', 'top.txt']);
    await c.toggle(c.nodes()[2]); // ファイルは何もしない
    expect(svc['tree']).toHaveBeenCalledTimes(3);
    // 末尾のディレクトリを折りたたむ
    await c.toggle(c.nodes()[1]);
    await c.toggle(c.nodes()[1]);
    expect(c.nodes().map((n) => n.path)).toEqual(['a', 'z', 'top.txt']);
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
    svc['file'].mockResolvedValue(view({ root: 'originals', path: 'x/o.xlsx', name: 'o.xlsx', kind: 'excel', sheets: [{ name: 'S', rows: [['v']], merges: [], truncated: false }] }));
    const { c, f, el } = await create();
    query.next(convertToParamMap({ root: 'originals', path: 'x/o.xlsx', sheet: '1' }));
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(svc['file']).toHaveBeenCalledWith('originals', 'x/o.xlsx');
    expect(el.textContent).toContain('原本: x/o.xlsx');
    expect(el.querySelector('app-excel-view td')?.textContent).toBe('v');
    expect(c.baseDir()).toBeNull();
    expect(c.sheet()).toBe('1');
    expect(c.download(c.file()!)).toBe('/raw?originals&x/o.xlsx&true');
  });

  it.each([
    [{ kind: 'markdown', content: '# 見出し', original: 'o/b.xlsx', originalSheet: '集計' }, 'app-markdown h1'],
    [{ kind: 'markdown', content: undefined }, 'app-markdown'],
    [{ kind: 'text', content: 'TEXT' }, '[data-testid=text-view]'],
    [{ kind: 'image' }, '[data-testid=image-view]'],
    [{ kind: 'excel', sheets: undefined }, '.viewer-body p.muted'],
    [{ kind: 'other' }, '[data-testid=unsupported]'],
  ] as Array<[Partial<KnowledgeFile>, string]>)('種別ごとの表示 %o', async (extra, selector) => {
    svc['file'].mockResolvedValue(view(extra));
    const { c, f, el } = await create();
    await c.open('knowledge', 'a/b.md');
    await f.whenStable();
    expect(el.querySelector(selector)).not.toBeNull();
    expect(!!el.querySelector('[data-testid=viewer-original]')).toBe(!!extra.original);
    if (extra.originalSheet) expect(el.querySelector('[data-testid=viewer-original]')?.getAttribute('href')).toContain(`sheet=${encodeURIComponent(extra.originalSheet)}`);
  });

  it('読み込み失敗・古い応答は無視', async () => {
    const { c } = await create();
    svc['file'].mockRejectedValueOnce(new Error('見つかりません'));
    await c.open('knowledge', 'x.md');
    expect(c.error()).toBe('見つかりません');
    expect(c.loading()).toBe(false);
    let resolve!: (v: KnowledgeFile) => void;
    svc['file'].mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const p = c.open('knowledge', 'first.md');
    c.selected.set({ root: 'knowledge', path: 'second.md' });
    resolve(view({}));
    await p;
    expect(c.file()).toBeNull();
    svc['file'].mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const p2 = c.open('knowledge', 'first.md');
    c.selected.set(null);
    resolve(view({}));
    await p2;
    expect(c.file()).toBeNull();
  });
});
