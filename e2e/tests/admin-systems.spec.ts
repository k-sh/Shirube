import { expect, test } from '@playwright/test';
import { ADMIN, BASE_URL, loginApi, loginUi, openHarness, saveDraft, treeMenu, updateSettings, xsrfToken } from './helpers';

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
    expect(settings.app.systemHarness).toEqual({ sysA: { skills: [skill], subagents: [], hooks: [] } });

    md = (await (await page.request.get('/api/admin/agents-md/generated')).json()).content as string;
    expect(md).toContain('(使うシステム: sysA)');
    expect(md).toContain('対象システムが指定されたときは、そのシステムを使うスキルの中から選んでください');

    // 再読み込みしてもチェックが残る
    await page.reload();
    await openHarness(page, 'systems');
    await expect(page.getByTestId('system-skills').locator('tbody tr').first().locator('input[type=checkbox]').first()).toBeChecked();
  });
});

test.describe('admin-view Requirement 27: サブエージェントとフック', () => {
  test.afterEach(async ({ playwright }) => {
    await updateSettings({ app: { systems: [], systemHarness: {} } });
    const api = await playwright.request.newContext({ baseURL: BASE_URL });
    await loginApi(api, ADMIN.username, ADMIN.password);
    const headers = { 'X-XSRF-TOKEN': await xsrfToken(api) };
    const tree = await (await api.get('/api/admin/agent-config/tree')).json();
    const base = (await (await api.get('/api/admin/agent-history?limit=1')).json()).items[0].id as number;
    const of = (dir: string, list: { file: string }[]) =>
      list.filter((f) => f.file.startsWith('e2e-')).map((f) => ({ path: `${dir}/${f.file}`, deleted: true }));
    const changes = [...of(tree.agentsDir, tree.agents), ...of(tree.hooksDir, tree.hooks)];
    if (changes.length > 0) await api.post('/api/admin/agent-config/commit', { data: { base, changes }, headers });
    await api.dispose();
  });

  test('27.1〜27.8 ツリーでサブエージェントとフックを作って保存し、システムごとに選ぶと AGENTS.md に反映される', async ({ page, playwright }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await updateSettings({ app: { systems: ['sysA'], systemHarness: {} } });
    await page.reload();
    await openHarness(page, 'config');
    const api = await playwright.request.newContext({ baseURL: BASE_URL });
    await loginApi(api, ADMIN.username, ADMIN.password);
    const tree0 = await (await api.get('/api/admin/agent-config/tree')).json();
    const sub = `e2e-sub-${Date.now() % 100000}`;
    const hook = `e2e-hook-${Date.now() % 100000}`;

    await treeMenu(page, tree0.agentsDir, 'new-subagent');
    await page.getByTestId('popup-name').fill(sub);
    await page.getByTestId('popup-desc').fill('e2e のサブエージェント');
    await page.getByTestId('popup-ok').click();
    await expect(page.getByTestId('extra-note')).toBeVisible();
    await treeMenu(page, tree0.hooksDir, 'new-hook');
    await page.getByTestId('popup-name').fill(hook);
    await page.getByTestId('popup-ok').click();
    await expect(page.getByTestId('extra-note')).toContainText('任意のコマンドを実行できます');
    await saveDraft(page, 'e2e: サブエージェントとフック');
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');

    const tree = await (await api.get('/api/admin/agent-config/tree')).json();
    expect(tree.agents.map((a: { file: string }) => a.file).some((f: string) => f.includes(sub))).toBe(true);
    expect(tree.hooks.map((a: { file: string }) => a.file).some((f: string) => f.includes(hook))).toBe(true);

    await page.reload();
    await openHarness(page, 'systems');
    await expect(page.getByTestId('system-subagents')).toBeVisible();
    await expect(page.getByTestId('system-hooks')).toBeVisible();
    await page.getByTestId('system-subagents').locator('tbody tr', { hasText: sub }).locator('input[type=checkbox]').first().check();
    await page.getByTestId('system-hooks').locator('tbody tr', { hasText: hook }).locator('input[type=checkbox]').first().check();
    await page.getByTestId('system-skills-save').click();
    await expect(page.getByTestId('system-skills-saved')).toBeVisible();
    const settings = (await (await api.get('/api/admin/settings')).json()).settings;
    expect(settings.app.systemHarness.sysA.subagents).toEqual([sub]);
    expect(settings.app.systemHarness.sysA.hooks).toEqual([hook]);

    const md = (await (await api.get('/api/admin/agents-md/generated')).json()).content as string;
    expect(md).toContain('サブエージェント');
    expect(md).toContain(sub);
    await api.dispose();
  });
});
