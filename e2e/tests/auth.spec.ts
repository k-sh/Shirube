import { expect, test } from '@playwright/test';
import { ADMIN, createUser, loginApi, loginUi, openDb, xsrfToken } from './helpers';

test.describe('Requirement 1: 認証', () => {
  test('1.1 正しい資格情報でログインすると HttpOnly Cookie が発行されチャット画面へ遷移する', async ({ page, context }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await expect(page).toHaveURL(/\/chat/);
    const cookie = (await context.cookies()).find((c) => c.name === 'qa_token');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Strict');
  });

  test('1.2 誤ったパスワード・存在しないユーザは同一メッセージで拒否される', async ({ page }) => {
    const u = await createUser();
    for (const [name, pw] of [
      [u.username, 'wrong-password'],
      ['no-such-user', 'whatever123'],
    ]) {
      await page.goto('/login');
      await page.getByTestId('login-username').fill(name);
      await page.getByTestId('login-password').fill(pw);
      await page.getByTestId('login-submit').click();
      await expect(page.getByTestId('login-error')).toHaveText('ユーザ名またはパスワードが正しくありません');
    }
  });

  test('1.3 未ログインでは画面はログインへリダイレクト、API は 401', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fadmin/);
    await page.goto('/knowledge');
    await expect(page).toHaveURL(/\/login/);
    expect((await page.request.get('/api/sessions')).status()).toBe(401);
    expect((await page.request.get('/api/knowledge/tree')).status()).toBe(401);
  });

  test('1.4 ログアウトで Cookie が無効化されログイン画面へ遷移する', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.getByTestId('logout').click();
    await expect(page).toHaveURL(/\/login/);
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  });

  test('1.5 停止されたアカウントはログインも API も拒否される', async ({ page, browser }) => {
    const u = await createUser();
    // 先にログインしておいたセッション
    const other = await browser.newContext();
    await loginApi(other.request, u.username, u.password);
    expect((await other.request.get('/api/sessions')).status()).toBe(200);

    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    const row = page.locator(`tr[data-username="${u.username}"]`);
    await row.getByTestId('user-active').uncheck();
    await expect(page.locator('.success')).toBeVisible();

    expect((await other.request.get('/api/sessions')).status()).toBe(401);
    await other.close();
    await page.getByTestId('logout').click();
    await page.getByTestId('login-username').fill(u.username);
    await page.getByTestId('login-password').fill(u.password);
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toBeVisible();
  });

  test('1.6 パスワード変更後は新しいパスワードでのみログインできる', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.getByTestId('nav-account').click();
    await page.getByTestId('pw-current').fill(u.password);
    await page.getByTestId('pw-new').fill('NewPass456');
    await page.getByTestId('pw-confirm').fill('NewPass456');
    await page.getByTestId('pw-submit').click();
    await expect(page.locator('.success')).toBeVisible();
    await page.getByTestId('logout').click();
    await page.getByTestId('login-username').fill(u.username);
    await page.getByTestId('login-password').fill(u.password);
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toBeVisible();
    await loginUi(page, u.username, 'NewPass456');
  });

  test('1.7 ログイン API にレート制限が適用されている(閾値超過の 429 はバックエンド単体テストで検証)', async ({ page }) => {
    // E2E では LOGIN_RATE_LIMIT=1000 で起動しているため、レスポンスヘッダで制限設定を確認する
    await page.request.get('/api/auth/me');
    const res = await page.request.post('/api/auth/login', {
      data: { username: 'x', password: 'y' },
      headers: { 'X-XSRF-TOKEN': await xsrfToken(page.request) },
    });
    expect(res.status()).toBe(401);
    expect(res.headers()['ratelimit-policy'] ?? res.headers()['ratelimit-limit']).toBeTruthy();
  });

  test('1.8 パスワードは bcrypt ハッシュで保存される', async ({ page }) => {
    const u = await createUser();
    const db = openDb();
    try {
      const rows = db.prepare('SELECT password_hash FROM users WHERE username = ?').all(u.username) as Array<{ password_hash: string }>;
      expect(rows[0].password_hash).toMatch(/^\$2[aby]\$\d{2}\$/);
      expect(rows[0].password_hash).not.toContain(u.password);
    } finally {
      db.close();
    }
  });
});
