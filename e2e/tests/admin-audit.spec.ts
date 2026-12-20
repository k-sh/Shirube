import { expect, test } from '@playwright/test';
import { ADMIN, loginUi, openDb, uniqueName } from './helpers';

test.describe('Requirement 25: 監査ログの検索(管理者)', () => {
  const tag = uniqueName('au');
  const actA = `${tag}_alpha`;
  const actB = `${tag}_beta`;

  test.beforeAll(() => {
    const db = openDb();
    const ins = (action: string, detail: string, at: string) =>
      db.prepare('INSERT INTO audit_logs (user_id, action, detail, created_at) VALUES (NULL, ?, ?, ?)').run(action, detail, at);
    ins(actA, JSON.stringify({ note: `Hello World ${tag}` }), '2001-02-03T10:00:00.000Z');
    ins(actA, JSON.stringify({ note: `100%_literal ${tag}` }), '2001-02-05T10:00:00.000Z');
    ins(actB, JSON.stringify({ note: `Hello Moon ${tag}` }), '2001-02-07T10:00:00.000Z');
    db.close();
  });

  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.getByTestId('nav-admin').click();
    await page.getByTestId('tab-audit').click();
    await expect(page.getByTestId('audit-table')).toBeVisible();
  });

  test('25.1〜25.3 / 25.6 キーワード(空白区切りは AND・大文字小文字を区別しない)と操作で絞り込み、該当なしは表に示し、条件をクリアすると戻る', async ({
    page,
  }) => {
    const rows = page.locator('[data-testid=audit-table] tbody tr');
    await page.getByTestId('audit-q').fill(`hello  ${tag.toUpperCase()}`);
    await expect(rows).toHaveCount(2);
    await expect(page.getByTestId('audit-count')).toHaveText('該当 2 件');
    await page.getByTestId('audit-q').fill(`hello moon ${tag}`);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(actB);
    // % と _ は文字そのものとして探す
    await page.getByTestId('audit-q').fill(`100%_literal`);
    await expect(rows).toHaveCount(1);
    await page.getByTestId('audit-q').fill('');
    await page.getByTestId('audit-action').selectOption(actA);
    await page.getByTestId('audit-q').fill(tag);
    await expect(rows).toHaveCount(2);
    await page.getByTestId('audit-q').fill('存在しない語句');
    await expect(page.getByTestId('audit-empty')).toHaveText('該当する記録がありません');
    await expect(page.getByTestId('audit-count')).toHaveText('該当 0 件');
    await page.getByTestId('audit-clear').click();
    await expect(page.getByTestId('audit-q')).toHaveValue('');
    await expect(page.getByTestId('audit-action')).toHaveValue('');
    await expect(page.getByTestId('audit-empty')).toHaveCount(0);
    await expect(rows.first()).toBeVisible();
  });

  test('25.4 開始日・終了日で期間を絞り込み(片方だけでもよい)、開始日が終了日より後なら検索せずメッセージを出す', async ({ page }) => {
    const rows = page.locator('[data-testid=audit-table] tbody tr');
    await page.getByTestId('audit-q').fill(tag);
    await expect(rows).toHaveCount(3);
    await page.getByTestId('audit-from').fill('2001-02-04');
    await page.getByTestId('audit-to').fill('2001-02-06');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('100%_literal');
    await page.getByTestId('audit-to').fill('');
    await expect(rows).toHaveCount(2);
    await page.getByTestId('audit-from').fill('2001-02-10');
    await page.getByTestId('audit-to').fill('2001-02-01');
    await expect(page.getByTestId('audit-date-error')).toBeVisible();
    await page.getByTestId('audit-to').fill('2001-02-28');
    await expect(page.getByTestId('audit-date-error')).toHaveCount(0);
    await expect(page.getByTestId('audit-empty')).toBeVisible();
  });

  test('25.9 記録は文字として表示する', async ({ page }) => {
    const db = openDb();
    const evil = `<img src=x onerror="window.__pwn=1"> ${tag}x`;
    db.prepare('INSERT INTO audit_logs (user_id, action, detail, created_at) VALUES (NULL, ?, ?, ?)').run('xss_check', evil, '2001-03-01T00:00:00.000Z');
    db.close();
    await page.getByTestId('audit-reload').click();
    await page.getByTestId('audit-q').fill(`${tag}x`);
    await expect(page.locator('[data-testid=audit-table] tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('audit-table')).toContainText('<img src=x');
    await expect(page.locator('[data-testid=audit-table] img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwn?: number }).__pwn)).toBeUndefined();
  });
});
