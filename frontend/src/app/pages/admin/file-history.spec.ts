import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { AgentVersionSummary } from '../../core/models';
import { HISTORY_PAGE } from './admin-history.component';
import { FileHistoryComponent } from './file-history.component';

const v = (id: number, extra: Partial<AgentVersionSummary> = {}): AgentVersionSummary => ({
  id,
  createdAt: '2026-12-15T01:02:03Z',
  userName: '管理者',
  userDeleted: false,
  action: 'agents_md_saved',
  detail: null,
  changes: [{ path: 'AGENTS.md', kind: 'modified' }],
  latest: false,
  previous: null,
  ...extra,
});
const tick = () => new Promise((r) => setTimeout(r, 0));
const httpError = (status: number, message = '失敗しました') => new HttpErrorResponse({ status, error: { error: { code: 'X', message } } });
/** 手で解決する Promise */
function deferred<T>() {
  let resolve!: (x: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

describe('FileHistoryComponent', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  const fileItems = () => [
    v(9, { latest: true, userName: null, userDeleted: true }),
    v(5, { action: 'file_restored', detail: { from: 2, path: 'AGENTS.md' } }),
    v(4, { changes: [{ path: 'AGENTS.md', kind: 'deleted' }] }),
    v(1, { action: 'initial', userName: null, changes: [{ path: 'AGENTS.md', kind: 'added' }] }),
  ];
  beforeEach(() => {
    admin = {
      agentHistory: vi.fn(async (limit: number, _offset: number, path?: string) =>
        path === undefined ? { items: [v(12, { latest: true })].slice(0, limit), total: 12 } : { items: fileItems(), total: 4 },
      ),
      agentHistoryFile: vi.fn().mockResolvedValue({ before: 'a\n', after: 'b\n' }),
      restoreAgentVersion: vi.fn().mockResolvedValue(13),
    };
    TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: admin }] });
  });
  async function create(path = 'AGENTS.md', dirty = false) {
    const f = TestBed.createComponent(FileHistoryComponent);
    f.componentRef.setInput('path', path);
    f.componentRef.setInput('dirty', dirty);
    await settle(f);
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }
  const settle = async (f: { whenStable: () => Promise<unknown> }) => {
    await f.whenStable();
    await tick();
    await f.whenStable();
  };
  const q = (el: HTMLElement, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid=${id}]`)];
  /** 隣り合うテキストを空白でつないだ表示 */
  const text = (n: HTMLElement) => {
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    while (w.nextNode()) {
      const t = w.currentNode.textContent?.trim();
      if (t) out.push(t);
    }
    return out.join(' ');
  };

  it('そのファイルを変えた版を、版・現在・削除の印・日時・管理者・操作とともに並べる', async () => {
    const { el } = await create();
    expect(admin['agentHistory']).toHaveBeenCalledWith(HISTORY_PAGE, 0, 'AGENTS.md');
    const rows = q(el, 'file-history-row').map(text);
    expect(rows[0]).toMatch(/^版 9 現在 \d\d-\d\d \d\d:\d\d 削除されたアカウント ・ AGENTS\.md を保存$/);
    expect(rows[1]).toContain('管理者 ・ 版 2 の AGENTS.md に戻す');
    expect(rows[2]).toMatch(/^版 4 削除 /);
    expect(rows[3]).toContain('— ・ 最初の版');
    expect(q(el, 'file-history-empty')).toHaveLength(0);
    expect(q(el, 'file-history-more')).toHaveLength(0);
  });

  it('このファイルを変えた最新の版を「現在」とし、全体の最新の版でなくても戻すボタンを出さない', async () => {
    admin['agentHistory'].mockResolvedValue({ items: [v(7), v(3)], total: 2 });
    const { f, c, el } = await create('skills/faq/SKILL.md');
    expect(q(el, 'file-history-current')).toHaveLength(1);
    expect(q(el, 'file-history-row')[0].textContent).toContain('現在');
    await c.select(c.items()[0]);
    await f.whenStable();
    expect(q(el, 'file-history-restore')).toHaveLength(0);
    await c.select(c.items()[1]);
    await f.whenStable();
    expect(q(el, 'file-history-restore')).toHaveLength(1);
  });

  it('版がなければその旨を出し、続きがあれば読み込める(重なりは除く)', async () => {
    admin['agentHistory'].mockResolvedValueOnce({ items: [], total: 0 });
    const { f, el } = await create();
    expect(q(el, 'file-history-empty')[0].textContent).toContain('このファイルの版はまだありません');

    admin['agentHistory'].mockResolvedValueOnce({ items: [v(9), v(5)], total: 3 });
    await f.componentInstance.reload();
    await f.whenStable();
    admin['agentHistory'].mockResolvedValueOnce({ items: [v(5), v(4)], total: 3 });
    q(el, 'file-history-more')[0].click();
    await settle(f);
    expect(admin['agentHistory']).toHaveBeenLastCalledWith(HISTORY_PAGE, 2, 'AGENTS.md');
    expect(q(el, 'file-history-row').map((r) => r.querySelector('strong')?.textContent)).toEqual(['版 9', '版 5', '版 4']);
    expect(q(el, 'file-history-more')).toHaveLength(0);

    admin['agentHistory'].mockRejectedValueOnce(httpError(500, '読めません'));
    await f.componentInstance.more();
    await f.whenStable();
    expect(q(el, 'file-history-error')[0].textContent).toContain('読めません');
  });

  it('版を選ぶと差分を出し、最新の版と、その版で削除されたファイルは戻せない', async () => {
    const { f, el } = await create();
    const gate = deferred<{ before: string | null; after: string | null }>();
    admin['agentHistoryFile'].mockReturnValueOnce(gate.promise);
    q(el, 'file-history-open')[1].click();
    await f.whenStable();
    expect(q(el, 'file-history-diff')[0].textContent).toContain('読み込み中…');
    gate.resolve({ before: 'old\n', after: 'new\n' });
    await settle(f);
    expect(admin['agentHistoryFile']).toHaveBeenCalledWith(5, 'AGENTS.md');
    expect(q(el, 'file-history-diff')[0].textContent).toContain('版 5 の直前 → 版 5');
    expect(q(el, 'diff-view')[0].textContent).toContain('new');
    expect(q(el, 'file-history-row')[1].classList).toContain('open');
    expect(q(el, 'file-history-restore')).toHaveLength(1);

    q(el, 'file-history-open')[0].click();
    await settle(f);
    expect(q(el, 'file-history-restore')).toHaveLength(0);
    admin['agentHistoryFile'].mockResolvedValueOnce({ before: 'a\n', after: null });
    q(el, 'file-history-open')[2].click();
    await settle(f);
    expect(q(el, 'file-history-restore')).toHaveLength(0);
    expect(q(el, 'diff-view')).toHaveLength(1);

    admin['agentHistoryFile'].mockRejectedValueOnce(httpError(404, '版が見つかりません'));
    q(el, 'file-history-open')[3].click();
    await settle(f);
    expect(q(el, 'file-history-error')[0].textContent).toContain('版が見つかりません');
  });

  it('遅れて返った前の版の差分・前のファイルの一覧は使わない', async () => {
    const { f, c } = await create();
    const late = deferred<{ before: string | null; after: string | null }>();
    admin['agentHistoryFile'].mockReturnValueOnce(late.promise);
    const first = c.select(fileItems()[1]);
    await c.select(fileItems()[2]);
    late.resolve({ before: null, after: 'late' });
    await first;
    expect(c.diff()).toEqual({ before: 'a\n', after: 'b\n' });
    const lateFail = deferred<never>();
    admin['agentHistoryFile'].mockReturnValueOnce(lateFail.promise);
    const failing = c.select(fileItems()[1]);
    await c.select(fileItems()[3]);
    lateFail.reject(httpError(500));
    await failing;
    expect(c.error()).toBe('');

    const oldList = deferred<{ items: AgentVersionSummary[]; total: number }>();
    admin['agentHistory'].mockReturnValueOnce(oldList.promise);
    const stale = c.reload();
    f.componentRef.setInput('path', 'skills/faq/SKILL.md');
    await settle(f);
    oldList.resolve({ items: [v(99)], total: 1 });
    await stale;
    expect(admin['agentHistory']).toHaveBeenLastCalledWith(HISTORY_PAGE, 0, 'skills/faq/SKILL.md');
    expect(c.items().map((x) => x.id)).toEqual([9, 5, 4, 1]);
    const oldFail = deferred<never>();
    admin['agentHistory'].mockReturnValueOnce(oldFail.promise);
    const staleFail = c.reload();
    await c.reload();
    oldFail.reject(httpError(500));
    await staleFail;
    expect(c.error()).toBe('');

    // 一覧の続きの読み込み中にファイルが変わったら、続きは使わない
    const oldMore = deferred<{ items: AgentVersionSummary[]; total: number }>();
    admin['agentHistory'].mockReturnValueOnce(oldMore.promise);
    const moreP = c.more();
    await c.reload();
    oldMore.resolve({ items: [v(77)], total: 5 });
    await moreP;
    expect(c.items().some((x) => x.id === 77)).toBe(false);
  });

  it('読み直しても選んだ版を選んだままにし、なくなっていれば選択を外す。一覧の失敗は表示する', async () => {
    const { f, c, el } = await create();
    await c.select(fileItems()[1]);
    await c.reload();
    expect(c.selected()?.id).toBe(5);
    admin['agentHistory'].mockResolvedValueOnce({ items: [v(9)], total: 1 });
    await c.reload();
    expect(c.selected()).toBeNull();
    expect(c.diff()).toBeNull();
    admin['agentHistory'].mockRejectedValueOnce(httpError(500, '一覧を読めません'));
    await c.reload();
    await f.whenStable();
    expect(q(el, 'file-history-error')[0].textContent).toContain('一覧を読めません');
    expect(q(el, 'file-history-empty')).toHaveLength(0);
  });

  it('戻す: 確認し、全体の最新の版を前提に送り、戻したら親に知らせて読み直す', async () => {
    const { f, c, el } = await create('skills/faq/SKILL.md');
    const restored = vi.fn();
    c.restored.subscribe(restored);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await c.select(fileItems()[1]);
    await f.whenStable();
    q(el, 'file-history-restore')[0].click();
    await settle(f);
    expect(confirmSpy).toHaveBeenLastCalledWith('SKILL「faq」の SKILL.md を版 5 の内容に戻します。今の内容は履歴に残ります。');
    expect(admin['restoreAgentVersion']).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    f.componentRef.setInput('dirty', true);
    await f.whenStable();
    admin['agentHistory'].mockClear();
    await c.restore(fileItems()[1]);
    await f.whenStable();
    expect(confirmSpy).toHaveBeenLastCalledWith(
      'SKILL「faq」の SKILL.md を版 5 の内容に戻します。保存していない編集欄の内容は失われます。今の内容は履歴に残ります。',
    );
    expect(admin['agentHistory']).toHaveBeenNthCalledWith(1, 1, 0);
    expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(5, 12, { path: 'skills/faq/SKILL.md' });
    expect(restored).toHaveBeenCalledTimes(1);
    expect(admin['agentHistory']).toHaveBeenLastCalledWith(HISTORY_PAGE, 0, 'skills/faq/SKILL.md');
    expect(q(el, 'file-history-message')[0].textContent).toContain('版 5 の内容に戻しました');
    expect(c.busy()).toBe(false);

    // 今の内容と同じなら、変更はないと示し、親には知らせない
    confirmSpy.mockReturnValueOnce(true);
    admin['restoreAgentVersion'].mockResolvedValueOnce(null);
    await c.restore(fileItems()[1]);
    await f.whenStable();
    expect(q(el, 'file-history-message')[0].textContent).toContain('今の内容と同じため、変更はありません');
    expect(restored).toHaveBeenCalledTimes(1);

    // ファイルが変わると、前の結果の表示を消す
    f.componentRef.setInput('path', 'AGENTS.md');
    await settle(f);
    expect(q(el, 'file-history-message')).toHaveLength(0);
  });

  it('戻す: ほかの変更が先にあれば 409 を示して読み直し、そのほかの失敗はそのまま示す', async () => {
    const { f, c, el } = await create();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    admin['restoreAgentVersion'].mockRejectedValueOnce(httpError(409));
    admin['agentHistory'].mockClear();
    await c.restore(fileItems()[1]);
    await f.whenStable();
    expect(q(el, 'file-history-error')[0].textContent).toContain('ほかの変更が先に保存されました。履歴を読み直したので、もう一度戻してください');
    expect(admin['agentHistory']).toHaveBeenLastCalledWith(HISTORY_PAGE, 0, 'AGENTS.md');

    admin['restoreAgentVersion'].mockRejectedValueOnce(httpError(400, '設定されていない環境変数のプレースホルダがあるため戻せません: AGENTS.md'));
    await c.restore(fileItems()[1]);
    await f.whenStable();
    expect(q(el, 'file-history-error')[0].textContent).toContain('設定されていない環境変数のプレースホルダがあるため戻せません: AGENTS.md');
    expect(c.busy()).toBe(false);
  });
});
