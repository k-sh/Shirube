import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { EvalCase, EvalResult, EvalRun, EvalRunSummary } from '../../core/models';
import { AdminEvalComponent, EVAL_POLL_MS, evalRunTitle, evalStatusLabel, splitPhrases } from './admin-eval.component';

const tick = () => new Promise((r) => setTimeout(r, 0));
const fail = (message: string, status = 400) => new HttpErrorResponse({ status, error: { error: { message } } });
const at = new Date(2026, 2, 9, 10, 2).toISOString();

const evalCase = (id: number, extra: Partial<EvalCase> = {}): EvalCase => ({
  id,
  question: `質問${id}`,
  system: null,
  skills: [],
  phrases: [],
  memo: '',
  createdAt: at,
  updatedAt: at,
  ...extra,
});
const result = (caseId: number, extra: Partial<EvalResult> = {}): EvalResult => ({
  caseId,
  question: `質問${caseId}`,
  system: null,
  skills: [],
  phrases: [],
  passed: true,
  missingSkills: [],
  missingPhrases: [],
  content: '',
  routes: [],
  clarify: null,
  durationMs: 1500,
  error: null,
  ...extra,
});
const summary = (id: number, extra: Partial<EvalRunSummary> = {}): EvalRunSummary => ({
  id,
  createdAt: at,
  finishedAt: at,
  userName: '管理者',
  agentVersion: 4,
  model: 'base',
  status: 'done',
  total: 2,
  passed: 1,
  done: 2,
  ...extra,
});
const run = (id: number, extra: Partial<EvalRun> = {}): EvalRun => ({ ...summary(id), current: null, results: [], ...extra });

