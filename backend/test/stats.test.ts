import { AgentError } from '../src/services/agent/agent-runner';
import { summarizeDurations } from '../src/services/stats.service';
import { login, parseSse, setup, type TestCtx } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

async function newSession(a: Agent): Promise<string> {
  return (await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send({})).body.session.id as string;
}
async function ask(a: Agent, sid: string, content: string) {
  const r = await a.agent.post(`/api/sessions/${sid}/messages`).set('x-xsrf-token', a.xsrf).send({ content });
  return (parseSse(r.text).find((e) => e.event === 'assistant_message')!.data.message as { id: number }).id;
}
const routed = (agent: string, system = 'system1') => `答え\n\n\`\`\`knowledge-compass\n{"routes":[{"system":"${system}","agent":"${agent}"}]}\n\`\`\``;

describe('統計用の記録', () => {
  let t: TestCtx;
  let a0: Agent;
  beforeEach(async () => {
    t = await setup();
    t.c.settings.update({ app: { systems: ['system1'] } });
    a0 = await login(t.app);
  });

  it('AGENT 設定の版: 実行を始めたときの最新の版を残す(実行中の保存で変わらない)。遮断は残さない。フィードバックへ写し、付け直しで変えない', async () => {
    const sid = await newSession(a0);
    const v1 = t.c.repos.agentHistory.latest()!.id;
    t.runner.impl = async () => {
      // 実行中に設定が保存されても、始めたときの版のまま
      t.c.workspace.setAgentsMd('# 途中で変更');
      t.c.agentHistory.record(1, 'agents_md_saved', { path: 'AGENTS.md' });
      return { text: routed('knowledge-search') };
    };
    const m1 = await ask(a0, sid, 'q1');
    const v2 = t.c.repos.agentHistory.latest()!.id;
    expect(v2).toBeGreaterThan(v1);
    t.runner.impl = async () => {
      throw new AgentError('失敗');
    };
    const m2 = await ask(a0, sid, 'q2');
    await ask(a0, sid, 'sudo rm -rf /');
    expect(t.c.repos.answerStats.listSince('').map((r) => r.agent_version)).toEqual([v1, v2, null]);

    // 版が 1 つもなければ記録なし
    t.c.db.prepare('DELETE FROM agent_versions').run();
    t.runner.impl = async () => ({ text: routed('knowledge-search') });
    await ask(a0, sid, 'q4');
    expect(t.c.repos.answerStats.listSince('').map((r) => r.agent_version)).toEqual([v1, v2, null, null]);

    const fb = (mid: number, rating: string) => a0.agent.put(`/api/sessions/${sid}/messages/${mid}/feedback`).set('x-xsrf-token', a0.xsrf).send({ rating });
    await fb(m1, 'good').expect(200);
    t.c.agentHistory.record(1, 'agents_md_saved', { path: 'AGENTS.md' });
    await fb(m1, 'bad').expect(200);
    expect(t.c.repos.feedback.findByMessage(m1)).toMatchObject({ rating: 'bad', agent_version: v1 });
    // 遮断・エラーには付けられないが、版の記録のない回答(この機能より前)は null で写す
    t.c.db.prepare('UPDATE answer_stats SET agent_version = NULL WHERE message_id = ?').run(m2);
    expect(t.c.repos.answerStats.findByMessage(999)).toBeUndefined();
    t.c.db.prepare('UPDATE answer_stats SET agent_version = NULL WHERE message_id = ?').run(m1);
    t.c.db.prepare('DELETE FROM feedback').run();
    await fb(m1, 'good').expect(200);
    expect(t.c.repos.feedback.findByMessage(m1)!.agent_version).toBeNull();
  });

  it('正常・確認・エラー・遮断の回答で記録を残し、本文を含めず、会話とアカウントを削除しても残る', async () => {
    const bobId = t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' }).id;
    const b = await login(t.app, 'bob', 'password1');
    const sid = await newSession(b);
    await b.agent.patch(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf).send({ system: 'system1' });
    t.runner.impl = async () => ({ text: routed('knowledge-search') });
    const m1 = await ask(b, sid, '秘密の質問');
    t.runner.impl = async () => ({ text: '```knowledge-compass\n{"clarify":{"question":"どれ?","options":["a","b"]}}\n```' });
    await ask(b, sid, 'q2');
    t.runner.impl = async () => {
      throw new AgentError('失敗');
    };
    await ask(b, sid, 'q3');
    await ask(b, sid, 'sudo rm -rf /');

    const rows = t.c.repos.answerStats.listSince('');
    expect(rows.map((r) => [r.status, r.clarify, r.system, r.user_id])).toEqual([
      ['ok', 0, 'system1', bobId],
      ['ok', 1, 'system1', bobId],
      ['error', 0, 'system1', bobId],
      ['blocked', 0, 'system1', bobId],
    ]);
    expect(rows[0]).toMatchObject({ message_id: m1, model: expect.any(String), duration_ms: expect.any(Number) });
    expect(JSON.parse(rows[0].routes!)).toEqual([{ system: 'system1', agent: 'knowledge-search' }]);
    expect(rows[3].model).toBeNull();
    // 本文は持たない
    expect(JSON.stringify(rows)).not.toContain('秘密');
    expect(Object.keys(rows[0]).sort()).toEqual([
      'agent_version',
      'clarify',
      'created_at',
      'duration_ms',
      'id',
      'message_id',
      'model',
      'routes',
      'status',
      'subagents',
      'system',
      'user_id',
    ]);

    // 会話・アカウントを削除しても残る
    await b.agent.delete(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf).expect(200);
    t.c.userAdmin.delete(1, bobId);
    const after = t.c.repos.answerStats.listSince('');
    expect(after).toHaveLength(4);
    expect(after.every((r) => r.message_id === null && r.user_id === null)).toBe(true);
    // 日時で絞り込める
    expect(t.c.repos.answerStats.listSince('9999')).toEqual([]);
  });
});

