import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { AgentVersionSummary } from '../../core/models';
import { actionLabel, AdminHistoryComponent, fileLabel, HISTORY_PAGE } from './admin-history.component';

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

describe('AdminHistoryComponent', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  beforeEach(() => {
    admin = {
      agentHistory: vi.fn().mockResolvedValue({
        items: [
          v(3, { latest: true }),
          v(2, {
            action: 'skill_file_saved',
            detail: { name: 'faq', path: 'references/a.md' },
            changes: [
              { path: 'skills/faq/references/a.md', kind: 'added' },
              { path: 'skills/faq/old.md', kind: 'deleted' },
            ],
          }),
          v(1, { action: 'initial', userName: null, changes: [] }),
        ],
        total: 3,
      }),
      agentHistoryFile: vi.fn(async (_id: number, p: string) => ({ before: 'a\n', after: p === 'skills/faq/old.md' ? null : 'b\n' })),
      restoreAgentVersion: vi.fn().mockResolvedValue(4),
    };
    TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: admin }] });
  });
  async function create() {
    const f = TestBed.createComponent(AdminHistoryComponent);
    await f.whenStable();
    await tick();
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }
  const q = (el: HTMLElement, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid=${id}]`)];
  const settle = async (f: { whenStable: () => Promise<unknown> }) => {
    await tick();
    await f.whenStable();
  };

  it('操作と対象の表示', () => {
    const cases: Array<[Partial<AgentVersionSummary>, string]> = [
      [{ action: 'initial' }, '最初の版'],
      [{ action: 'external' }, '画面の外での変更'],
      [{ action: 'agents_md_saved' }, 'AGENTS.md を保存'],
      [{ action: 'skill_created', detail: { name: 'faq' } }, 'SKILL「faq」を作成'],
      [{ action: 'skill_deleted', detail: { name: 'faq' } }, 'SKILL「faq」を削除'],
      [{ action: 'skill_file_saved', detail: { name: 'faq', path: 'a.md' } }, 'SKILL「faq」の a.md を保存'],
      [{ action: 'skill_file_deleted', detail: { name: 'faq', path: 'a.md' } }, 'SKILL「faq」の a.md を削除'],
      [{ action: 'restored', detail: { from: 12 } }, '版 12 に戻す'],
      [{ action: 'file_restored', detail: { from: 12, path: 'skills/faq/SKILL.md' } }, '版 12 の SKILL「faq」の SKILL.md に戻す'],
      [{ action: 'file_restored', detail: { from: 12 } }, '版 12 の  に戻す'],
    ];
    for (const [x, text] of cases) expect(actionLabel({ action: x.action!, detail: x.detail ?? null })).toBe(text);
    expect(fileLabel('AGENTS.md')).toBe('AGENTS.md');
    expect(fileLabel('skills/faq/references/a.md')).toBe('SKILL「faq」の references/a.md');
  });

  it('一覧: 説明・版・日時・管理者・操作・ファイル数・現在の印', async () => {
    const { el } = await create();
    expect(admin['agentHistory']).toHaveBeenCalledWith(HISTORY_PAGE, 0);
    expect(q(el, 'history-note')[0].textContent).toContain('最新の 100 個まで');
    const rows = q(el, 'history-row');
    expect(rows).toHaveLength(3);
    expect([...rows[0].querySelectorAll('td')].map((td) => td.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '版 3現在',
      expect.stringMatching(/^2026-12-15 \d\d:02$/),
      '管理者',
      'AGENTS.md を保存',
      '1',
    ]);
    expect(rows[2].textContent).toContain('—');
    expect(rows[2].textContent).toContain('最初の版');
    expect(q(el, 'history-latest')).toHaveLength(1);
    expect(q(el, 'history-more')).toHaveLength(0);
  });

  it('削除されたアカウントの表示', async () => {
    admin['agentHistory'].mockResolvedValue({ items: [v(1, { userName: null, userDeleted: true, latest: true })], total: 1 });
    const { el } = await create();
    expect(q(el, 'history-row')[0].textContent).toContain('削除されたアカウント');
  });

  it('続きを読み込み、重なった版は二重に出さない。失敗はエラー', async () => {
    admin['agentHistory'].mockResolvedValueOnce({ items: [v(3, { latest: true })], total: 3 });
    const { f, el } = await create();
    admin['agentHistory'].mockResolvedValueOnce({ items: [v(3), v(2)], total: 4 });
    q(el, 'history-more')[0].click();
    await settle(f);
    expect(admin['agentHistory']).toHaveBeenLastCalledWith(HISTORY_PAGE, 1);
    expect(q(el, 'history-row')).toHaveLength(2);
    expect(q(el, 'history-more')).toHaveLength(1);
    admin['agentHistory'].mockRejectedValueOnce(httpError(500));
    q(el, 'history-more')[0].click();
    await settle(f);
    expect(q(el, 'history-error')[0].textContent).toBe('失敗しました');
  });

  it('一覧の読み込みの失敗はエラー', async () => {
    admin['agentHistory'].mockRejectedValue(httpError(500, '読めません'));
    const { el } = await create();
    expect(q(el, 'history-error')[0].textContent).toBe('読めません');
  });

  it('版を選ぶと変わったファイルと印、1 つなら差分を開く。最新の版には戻すボタンがない', async () => {
    const { f, el } = await create();
    q(el, 'history-open')[0].click();
    await settle(f);
    expect(q(el, 'history-detail')[0].querySelector('h3')?.textContent).toBe('版 3: AGENTS.md を保存');
    expect(admin['agentHistoryFile']).toHaveBeenCalledWith(3, 'AGENTS.md');
    expect(q(el, 'history-diff')[0].textContent).toContain('AGENTS.md(版 3 の直前 → 版 3)');
    expect(el.querySelector('app-diff-view')).not.toBeNull();
    expect(q(el, 'history-restore')).toHaveLength(0);
    expect(q(el, 'history-restore-file')).toHaveLength(0);
    // 同じ版をもう一度選んでも開き直さない
    q(el, 'history-open')[0].click();
    await settle(f);
    expect(admin['agentHistoryFile']).toHaveBeenCalledTimes(1);

    q(el, 'history-open')[1].click();
    await settle(f);
    expect(q(el, 'history-kind').map((x) => x.textContent)).toEqual(['追加', '削除']);
    expect(q(el, 'history-file').map((x) => x.textContent)).toEqual(['SKILL「faq」の references/a.md', 'SKILL「faq」の old.md']);
    expect(q(el, 'history-diff')).toHaveLength(0);
    expect(q(el, 'history-restore')).toHaveLength(1);
    q(el, 'history-open')[2].click();
    await settle(f);
    expect(q(el, 'history-detail')[0].textContent).toContain('変わったファイルはありません');
  });

  it('ファイルの差分: 削除されたファイルは戻せない。遅れて返った前のファイルは捨てる。失敗はエラー', async () => {
    const { f, el, c } = await create();
    q(el, 'history-open')[1].click();
    await settle(f);
    q(el, 'history-file')[1].click();
    await settle(f);
    expect(c.diff()).toEqual({ before: 'a\n', after: null });
    expect(q(el, 'history-restore-file')).toHaveLength(0);
    q(el, 'history-file')[0].click();
    await settle(f);
    expect(q(el, 'history-restore-file')).toHaveLength(1);

    let resolveOld!: (x: { before: string; after: string }) => void;
    admin['agentHistoryFile'].mockReturnValueOnce(new Promise((r) => (resolveOld = r)));
    const old = c.openFile(c.selected()!, 'skills/faq/old.md');
    await f.whenStable();
    expect(q(el, 'history-diff')[0].textContent).toContain('読み込み中…');
    await c.openFile(c.selected()!, 'skills/faq/references/a.md');
    resolveOld({ before: 'OLD', after: 'OLD' });
    await old;
    expect(c.diff()).toEqual({ before: 'a\n', after: 'b\n' });

    let rejectOld!: (e: unknown) => void;
    admin['agentHistoryFile'].mockReturnValueOnce(new Promise((_r, j) => (rejectOld = j)));
    const old2 = c.openFile(c.selected()!, 'skills/faq/old.md');
    await c.openFile(c.selected()!, 'skills/faq/references/a.md');
    rejectOld(httpError(500));
    await old2;
    expect(c.error()).toBe('');
    admin['agentHistoryFile'].mockRejectedValueOnce(httpError(404, 'ファイルが見つかりません'));
    await c.openFile(c.selected()!, 'x');
    expect(c.error()).toBe('ファイルが見つかりません');
  });

  it('全体を戻す: 確認(後の版の数)・送る base・完了の表示・読み直して新しい版を選ぶ。取り消しなら何もしない', async () => {
    const { f, el, c } = await create();
    q(el, 'history-open')[2].click();
    await settle(f);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    q(el, 'history-restore')[0].click();
    await settle(f);
    expect(confirmSpy).toHaveBeenCalledWith('版 1 の状態に戻します。この版より後の変更(2 個の版)は取り消されますが、今の内容は履歴に残ります。');
    expect(admin['restoreAgentVersion']).not.toHaveBeenCalled();

    admin['agentHistory'].mockResolvedValueOnce({ items: [v(4, { latest: true, action: 'restored', detail: { from: 1 } }), v(3)], total: 4 });
    confirmSpy.mockReturnValueOnce(true);
    q(el, 'history-restore')[0].click();
    await settle(f);
    expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(1, 3);
    expect(q(el, 'history-message')[0].textContent).toBe('版 1 の状態に戻しました');
    expect(c.selected()?.id).toBe(4);
    expect(c.busy()).toBe(false);
    confirmSpy.mockRestore();
  });

  it('ファイルを戻す・同じ内容なら変更なしの表示', async () => {
    const { f, el, c } = await create();
    q(el, 'history-open')[1].click();
    await settle(f);
    q(el, 'history-file')[0].click();
    await settle(f);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    q(el, 'history-restore-file')[0].click();
    expect(confirmSpy).toHaveBeenCalledWith('SKILL「faq」の references/a.md を版 2 の内容に戻します。今の内容は履歴に残ります。');
    expect(admin['restoreAgentVersion']).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    q(el, 'history-restore-file')[0].click();
    await settle(f);
    expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(2, 3, { path: 'skills/faq/references/a.md' });
    expect(q(el, 'history-message')[0].textContent).toBe('SKILL「faq」の references/a.md を版 2 の内容に戻しました');

    // 戻した後は最新の版を選ぶ。版 2 を選び直して、同じ内容で戻す
    expect(c.selected()?.id).toBe(3);
    c.select(c.items()[1]);
    admin['restoreAgentVersion'].mockResolvedValueOnce(null);
    await c.restoreFile(c.selected()!, 'skills/faq/references/a.md');
    await f.whenStable();
    expect(q(el, 'history-message')[0].textContent).toBe('今の内容と同じため、変更はありません');
    // 選んでいた版は読み直した後も選んだまま
    expect(c.selected()?.id).toBe(2);
    confirmSpy.mockRestore();
  });

  it('409 は読み直しを促して一覧を読み直す。400 はファイルを示すエラー。読み直して選んでいた版がなくなれば選択を外す', async () => {
    const { f, el, c } = await create();
    q(el, 'history-open')[2].click();
    await settle(f);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    admin['restoreAgentVersion'].mockRejectedValueOnce(httpError(409));
    admin['agentHistory'].mockResolvedValueOnce({ items: [v(5, { latest: true })], total: 1 });
    await c.restore(c.selected()!);
    await f.whenStable();
    expect(q(el, 'history-error')[0].textContent).toBe('ほかの変更が先に保存されました。一覧を読み直したので、もう一度戻してください');
    expect(q(el, 'history-row')).toHaveLength(1);
    expect(c.selected()).toBeNull();

    c.select(v(5));
    admin['restoreAgentVersion'].mockRejectedValueOnce(httpError(400, '設定されていない環境変数のプレースホルダがあるため戻せません: AGENTS.md'));
    await c.restore(c.selected()!);
    await f.whenStable();
    expect(q(el, 'history-error')[0].textContent).toBe('設定されていない環境変数のプレースホルダがあるため戻せません: AGENTS.md');
    confirmSpy.mockRestore();
  });
});