describe('確認用の質問集', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  let chat: { models: ReturnType<typeof vi.fn> };
  let config: ReturnType<typeof signal<{ systems?: string[] }>>;
  beforeEach(() => {
    admin = {
      evalCases: vi.fn().mockResolvedValue([]),
      evalRuns: vi.fn().mockResolvedValue([]),
      evalRun: vi.fn(),
      createEvalCase: vi.fn().mockResolvedValue(evalCase(9)),
      updateEvalCase: vi.fn().mockResolvedValue(evalCase(9)),
      deleteEvalCase: vi.fn().mockResolvedValue(undefined),
      startEvalRun: vi.fn(),
      stopEvalRun: vi.fn().mockResolvedValue(summary(1)),
      agentConfigTree: vi.fn().mockResolvedValue({ skills: [{ name: 'knowledge-search' }, { name: 'faq' }] }),
    };
    chat = { models: vi.fn().mockResolvedValue({ models: ['base', 'fast'], defaultModel: 'base' }) };
    config = signal<{ systems?: string[] }>({ systems: ['sys1'] });
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ChatService, useValue: chat },
        { provide: AuthService, useValue: { config } },
      ],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function create() {
    const f = TestBed.createComponent(AdminEvalComponent);
    const settle = async () => {
      await f.whenStable();
      await tick();
      await tick();
      await f.whenStable();
    };
    await settle();
    const el = f.nativeElement as HTMLElement;
    const q = <E extends Element = HTMLElement>(s: string) => el.querySelector(s) as E;
    const all = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
    const text = (s: string) => q(s)?.textContent?.replace(/\s+/g, ' ').trim();
    const fill = async (s: string, value: string) => {
      const t = q<HTMLInputElement>(s);
      t.value = value;
      t.dispatchEvent(new Event(t.tagName === 'SELECT' ? 'change' : 'input'));
      await settle();
    };
    return { f, c: f.componentInstance, el, q, all, text, settle, fill };
  }

  it('補助の関数: 状態の表示名・見出し・語句の行分け', () => {
    expect(['running', 'done', 'aborted', 'interrupted'].map((s) => evalStatusLabel(s as EvalRun['status']))).toEqual(['実行中', '完了', '中止', '中断']);
    expect(evalRunTitle(summary(1))).toBe('2026/03/09 10:02・版 4・base・完了');
    expect(evalRunTitle(summary(1, { agentVersion: null, status: 'interrupted' }))).toBe('2026/03/09 10:02・版 記録なし・base・中断');
    expect(splitPhrases(' a \n\nb\na\n  ')).toEqual(['a', 'b']);
  });

  it('空なら案内を出し、実行できない', async () => {
    const { q, text } = await create();
    expect(text('[data-testid=eval-cases-empty]')).toContain('「質問を追加」から');
    expect(text('[data-testid=eval-runs-empty]')).toBe('まだ実行していません');
    expect(q<HTMLButtonElement>('[data-testid=eval-run]').disabled).toBe(true);
    expect(q('[data-testid=eval-cases]')).toBeNull();
    expect([...q<HTMLSelectElement>('[data-testid=eval-model]').options].map((o) => o.value)).toEqual(['base', 'fast']);
  });

  it('質問の一覧に、システム・SKILL・語句・メモと、最新の実行の結果を出す', async () => {
    admin['evalCases'].mockResolvedValue([
      evalCase(1, { system: 'sys1', skills: ['knowledge-search'], phrases: ['/var/log', 'ログ'], memo: '基本' }),
      evalCase(2),
      evalCase(3),
    ]);
    admin['evalRuns'].mockResolvedValue([summary(5)]);
    admin['evalRun'].mockResolvedValue(run(5, { results: [result(1), result(2, { passed: false })] }));
    const { all, q } = await create();
    const rows = all('[data-testid=eval-case-row]');
    expect(rows).toHaveLength(3);
    const cells = [...rows[0].querySelectorAll('td')].map((td) => td.textContent!.replace(/\s+/g, ' ').trim());
    expect(cells.slice(0, 6)).toEqual(['質問1', 'sys1', 'knowledge-search', '「/var/log」「ログ」', '基本', '合格']);
    expect(rows[0].querySelector('td')!.getAttribute('title')).toBe('質問1');
    expect(rows[1].querySelector('[data-testid=eval-case-latest]')!.textContent!.trim()).toBe('不合格');
    expect(rows[2].querySelector('td:nth-child(2)')!.textContent!.trim()).toBe('—');
    expect(rows[2].querySelector('[data-testid=eval-case-latest]')!.textContent!.trim()).toBe('未実行');
    expect(q('[data-testid=eval-cases-empty]')).toBeNull();
  });

  it('質問を追加する。語句は行ごとに分け、SKILL とシステムを選べる', async () => {
    admin['evalCases'].mockResolvedValueOnce([]).mockResolvedValueOnce([evalCase(9)]);
    const { q, all, text, fill, settle } = await create();
    q('[data-testid=eval-add]').click();
    await settle();
    expect(text('[data-testid=eval-form] h4')).toBe('質問を追加');
    expect(q<HTMLButtonElement>('[data-testid=eval-save]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-testid=eval-add]').disabled).toBe(true);
    await fill('[data-testid=eval-question]', 'ログの場所は？');
    await fill('[data-testid=eval-system]', 'sys1');
    await fill('[data-testid=eval-phrases]', '/var/log\n\n ログ \n/var/log');
    await fill('[data-testid=eval-memo]', '基本');
    const boxes = all('[data-testid=eval-skills] input');
    expect(boxes.map((b) => b.getAttribute('data-skill'))).toEqual(['knowledge-search', 'faq']);
    boxes[1].click();
    boxes[0].click();
    boxes[1].click();
    await settle();
    q<HTMLFormElement>('[data-testid=eval-form]').dispatchEvent(new Event('submit'));
    await settle();
    expect(admin['createEvalCase']).toHaveBeenCalledWith({
      question: 'ログの場所は？',
      system: 'sys1',
      skills: ['knowledge-search'],
      phrases: ['/var/log', 'ログ'],
      memo: '基本',
    });
    expect(q('[data-testid=eval-form]')).toBeNull();
    expect(text('[data-testid=eval-notice]')).toBe('質問を追加しました');
    expect(all('[data-testid=eval-case-row]')).toHaveLength(1);
  });

  it('質問を編集する。削除済みの SKILL は印を付けて残す。400 は入力欄に出し、取り消せる', async () => {
    config.set({});
    admin['evalCases'].mockResolvedValue([evalCase(1, { system: 'sys1', skills: ['gone'], phrases: ['a', 'b'], memo: 'm' })]);
    admin['updateEvalCase'].mockRejectedValueOnce(fail('語句は 200 文字までです'));
    const { q, all, text, settle } = await create();
    q('[data-testid=eval-edit]').click();
    await settle();
    expect(text('[data-testid=eval-form] h4')).toBe('質問を編集');
    expect(q('[data-testid=eval-system]')).toBeNull();
    expect(q<HTMLTextAreaElement>('[data-testid=eval-phrases]').value).toBe('a\nb');
    const labels = all('[data-testid=eval-skills] label').map((l) => l.textContent!.replace(/\s+/g, ' ').trim());
    expect(labels).toEqual(['knowledge-search', 'faq', 'gone (削除済み)']);
    all('[data-testid=eval-skills] input')[2].click();
    await settle();
    q<HTMLFormElement>('[data-testid=eval-form]').dispatchEvent(new Event('submit'));
    await settle();
    expect(text('[data-testid=eval-form-error]')).toContain('語句は 200 文字までです');
    expect(admin['updateEvalCase']).toHaveBeenCalledWith(1, { question: '質問1', system: 'sys1', skills: [], phrases: ['a', 'b'], memo: 'm' });
    q<HTMLFormElement>('[data-testid=eval-form]').dispatchEvent(new Event('submit'));
    await settle();
    expect(text('[data-testid=eval-notice]')).toBe('質問を保存しました');
    q('[data-testid=eval-edit]').click();
    await settle();
    q('[data-testid=eval-cancel]').click();
    await settle();
    expect(q('[data-testid=eval-form]')).toBeNull();
  });

  it('質問を削除する(確認で取り消せる)。失敗はエラーを出す', async () => {
    admin['evalCases'].mockResolvedValue([evalCase(1)]);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const { q, text, settle } = await create();
    q('[data-testid=eval-delete]').click();
    await settle();
    expect(admin['deleteEvalCase']).not.toHaveBeenCalled();
    q('[data-testid=eval-delete]').click();
    await settle();
    expect(confirm).toHaveBeenLastCalledWith('この質問を削除します。よろしいですか?\n質問1');
    expect(admin['deleteEvalCase']).toHaveBeenCalledWith(1);
    expect(text('[data-testid=eval-notice]')).toBe('質問を削除しました');
    admin['deleteEvalCase'].mockRejectedValueOnce(fail('見つかりません', 404));
    q('[data-testid=eval-delete]').click();
    await settle();
    expect(text('[data-testid=eval-error]')).toContain('見つかりません');
  });

  it('すべて実行すると経過を 2 秒ごとに読み直し、終わったら結果と合否を出す', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    admin['evalCases'].mockResolvedValue([evalCase(1), evalCase(2), evalCase(3)]);
    admin['startEvalRun'].mockResolvedValue(summary(7, { status: 'running' }));
    admin['evalRuns']
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([summary(7, { status: 'running' })])
      .mockResolvedValue([summary(7)]);
    const done = run(7, {
      total: 3,
      passed: 1,
      done: 3,
      results: [
        result(1, {
          content: '**ログ**は /var/log',
          routes: [{ system: 'sys1', agent: 'knowledge-search' }],
          clarify: { question: 'どちら?', options: ['A', 'B'] },
        }),
        result(2, { passed: false, missingSkills: ['faq'], missingPhrases: ['ログ', '保存'] }),
        result(3, { passed: false, missingSkills: ['faq'], missingPhrases: ['x'], error: 'AI が応答しません', durationMs: 0 }),
      ],
    });
    admin['evalRun']
      .mockResolvedValueOnce(run(7, { status: 'running', total: 3, done: 1, current: { index: 1, question: '質問2' } }))
      .mockResolvedValueOnce(run(7, { status: 'running', total: 3, done: 2, current: null }))
      .mockResolvedValue(done);
    const { q, all, text, fill, settle } = await create();
    await fill('[data-testid=eval-model]', 'fast');
    q('[data-testid=eval-run]').click();
    await settle();
    expect(admin['startEvalRun']).toHaveBeenCalledWith('fast');
    expect(text('[data-testid=eval-progress]')).toBe('2 / 3 件目: 質問2');
    expect(q<HTMLButtonElement>('[data-testid=eval-run]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-testid=eval-stop]').disabled).toBe(false);
    vi.advanceTimersByTime(EVAL_POLL_MS);
    await settle();
    expect(text('[data-testid=eval-progress]')).toBe('2 / 3 件');
    vi.advanceTimersByTime(EVAL_POLL_MS);
    await settle();
    expect(q('[data-testid=eval-progress]')).toBeNull();
    expect(admin['evalRun']).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(EVAL_POLL_MS * 3);
    await settle();
    expect(admin['evalRun']).toHaveBeenCalledTimes(3);
    expect(text('[data-testid=eval-summary]')).toBe('2026/03/09 10:02・版 4・base・完了合格 1 / 3');
    expect(text('[data-testid=eval-runs] option')).toBe('2026/03/09 10:02・版 4・合格 1 / 2(完了)');
    const rows = all('[data-testid=eval-result-row]');
    expect(rows.map((r) => r.querySelector('[data-testid=eval-result-mark]')!.textContent!.trim())).toEqual(['合格', '不合格', '不合格']);
    expect(rows[0].classList.contains('passed')).toBe(true);
    expect(rows[0].textContent).toContain('1.5 秒');
    expect(rows[0].querySelector('app-route-trail')).not.toBeNull();
    expect(rows[0].querySelector('details')!.textContent).toContain('確認: どちら?');
    expect(rows[0].querySelector('details strong')).not.toBeNull();
    expect(rows[1].querySelector('[data-testid=eval-missing-skills]')!.textContent).toBe('選ばれなかった SKILL: faq');
    expect(rows[1].querySelector('[data-testid=eval-missing-phrases]')!.textContent).toBe('含まれなかった語句: 「ログ」「保存」');
    expect(rows[2].querySelector('[data-testid=eval-result-error]')!.textContent).toBe('エラー: AI が応答しません');
    expect(rows[2].querySelector('[data-testid=eval-missing-skills]')).toBeNull();
    expect(rows[2].querySelector('details')).toBeNull();
    // 質問の一覧の最新の結果も更新される
    expect(all('[data-testid=eval-case-latest]').map((x) => x.textContent!.trim())).toEqual(['合格', '不合格', '不合格']);
  });

  it('開いたときに実行中なら経過から出し、止められる。破棄で読み直しをやめる', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    admin['evalCases'].mockResolvedValue([evalCase(1)]);
    admin['evalRuns'].mockResolvedValue([summary(3, { status: 'running' })]);
    admin['evalRun']
      .mockResolvedValueOnce(run(3, { status: 'running', current: { index: 0, question: '質問1' } }))
      .mockResolvedValue(run(3, { status: 'aborted' }));
    const { f, q, text, settle } = await create();
    expect(text('[data-testid=eval-progress]')).toBe('1 / 2 件目: 質問1');
    q('[data-testid=eval-stop]').click();
    await settle();
    expect(admin['stopEvalRun']).toHaveBeenCalledWith(3);
    expect(text('[data-testid=eval-summary]')).toContain('中止');
    expect(q<HTMLButtonElement>('[data-testid=eval-stop]').disabled).toBe(true);
    // 実行中でなければ止めない・2 回目を始めない
    await f.componentInstance.stop();
    expect(admin['stopEvalRun']).toHaveBeenCalledTimes(1);

    admin['evalRun'].mockReset().mockResolvedValue(run(3, { status: 'running' }));
    const second = await create();
    await second.c.start();
    expect(admin['startEvalRun']).not.toHaveBeenCalled();
    second.f.destroy();
    vi.advanceTimersByTime(EVAL_POLL_MS * 2);
    await tick();
    expect(admin['evalRun']).toHaveBeenCalledTimes(1);
  });

  it('過去の実行を選ぶと、その結果を出す(最新の結果は変えない)。遅れた応答は捨てる', async () => {
    admin['evalCases'].mockResolvedValue([evalCase(1)]);
    admin['evalRuns'].mockResolvedValue([summary(2, { agentVersion: null }), summary(1, { status: 'interrupted' })]);
    admin['evalRun'].mockImplementation(async (id: number) =>
      run(id, { agentVersion: id === 2 ? null : 4, status: id === 2 ? 'done' : 'interrupted', results: [result(1, { passed: id === 2 })] }),
    );
    const { c, q, text, fill, settle } = await create();
    expect(text('[data-testid=eval-summary]')).toContain('版 記録なし');
    await fill('[data-testid=eval-runs]', '1');
    expect(admin['evalRun']).toHaveBeenLastCalledWith(1);
    expect(text('[data-testid=eval-summary]')).toContain('版 4・base・中断');
    expect(text('[data-testid=eval-case-latest]')).toBe('合格');
    expect(q<HTMLSelectElement>('[data-testid=eval-runs]').value).toBe('1');
    // 先に選んだ方が後から返っても、後で選んだ方を出す
    let resolveFirst!: (r: EvalRun) => void;
    admin['evalRun'].mockImplementationOnce(() => new Promise<EvalRun>((r) => (resolveFirst = r)));
    const first = c.select(2);
    await c.select(1);
    resolveFirst(run(2, { model: 'late' }));
    await first;
    await settle();
    expect(c.run()!.id).toBe(1);
  });

  it('読み込み・開始・読み直し・選択・停止の失敗はエラーを出す', async () => {
    admin['evalCases'].mockRejectedValueOnce(fail('読めません', 500));
    admin['agentConfigTree'].mockRejectedValueOnce(fail('構成を読めません', 500));
    const { c, text, settle } = await create();
    expect(text('[data-testid=eval-error]')).toContain('構成を読めません');
    expect(text('[data-testid=eval-cases-empty]')).toBeTruthy();

    admin['evalCases'].mockResolvedValue([evalCase(1)]);
    await c.load();
    admin['startEvalRun'].mockRejectedValueOnce(fail('確認用の質問の実行中です', 409));
    await c.start();
    await settle();
    expect(text('[data-testid=eval-error]')).toContain('確認用の質問の実行中です');

    admin['evalRun'].mockRejectedValueOnce(fail('実行が見つかりません', 404));
    await c.select(5);
    await settle();
    expect(text('[data-testid=eval-error]')).toContain('実行が見つかりません');

    c.model.set('');
    admin['startEvalRun'].mockRejectedValueOnce(fail('x', 409));
    await c.start();
    expect(admin['startEvalRun']).toHaveBeenLastCalledWith(null);

    c.latest.set(run(6, { status: 'running' }));
    admin['stopEvalRun'].mockRejectedValueOnce(fail('止められません', 500));
    await c.stop();
    await settle();
    expect(text('[data-testid=eval-error]')).toContain('止められません');

    admin['stopEvalRun'].mockResolvedValueOnce(summary(6));
    admin['evalRun'].mockRejectedValueOnce(fail('読み直せません', 500));
    await c.stop();
    await settle();
    expect(text('[data-testid=eval-error]')).toContain('読み直せません');

    // 別の実行に移ったあとの読み直しは捨てる
    admin['evalRun'].mockResolvedValueOnce(run(6, { status: 'done' }));
    c.latest.set(run(8, { status: 'running' }));
    await (c as unknown as { poll(id: number): Promise<void> }).poll(6);
    expect(c.latest()!.id).toBe(8);
    // 過去の実行を見ている間は、表示している実行を変えない
    admin['evalRun'].mockResolvedValueOnce(run(1));
    await c.select(1);
    admin['evalRun'].mockResolvedValueOnce(run(8, { status: 'running', done: 1 }));
    await (c as unknown as { poll(id: number): Promise<void> }).poll(8);
    expect(c.latest()!.done).toBe(1);
    expect(c.run()!.id).toBe(1);
  });

  it('入力欄がないときの操作は何もしない。SKILL がなければその旨を出す', async () => {
    admin['agentConfigTree'].mockResolvedValue({ skills: [] });
    const { c, text, settle } = await create();
    expect(c.skillOptions()).toEqual([]);
    c.patch({ question: 'x' });
    c.toggleSkill('a', true);
    await c.save();
    expect(c.form()).toBeNull();
    expect(admin['createEvalCase']).not.toHaveBeenCalled();
    c.add();
    await c.save();
    expect(admin['createEvalCase']).not.toHaveBeenCalled();
    await settle();
    expect(text('[data-testid=eval-skills]')).toContain('SKILL がありません');
    // システムを選ばなければ指定なし
    c.patch({ question: 'q' });
    await c.save();
    expect(admin['createEvalCase']).toHaveBeenCalledWith({ question: 'q', system: null, skills: [], phrases: [], memo: '' });
    c.edit({ id: 1, question: 'q', system: null, skills: [], phrases: [], memo: '', createdAt: at, updatedAt: at });
    expect(c.form()!.system).toBe('');
  });
});
