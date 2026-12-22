import { AgentError } from '../src/services/agent/agent-runner';
import { EVAL_RUNS_KEEP, judgeEval } from '../src/services/eval.service';
import { login, setup, type TestCtx } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

describe('確認用の質問集 API(質問の管理)', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
    t.c.settings.update({ app: { systems: ['system1'] } });
  });
  const post = (body: object) => a.agent.post('/api/admin/eval/cases').set('x-xsrf-token', a.xsrf).send(body);
  const put = (id: number | string, body: object) => a.agent.put(`/api/admin/eval/cases/${id}`).set('x-xsrf-token', a.xsrf).send(body);
  const del = (id: number | string) => a.agent.delete(`/api/admin/eval/cases/${id}`).set('x-xsrf-token', a.xsrf);
  const audits = () =>
    t.c.repos.audit
      .list(50)
      .filter((l) => l.action.startsWith('eval_case_'))
      .map((l) => [l.action, JSON.parse(l.detail!)])
      .reverse();

  it('登録・一覧・変更・削除ができ、前後の空白と空・重複の語句を除く。監査ログに残る', async () => {
    const created = await post({
      question: '  ログの場所は？ ',
      system: 'system1',
      skills: ['knowledge-search', 'knowledge-search'],
      phrases: [' /var/log ', '', '/var/log', 'ログ'],
      memo: ' 基本 ',
    });
    expect(created.status).toBe(201);
    expect(created.body.case).toMatchObject({
      question: 'ログの場所は？',
      system: 'system1',
      skills: ['knowledge-search'],
      phrases: ['/var/log', 'ログ'],
      memo: '基本',
    });
    const id = created.body.case.id as number;
    const second = await post({ question: '二つ目' });
    expect(second.body.case).toMatchObject({ system: null, skills: [], phrases: [], memo: '' });

    const list = await a.agent.get('/api/admin/eval/cases');
    expect(list.body.cases.map((c: { question: string }) => c.question)).toEqual(['ログの場所は？', '二つ目']);

    const updated = await put(id, { question: '変更後', system: null, phrases: ['x'] });
    expect(updated.status).toBe(200);
    expect(updated.body.case).toMatchObject({ id, question: '変更後', system: null, skills: [], phrases: ['x'], memo: '' });
    expect(updated.body.case.createdAt).toBe(created.body.case.createdAt);

    expect((await del(id)).body).toEqual({ ok: true });
    expect((await a.agent.get('/api/admin/eval/cases')).body.cases).toHaveLength(1);
    expect(audits()).toEqual([
      ['eval_case_created', { id }],
      ['eval_case_created', { id: second.body.case.id }],
      ['eval_case_updated', { id }],
      ['eval_case_deleted', { id }],
    ]);
  });

  it('入力の誤りは 400、ない質問は 404 を返す', async () => {
    const blank = await post({ question: '   ' });
    expect(blank.status).toBe(400);
    expect(blank.body.error.details).toEqual([{ path: 'question', message: '質問を入力してください' }]);
    expect((await post({ question: 'q', system: 'nope' })).status).toBe(400);
    expect((await post({ question: 'q', skills: ['../x'] })).status).toBe(400);
    expect((await post({ question: 'q', phrases: Array.from({ length: 11 }, (_, i) => `p${i}`) })).status).toBe(400);
    expect((await post({ question: 'q', phrases: ['x'.repeat(201)] })).status).toBe(400);
    expect((await post({ question: 'q', extra: 1 })).status).toBe(400);
    expect((await put('abc', { question: 'q' })).status).toBe(400);
    expect((await put(999, { question: 'q' })).status).toBe(404);
    expect((await del(999)).status).toBe(404);
    expect(t.c.repos.evals.countCases()).toBe(0);
  });

  it('質問は 100 件まで', async () => {
    for (let i = 0; i < 100; i++) t.c.repos.evals.createCase({ question: `q${i}`, system: null, skills: [], phrases: [], memo: '' });
    const r = await post({ question: 'over' });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toBe('確認用の質問は 100 件までです');
  });

  it('管理者以外は使えない', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get('/api/admin/eval/cases')).status).toBe(403);
  });
});

