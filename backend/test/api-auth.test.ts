import fs from 'node:fs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app';
import { createContainer } from '../src/container';
import { AuthService } from '../src/services/auth.service';
import { login, makeEnv, setup, tmpDir, type TestCtx } from './helpers';

describe('認証 API', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  it('ログイン成功で HttpOnly Cookie を発行し、me で取得できる', async () => {
    const { agent, xsrf } = await login(t.app, '');
    const res = await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'ADMIN', password: 'adminpass1' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ username: 'admin', role: 'admin', isActive: true });
    expect(res.body.user.password_hash).toBeUndefined();
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('qa_token='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect((await agent.get('/api/auth/me')).body.user.username).toBe('admin');
  });

  it('誤ったパスワード・存在しないユーザは同じエラー', async () => {
    const { agent, xsrf } = await login(t.app, '');
    const a = await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'admin', password: 'wrong' });
    const b = await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'nobody', password: 'wrong' });
    expect(a.status).toBe(401);
    expect(a.body).toEqual(b.body);
    expect(a.body.error.message).toBe('ユーザ名またはパスワードが正しくありません');
    const v = await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: '' });
    expect(v.status).toBe(400);
  });

  it('未ログインは 401、ログアウトで無効化', async () => {
    const anon = await login(t.app, '');
    expect((await anon.agent.get('/api/auth/me')).status).toBe(401);
    expect((await anon.agent.get('/api/sessions')).body.error.code).toBe('UNAUTHENTICATED');
    expect((await anon.agent.post('/api/auth/logout').set('x-xsrf-token', anon.xsrf)).body).toEqual({ ok: true });
    const { agent, xsrf } = await login(t.app);
    await agent.post('/api/auth/logout').set('x-xsrf-token', xsrf).expect(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('CSRF トークンが無い・不一致の状態変更は 403', async () => {
    const { agent } = await login(t.app, '');
    const r1 = await agent.post('/api/auth/login').send({ username: 'admin', password: 'adminpass1' });
    expect(r1.status).toBe(403);
    expect(r1.body.error.code).toBe('CSRF');
    expect((await agent.post('/api/auth/login').set('x-xsrf-token', 'short').send({})).status).toBe(403);
    expect((await request(t.app).post('/api/auth/logout').set('x-xsrf-token', 'x')).status).toBe(403);
  });

  it('停止ユーザはログインも API も不可', async () => {
    const u = t.c.userAdmin.create(1, { username: 'bob', displayName: 'Bob', password: 'password1', role: 'user' });
    const { agent } = await login(t.app, 'bob', 'password1');
    t.c.repos.users.update(u.id, { isActive: false });
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    await expect(login(t.app, 'bob', 'password1')).rejects.toThrow('login failed: 401');
  });

  it('パスワード変更', async () => {
    const { agent, xsrf } = await login(t.app);
    const bad = await agent.post('/api/auth/password').set('x-xsrf-token', xsrf).send({ currentPassword: 'x', newPassword: 'newpassword' });
    expect(bad.body.error.message).toBe('現在のパスワードが正しくありません');
    const short = await agent.post('/api/auth/password').set('x-xsrf-token', xsrf).send({ currentPassword: 'adminpass1', newPassword: 'short' });
    expect(short.body.error.message).toContain('8文字以上');
    await agent.post('/api/auth/password').set('x-xsrf-token', xsrf).send({ currentPassword: 'adminpass1', newPassword: 'newpassword' }).expect(200);
    await login(t.app, 'admin', 'newpassword');
  });

  it('パスワード変更で発行済みトークンは無効になり、変更した本人のセッションは再発行で継続する', async () => {
    const { agent, xsrf } = await login(t.app);
    const other = await login(t.app); // 別端末のセッション
    const oldToken = t.c.auth.issueToken(1);
    await agent.post('/api/auth/password').set('x-xsrf-token', xsrf).send({ currentPassword: 'adminpass1', newPassword: 'newpassword' }).expect(200);
    expect(t.c.auth.verify(oldToken)).toBeUndefined();
    expect((await other.agent.get('/api/auth/me')).status).toBe(401);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  it('管理者によるパスワード再設定で対象ユーザの発行済みトークンは無効になる', async () => {
    const u = t.c.userAdmin.create(1, { username: 'carol', displayName: 'Carol', password: 'password1', role: 'user' });
    const { agent } = await login(t.app, 'carol', 'password1');
    const admin = await login(t.app);
    t.c.userAdmin.resetPassword(1, u.id, 'password2');
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect((await admin.agent.get('/api/auth/me')).status).toBe(200);
    await login(t.app, 'carol', 'password2');
  });

  it('パスワード変更の失敗が上限を超えると、その利用者は 429(ほかの利用者は影響を受けない)', async () => {
    const t2 = await setup({ loginRateLimit: 2 });
    t2.c.userAdmin.create(1, { username: 'bob', displayName: 'Bob', password: 'password1', role: 'user' });
    const a = await login(t2.app);
    const send = (s: { agent: typeof a.agent; xsrf: string }, currentPassword: string) =>
      s.agent.post('/api/auth/password').set('x-xsrf-token', s.xsrf).send({ currentPassword, newPassword: 'newpassword' });
    for (let i = 0; i < 2; i++) expect((await send(a, 'x')).status).toBe(400);
    const r = await send(a, 'adminpass1');
    expect(r.status).toBe(429);
    expect(r.body.error.message).toContain('パスワード変更の試行回数');
    const b = await login(t2.app, 'bob', 'password1');
    expect((await send(b, 'password1')).status).toBe(200);
  });

  it('ログイン失敗が上限を超えると 429', async () => {
    const t2 = await setup({ loginRateLimit: 2 });
    const { agent, xsrf } = await login(t2.app, '');
    for (let i = 0; i < 2; i++) await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'admin', password: 'x' });
    const r = await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'admin', password: 'adminpass1' });
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
  });

  it('監査ログにログイン成功・失敗を記録する', async () => {
    const { agent, xsrf } = await login(t.app, '');
    await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'nobody', password: 'x' });
    await login(t.app);
    const actions = t.c.repos.audit.list(10).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['login', 'login_failed']));
  });
});

