import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN, BASE_URL, loginApi, loginUi, xsrfToken } from './helpers';

/**
 * 最新の版の ID を返す。
 *
 * @param request - 管理者でログイン済みの要求
 * @returns 版の ID
 */
async function latestVersion(request: APIRequestContext): Promise<number> {
  const res = await request.get('/api/admin/agent-history?limit=1');
  expect(res.status()).toBe(200);
  return (await res.json()).items[0].id as number;
}

test.describe('admin-view Requirement 9: AGENT 設定の変更履歴タブ', () => {
  test('9.1〜9.4 AGENTS.md の保存と SKILL の削除が版として並び、差分を確かめ、ファイル・全体を戻せる', async ({ page, playwright }) => {
    const api = await playwright.request.newContext({ baseURL: BASE_URL });
    await loginApi(api, ADMIN.username, ADMIN.password);
    const headers = { 'X-XSRF-TOKEN': await xsrfToken(api) };
    const baseline = await latestVersion(api);
    const original = (await (await api.get('/api/admin/agents-md')).json()).content as string;
    const skill = `e2e-hist-${Date.now()}`;
    try {
      expect((await api.put('/api/admin/agents-md', { data: { content: `${original}\n<!-- e2e A -->\n` }, headers })).status()).toBe(200);
      expect((await api.put('/api/admin/agents-md', { data: { content: `${original}\n<!-- e2e B -->\n` }, headers })).status()).toBe(200);
      expect((await api.post('/api/admin/skills', { data: { name: skill, description: '履歴の確認' }, headers })).status()).toBe(201);
      expect((await api.delete(`/api/admin/skills/${skill}`, { headers })).status()).toBe(200);

      await loginUi(page, ADMIN.username, ADMIN.password);
      await page.goto('/admin');
      const tabs = page.getByRole('tab');
      await expect(page.getByTestId('tab-history')).toBeVisible();
      const labels = (await tabs.allTextContents()).map((x) => x.trim());
      expect(labels.indexOf('変更履歴')).toBe(labels.indexOf('SKILL') + 1);
      await page.getByTestId('tab-history').click();
      await expect(page.getByTestId('history-note')).toContainText('最新の 100 個まで');

      // 版が新しい順に並ぶ
      const rows = page.getByTestId('history-row');
      await expect(rows.nth(0).getByTestId('history-action')).toHaveText(`SKILL「${skill}」を削除`);
      await expect(rows.nth(0).getByTestId('history-latest')).toHaveText('現在');
      await expect(rows.nth(1).getByTestId('history-action')).toHaveText(`SKILL「${skill}」を作成`);
      await expect(rows.nth(2).getByTestId('history-action')).toHaveText('AGENTS.md を保存');
      await expect(rows.nth(2)).toContainText('管理者');

      // 差分: A → B
      await rows.nth(2).getByTestId('history-open').click();
      const detail = page.getByTestId('history-detail');
      await expect(detail.getByTestId('history-kind')).toHaveText(['変更']);
      const diff = detail.getByTestId('diff-view');
      await expect(diff.locator('.diff-text', { hasText: 'e2e B' })).toBeVisible();
      await expect(diff.locator('.diff-text', { hasText: 'e2e A' })).toBeVisible();

      // ファイルを戻す: A の版の AGENTS.md に戻す
      page.on('dialog', (d) => void d.accept());
      await rows.nth(3).getByTestId('history-open').click();
      await page.getByTestId('history-restore-file').click();
      await expect(page.getByTestId('history-message')).toHaveText(/AGENTS\.md を版 \d+ の内容に戻しました/);
      await expect(rows.nth(0).getByTestId('history-action')).toHaveText(/^版 \d+ の AGENTS\.md に戻す$/);
      await page.getByTestId('tab-agents').click();
      await expect(page.getByTestId('agents-md')).toHaveValue(/e2e A/);
      await expect(page.getByTestId('agents-md')).not.toHaveValue(/e2e B/);

      // 全体を戻す: SKILL があった版に戻すと、削除した SKILL が戻る
      await page.getByTestId('tab-history').click();
      await rows
        .filter({ hasText: `SKILL「${skill}」を作成` })
        .getByTestId('history-open')
        .click();
      await page.getByTestId('history-restore').click();
      await expect(page.getByTestId('history-message')).toHaveText(/版 \d+ の状態に戻しました/);
      await expect(rows.nth(0).getByTestId('history-action')).toHaveText(/^版 \d+ に戻す$/);
      await page.getByTestId('tab-skills').click();
      await expect(page.getByTestId('skill-list')).toContainText(skill);
    } finally {
      // この試験の前の状態に戻す
      const res = await api.post(`/api/admin/agent-history/${baseline}/restore`, { data: { base: await latestVersion(api) }, headers });
      expect(res.status()).toBe(200);
      expect((await (await api.get('/api/admin/agents-md')).json()).content).toBe(original);
      await api.dispose();
    }
  });
});
