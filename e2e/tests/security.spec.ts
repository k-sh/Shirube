import { expect, test } from '@playwright/test';
import { createUser, loginApi, xsrfToken } from './helpers';

test.describe('Requirement 14: セキュリティ', () => {
  test('14.1 パストラバーサル・絶対パス・隠しファイル・シンボリックリンク脱出は拒否される', async ({ request }) => {
    const u = await createUser();
    await loginApi(request, u.username, u.password);
    const bad = [
      '../package.json',
      '../../backend/package.json',
      'default/system1/../../data/app.db',
      'default/../../backend/package.json',
      '%2e%2e/%2e%2e/etc/passwd',
      '/etc/passwd',
      '.hidden/secret.md',
      'default/.hidden/secret.md',
      'default/escape-link/backend/package.json',
      'default/manual/escape.md',
      'default/system1\u0000.md',
    ];
    for (const p of bad) {
      for (const api of ['file', 'raw']) {
        const res = await request.get(`/api/knowledge/${api}?root=knowledge&path=${encodeURIComponent(p)}`);
        expect([400, 404], `${api} ${p}`).toContain(res.status());
        const body = await res.text();
        expect(body).not.toContain('"dependencies"');
        expect(body).not.toContain('これは表示されてはいけない');
      }
    }
    for (const dir of ['..', '../..', '/', '.hidden', 'default/.hidden', 'default/escape-link', 'default/../..']) {
      const res = await request.get(`/api/knowledge/tree?root=knowledge&path=${encodeURIComponent(dir)}`);
      expect([400, 404], dir).toContain(res.status());
    }
    // 不正なルート名: file/raw は 400、tree はナレッジ以外を一覧しない
    expect((await request.get('/api/knowledge/file?root=data&path=app.db')).status()).toBe(400);
    const otherRoot = await (await request.get('/api/knowledge/tree?root=data')).text();
    expect(otherRoot).not.toContain('app.db');
    expect(otherRoot).not.toContain('files');
    // ツリーにシンボリックリンクや隠しファイルは出ない
    const tree = await (await request.get('/api/knowledge/tree?root=knowledge&path=default')).text();
    expect(tree).not.toContain('escape-link');
    expect(tree).not.toContain('.hidden');
    // 正常系
    expect((await request.get('/api/knowledge/file?root=knowledge&path=default%2Fsystem2%2FFAQ.md')).status()).toBe(200);
  });

  test('14.2 プロジェクト・データ・ナレッジ親ディレクトリの中身はウェブから見えない', async ({ request }) => {
    const paths = [
      '/.env',
      '/package.json',
      '/../backend/package.json',
      '/%2e%2e/backend/package.json',
      '/data/app.db',
      '/app.db',
      '/.jwt-secret',
      '/knowledge/system2/FAQ.md',
      '/samples/knowledge/system2/FAQ.md',
      '/.work/data/app.db',
      '/src/app/app.ts',
      '/api/../package.json',
    ];
    for (const p of paths) {
      const res = await request.get(p);
      const body = await res.text();
      // 未知のパスは SPA の index.html(または 404)のみ
      expect(body, p).not.toContain('"dependencies"');
      expect(body, p).not.toContain('SQLite format');
      expect(body, p).not.toContain('ヘルプデスク');
      expect(body, p).not.toContain('e2e-secret');
    }
  });

  test('14.3 状態変更 API は CSRF トークンなしでは拒否される', async ({ request }) => {
    const u = await createUser();
    const xsrf = await loginApi(request, u.username, u.password);
    expect((await request.post('/api/sessions', { data: { title: 'x' } })).status()).toBe(403);
    expect((await request.post('/api/sessions', { data: { title: 'x' }, headers: { 'X-XSRF-TOKEN': 'forged' } })).status()).toBe(403);
    expect((await request.post('/api/sessions', { data: { title: 'x' }, headers: { 'X-XSRF-TOKEN': xsrf } })).status()).toBe(201);
    expect(xsrf).toBe(await xsrfToken(request));
  });

  test('14.4 セキュリティヘッダが付与される', async ({ request }) => {
    for (const p of ['/', '/api/health']) {
      const h = (await request.get(p)).headers();
      expect(h['content-security-policy'], p).toContain("default-src 'self'");
      expect(h['content-security-policy'], p).toContain("script-src 'self'");
      expect(h['content-security-policy'], p).not.toContain("'unsafe-eval'");
      expect(h['x-content-type-options'], p).toBe('nosniff');
      expect(h['x-frame-options'], p).toBeTruthy();
      expect(h['referrer-policy'], p).toBeTruthy();
      expect(h['x-powered-by'], p).toBeUndefined();
    }
    const u = await createUser();
    await loginApi(request, u.username, u.password);
    expect((await request.get('/api/sessions')).headers()['cache-control']).toContain('no-store');
  });

  test('14.4 CSP 違反がなく画面が動作する', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    await page.goto('/login');
    await expect(page.getByTestId('login-submit')).toBeVisible();
    expect(violations).toEqual([]);
  });
});
