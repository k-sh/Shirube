import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AgentConfigDraftService } from '../../core/agent-config-draft.service';
import { ChatService } from '../../core/chat.service';
import type { AutoProposalSummary, FeedbackDetail, FeedbackSummary, ProposalResult } from '../../core/models';
import { AdminFeedbackComponent, FEEDBACK_PAGE, PROPOSAL_MAX } from './admin-feedback.component';
import { DiffViewComponent, diffRows } from './diff-view.component';

const item = (id: number, extra: Partial<FeedbackSummary> = {}): FeedbackSummary => ({
  id,
  rating: 'bad',
  memo: `メモ${id}`,
  question: `質問${id}`,
  system: null,
  answer: '答え',
  thoughtCount: 1,
  userName: '利用者',
  status: 'open',
  messageExists: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});
const detail = (id: number, extra: Partial<FeedbackDetail> = {}): FeedbackDetail => {
  const { thoughtCount: _t, ...rest } = item(id);
  return {
    ...rest,
    answer: '**太字**の答え',
    thoughts: [{ kind: 'command', text: 'rg 手順' }],
    routes: [{ system: 'system1', agent: 'a' }],
    model: 'm1',
    ...extra,
  };
};
const httpError = (message: string, status = 502) => new HttpErrorResponse({ status, error: { error: { code: 'X', message } } });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('AdminFeedbackComponent', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  let chat: Record<string, ReturnType<typeof vi.fn>>;
  beforeEach(() => {
    admin = {
      feedback: vi.fn().mockResolvedValue({ items: [item(1), item(2, { rating: 'good', status: 'done', userName: null, memo: '' })], total: 2 }),
      feedbackDetail: vi.fn(async (id: number) => detail(id)),
      setFeedbackStatus: vi.fn().mockResolvedValue(1),
      deleteFeedback: vi.fn().mockResolvedValue(undefined),
      proposals: vi.fn(),
      autoProposals: vi.fn().mockResolvedValue([]),
      autoProposal: vi.fn(),
      rejections: vi.fn().mockResolvedValue([]),
      agentConfigTree: vi.fn().mockResolvedValue({ layout: 'codex' }),
      saveAgentsMd: vi.fn().mockResolvedValue(undefined),
      agentsMd: vi.fn().mockResolvedValue({ content: 'a\nb\n' }),
      skillFile: vi.fn().mockRejectedValue(new HttpErrorResponse({ status: 404 })),
      saveSkillFile: vi.fn().mockResolvedValue(undefined),
    };
    chat = { models: vi.fn().mockResolvedValue({ models: ['base', 'big'], defaultModel: 'base' }) };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ChatService, useValue: chat },
      ],
    });
  });
  async function create() {
    const f = TestBed.createComponent(AdminFeedbackComponent);
    await f.whenStable();
    await tick();
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }
  const all = (el: HTMLElement, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid=${id}]`)];

  it('一覧: 既定は未対応・50 件。評価・利用者・状態を出し、絞り込みで読み直し、さらに読み込む', async () => {
    const { f, c, el } = await create();
    expect(admin['feedback']).toHaveBeenCalledWith({ rating: undefined, status: 'open', hasMemo: false, limit: FEEDBACK_PAGE, offset: 0 });
    const rows = all(el, 'feedback-row');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('[data-testid=feedback-rating]')!.textContent).toContain('役に立たなかった');
    expect(rows[1].querySelector('[data-testid=feedback-rating]')!.textContent).toContain('役に立った');
    expect(rows[0].textContent).toContain('メモ1');
    expect(rows[1].textContent).toContain('削除されたアカウント');
    expect(rows[1].querySelector('[data-testid=feedback-status]')!.textContent).toBe('対応済み');
    expect(el.querySelector('[data-testid=load-more]')).toBeNull();

    admin['feedback'].mockResolvedValue({ items: [item(3)], total: 3 });
    const select = (id: string, value: string) => {
      const s = el.querySelector<HTMLSelectElement>(`[data-testid=${id}]`)!;
      s.value = value;
      s.dispatchEvent(new Event('change'));
    };
    select('filter-rating', 'bad');
    select('filter-status', 'all');
    const memo = el.querySelector<HTMLInputElement>('[data-testid=filter-memo]')!;
    memo.checked = true;
    memo.dispatchEvent(new Event('change'));
    await tick();
    await f.whenStable();
    expect(admin['feedback']).toHaveBeenLastCalledWith({ rating: 'bad', status: undefined, hasMemo: true, limit: FEEDBACK_PAGE, offset: 0 });
    expect(all(el, 'feedback-row').length).toBe(1);
    expect(el.querySelector('[data-testid=load-more]')!.textContent).toContain('1 / 3');
    // 並びが変わって同じ行が返っても重ねない
    admin['feedback'].mockResolvedValue({ items: [item(3), item(4), item(5)], total: 3 });
    el.querySelector<HTMLElement>('[data-testid=load-more]')!.click();
    await tick();
    await f.whenStable();
    expect(admin['feedback']).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 }));
    expect(c.items().map((x) => x.id)).toEqual([3, 4, 5]);
    expect(el.querySelector('[data-testid=load-more]')).toBeNull();
  });

  it('一覧: 失敗はエラー。遅れて返った前の応答は捨てる。空なら案内', async () => {
    let resolveFirst!: (v: unknown) => void;
    admin['feedback'].mockReturnValueOnce(new Promise((r) => (resolveFirst = r)));
    const { f, c, el } = await create();
    admin['feedback'].mockResolvedValue({ items: [], total: 0 });
    await c.load(true);
    resolveFirst({ items: [item(9)], total: 1 });
    await tick();
    await f.whenStable();
    expect(c.items()).toEqual([]);
    expect(el.querySelector('[data-testid=feedback-table]')!.textContent).toContain('フィードバックはありません');
    admin['feedback'].mockRejectedValueOnce(httpError('読めません', 500));
    await c.load(true);
    await f.whenStable();
    expect(el.querySelector('[data-testid=feedback-admin-error]')!.textContent).toContain('読めません');
    // 古い読み込みの失敗は出さない
    let rejectOld!: (e: unknown) => void;
    admin['feedback'].mockReturnValueOnce(new Promise((_r, j) => (rejectOld = j)));
    const old = c.load(true);
    admin['feedback'].mockResolvedValue({ items: [], total: 0 });
    await c.load(true);
    rejectOld(new Error('古い'));
    await old;
    expect(c.error()).toBe('');
  });

  it('詳細: 質問・対象システム・経路・思考の過程・回答(Markdown)・メモ・モデルを出し、もう一度押すと閉じる', async () => {
    admin['feedbackDetail'].mockImplementation(async (id: number) =>
      id === 1 ? detail(1, { system: 'system1' }) : detail(2, { thoughts: [], routes: [], memo: '', question: '', model: null, messageExists: false }),
    );
    const { f, el } = await create();
    all(el, 'feedback-open')[0].click();
    await tick();
    await f.whenStable();
    const d = el.querySelector('[data-testid=feedback-detail]')!;
    expect(d.textContent).toContain('質問1');
    expect(d.textContent).toContain('system1');
    expect(d.textContent).toContain('m1');
    expect(d.querySelector('app-route-trail')).not.toBeNull();
    expect(d.querySelector('[data-testid=thought-step]')!.textContent).toContain('rg 手順');
    expect(d.querySelector('app-markdown strong')!.textContent).toBe('太字');
    expect(d.querySelector('[data-testid=detail-memo]')!.textContent).toBe('メモ1');
    expect(all(el, 'feedback-open')[0].getAttribute('aria-expanded')).toBe('true');
    all(el, 'feedback-open')[1].click();
    await tick();
    await f.whenStable();
    const d2 = el.querySelector('[data-testid=feedback-detail]')!;
    expect(d2.textContent).toContain('指定なし');
    expect(d2.textContent).toContain('削除済み(写しのみ)');
    expect(d2.textContent).toContain('なし');
    expect(d2.querySelector('app-route-trail')).toBeNull();
    all(el, 'feedback-open')[1].click();
    await f.whenStable();
    expect(el.querySelector('[data-testid=feedback-detail]')).toBeNull();
    admin['feedbackDetail'].mockRejectedValueOnce(httpError('見つかりません', 404));
    all(el, 'feedback-open')[0].click();
    await tick();
    await f.whenStable();
    expect(el.querySelector('[data-testid=feedback-admin-error]')!.textContent).toContain('見つかりません');
  });

  it('状態の切り替え・削除(確認)・失敗', async () => {
    const { f, c, el } = await create();
    all(el, 'toggle-status')[0].click();
    await tick();
    expect(admin['setFeedbackStatus']).toHaveBeenCalledWith([1], 'done');
    expect(all(el, 'toggle-status')[1].textContent).toContain('未対応に戻す');
    all(el, 'toggle-status')[1].click();
    await tick();
    expect(admin['setFeedbackStatus']).toHaveBeenLastCalledWith([2], 'open');
    admin['setFeedbackStatus'].mockRejectedValueOnce(httpError('更新できません', 500));
    await c.setStatus([1], 'done');
    expect(c.error()).toContain('更新できません');

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await c.remove(c.items()[0]);
    expect(admin['deleteFeedback']).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    await c.open(1);
    await c.remove(c.items()[0]);
    expect(admin['deleteFeedback']).toHaveBeenCalledWith(1);
    expect(c.detail()).toBeNull();
    await c.open(2);
    await c.remove(c.items()[0]);
    expect(c.detail()?.id).toBe(2);
    admin['deleteFeedback'].mockRejectedValueOnce(httpError('削除できません', 500));
    await c.remove(c.items()[0]);
    expect(c.error()).toContain('削除できません');
    confirmSpy.mockRestore();
    await f.whenStable();
  });

  it('改善案: 選んで作る。上限を超えては選べない。モデルを選べ、作成中はボタンを無効にする', async () => {
    const { f, c, el } = await create();
    const propose = el.querySelector<HTMLButtonElement>('[data-testid=propose]')!;
    expect(propose.disabled).toBe(true);
    const options = [...el.querySelectorAll<HTMLOptionElement>('[data-testid=proposal-model] option')].map((o) => o.textContent?.trim());
    expect(options).toEqual(['base(既定)', 'big']);
    const box = all(el, 'feedback-select')[0] as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await f.whenStable();
    expect(propose.textContent).toContain('選んだ 1 件から');
    expect(propose.disabled).toBe(false);
    c.model.set('big');
    let resolve!: (p: ProposalResult) => void;
    admin['proposals'].mockReturnValue(new Promise((r) => (resolve = r)));
    propose.click();
    await f.whenStable();
    expect(admin['proposals']).toHaveBeenCalledWith([1], 'big');
    expect(el.querySelector('[data-testid=proposing]')!.textContent).toContain('改善案を作成しています');
    expect(propose.disabled).toBe(true);
    resolve({ summary: '要点', changes: [], ignored: 2 });
    await tick();
    await f.whenStable();
    expect(el.querySelector('[data-testid=proposing]')).toBeNull();
    expect(el.querySelector('[data-testid=proposal-summary]')!.textContent).toBe('要点');
    expect(el.querySelector('[data-testid=proposal-ignored]')!.textContent).toContain('2 件');
    expect(el.querySelector('[data-testid=proposal-empty]')).not.toBeNull();
    expect(el.querySelector('[data-testid=proposal]')!.textContent).toContain('AI による提案です');

    // 上限
    c.selected.set(new Set(Array.from({ length: PROPOSAL_MAX }, (_, i) => 100 + i)));
    c.toggle(2, true);
    expect(c.selected().has(2)).toBe(false);
    await f.whenStable();
    expect(el.querySelector('[data-testid=select-limit]')).not.toBeNull();
    const box2 = all(el, 'feedback-select')[1] as HTMLInputElement;
    box2.checked = true;
    box2.dispatchEvent(new Event('change'));
    expect(box2.checked).toBe(false);
    c.toggle(100, false);
    expect(c.selected().has(100)).toBe(false);
    expect(c.limitNotice()).toBe(false);
    // 既定のモデル・失敗
    c.model.set('');
    admin['proposals'].mockRejectedValueOnce(httpError('改善案を読み取れませんでした'));
    await c.propose();
    expect(admin['proposals']).toHaveBeenLastCalledWith(expect.any(Array), null);
    await f.whenStable();
    expect(el.querySelector('[data-testid=proposal-error]')!.textContent).toContain('改善案を読み取れませんでした');
    // 読み直しても選択は残し、削除したものだけ外す
    c.selected.set(new Set([1, 2, 99]));
    await c.load(true);
    expect([...c.selected()]).toEqual([1, 2, 99]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await c.remove(c.items()[0]);
    expect([...c.selected()]).toEqual([2, 99]);
    await c.remove(item(5));
    expect([...c.selected()]).toEqual([2, 99]);
    vi.mocked(window.confirm).mockRestore();
  });

  it('改善案: モデルの一覧が取れなくても既定のモデルで作れる', async () => {
    chat['models'].mockRejectedValue(new Error('x'));
    const { el } = await create();
    expect([...el.querySelectorAll('[data-testid=proposal-model] option')].map((o) => o.textContent?.trim())).toEqual(['既定のモデル']);
  });

  it('改善案のパスを、選んだ構成のパスで見せる(構成を読めなければ Codex)', async () => {
    admin['proposals'].mockResolvedValue({
      summary: 's',
      ignored: 0,
      changes: [
        { path: 'AGENTS.md', action: 'update', reason: '', before: 'a', after: 'b' },
        { path: 'skills/ks/SKILL.md', action: 'update', reason: '', before: 'a', after: 'b' },
      ],
    });
    admin['agentConfigTree'].mockResolvedValueOnce({ layout: 'claude-code' });
    const { f, c, el } = await create();
    c.toggle(1, true);
    await c.propose();
    await f.whenStable();
    expect(all(el, 'proposal-path').map((x) => x.textContent)).toEqual(['CLAUDE.md', '.claude/skills/ks/SKILL.md']);
    admin['agentConfigTree'].mockRejectedValueOnce(new Error('x'));
    const r = await create();
    expect(r.c.shown('skills/ks/SKILL.md')).toBe('.agents/skills/ks/SKILL.md');
  });

  it('改善案: 差分と理由を出し、「修整を仮適用」で未保存の変更に加える。使ったものは「修整を取り入れず対応完了」で対応済みにする', async () => {
    const proposal: ProposalResult = {
      summary: '要約\n二行目',
      ignored: 0,
      changes: [
        { path: 'AGENTS.md', action: 'update', reason: '補足', before: 'a\nb\n', after: 'a\nc\n' },
        { path: 'skills/ks/references/notes.md', action: 'create', reason: '', before: null, after: '# メモ\n' },
      ],
    };
    admin['proposals'].mockResolvedValue(proposal);
    admin['agentConfigFile'] = vi.fn(async (path: string) => {
      if (path === 'AGENTS.md') return { content: 'a\nb\n' };
      throw new HttpErrorResponse({ status: 404 });
    });
    const { f, c, el } = await create();
    const draft = TestBed.inject(AgentConfigDraftService);
    const opened = vi.fn();
    c.openInConfig.subscribe(opened);
    c.toggle(1, true);
    c.toggle(2, true);
    await c.propose();
    await f.whenStable();
    const cards = all(el, 'proposal-change');
    expect(cards.length).toBe(2);
    expect(cards[0].querySelector('[data-testid=change-action]')!.textContent).toBe('更新');
    expect(cards[1].querySelector('[data-testid=change-action]')!.textContent).toBe('新規');
    expect(cards[0].textContent).toContain('補足');
    expect(cards[0].querySelector('button')).toBeNull();
    expect([...cards[0].querySelectorAll('.diff-line')].map((l) => l.getAttribute('data-kind'))).toEqual(['same', 'del', 'add']);

    // 改善案を作った後に保存済みの内容が変わっていたら、何も加えない
    admin['agentConfigFile'].mockResolvedValueOnce({ content: 'edited' });
    await c.stage();
    await f.whenStable();
    expect(draft.marks().size).toBe(0);
    expect(opened).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid=proposal-error]')!.textContent).toContain('AGENTS.md');
    // 新規のはずのファイルができていた場合も同じ
    admin['agentConfigFile'].mockResolvedValueOnce({ content: 'a\nb\n' }).mockResolvedValueOnce({ content: '別' });
    await c.stage();
    expect(c.stageError()).toContain('.agents/skills/ks/references/notes.md');
    // 読めないときはエラー
    admin['agentConfigFile'].mockRejectedValueOnce(httpError('読めません', 500));
    await c.stage();
    expect(c.stageError()).toContain('読めません');
    expect(draft.marks().size).toBe(0);

    // 仮適用
    await c.stage();
    await f.whenStable();
    expect(c.stageError()).toBe('');
    expect(draft.marks().size).toBe(2);
    expect(draft.note()).toBe('改善案: 要約 二行目');
    expect(draft.feedbackIds()).toEqual([1, 2]);
    expect(draft.focus()).toMatchObject({ path: 'AGENTS.md', message: expect.stringContaining('2 件') });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(admin['saveAgentsMd']).not.toHaveBeenCalled();

    // 未保存の変更があるファイルは、確認してから置き換える。やめたら加えない
    draft.focus.set(null);
    draft.note.set('手で書いた');
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await c.stage();
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('・AGENTS.md'));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(draft.focus()).toBeNull();
    confirmSpy.mockReturnValue(true);
    el.querySelector<HTMLElement>('[data-testid=proposal-stage]')!.click();
    await tick();
    await f.whenStable();
    expect(opened).toHaveBeenCalledTimes(2);
    expect(draft.note()).toBe('手で書いた');
    expect(draft.feedbackIds()).toEqual([1, 2]);
    confirmSpy.mockRestore();

    // 取り入れずに対応済み(失敗したら選択を残す)
    admin['setFeedbackStatus'].mockRejectedValueOnce(httpError('更新できません', 500));
    await c.markDone();
    expect(c.selected().size).toBe(2);
    admin['setFeedbackStatus'].mockResolvedValue(2);
    el.querySelector<HTMLElement>('[data-testid=reject]')!.click();
    await f.whenStable();
    el.querySelector<HTMLElement>('[data-testid=mark-done]')!.click();
    await tick();
    await f.whenStable();
    expect(admin['setFeedbackStatus']).toHaveBeenLastCalledWith([1, 2], 'done');
    expect(c.selected().size).toBe(0);
    expect(el.querySelector('[data-testid=mark-done]')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('[data-testid=reject]')!.disabled).toBe(true);
  });
});

describe('AdminFeedbackComponent の自動の改善案', () => {
  const sum = (id: number, extra: Partial<AutoProposalSummary> = {}): AutoProposalSummary => ({
    id,
    createdAt: '2026-01-02T03:00:00Z',
    trigger: 'schedule',
    model: 'm',
    changeCount: 1,
    feedbackIds: [1, 2],
    summary: `要約${id}`,
    error: null,
    status: 'open',
    rejectionReason: null,
    ...extra,
  });
  const proposal: ProposalResult = { summary: 's', ignored: 0, changes: [{ path: 'AGENTS.md', action: 'update', reason: 'r', before: 'a\n', after: 'b\n' }] };
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  beforeEach(() => {
    admin = {
      feedback: vi.fn().mockResolvedValue({ items: [item(1)], total: 1 }),
      feedbackDetail: vi.fn(),
      setFeedbackStatus: vi.fn().mockResolvedValue(2),
      deleteFeedback: vi.fn(),
      proposals: vi.fn().mockResolvedValue(proposal),
      autoProposals: vi.fn().mockResolvedValue([sum(2), sum(1, { error: 'モデルが使えません', summary: null, status: 'failed' })]),
      autoProposal: vi.fn().mockResolvedValue({ ...sum(2), proposal }),
      rejections: vi.fn().mockResolvedValue([]),
      addRejection: vi.fn().mockResolvedValue(undefined),
      deleteRejection: vi.fn().mockResolvedValue(undefined),
      agentConfigTree: vi.fn().mockResolvedValue({ layout: 'codex' }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ChatService, useValue: { models: vi.fn().mockResolvedValue({ models: ['base'], defaultModel: 'base' }) } },
      ],
    });
  });
  async function create() {
    const f = TestBed.createComponent(AdminFeedbackComponent);
    await f.whenStable();
    await tick();
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  it('一覧は失敗した行に理由を出して開けず、開くと見出しに日時と件数を出し、閉じられる', async () => {
    const { f, c, el } = await create();
    const rows = [...el.querySelectorAll('[data-testid=auto-row]')];
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('2 件');
    expect(rows[0].textContent).toContain('未確認');
    expect(rows[1].querySelector('[data-testid=auto-error]')?.textContent).toContain('モデルが使えません');
    expect(rows[1].querySelector('[data-testid=auto-open]')).toBeNull();
    el.querySelector<HTMLElement>('[data-testid=auto-open]')!.click();
    await tick();
    await f.whenStable();
    expect(admin['autoProposal']).toHaveBeenCalledWith(2);
    expect(el.querySelector('[data-testid=proposal-heading]')?.textContent).toContain('に自動で作成・フィードバック 2 件');
    expect(c.proposalIds()).toEqual([1, 2]);
    expect(el.querySelector('[data-testid=auto-open]')?.getAttribute('aria-expanded')).toBe('true');
    el.querySelector<HTMLElement>('[data-testid=auto-open]')!.click();
    await f.whenStable();
    expect(c.proposal()).toBeNull();
    expect(c.autoOpen()).toBeNull();
  });

  it('開けない・読めないときはエラーを出す。改善案が無ければ開かない', async () => {
    const { f, c, el } = await create();
    admin['autoProposal'].mockResolvedValueOnce({ ...sum(2), proposal: null });
    await c.toggleAuto(sum(2));
    expect(c.autoOpen()).toBeNull();
    admin['autoProposal'].mockRejectedValueOnce(httpError('読めません', 500));
    await c.toggleAuto(sum(2));
    expect(c.proposalError()).toBe('読めません');
    admin['autoProposals'].mockRejectedValueOnce(httpError('一覧が読めません', 500));
    await c.loadAuto();
    await f.whenStable();
    expect(c.proposalError()).toBe('一覧が読めません');
    expect(el.querySelector('[data-testid=auto-proposals]')).not.toBeNull();
  });

  it('手で改善案を作ると自動の表示を外し、対応完了で一覧を読み直す', async () => {
    const { f, c } = await create();
    await c.toggleAuto(sum(2));
    expect(c.autoOpen()).not.toBeNull();
    const changed = vi.fn();
    c.autoChanged.subscribe(changed);
    await c.markDone();
    await f.whenStable();
    expect(c.autoOpen()).toBeNull();
    expect(c.proposal()).toBeNull();
    expect(admin['autoProposals']).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalled();
    c.selected.set(new Set([1]));
    await c.propose();
    expect(c.autoOpen()).toBeNull();
    expect(c.proposal()).not.toBeNull();
  });

  it('理由を付けて採用しない: 記録してから対応済みにする。記録に失敗したら理由を残し、対応済みにしない', async () => {
    const { f, c, el } = await create();
    await c.toggleAuto(sum(2));
    await f.whenStable();
    const q = <T extends HTMLElement = HTMLElement>(id: string) => el.querySelector<T>(`[data-testid=${id}]`)!;
    q('reject').click();
    await f.whenStable();
    q('reject-cancel').click();
    await f.whenStable();
    expect(q('reject-reason')).toBeNull();
    q('reject').click();
    await f.whenStable();
    const box = q<HTMLTextAreaElement>('reject-reason');
    box.value = ' 合わない ';
    box.dispatchEvent(new Event('input'));
    admin['addRejection'].mockRejectedValueOnce(httpError('記録できません', 500));
    await c.reject();
    expect(c.stageError()).toBe('記録できません');
    expect(c.rejectReason()).toBe(' 合わない ');
    expect(admin['setFeedbackStatus']).not.toHaveBeenCalled();
    q('mark-done').click();
    await tick();
    await f.whenStable();
    expect(admin['addRejection']).toHaveBeenLastCalledWith({ reason: '合わない', summary: 's', changes: [{ path: 'AGENTS.md', reason: 'r' }], autoId: 2 });
    expect(admin['setFeedbackStatus']).toHaveBeenCalledWith([1, 2], 'done');
    expect(c.proposal()).toBeNull();

    // 送っている間に別の改善案へ切り替わっても、押したときの改善案のフィードバックを対応済みにする
    await c.toggleAuto(sum(2));
    c.rejectReason.set('合わない');
    let done!: () => void;
    admin['addRejection'].mockReturnValueOnce(new Promise<void>((r) => (done = r)));
    const sending = c.reject();
    c.selected.set(new Set([7]));
    await c.propose();
    done();
    await sending;
    expect(admin['setFeedbackStatus']).toHaveBeenLastCalledWith([1, 2], 'done');
    expect(c.proposalIds()).toEqual([7]);
    expect(c.proposal()).not.toBeNull();
  });

  it('不採用の改善案は理由を出して「採用しない」を出さない。記録の一覧から確認して削除できる', async () => {
    const record = {
      id: 5,
      createdAt: '2026-01-02T03:00:00Z',
      userName: null,
      autoId: 2,
      reason: '合わない',
      summary: '要約',
      changes: [{ path: 'AGENTS.md', reason: 'r' }],
    };
    const rejected = sum(2, { status: 'rejected', rejectionReason: '合わない' });
    admin['autoProposals'].mockResolvedValue([rejected]);
    admin['rejections'].mockResolvedValue([record]);
    const { f, c, el } = await create();
    expect(el.querySelector('[data-testid=auto-status]')!.textContent).toContain('不採用');
    await c.toggleAuto(rejected);
    await f.whenStable();
    expect(el.querySelector('[data-testid=rejection-reason]')!.textContent).toContain('合わない');
    expect(el.querySelector('[data-testid=reject]')).toBeNull();
    const row = el.querySelector('[data-testid=rejection-row]')!;
    expect(row.textContent).toContain('削除されたアカウント');
    expect(row.textContent).toContain('AGENTS.md');
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await c.removeRejection(record);
    expect(admin['deleteRejection']).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    admin['deleteRejection'].mockRejectedValueOnce(httpError('削除できません', 500));
    await c.removeRejection(record);
    expect(c.proposalError()).toBe('削除できません');
    admin['rejections'].mockResolvedValue([]);
    admin['autoProposals'].mockResolvedValue([sum(2)]);
    el.querySelector<HTMLElement>('[data-testid=delete-rejection]')!.click();
    await tick();
    await f.whenStable();
    expect(admin['deleteRejection']).toHaveBeenLastCalledWith(5);
    expect(el.querySelector('[data-testid=rejections]')).toBeNull();
    // 開いたままの改善案も、理由の表示が消えて「採用しない」が戻る
    expect(el.querySelector('[data-testid=rejection-reason]')).toBeNull();
    expect(el.querySelector('[data-testid=reject]')).not.toBeNull();
    admin['rejections'].mockRejectedValueOnce(httpError('一覧が読めません', 500));
    await c.loadRejections();
    expect(c.proposalError()).toBe('一覧が読めません');
    confirmSpy.mockRestore();
  });
});

describe('DiffViewComponent', () => {
  it('diffRows は追加・削除・同じ行を並べ、変わらない行が続くところを前後 3 行を残して畳む', () => {
    const lines = (n: number, p = 'l') => Array.from({ length: n }, (_, i) => `${p}${i}`).join('\n') + '\n';
    expect(diffRows(null, 'a\nb')).toEqual([
      { kind: 'add', text: 'a' },
      { kind: 'add', text: 'b' },
    ]);
    const before = lines(20);
    const after = before.replace('l10\n', 'X\n');
    const rows = diffRows(before, after);
    expect(rows[0]).toMatchObject({ kind: 'skip', count: 7 });
    expect(rows.slice(1, 4).map((r) => (r.kind === 'same' ? r.text : ''))).toEqual(['l7', 'l8', 'l9']);
    expect(rows.slice(4, 6)).toEqual([
      { kind: 'del', text: 'l10' },
      { kind: 'add', text: 'X' },
    ]);
    expect(rows.at(-1)).toMatchObject({ kind: 'skip', count: 6 });
    // 短い変わらない行は畳まない
    expect(diffRows('a\nb\nc\n', 'a\nb\nd\n').every((r) => r.kind !== 'skip')).toBe(true);
  });

  it('畳んだ行を押すと開き、内容が変わったら閉じる', async () => {
    const f = TestBed.createComponent(DiffViewComponent);
    const text = Array.from({ length: 12 }, (_, i) => `l${i}`).join('\n');
    f.componentRef.setInput('before', text);
    f.componentRef.setInput('after', `${text}\nnew`);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=diff-skip]')!.textContent).toContain('変更のない 8 行');
    expect(el.querySelector('.diff-add .sr-only')!.textContent).toBe('追加: ');
    el.querySelector<HTMLElement>('[data-testid=diff-skip]')!.click();
    await f.whenStable();
    expect(el.querySelector('[data-testid=diff-skip]')).toBeNull();
    expect(el.querySelectorAll('.diff-line').length).toBe(14);
    f.componentRef.setInput('after', `${text}\nnew2`);
    await f.whenStable();
    expect(el.querySelector('[data-testid=diff-skip]')).not.toBeNull();
  });
});