describe('AuthService', () => {
  it('不正トークン・削除済みユーザは undefined', async () => {
    const t = await setup();
    expect(t.c.auth.verify(undefined)).toBeUndefined();
    expect(t.c.auth.verify('garbage')).toBeUndefined();
    expect(t.c.auth.verify(t.c.auth.issueToken(999))).toBeUndefined();
    expect(t.c.auth.verify(t.c.auth.issueToken(1))?.username).toBe('admin');
    // ver を持たない・古い ver のトークンは拒否
    const secret = (t.c.auth as unknown as { jwtSecret: string }).jwtSecret;
    expect(t.c.auth.verify(jwt.sign({ sub: 1 }, secret, { algorithm: 'HS256' }))).toBeUndefined();
    expect(t.c.auth.verify(jwt.sign({ sub: 1, ver: 5 }, secret, { algorithm: 'HS256' }))).toBeUndefined();
    expect(t.c.auth.verify(jwt.sign({ sub: 1, ver: 0 }, secret, { algorithm: 'HS256' }))?.username).toBe('admin');
  });

  it('ensureInitialAdmin: 既存管理者があれば何もしない / 生成 / 既存ユーザ昇格', () => {
    const c = createContainer(makeEnv(tmpDir()));
    const generated = c.auth.ensureInitialAdmin('root', undefined);
    expect(generated).toMatch(/^[\w-]{12}$/);
    expect(c.auth.login('root', generated!).user.role).toBe('admin');
    expect(c.auth.ensureInitialAdmin('root', 'x')).toBeUndefined();

    const c2 = createContainer(makeEnv(tmpDir()));
    c2.repos.users.create({ username: 'boss', displayName: 'b', passwordHash: 'h', role: 'user' });
    expect(c2.auth.ensureInitialAdmin('boss', 'bosspass1')).toBeUndefined();
    expect(c2.auth.login('boss', 'bosspass1').user.role).toBe('admin');
  });

  it('changePassword: 存在しないユーザ', () => {
    const c = createContainer(makeEnv(tmpDir()));
    expect(() => c.auth.changePassword(42, 'a', 'b')).toThrow('現在のパスワードが正しくありません');
    expect(new AuthService(c.repos.users, c.repos.audit, 's')).toBeInstanceOf(AuthService);
  });
});