describe('利用状況の統計 API', () => {
  let t: TestCtx;
  const now = new Date('2026-03-10T12:00:00.000Z');
  beforeEach(async () => {
    t = await setup({}, { now: () => now });
  });
  const addStat = (r: { at: string; status?: string; clarify?: 0 | 1; model?: string | null; routes?: unknown; ms?: number | null; user?: number | null }) =>
    t.c.db
      .prepare('INSERT INTO answer_stats (user_id, status, clarify, model, system, routes, duration_ms, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)')
      .run(
        r.user === undefined ? 1 : r.user,
        r.status ?? 'ok',
        r.clarify ?? 0,
        r.model ?? null,
        r.routes === undefined ? null : JSON.stringify(r.routes),
        r.ms === undefined ? null : r.ms,
        r.at,
      );
  const addFeedback = (rating: 'good' | 'bad', at: string, routes: string | null) =>
    t.c.db
      .prepare(
        "INSERT INTO feedback (message_id, user_id, rating, memo, question, system, answer, thoughts, routes, model, status, created_at, updated_at) VALUES (NULL, NULL, ?, '', 'q', NULL, 'a', NULL, ?, NULL, 'open', ?, ?)",
      )
      .run(rating, routes, at, at);

  it('期間・時差で区切って、合計・時間・状態・日ごと・SKILL・経路なし・システム・モデルを集計する', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    // 期間の前(JST の 3/4 0 時より前)
    addStat({ at: '2026-03-03T14:59:59.999Z', ms: 99999, model: 'm1' });
    addFeedback('good', '2026-03-03T14:59:59.999Z', null);
    // JST 3/4 0:00。同じスキル・システムが 2 段にあっても 1 回
    addStat({
      at: '2026-03-03T15:00:00.000Z',
      model: 'm1',
      ms: 1000,
      routes: [
        { system: 'system1', agent: 'knowledge-search' },
        { system: 'system1', environment: '本番', agent: 'knowledge-search' },
      ],
    });
    // JST 3/10 1:00 の確認(経路なし)
    addStat({ at: '2026-03-09T16:00:00.000Z', clarify: 1, model: 'm1', ms: 3000, user: 2 });
    // 削除されたアカウントの遮断
    addStat({ at: '2026-03-10T01:00:00.000Z', status: 'blocked', ms: 10, user: null });
    // 削除されたスキルのエラー(空の項目は数えない)
    addStat({
      at: '2026-03-10T02:00:00.000Z',
      status: 'error',
      model: 'm2',
      routes: [
        { system: 'system2', agent: 'old-skill' },
        { system: '', agent: '' },
      ],
    });
    addFeedback('good', '2026-03-04T00:00:00.000Z', JSON.stringify([{ system: 'system1', agent: 'knowledge-search' }]));
    addFeedback('bad', '2026-03-10T03:00:00.000Z', null);
    addFeedback('bad', '2026-03-10T04:00:00.000Z', '{"a":1}');
    addFeedback('bad', '2026-03-10T05:00:00.000Z', 'not json');

    const a = await login(t.app);
    const r = await a.agent.get('/api/admin/stats?days=7&tz=-540');
    expect(r.status).toBe(200);
    const s = r.body.stats;
    expect(s.period).toEqual({ days: 7, from: '2026-03-03T15:00:00.000Z', to: '2026-03-10T12:00:00.000Z', tzOffsetMinutes: -540 });
    expect(s.summary).toEqual({
      questions: 4,
      users: 2,
      durationMs: { avg: 1337, median: 1000, p90: 3000, count: 3 },
      status: { ok: 1, clarify: 1, blocked: 1, error: 1 },
      feedback: { good: 1, bad: 3 },
    });
    expect(s.daily.map((d: { date: string }) => d.date)).toEqual([
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
    expect(s.daily[0]).toEqual({ date: '2026-03-04', questions: 1, avgDurationMs: 1000, good: 1, bad: 0 });
    expect(s.daily[1]).toEqual({ date: '2026-03-05', questions: 0, avgDurationMs: null, good: 0, bad: 0 });
    expect(s.daily[6]).toEqual({ date: '2026-03-10', questions: 3, avgDurationMs: 1505, good: 0, bad: 3 });

    const registered = t.c.workspace.listSkills().map((x) => x.name);
    expect(registered).toContain('knowledge-search');
    expect(s.skills.slice(0, 2)).toEqual([
      { name: 'knowledge-search', registered: true, uses: 1, avgDurationMs: 1000, good: 1, bad: 0 },
      { name: 'old-skill', registered: false, uses: 1, avgDurationMs: null, good: 0, bad: 0 },
    ]);
    // 登録済みで使われていないスキルも 0 回で入る
    const rest = s.skills.slice(2);
    expect(rest.map((x: { name: string }) => x.name)).toEqual(registered.filter((n) => n !== 'knowledge-search').sort((x, y) => x.localeCompare(y)));
    expect(rest.every((x: { uses: number; registered: boolean }) => x.uses === 0 && x.registered)).toBe(true);
    expect(s.noRoute).toEqual({ uses: 1, good: 0, bad: 3 });
    expect(s.systems).toEqual([
      { name: 'system1', uses: 1 },
      { name: 'system2', uses: 1 },
    ]);
    expect(s.models).toEqual([
      { name: 'm1', uses: 2, avgDurationMs: 2000 },
      { name: 'm2', uses: 1, avgDurationMs: null },
    ]);
  });

  it('既定は 30 日・時差 0。記録がなければ 0 と null', async () => {
    const a = await login(t.app);
    const s = (await a.agent.get('/api/admin/stats')).body.stats;
    expect(s.period).toMatchObject({ days: 30, from: '2026-02-09T00:00:00.000Z', tzOffsetMinutes: 0 });
    expect(s.daily).toHaveLength(30);
    expect(s.summary).toMatchObject({ questions: 0, users: 0, durationMs: { avg: null, median: null, p90: null, count: 0 } });
    // 時差が正(UTC より遅い地域)でも日を区切れる
    const w = (await a.agent.get('/api/admin/stats?days=90&tz=300')).body.stats;
    expect(w.period.from).toBe('2025-12-11T05:00:00.000Z');
    expect(w.daily).toHaveLength(90);
    expect(w.daily[89].date).toBe('2026-03-10');
  });

  it('期間・時差の誤りは 400、管理者以外は 403', async () => {
    const a = await login(t.app);
    for (const q of ['days=10', 'days=abc', 'tz=841', 'tz=-841', 'tz=1.5']) expect((await a.agent.get(`/api/admin/stats?${q}`)).status).toBe(400);
    expect((await a.agent.get('/api/admin/stats?days=90&tz=840')).status).toBe(200);
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get('/api/admin/stats')).status).toBe(403);
  });
});