describe('確認用の質問集 API(まとめての実行)', () => {
  let t: TestCtx;
  let a: Agent;
  const block = (o: unknown) => '```knowledge-compass\n' + JSON.stringify(o) + '\n```';
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
    t.c.settings.update({ llm: { model: 'base', models: ['fast'] }, app: { systems: ['sys1'] } });
    t.c.workspace.sync(t.c.settings.get());
  });
  const addCase = (question: string, extra: { system?: string | null; skills?: string[]; phrases?: string[] } = {}) =>
    t.c.repos.evals.createCase({ question, system: extra.system ?? null, skills: extra.skills ?? [], phrases: extra.phrases ?? [], memo: '' });
  const start = (body: object = {}) => a.agent.post('/api/admin/eval/runs').set('x-xsrf-token', a.xsrf).send(body);
  const stop = (id: number | string) => a.agent.post(`/api/admin/eval/runs/${id}/stop`).set('x-xsrf-token', a.xsrf);
  const runAudits = () =>
    t.c.repos.audit
      .list(50)
      .filter((l) => l.action.startsWith('eval_run_'))
      .map((l) => [l.action, JSON.parse(l.detail!)])
      .reverse();

  it('登録順に保存済みの設定で実行し、合否と結果・版・モデルを残す', async () => {
    const c1 = addCase('ログの場所は？', { system: 'sys1', skills: ['knowledge-search'], phrases: ['/VAR/log ', '保存'] });
    const c2 = addCase('どれ？', { phrases: ['選んで', 'B案'] });
    addCase('失敗', { skills: ['knowledge-search'], phrases: ['x'] });
    const version = t.c.repos.agentHistory.latest()!.id;
    t.runner.impl = async (input) => {
      if (input.prompt.includes('ログの場所')) {
        input.onProgress('検索中');
        return { text: `ログは /var/log にあります\n${block({ routes: [{ system: 'sys1', agent: 'knowledge-search' }] })}` };
      }
      if (input.prompt.includes('どれ')) return { text: block({ clarify: { question: '選んでください', options: ['A案', 'b案'] } }) };
      throw new AgentError('AI が応答しません');
    };
    const r = await start({ model: 'fast' });
    expect(r.status).toBe(201);
    expect(r.body.run).toMatchObject({ status: 'running', total: 3, passed: 0, done: 0, model: 'fast', agentVersion: version, userName: expect.any(String) });
    const id = r.body.run.id as number;
    await t.c.evals.whenIdle();
    expect(t.runner.inputs[0].prompt).toContain('「sys1」を指定');
    expect(t.runner.inputs.every((i) => i.model === 'fast')).toBe(true);

    const run = (await a.agent.get(`/api/admin/eval/runs/${id}`)).body.run;
    expect(run).toMatchObject({ id, status: 'done', total: 3, passed: 1, done: 3, current: null, finishedAt: expect.any(String) });
    expect(run.results).toEqual([
      expect.objectContaining({
        caseId: c1.id,
        question: 'ログの場所は？',
        system: 'sys1',
        passed: false,
        missingSkills: [],
        missingPhrases: ['保存'],
        routes: [{ system: 'sys1', agent: 'knowledge-search' }],
        clarify: null,
        error: null,
        durationMs: expect.any(Number),
      }),
      expect.objectContaining({ caseId: c2.id, passed: true, clarify: { question: '選んでください', options: ['A案', 'b案'] } }),
      expect.objectContaining({
        passed: false,
        missingSkills: ['knowledge-search'],
        missingPhrases: ['x'],
        content: '',
        routes: [],
        error: 'AI が応答しません',
        durationMs: 0,
      }),
    ]);
    // 質問を変えても消しても結果は残る
    t.c.repos.evals.deleteCase(c1.id);
    expect((await a.agent.get(`/api/admin/eval/runs/${id}`)).body.run.results).toHaveLength(3);
    expect((await a.agent.get('/api/admin/eval/runs')).body.runs).toEqual([expect.objectContaining({ id, status: 'done', passed: 1 })]);
    expect(runAudits()).toEqual([
      ['eval_run_started', { id, model: 'fast', total: 3, agentVersion: version }],
      ['eval_run_finished', { id, status: 'done', passed: 1, total: 3 }],
    ]);
    // 会話・統計には残さない
    expect(t.c.db.prepare('SELECT COUNT(*) AS n FROM answer_stats').get()).toEqual({ n: 0 });
    expect((await a.agent.get('/api/sessions')).body.sessions).toEqual([]);
  });

  it('実行中は今の質問を返し、2 つ目の実行は 409。止めると止めた質問の結果は残さない', async () => {
    addCase('一つ目');
    addCase('二つ目');
    addCase('三つ目');
    let release!: () => void;
    t.runner.impl = async (input) => {
      if (input.prompt.includes('一つ目')) return { text: 'ok' };
      await new Promise<void>((resolve, reject) => {
        release = resolve;
        input.signal!.addEventListener('abort', () => reject(new AgentError('中止しました')));
      });
      return { text: 'late' };
    };
    const id = (await start()).body.run.id as number;
    await new Promise((r) => setTimeout(r, 50));
    expect(release).toBeDefined();
    const mid = (await a.agent.get(`/api/admin/eval/runs/${id}`)).body.run;
    expect(mid).toMatchObject({ status: 'running', done: 1, current: { index: 1, question: '二つ目' }, model: 'base' });
    const dup = await start();
    expect(dup.status).toBe(409);
    expect((await stop(id)).body.run.id).toBe(id);
    await t.c.evals.whenIdle();
    const run = (await a.agent.get(`/api/admin/eval/runs/${id}`)).body.run;
    expect(run).toMatchObject({ status: 'aborted', done: 1, passed: 1, current: null });
    expect(runAudits()[1]).toEqual(['eval_run_finished', { id, status: 'aborted', passed: 1, total: 3 }]);
    // 終わった実行を止めても何もしない
    expect((await stop(id)).status).toBe(200);
    expect(t.c.repos.evals.findRun(id)!.status).toBe('aborted');
  });

  it('次の質問の前に止められていれば、そこで止める', async () => {
    addCase('一つ目');
    addCase('二つ目');
    t.runner.impl = async () => {
      void t.c.evals.stopRun(t.c.repos.evals.listRuns()[0].id);
      return { text: 'ok' };
    };
    const id = (await start()).body.run.id as number;
    await t.c.evals.whenIdle();
    expect(t.c.repos.evals.findRun(id)).toMatchObject({ status: 'aborted', done: 1 });
    expect(t.runner.inputs).toHaveLength(1);
  });

  it('使えなくなったシステムの質問はエラーの結果にし、想定外のエラーは中身を出さない', async () => {
    addCase('q1', { system: 'gone' });
    addCase('q2');
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    t.runner.impl = async () => {
      throw new Error('boom');
    };
    await start();
    await t.c.evals.whenIdle();
    const run = t.c.evals.getRun(t.c.repos.evals.listRuns()[0].id);
    expect(run.results.map((r) => r.error)).toEqual(['指定できないシステムです', '内部エラーが発生しました']);
    expect(t.runner.inputs).toHaveLength(1);
    // 結果の書き込みに失敗したら中止にする
    jest.spyOn(t.c.repos.evals, 'addResult').mockImplementation(() => {
      throw new Error('db');
    });
    await start();
    await t.c.evals.whenIdle();
    expect(t.c.repos.evals.listRuns()[0]).toMatchObject({ status: 'aborted', done: 0 });
    expect(spy).toHaveBeenCalledWith('[eval] unexpected error', expect.any(Error));
    spy.mockRestore();
  });

  it(`入力の誤り・質問がない・ない実行。実行は新しいものから ${EVAL_RUNS_KEEP} 回を残す`, async () => {
    expect((await start()).body.error).toMatchObject({ code: 'VALIDATION', message: '確認用の質問を登録してください' });
    addCase('q');
    expect((await start({ model: 'none' })).status).toBe(400);
    expect((await start({ extra: 1 })).status).toBe(400);
    expect((await a.agent.get('/api/admin/eval/runs/999')).status).toBe(404);
    expect((await a.agent.get('/api/admin/eval/runs/x')).status).toBe(400);
    expect((await stop(999)).status).toBe(404);
    t.runner.impl = async () => ({ text: 'ok' });
    t.c.db.prepare('DELETE FROM agent_versions').run();
    const ids: number[] = [];
    for (let i = 0; i < EVAL_RUNS_KEEP + 2; i++) {
      ids.push((await start()).body.run.id as number);
      await t.c.evals.whenIdle();
    }
    const runs = (await a.agent.get('/api/admin/eval/runs')).body.runs as Array<{ id: number; agentVersion: number | null }>;
    expect(runs.map((r) => r.id)).toEqual(ids.slice(2).reverse());
    expect(runs[0].agentVersion).toBeNull();
    expect(t.c.db.prepare('SELECT COUNT(*) AS n FROM eval_results').get()).toEqual({ n: EVAL_RUNS_KEEP });
  });

  it('起動時に実行中のまま残った実行を中断にする', async () => {
    const id = t.c.repos.evals.createRun({ userId: 1, agentVersion: null, model: 'm', total: 1 }, EVAL_RUNS_KEEP);
    expect(t.c.evals.recoverInterrupted()).toBe(1);
    expect(t.c.repos.evals.findRun(id)).toMatchObject({ status: 'interrupted', finished_at: expect.any(String) });
    await t.c.evals.whenIdle();
  });

  it('管理者以外は使えない', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get('/api/admin/eval/runs')).status).toBe(403);
    expect((await b.agent.post('/api/admin/eval/runs').set('x-xsrf-token', b.xsrf).send({})).status).toBe(403);
  });
});

describe('judgeEval', () => {
  it('SKILL は経路、語句は本文と確認の問い・選択肢を大文字小文字を区別せずに見る。エラーは不合格', () => {
    expect(judgeEval({ skills: [], phrases: [] }, { content: '', routes: [], clarify: null })).toEqual({ passed: true, missingSkills: [], missingPhrases: [] });
    expect(
      judgeEval(
        { skills: ['a', 'b'], phrases: ['Hello', 'opt2', 'none'] },
        { content: 'hello', routes: [{ system: 's', agent: 'a' }], clarify: { question: 'q', options: ['OPT1', 'OPT2'] } },
      ),
    ).toEqual({ passed: false, missingSkills: ['b'], missingPhrases: ['none'] });
    expect(judgeEval({ skills: ['a'], phrases: ['p'] }, null)).toEqual({ passed: false, missingSkills: ['a'], missingPhrases: ['p'] });
  });
});