describe('ユーザ管理 API', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  it('一般ユーザは 403', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'Bob', password: 'password1', role: 'user' });
    const { agent } = await login(t.app, 'bob', 'password1');
    const r = await agent.get('/api/admin/users');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
    expect((await request(t.app).get('/api/admin/users')).status).toBe(401);
    expect((await agent.get('/api/admin/llm/models')).status).toBe(403);
    expect((await agent.get('/api/admin/agents-md/generated')).status).toBe(403);
  });

  it('追加・重複拒否・一覧・更新・パスワードリセット・削除', async () => {
    const { agent, xsrf } = await login(t.app);
    const post = (body: object) => agent.post('/api/admin/users').set('x-xsrf-token', xsrf).send(body);
    const created = await post({ username: 'alice', displayName: 'Alice', password: 'password1' });
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ username: 'alice', role: 'user' });
    expect((await post({ username: 'Alice', displayName: 'x', password: 'password1' })).status).toBe(409);
    expect((await post({ username: 'a b', displayName: 'x', password: 'password1' })).status).toBe(400);
    expect((await post({ username: 'carol', displayName: 'x', password: 'short' })).status).toBe(400);
    const id = created.body.user.id;

    expect((await agent.get('/api/admin/users')).body.users.map((u: { username: string }) => u.username)).toEqual(['admin', 'alice']);
    const up = await agent.patch(`/api/admin/users/${id}`).set('x-xsrf-token', xsrf).send({ role: 'admin', displayName: 'A' });
    expect(up.body.user).toMatchObject({ role: 'admin', displayName: 'A' });
    expect((await agent.patch(`/api/admin/users/${id}`).set('x-xsrf-token', xsrf).send({ bogus: 1 })).status).toBe(400);
    expect((await agent.patch('/api/admin/users/abc').set('x-xsrf-token', xsrf).send({})).status).toBe(400);
    expect((await agent.patch('/api/admin/users/999').set('x-xsrf-token', xsrf).send({})).status).toBe(404);

    await agent.post(`/api/admin/users/${id}/password`).set('x-xsrf-token', xsrf).send({ password: 'resetpass1' }).expect(200);
    await login(t.app, 'alice', 'resetpass1');
    expect((await agent.post('/api/admin/users/999/password').set('x-xsrf-token', xsrf).send({ password: 'resetpass1' })).status).toBe(404);

    // alice のセッション・ファイルも削除される
    const sess = t.c.repos.sessions.create(id, 's');
    const f = t.c.fileStore.saveUpload(id, sess.id, 'a.txt', Buffer.from('x'));
    const blob = t.c.fileStore.blobPath(f.id);
    expect(fs.existsSync(blob)).toBe(true);
    await agent.delete(`/api/admin/users/${id}`).set('x-xsrf-token', xsrf).expect(200);
    expect(fs.existsSync(blob)).toBe(false);
    expect(t.c.repos.users.findById(id)).toBeUndefined();
    expect(t.c.repos.sessions.findById(sess.id)).toBeUndefined();
    expect(t.c.repos.files.findById(f.id)).toBeUndefined();
  });

  it('自分自身の削除・降格・停止、最後の管理者の喪失を拒否', async () => {
    const { agent, xsrf } = await login(t.app);
    expect((await agent.delete('/api/admin/users/1').set('x-xsrf-token', xsrf)).body.error.message).toBe('自分自身は削除できません');
    expect((await agent.patch('/api/admin/users/1').set('x-xsrf-token', xsrf).send({ role: 'user' })).status).toBe(403);
    expect((await agent.patch('/api/admin/users/1').set('x-xsrf-token', xsrf).send({ isActive: false })).status).toBe(403);
    // 他の管理者(actor=999)が唯一の管理者を降格・停止・削除しようとする
    expect(() => t.c.userAdmin.update(999, 1, { role: 'user' })).toThrow('最後の管理者は変更できません');
    expect(() => t.c.userAdmin.update(999, 1, { isActive: false })).toThrow('最後の管理者は変更できません');
    expect(() => t.c.userAdmin.delete(999, 1)).toThrow('最後の管理者は削除できません');
    expect(() => t.c.userAdmin.update(999, 12345, { role: 'user' })).toThrow('ユーザが見つかりません');
    // 管理者が 2 人いれば可能
    const sub = t.c.userAdmin.create(1, { username: 'sub', displayName: 's', password: 'password1', role: 'admin' });
    expect(t.c.userAdmin.update(1, sub.id, { role: 'user' }).role).toBe('user');
    t.c.userAdmin.update(1, sub.id, { role: 'admin' });
    expect(() => t.c.userAdmin.update(999, 1, { isActive: false })).not.toThrow();
    // 停止中の管理者は「最後の管理者」判定に数えない → sub が唯一の有効管理者
    expect(() => t.c.userAdmin.delete(999, sub.id)).toThrow('最後の管理者は削除できません');
    // 停止中の管理者は削除可能
    t.c.userAdmin.delete(sub.id, 1);
    // 降格済み(user)なら最後の管理者チェック対象外
    const u = t.c.userAdmin.create(sub.id, { username: 'plain', displayName: 'p', password: 'password1', role: 'user' });
    expect(t.c.userAdmin.update(sub.id, u.id, { isActive: false }).is_active).toBe(0);
  });

  it('update は変更なしでも可、存在しないユーザの更新は repository では無視', () => {
    expect(() => t.c.repos.users.update(999, {})).not.toThrow();
    expect(t.c.userAdmin.update(1, 1, { displayName: 'X' }).display_name).toBe('X');
    expect(t.c.repos.users.count()).toBe(1);
  });

  it('createApp を直接生成できる', () => {
    expect(createApp(t.c)).toBeDefined();
  });
});
