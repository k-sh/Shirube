import { expect, test } from '@playwright/test';
import { ADMIN, BASE_URL, loginApi, loginUi, openHarness, saveDraft, treeMenu, xsrfToken } from './helpers';

test.describe('admin-view Requirement 33: システムごとの構成', () => {
  test('33.1・33.4 ナレッジが 1 つなら、表の代わりに選ぶ必要がないことを示す', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await openHarness(page, 'systems');
    await expect(page.getByTestId('system-knowledge-single')).toContainText('選ぶ必要はありません');
    await expect(page.getByTestId('system-knowledge')).toHaveCount(0);
  });
});

test.describe('admin-view Requirement 27: サブエージェントとフック', () => {
  test.afterEach(async ({ playwright }) => {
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

  test('27.1〜27.8 ツリーでサブエージェントとフックを作って保存し、AGENTS.md の自動生成に反映される', async ({ page, playwright }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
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

    const md = (await (await api.get('/api/admin/agents-md/generated')).json()).content as string;
    expect(md).toContain('サブエージェント');
    expect(md).toContain(sub);
    await api.dispose();
  });
});
