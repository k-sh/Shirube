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