describe('summarizeDurations', () => {
  it('平均(四捨五入)・中央値・90 パーセンタイル(順位法)', () => {
    expect(summarizeDurations([])).toEqual({ avg: null, median: null, p90: null, count: 0 });
    expect(summarizeDurations([5])).toEqual({ avg: 5, median: 5, p90: 5, count: 1 });
    expect(summarizeDurations([10, 1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({ avg: 6, median: 5, p90: 9, count: 10 });
  });
});

const db = (t: TestCtx) => (version: number | null, status: string, clarify: 0 | 1, ms: number | null, at: string) =>
  t.c.db
    .prepare('INSERT INTO answer_stats (user_id, status, clarify, duration_ms, agent_version, created_at) VALUES (1, ?, ?, ?, ?, ?)')
    .run(status, clarify, ms, version, at);

describe('AGENT 設定の版ごとの統計', () => {
  it('版ごとの回答・確認・エラー・時間・評価を新しい版から並べ、遮断は数えない。削除済み・記録なし・構成のパス・期間外の除外', async () => {
    const t = await setup({}, { now: () => new Date('2026-03-10T12:00:00.000Z') });
    const hist = t.c.repos.agentHistory;
    const add = (action: string, detail: object | null) =>
      hist.add({ createdAt: `2026-03-0${hist.latest()!.id}T00:00:00.000Z`, userId: 1, action, detail, files: new Map() }, 100);
    const v1 = hist.latest()!.id;
    const v2 = add('agents_md_saved', { path: 'AGENTS.md' });
    const v3 = add('renamed', { from: 'skills/a/x.md', to: 'skills/a/y.md' });
    const ghost = v3 + 50;
    const stat = db(t);
    // [版, 状態, 確認, 時間]
    stat(v1, 'ok', 0, 1000, '2026-03-09T01:00:00.000Z');
    stat(v2, 'ok', 0, 2000, '2026-03-09T02:00:00.000Z');
    stat(v2, 'ok', 1, 4000, '2026-03-09T03:00:00.000Z');
    stat(v2, 'error', 0, null, '2026-03-09T04:00:00.000Z');
    stat(v2, 'blocked', 0, 5, '2026-03-09T05:00:00.000Z');
    stat(v3, 'ok', 0, 500, '2026-03-09T06:00:00.000Z');
    stat(ghost, 'ok', 0, 700, '2026-03-09T07:00:00.000Z');
    stat(null, 'ok', 0, 900, '2026-03-09T08:00:00.000Z');
    stat(v1, 'ok', 0, 99999, '2026-01-01T00:00:00.000Z');
    const fb = (version: number | null, rating: string, at: string) =>
      t.c.db
        .prepare(
          "INSERT INTO feedback (message_id, user_id, rating, memo, question, answer, agent_version, status, created_at, updated_at) VALUES (NULL, NULL, ?, '', 'q', 'a', ?, 'open', ?, ?)",
        )
        .run(rating, version, at, at);
    fb(v2, 'good', '2026-03-09T10:00:00.000Z');
    fb(v2, 'bad', '2026-03-09T11:00:00.000Z');
    fb(v1, 'good', '2026-03-09T12:00:00.000Z');
    fb(v1, 'good', '2026-01-01T00:00:00.000Z');
    fb(null, 'bad', '2026-03-09T13:00:00.000Z');
    // 回答はなくフィードバックだけの版も出す
    fb(ghost + 1, 'good', '2026-03-09T14:00:00.000Z');

    const a = await login(t.app);
    t.c.settings.update({ agent: { configLayout: 'claude-code' } });
    const body = (await a.agent.get('/api/admin/stats?days=30&tz=0').expect(200)).body.stats;
    expect(body.instructions).toBe('CLAUDE.md');
    const { versions } = body;
    expect(versions.map((v: { id: number | null }) => v.id)).toEqual([ghost + 1, ghost, v3, v2, v1, null]);
    const by = (id: number | null) => versions.find((v: { id: number | null }) => v.id === id);
    expect(by(v2)).toMatchObject({
      createdAt: expect.any(String),
      action: 'agents_md_saved',
      deleted: false,
      answers: 3,
      clarify: 1,
      error: 1,
      avgDurationMs: 3000,
      good: 1,
      bad: 1,
    });
    t.c.agentHistory.setNote(v2, '統計に出すメモ');
    expect(
      ((await a.agent.get('/api/admin/stats?days=30&tz=0').expect(200)).body.stats.versions as Array<{ id: number; note: string | null }>).find(
        (v) => v.id === v2,
      )!.note,
    ).toBe('統計に出すメモ');
    expect(by(ghost)).toMatchObject({ note: null });
    expect(by(v1)).toMatchObject({ action: expect.any(String), answers: 1, avgDurationMs: 1000, good: 1, bad: 0 });
    expect(by(v3)).toMatchObject({ action: 'renamed', detail: { from: '.claude/skills/a/x.md', to: '.claude/skills/a/y.md' } });
    expect(by(ghost)).toMatchObject({ createdAt: null, action: null, detail: null, deleted: true, answers: 1, avgDurationMs: 700 });
    expect(by(ghost + 1)).toMatchObject({ deleted: true, answers: 0, avgDurationMs: null, good: 1 });
    expect(by(null)).toMatchObject({ createdAt: null, action: null, deleted: false, answers: 1, avgDurationMs: 900, good: 0, bad: 1 });
  });
});

describe('時計のずれ', () => {
  it('今日より後の日付の記録・評価は合計にだけ入り、日ごとには入らない', async () => {
    const t = await setup({}, { now: () => new Date('2026-03-10T12:00:00.000Z') });
    t.c.db
      .prepare(
        "INSERT INTO answer_stats (user_id, status, clarify, routes, duration_ms, created_at) VALUES (1, 'ok', 0, NULL, 100, '2026-03-11T01:00:00.000Z')",
      )
      .run();
    t.c.db
      .prepare(
        "INSERT INTO feedback (rating, memo, question, answer, status, created_at, updated_at) VALUES ('good', '', 'q', 'a', 'open', '2026-03-11T01:00:00.000Z', '2026-03-11T01:00:00.000Z')",
      )
      .run();
    const s = t.c.stats.compute(7, 0);
    expect(s.summary.questions).toBe(1);
    expect(s.summary.feedback.good).toBe(1);
    expect(s.daily.every((d) => d.questions === 0 && d.good === 0)).toBe(true);
  });
});

describe('現在時刻', () => {
  it('指定がなければ実際の現在時刻で区切る', async () => {
    const t = await setup();
    const before = Date.now();
    const s = t.c.stats.compute(7, 0);
    expect(Date.parse(s.period.to)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(s.period.to)).toBeLessThanOrEqual(Date.now());
  });
});
