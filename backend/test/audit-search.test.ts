import { login, setup, type TestCtx } from './helpers';

describe('監査ログの検索(admin-view 25)', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  const at = (id: number, iso: string): void => {
    t.c.db.prepare('UPDATE audit_logs SET created_at = ? WHERE id = ?').run(iso, id);
  };
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    t = await setup();
    a = await login(t.app);
    t.c.db.prepare('DELETE FROM audit_logs').run();
    const admin = (t.c.db.prepare("SELECT id FROM users WHERE username = 'admin'").get() as { id: number }).id;
    const add = (key: string, user: number | null, action: string, detail: unknown, iso: string): void => {
      t.c.repos.audit.log(user, action, detail);
      ids[key] = (t.c.db.prepare('SELECT MAX(id) AS id FROM audit_logs').get() as { id: number }).id;
      at(ids[key], iso);
    };
    add('a', admin, 'user_created', { username: 'Tanaka', role: 'user' }, '2026-12-01T00:00:00.000Z');
    add('b', admin, 'settings_updated', { sections: ['llm'] }, '2026-12-10T12:00:00.000Z');
    add('c', null, 'login_failed', { username: '100%_ok\\x' }, '2026-12-10T23:59:59.999Z');
    add('d', admin, 'user_created', 'ユーザー　田中  を追加', '2026-12-20T00:00:00.000Z');
    add('e', admin, 'login', undefined, '2026-12-31T00:00:00.000Z');
  });

  const search = async (qs: string): Promise<{ status: number; ids: number[]; total: number; shown: number }> => {
    const r = await a.agent.get(`/api/admin/audit-logs?${qs}`);
    const byId = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));
    return { status: r.status, ids: (r.body.logs ?? []).map((l: { id: number }) => byId[l.id]), total: r.body.total, shown: (r.body.logs ?? []).length };
  };
  const keys = async (qs: string): Promise<string[]> => (await search(qs)).ids as unknown as string[];

  it('条件がなければ新しい順にすべて(従来どおり)、total と操作名の一覧を返す', async () => {
    const r = await a.agent.get('/api/admin/audit-logs');
    expect(r.body.logs.map((l: { id: number }) => l.id)).toEqual([ids['e'], ids['d'], ids['c'], ids['b'], ids['a']]);
    expect(r.body.total).toBe(5);
    expect(r.body.actions).toEqual(['login', 'login_failed', 'settings_updated', 'user_created']);
    expect(r.body.logs[0]).toMatchObject({ username: 'admin', action: 'login', detail: null });
    expect(r.body.logs[2].username).toBeNull();
    expect(t.c.repos.audit.list(2).map((l) => l.id)).toEqual([ids['e'], ids['d']]);
  });

  it('limit で表示件数を絞っても total は一致した全件数', async () => {
    const r = await search('limit=2');
    expect(r).toMatchObject({ total: 5, shown: 2 });
  });

  it('キーワード: ユーザ名・操作・詳細のどれかに含む(大文字・小文字を区別しない)', async () => {
    expect(await keys('q=ADMIN')).toEqual(['e', 'd', 'b', 'a']);
    expect(await keys('q=settings')).toEqual(['b']);
    expect(await keys('q=tanaka')).toEqual(['a']);
    expect(await keys('q=llm')).toEqual(['b']);
  });

  it('キーワード: 空白(全角を含む)で区切った語はすべてを含み、前後の空白は無視する', async () => {
    expect(await keys(`q=${encodeURIComponent('  admin　user_created ')}`)).toEqual(['d', 'a']);
    expect(await keys(`q=${encodeURIComponent('田中 追加')}`)).toEqual(['d']);
    expect(await keys(`q=${encodeURIComponent('admin 田中 zzz')}`)).toEqual([]);
    expect(await keys(`q=${encodeURIComponent('   ')}`)).toHaveLength(5);
  });

  it('キーワード: % _ \\ は文字として検索し、SQL を含む語も文字として扱う', async () => {
    expect(await keys(`q=${encodeURIComponent('%')}`)).toEqual(['c']);
    expect(await keys(`q=${encodeURIComponent('_ok')}`)).toEqual(['c']);
    expect(await keys(`q=${encodeURIComponent('\\x')}`)).toEqual(['c']);
    expect(await keys(`q=${encodeURIComponent('100%_ok')}`)).toEqual(['c']);
    expect(await keys(`q=${encodeURIComponent('a_ok')}`)).toEqual([]);
    expect(await keys(`q=${encodeURIComponent("'; DROP TABLE audit_logs; --")}`)).toEqual([]);
    expect((await search('')).total).toBe(5);
  });

  it('操作: その操作だけ。存在しない操作は 0 件', async () => {
    expect(await keys('action=user_created')).toEqual(['d', 'a']);
    expect(await keys('action=user_creat')).toEqual([]);
  });

  it('期間: from 以上・to 未満(ミリ秒なしの指定でも境界を正しく扱う)', async () => {
    expect(await keys('from=2026-12-10T00:00:00Z')).toEqual(['e', 'd', 'c', 'b']);
    expect(await keys('to=2026-12-11T00:00:00Z')).toEqual(['c', 'b', 'a']);
    expect(await keys('from=2026-12-01T00:00:00Z&to=2026-12-01T00:00:00Z')).toEqual([]);
    expect(await keys('from=2026-12-01T00:00:00Z&to=2026-12-01T00:00:01Z')).toEqual(['a']);
    expect(await keys('from=2026-12-10T00:00:00.000Z&to=2026-12-21T00:00:00.000Z')).toEqual(['d', 'c', 'b']);
  });

  it('条件の組み合わせ', async () => {
    expect(await keys(`q=admin&action=user_created&from=2026-12-10T00:00:00Z`)).toEqual(['d']);
    expect(await search('q=admin&action=user_created&limit=1')).toMatchObject({ total: 2, shown: 1 });
  });

  it('不正な条件は 400。一般ユーザは 403', async () => {
    expect((await a.agent.get('/api/admin/audit-logs?from=yesterday')).status).toBe(400);
    expect((await a.agent.get('/api/admin/audit-logs?to=2026-12-01')).status).toBe(400);
    expect((await a.agent.get(`/api/admin/audit-logs?q=${'a'.repeat(201)}`)).status).toBe(400);
    expect((await a.agent.get(`/api/admin/audit-logs?action=${'a'.repeat(101)}`)).status).toBe(400);
    expect((await a.agent.get('/api/admin/audit-logs?limit=abc')).body.logs.length).toBe(5);
  });
});
