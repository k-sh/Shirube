import { expect, test } from '@playwright/test';
import { ADMIN, loginApi, loginUi } from './helpers';

// プロジェクト multi: サンプルのナレッジを system1 と system2 に分けたサーバ(KNOWLEDGE_DIRS)で動かす

test.describe('admin-view: 複数のナレッジ', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test('4.8 スキルの参照するナレッジを選ぶとその場で保存される', async ({ page }) => {
    await page.getByTestId('tab-skills').click();
    const sel = page.getByLabel('参照するナレッジ').first();
    await expect(sel.locator('option')).toHaveText(['すべてのナレッジ', 'system1', 'system2']);
    await sel.selectOption('system2');
    await expect(page.getByRole('status')).toContainText('参照するナレッジを「system2」にしました');
    await loginApi(page.request, ADMIN.username, ADMIN.password);
    const skills = (await (await page.request.get('/api/admin/skills')).json()).skills as { name: string; knowledge: string | null }[];
    expect(skills.find((s) => s.name === 'knowledge-search')?.knowledge).toBe('system2');

    // 再読込しても選んだナレッジが表示され、「すべてのナレッジ」に戻せる
    await page.reload();
    await page.getByTestId('tab-skills').click();
    await expect(page.getByLabel('参照するナレッジ').first()).toHaveValue('system2');
    await page.getByLabel('参照するナレッジ').first().selectOption('');
    await expect(page.getByRole('status')).toContainText('「すべてのナレッジ」にしました');
  });

  test('5.1 システム情報にナレッジごとの名前・ナレッジディレクトリ・原本ディレクトリを表示する', async ({ page }) => {
    await page.getByTestId('tab-audit').click();
    const table = page.getByTestId('sys-knowledge-bases');
    await expect(table.locator('th')).toHaveText(['名前', 'ナレッジディレクトリ', '原本ディレクトリ']);
    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator('td').nth(0)).toHaveText('system1');
    await expect(rows.nth(0).locator('td').nth(1)).toContainText('knowledge/system1');
    await expect(rows.nth(0).locator('td').nth(2)).toContainText('originals');
    await expect(rows.nth(1).locator('td')).toHaveText(['system2', /knowledge\/system2$/, 'なし']);
  });
});
