import { expect, test } from '@playwright/test';
import { ADMIN, loginUi, openHarness, updateSettings } from './helpers';

test.describe('admin-view Requirement 26: システムとスキルの紐付け', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test.afterEach(async () => {
    await updateSettings({ app: { systems: [], systemHarness: {} } });
  });

  test('26.1〜26.3 システムがないときは案内を出し、システムを足すとスキルごとに選んで保存できる', async ({ page }) => {
    await updateSettings({ app: { systems: [], systemHarness: {} } });
    await page.reload();
    await openHarness(page, 'systems');
    await expect(page.getByTestId('system-skills-empty')).toContainText('案内できるシステムが設定されていません');

    await updateSettings({ app: { systems: ['sysA', 'sysB'] } });
    await page.reload();
    await openHarness(page, 'systems');
    const table = page.getByTestId('system-skills');
    await expect(table).toBeVisible();
    const firstRow = table.locator('tbody tr').first();
    const skill = (await firstRow.locator('code').innerText()).trim();
    await expect(page.getByTestId('system-skills-save')).toBeDisabled();

    await firstRow.locator('input[type=checkbox]').first().check();
    await expect(page.getByTestId('system-skills-dirty')).toHaveText('変更はまだ保存していません');
    // 保存するまで、AGENTS.md の自動生成に反映しない
    let md = (await (await page.request.get('/api/admin/agents-md/generated')).json()).content as string;
    expect(md).not.toContain('使うシステム');

    await page.getByTestId('system-skills-save').click();
    await expect(page.getByTestId('system-skills-saved')).toBeVisible();
    const settings = (await (await page.request.get('/api/admin/settings')).json()).settings;
    expect(settings.app.systemHarness).toEqual({ sysA: { skills: [skill] } });

    md = (await (await page.request.get('/api/admin/agents-md/generated')).json()).content as string;
    expect(md).toContain('(使うシステム: sysA)');
    expect(md).toContain('対象システムが指定されたときは、そのシステムを使うスキルの中から選んでください');

    // 再読み込みしてもチェックが残る
    await page.reload();
    await openHarness(page, 'systems');
    await expect(page.getByTestId('system-skills').locator('tbody tr').first().locator('input[type=checkbox]').first()).toBeChecked();
  });
});
