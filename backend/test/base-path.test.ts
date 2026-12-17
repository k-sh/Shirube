import request from 'supertest';
import { createApp } from '../src/app';
import { loadEnv, parseBasePath } from '../src/config/env';
import { cookiePath } from '../src/middleware/auth';
import { setup, tmpDir, write } from './helpers';

const INDEX = '<!doctype html><html><head><base href="/"/><title>APP</title></head><body>APP</body></html>';

/**
 * 画面のビルド成果物のあるディレクトリを作る。
 *
 * @param index - index.html の内容
 * @returns ディレクトリ
 */
function makeDist(index = INDEX): string {
  const dist = tmpDir();
  write(dist, 'index.html', index);
  write(dist, 'main.js', 'js');
  return dist;
}

/**
 * Set-Cookie の中から、名前の合うものを取り出す。
 *
 * @param res - 応答
 * @param name - Cookie の名前
 * @returns Set-Cookie の 1 行
 */
function setCookie(res: request.Response, name: string): string {
  return (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(`${name}=`)) as string;
}

describe('BASE_PATH(サブパスでの公開)', () => {
  it('環境変数: 空・未指定はルート。規則に合う値は受け入れ、合わない値は理由を示して拒否する', () => {
    expect(parseBasePath(undefined)).toBe('');
    expect(parseBasePath('')).toBe('');
    for (const ok of ['/knowledge', '/a/b', '/a-b_c.d~e', '/.well']) expect(parseBasePath(ok)).toBe(ok);
    for (const ng of ['knowledge', '/knowledge/', '/', '/..', '/a/../b', '/./a', '/a b', '/a"b', '/a<b', '/日本']) {
      expect(() => parseBasePath(ng)).toThrow(/BASE_PATH「.*」は使えません/);
    }
    const base = tmpDir();
    const env = { DATA_DIR: 'd', KNOWLEDGE_DIR1: 'k', KNOWLEDGE_NAME1: 'default' };
    expect(loadEnv(env, base).basePath).toBe('');
    expect(loadEnv({ ...env, BASE_PATH: '/knowledge' }, base).basePath).toBe('/knowledge');
    expect(() => loadEnv({ ...env, BASE_PATH: '/knowledge/' }, base)).toThrow('BASE_PATH');
  });

  it('Cookie の Path: サブパスなら <サブパス>/、ルートなら /', () => {
    expect(cookiePath('')).toBe('/');
    expect(cookiePath('/knowledge')).toBe('/knowledge/');
  });

  it('サブパスの下で画面と API を返し、<base href> を置き換え、外は 404 にする', async () => {
    const t = await setup({ frontendDist: makeDist(), basePath: '/knowledge' });
    const app = t.app;
    const html = await request(app).get('/knowledge/');
    expect(html.status).toBe(200);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.headers['cache-control']).toBe('no-cache');
    expect(html.text).toContain('<base href="/knowledge/">');
    expect(html.text).not.toContain('<base href="/"/>');
    expect((await request(app).get('/knowledge/chat/abc')).text).toContain('<base href="/knowledge/">');
    expect((await request(app).get('/knowledge/main.js')).text).toBe('js');
    expect((await request(app).get('/knowledge/api/health')).body).toEqual({ ok: true });
    expect((await request(app).get('/knowledge/api/unknown')).status).toBe(404);
    // サブパスの外
    for (const p of ['/', '/main.js', '/chat/abc', '/api/health', '/knowledgebase/', '/other/knowledge/']) {
      const r = await request(app).get(p);
      expect([p, r.status]).toEqual([p, 404]);
      expect(r.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
    }
  });

  it('末尾の / のないサブパスは、クエリを保って / つきへ向け直す', async () => {
    const t = await setup({ frontendDist: makeDist(), basePath: '/knowledge' });
    const a = await request(t.app).get('/knowledge');
    expect([a.status, a.headers.location]).toEqual([301, '/knowledge/']);
    const b = await request(t.app).get('/knowledge?kb=x&path=a');
    expect([b.status, b.headers.location]).toEqual([301, '/knowledge/?kb=x&path=a']);
    expect((await request(t.app).get('/knowledge/?kb=x')).status).toBe(200);
  });

  it('Cookie: CSRF・ログインとログアウトの消去の Path が <サブパス>/ になる', async () => {
    const t = await setup({ basePath: '/knowledge' });
    const agent = request.agent(t.app);
    const first = await agent.get('/knowledge/api/health');
    const xsrfLine = setCookie(first, 'XSRF-TOKEN');
    expect(xsrfLine).toContain('Path=/knowledge/');
    const xsrf = xsrfLine.split(';')[0].split('=')[1];
    const login = await agent.post('/knowledge/api/auth/login').set('x-xsrf-token', xsrf).send({ username: 'admin', password: 'adminpass1' });
    expect(login.status).toBe(200);
    expect(setCookie(login, 'qa_token')).toContain('Path=/knowledge/');
    expect((await agent.get('/knowledge/api/auth/me')).status).toBe(200);
    const out = await agent.post('/knowledge/api/auth/logout').set('x-xsrf-token', xsrf);
    expect(setCookie(out, 'qa_token')).toMatch(/Path=\/knowledge\/;.*Expires=Thu, 01 Jan 1970/);
  });

  it('BASE_PATH が空のときは、これまでと同じ(ルートで配信し、Cookie の Path は /)', async () => {
    const t = await setup({ frontendDist: makeDist() });
    const html = await request(t.app).get('/chat/abc');
    expect(html.text).toContain('<base href="/">');
    expect((await request(t.app).get('/main.js')).text).toBe('js');
    const res = await request(t.app).get('/api/health');
    expect(setCookie(res, 'XSRF-TOKEN')).toContain('Path=/;');
    expect((await request(t.app).get('/knowledge/')).text).toContain('<base href="/">');
  });

  it('<base href> のない画面は、BASE_PATH が設定されているときだけ起動を止める', async () => {
    const noBase = makeDist('<html><body>APP</body></html>');
    const t = await setup({ frontendDist: noBase, basePath: '' });
    expect(createApp(t.c)).toBeDefined();
    expect((await request(t.app).get('/')).text).toBe('<html><body>APP</body></html>');
    const u = await setup({ frontendDist: noBase, basePath: '/knowledge' }).catch((e: Error) => e);
    expect(u).toBeInstanceOf(Error);
    expect((u as Error).message).toContain('<base href>');
  });
});
