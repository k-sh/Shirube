import { expect, test } from '@playwright/test';
import { ADMIN, createUser, loginApi, loginUi, uniqueName, xsrfToken } from './helpers';

test.describe('Requirement 2: アカウント管理(管理者)', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.getByTestId('nav-admin').click();
    await expect(page.getByTestId('user-table')).toBeVisible();
  });

  test('2.8 初期管理者アカウントが環境変数から作成されている', async ({ page }) => {
    await expect(page.locator('tr[data-username="admin"]')).toBeVisible();
    await expect(page.locator('tr[data-username="admin"]').getByTestId('user-role')).toHaveValue('admin');
  });

  test('2.1 / 2.2 アカウントを追加すると一覧に表示され、重複ユーザ名は拒否される', async ({ page, browser }) => {
    const name = uniqueName('new');
    const fill = async () => {
      await page.getByTestId('new-username').fill(name);
      await page.getByTestId('new-displayname').fill('新規ユーザ');
      await page.getByTestId('new-password').fill('NewUserPass1');
      await page.getByTestId('new-role').selectOption('user');
      await page.getByTestId('create-user').click();
    };
    await fill();
    await expect(page.locator(`tr[data-username="${name}"]`)).toContainText('新規ユーザ');
    await fill();
    await expect(page.getByTestId('admin-error')).toContainText('既に');
    // 作成したアカウントでログインできる
    const ctx = await browser.newContext();
    await loginApi(ctx.request, name, 'NewUserPass1');
    await ctx.close();
  });

  test('2.4 / 2.7 ロール変更が次の要求から適用され、一般ユーザは管理画面・管理 API を使えない', async ({ page, browser }) => {
    const u = await createUser();
    const ctx = await browser.newContext();
    const userPage = await ctx.newPage();
    await loginUi(userPage, u.username, u.password);
    await expect(userPage.getByTestId('nav-admin')).toHaveCount(0);
    await userPage.goto('/admin');
    await expect(userPage).toHaveURL(/\/chat/);
    expect((await userPage.request.get('/api/admin/users')).status()).toBe(403);

    await page.reload();
    await page.locator(`tr[data-username="${u.username}"]`).getByTestId('user-role').selectOption('admin');
    await expect(page.locator('.success')).toBeVisible();
    expect((await userPage.request.get('/api/admin/users')).status()).toBe(200);
    await userPage.reload();
    await expect(userPage.getByTestId('nav-admin')).toBeVisible();
    await ctx.close();
  });

  test('2.5 管理者が他ユーザのパスワードをリセットできる', async ({ page, browser }) => {
    const u = await createUser();
    await page.reload();
    await page.locator(`tr[data-username="${u.username}"]`).getByTestId('user-reset').click();
    // 入力は伏せ字で、確認入力が一致しないと送らない
    await expect(page.getByTestId('reset-password')).toHaveAttribute('type', 'password');
    await page.getByTestId('reset-password').fill('ResetPass789');
    await page.getByTestId('reset-confirm').fill('ResetPass780');
    await page.getByTestId('reset-submit').click();
    await expect(page.getByTestId('admin-error')).toContainText('一致しません');
    await page.getByTestId('reset-confirm').fill('ResetPass789');
    await page.getByTestId('reset-submit').click();
    await expect(page.locator('.success')).toContainText('パスワードを再設定しました');
    await expect(page.getByTestId('reset-form')).toHaveCount(0);
    const ctx = await browser.newContext();
    await loginApi(ctx.request, u.username, 'ResetPass789');
    await ctx.close();
  });

  test('2.3 アカウント削除で会話履歴も削除される', async ({ page, browser }) => {
    const u = await createUser();
    const ctx = await browser.newContext();
    const xsrf = await loginApi(ctx.request, u.username, u.password);
    const created = await ctx.request.post('/api/sessions', { data: { title: '削除予定' }, headers: { 'X-XSRF-TOKEN': xsrf } });
    const sessionId = (await created.json()).session.id as string;

    await page.reload();
    page.once('dialog', (d) => d.accept());
    await page.locator(`tr[data-username="${u.username}"]`).getByTestId('user-delete').click();
    await expect(page.locator(`tr[data-username="${u.username}"]`)).toHaveCount(0);
    expect((await ctx.request.get('/api/sessions')).status()).toBe(401);
    // 管理者からも当該セッションは参照できない(404)
    expect((await page.request.get(`/api/sessions/${sessionId}/messages`)).status()).toBe(404);
    await ctx.close();
  });

  test('2.6 自分自身の削除・降格・停止はできない', async ({ page }) => {
    const row = page.locator('tr[data-username="admin"]');
    await expect(row.getByTestId('user-delete')).toBeDisabled();
    await expect(row.getByTestId('user-role')).toBeDisabled();
    await expect(row.getByTestId('user-active')).toBeDisabled();
    // API でも拒否される
    const me = await (await page.request.get('/api/auth/me')).json();
    const xsrf = await xsrfToken(page.request);
    const res = await page.request.patch(`/api/admin/users/${me.user.id}`, { data: { role: 'user' }, headers: { 'X-XSRF-TOKEN': xsrf } });
    expect(res.status()).toBe(403);
    const del = await page.request.delete(`/api/admin/users/${me.user.id}`, { headers: { 'X-XSRF-TOKEN': xsrf } });
    expect(del.status()).toBe(403);
  });

  test('admin-view 24 アカウントを検索すると該当だけが残り、絞った行でロールを変更できる。クリアで全件に戻り、一致しない語では案内が出る', async ({ page }) => {
    const key = uniqueName('find');
    const a = await createUser({ username: `${key}a` });
    const b = await createUser({ username: `${key}b` });
    await page.reload();
    await expect(page.getByTestId('user-table')).toBeVisible();
    // 一覧の行が出そろってから件数を数える
    await expect(page.locator(`tr[data-username="${b.username}"]`)).toBeVisible();
    const total = await page.locator('tbody tr[data-username]').count();
    await expect(page.getByTestId('user-count')).toHaveText(`${total} 件`);
    await page.getByTestId('user-search').fill(key.toUpperCase());
    await expect(page.locator('tbody tr[data-username]')).toHaveCount(2);
    await expect(page.getByTestId('user-count')).toHaveText(`該当 2 件 / 全 ${total} 件`);
    await page.getByTestId('user-search').fill(` ${key}B `);
    await expect(page.locator('tbody tr[data-username]')).toHaveCount(1);
    // 絞った行でもロールを変更でき、検索語は残る
    await page.locator(`tr[data-username="${b.username}"]`).getByTestId('user-role').selectOption('admin');
    await expect(page.getByTestId('user-search')).toHaveValue(` ${key}B `);
    await expect(page.locator(`tr[data-username="${b.username}"]`).getByTestId('user-role')).toHaveValue('admin');
    await expect(page.locator(`tr[data-username="${a.username}"]`)).toHaveCount(0);
    await page.getByTestId('user-search').fill('存在しない語-zzz');
    await expect(page.getByTestId('user-empty')).toHaveText('該当するアカウントがありません');
    await page.getByTestId('user-search-clear').click();
    await expect(page.locator('tbody tr[data-username]')).toHaveCount(total);
    await expect(page.getByTestId('user-empty')).toHaveCount(0);
  });
});
