import { AppError } from '../src/errors';
import { NO_MODEL_MESSAGE } from '../src/services/settings.service';
import request from 'supertest';
import { login, setup, type TestCtx } from './helpers';

describe('改善案の自動作成', () => {
  let t: TestCtx;
  let clock: Date;
  beforeEach(async () => {
    clock = new Date(2026, 11, 17, 2, 0, 0);
    t = await setup({}, { now: () => clock });
  });

  /** フィードバックを直接加える(ID を返す) */
  function addFeedback(question: string, status: 'open' | 'done' = 'open', at = '2026-12-16T00:00:00.000Z'): number {
    const r = t.c.db
      .prepare("INSERT INTO feedback (rating, memo, question, answer, status, created_at, updated_at) VALUES ('bad', 'メモ', ?, 'a', ?, ?, ?)")
      .run(question, status, at, at);
    return Number(r.lastInsertRowid);
  }
  const enable = (extra: object = {}): void => {
    t.c.settings.update({ improvement: { autoEnabled: true, autoTime: '03:00', ...extra } });
  };
  const at = (h: number, m = 0): void => {
    clock = new Date(2026, 11, 17, h, m, 0);
  };

  it('既定は無効で、時刻を過ぎても作らない。設定の時刻の書式は検証する', async () => {
    addFeedback('q');
    expect(t.c.settings.get().improvement).toEqual({ autoEnabled: false, autoTime: '03:00', autoModel: null });
    at(4);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()).toEqual([]);
    expect(() => t.c.settings.update({ improvement: { autoTime: '25:00' } })).toThrow('設定値が不正です');
  });

  it('時刻の前は作らず、時刻を過ぎたら未対応のフィードバックを古い順に 20 件まで使って 1 日 1 回だけ作る', async () => {
    const ids = Array.from({ length: 22 }, (_, i) => addFeedback(`q${i}`, 'open', `2026-12-16T00:${String(i).padStart(2, '0')}:00.000Z`));
    addFeedback('done', 'done');
    enable();
    at(2, 59);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()).toHaveLength(0);
    at(3, 0);
    await t.c.autoProposals.tick();
    await t.c.autoProposals.tick();
    const list = t.c.autoProposals.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ trigger: 'schedule', status: 'open', error: null, feedbackIds: ids.slice(0, 20) });
    expect(list[0].summary).toContain('20 件');
    expect(list[0].changeCount).toBeGreaterThan(0);
    // 次の日は、まだ使っていない分だけ
    clock = new Date(2026, 11, 18, 3, 0, 0);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()[0].feedbackIds).toEqual(ids.slice(20));
    // AGENT 設定もフィードバックの状態も変えない
    expect(t.c.workspace.getAgentsMd()).not.toContain('フィードバックからの補足');
    expect(t.c.repos.feedback.statusOf([ids[0]]).get(ids[0])).toBe('open');
    expect(t.c.repos.audit.list(10).find((l) => l.action === 'feedback_proposal_auto')).toMatchObject({
      user_id: null,
      detail: expect.stringContaining('"failed":false'),
    });
  });

  it('理由を付けて採用しなかった改善案は「不採用」になり、理由を削除すると元の状態に戻る', async () => {
    addFeedback('q');
    const item = (await t.c.autoProposals.run('manual', null))!;
    const rid = t.c.repos.rejections.add({ userId: t.c.repos.users.list()[0].id, autoId: item.id, reason: '合わない', summary: 's', changes: [] });
    // フィードバックが未対応のうちは未確認のまま
    expect(t.c.autoProposals.get(item.id)).toMatchObject({ status: 'open', rejectionReason: '合わない' });
    t.c.repos.feedback.setStatus(item.feedbackIds, 'done');
    expect(t.c.autoProposals.get(item.id)).toMatchObject({ status: 'rejected', rejectionReason: '合わない' });
    t.c.repos.rejections.delete(rid);
    expect(t.c.autoProposals.get(item.id)).toMatchObject({ status: 'done', rejectionReason: null });
  });

  it('対象がなければ作らず、その日は済んだものとする(後でフィードバックが来ても、その日は作らない)', async () => {
    enable();
    at(5);
    await t.c.autoProposals.tick();
    addFeedback('q');
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()).toHaveLength(0);
    clock = new Date(2026, 11, 18, 5, 0, 0);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()).toHaveLength(1);
  });

  it('失敗は理由を残し、その日はもう作らず、使ったフィードバックは次の回の対象に残る', async () => {
    const id = addFeedback('q');
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    enable();
    t.llm.chatImpl = () => {
      throw new Error('接続できません');
    };
    at(4);
    await t.c.autoProposals.tick();
    await t.c.autoProposals.tick();
    let [item] = t.c.autoProposals.list();
    expect(t.c.autoProposals.list()).toHaveLength(1);
    expect(item).toMatchObject({ status: 'failed', summary: null, changeCount: 0, feedbackIds: [id] });
    expect(item.error).toContain('接続できません');
    expect(t.c.autoProposals.get(item.id).proposal).toBeNull();
    expect(t.c.repos.audit.list(10).find((l) => l.action === 'feedback_proposal_auto')?.detail).toContain('"failed":true');
    // 次の日に出力を読めなければ、また失敗。読めれば成功し、同じフィードバックを使う
    t.llm.chatImpl = () => 'JSON ではない';
    clock = new Date(2026, 11, 18, 4, 0, 0);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()[0]).toMatchObject({ status: 'failed', feedbackIds: [id] });
    t.llm.chatImpl = () => '{"summary":"要約","changes":[]}';
    clock = new Date(2026, 11, 19, 4, 0, 0);
    await t.c.autoProposals.tick();
    [item] = t.c.autoProposals.list();
    expect(item).toMatchObject({ status: 'open', summary: '要約', feedbackIds: [id] });
  });

  it('選べないモデルの指定は失敗として残す。選べるモデルならそれを使う', async () => {
    addFeedback('q');
    enable({ autoModel: 'nope' });
    at(4);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()[0]).toMatchObject({ status: 'failed', model: 'nope', error: 'モデル nope は選択可能ではありません' });
    t.c.settings.update({ llm: { models: ['big'] }, improvement: { autoModel: 'big' } });
    clock = new Date(2026, 11, 18, 4, 0, 0);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()[0]).toMatchObject({ status: 'open', model: 'big' });
  });

  it('既定のモデルが設定されていなければ、その理由で失敗として残す', async () => {
    addFeedback('q');
    enable({ autoModel: null });
    t.c.settings.update({ llm: { model: '' } });
    at(4);
    await t.c.autoProposals.tick();
    expect(t.c.autoProposals.list()[0]).toMatchObject({ status: 'failed', error: NO_MODEL_MESSAGE });
  });

  it('作成中の再実行は拒み、モデル以外の検証エラーは理由をそのまま残す', async () => {
    addFeedback('q');
    const first = t.c.autoProposals.run('manual', 1);
    await expect(t.c.autoProposals.run('manual', 1)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await first)!.status).toBe('open');
    addFeedback('r');
    jest.spyOn(t.c.improvement, 'propose').mockRejectedValueOnce(new AppError('VALIDATION', '対象がありません'));
    expect((await t.c.autoProposals.run('manual', 1))!.error).toBe('対象がありません');
  });

  it('状態: 使ったフィードバックがすべて対応済み・削除済みなら対応済み。30 件を超えたら古いものを消す', async () => {
    const a = addFeedback('a');
    const b = addFeedback('b');
    const item = (await t.c.autoProposals.run('manual', 1))!;
    expect(item.status).toBe('open');
    t.c.repos.feedback.setStatus([a], 'done');
    expect(t.c.autoProposals.get(item.id).status).toBe('open');
    t.c.repos.feedback.delete(b);
    expect(t.c.autoProposals.get(item.id).status).toBe('done');
    for (let i = 0; i < 31; i++) {
      addFeedback(`n${i}`);
      await t.c.autoProposals.run('manual', 1);
    }
    expect(t.c.autoProposals.list()).toHaveLength(30);
    expect(() => t.c.autoProposals.get(item.id)).toThrow('改善案が見つかりません');
  });

  it('スケジューラは起動時に確かめ、止められ、確かめの失敗はログに出す', async () => {
    jest.useFakeTimers();
    const err = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      addFeedback('q');
      enable();
      at(4);
      const stop = t.c.autoProposals.startScheduler();
      await jest.advanceTimersByTimeAsync(0);
      expect(t.c.autoProposals.list()).toHaveLength(1);
      jest.spyOn(t.c.autoProposals, 'tick').mockRejectedValue(new Error('x'));
      await jest.advanceTimersByTimeAsync(60_000);
      expect(err).toHaveBeenCalledWith('[auto-proposal] failed', expect.any(Error));
      stop();
    } finally {
      err.mockRestore();
      jest.useRealTimers();
    }
  });

  describe('API', () => {
    it('一覧・1 件・今すぐの作成を管理者に返し、対象がなければ null、ないものは 404', async () => {
      const { agent, xsrf } = await login(t.app);
      const run = (): ReturnType<typeof agent.post> => agent.post('/api/admin/feedback/auto-proposals/run').set('x-xsrf-token', xsrf);
      expect((await run().expect(200)).body.item).toBeNull();
      addFeedback('q');
      const made = (await run().expect(200)).body.item;
      expect(made).toMatchObject({ trigger: 'manual', status: 'open' });
      expect(made.proposal.changes[0].path).toBe('AGENTS.md');
      expect((await agent.get('/api/admin/feedback/auto-proposals').expect(200)).body.items.map((i: { id: number }) => i.id)).toEqual([made.id]);
      expect((await agent.get(`/api/admin/feedback/auto-proposals/${made.id}`).expect(200)).body.item.id).toBe(made.id);
      await agent.get('/api/admin/feedback/auto-proposals/999').expect(404);
      expect(t.c.repos.audit.list(10).find((l) => l.action === 'feedback_proposal_auto')?.user_id).not.toBeNull();
      await request(t.app).get('/api/admin/feedback/auto-proposals').expect(401);
    });
  });
});
