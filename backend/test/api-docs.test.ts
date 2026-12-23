import { login, setup, type TestCtx } from './helpers';

describe('ガイドの表示(admin-view 要件 32.1)', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  it('管理者は 2 つのガイドを読める。ほかの名前は 404', async () => {
    const admin = await login(t.app);
    expect((await admin.agent.get('/api/admin/docs/harness')).body.content).toContain('# ハーネス設計ガイド');
    expect((await admin.agent.get('/api/admin/docs/admin')).body.content).toContain('## 環境変数');
    for (const id of ['user-guide', 'constructor', '..%2Fpackage.json']) expect((await admin.agent.get(`/api/admin/docs/${id}`)).status).toBe(404);
  });

  it('管理者でなければ読めない', async () => {
    const admin = await login(t.app);
    const body = { username: 'alice', displayName: 'A', password: 'alicepass1', role: 'user' };
    await admin.agent.post('/api/admin/users').set('x-xsrf-token', admin.xsrf).send(body).expect(201);
    const user = await login(t.app, 'alice', 'alicepass1');
    expect((await user.agent.get('/api/admin/docs/harness')).status).toBe(403);
    expect((await user.agent.get('/api/admin/docs/admin')).status).toBe(403);
  });
});
