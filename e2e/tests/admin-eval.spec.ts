import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN, BASE_URL, loginApi, loginUi, openHarness, xsrfToken } from './helpers';

test.describe('admin-view Requirement 15: 確認用の質問集', () => {
  let api: APIRequestContext;
  let headers: Record<string, string>;

  /** 登録済みの確認用の質問をすべて消す(ほかの試験に残さない) */
  const clearCases = async () => {
    const { cases } = (await (await api.get('/api/admin/eval/cases')).json()) as { cases: Array<{ id: number }> };
    for (const c of cases) expect((await api.delete(`/api/admin/eval/cases/${c.id}`, { headers })).status()).toBe(200);
  };

  test.beforeEach(async ({ page, playwright }) => {
    api = await playwright.request.newContext({ baseURL: BASE_URL });
    await loginApi(api, ADMIN.username, ADMIN.password);
    headers = { 'X-XSRF-TOKEN': await xsrfToken(api) };
    await clearCases();
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test.afterEach(async () => {
    await clearCases();
    await api.dispose();
  });

  test('15.1〜15.6 質問を登録してまとめて実行すると合否と結果が出て、編集・削除できる', async ({ page }) => {
    const sessionsBefore = (await (await api.get('/api/sessions')).json()).sessions.length as number;
    await openHarness(page, 'eval');
    await expect(page.getByTestId('eval-cases-empty')).toBeVisible();
    await expect(page.getByTestId('eval-run')).toBeDisabled();

    // 1 件目: 選ばれた SKILL と語句が回答にあれば合格
    await page.getByTestId('eval-add').click();
    const form = page.getByTestId('eval-form');
    await page.getByTestId('eval-question').fill('手順を教えて');
    const firstSkill = form.locator('[data-testid=eval-skills] input').first();
    const skill = (await firstSkill.getAttribute('data-skill'))!;
    await firstSkill.check();
    await page.getByTestId('eval-phrases').fill('agents.md 先頭\n\n履歴メッセージ数');
    await page.getByTestId('eval-memo').fill('基本の質問');
    await page.getByTestId('eval-save').click();
    await expect(page.getByTestId('eval-notice')).toHaveText('質問を追加しました');
    await expect(form).toHaveCount(0);

    // 2 件目: エラーなら不合格
    await page.getByTestId('eval-add').click();
    await page.getByTestId('eval-question').fill('エラーを起こして');
    await page.getByTestId('eval-save').click();
    // 3 件目: 確認の問いと選択肢も語句の対象。ない語句は不合格
    await page.getByTestId('eval-add').click();
    await page.getByTestId('eval-question').fill('どちらのシステム?');
    await page.getByTestId('eval-phrases').fill('どちらも調べる\n存在しない語句');
    await page.getByTestId('eval-save').click();

    const rows = page.getByTestId('eval-case-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText(skill);
    await expect(rows.nth(0)).toContainText('「agents.md 先頭」「履歴メッセージ数」');
    await expect(rows.nth(0)).toContainText('基本の質問');
    await expect(rows.nth(0).getByTestId('eval-case-latest')).toHaveText('未実行');

    // まとめて実行する
    await page.getByTestId('eval-run').click();
    const summary = page.getByTestId('eval-summary');
    await expect(summary).toContainText('完了', { timeout: 30_000 });
    await expect(summary).toContainText('合格 1 / 3');
    await expect(page.getByTestId('eval-progress')).toHaveCount(0);
    await expect(page.getByTestId('eval-run')).toBeEnabled();

    const results = page.getByTestId('eval-result-row');
    await expect(results).toHaveCount(3);
    await expect(results.nth(0).getByTestId('eval-result-mark')).toHaveText('合格');
    await expect(results.nth(0).locator('app-route-trail')).toContainText(skill);
    await results.nth(0).getByText('回答を見る').click();
    await expect(results.nth(0)).toContainText('AGENTS.md 先頭');
    await expect(results.nth(1).getByTestId('eval-result-mark')).toHaveText('不合格');
    await expect(results.nth(1).getByTestId('eval-result-error')).toContainText('モック: 意図的なエラー');
    await expect(results.nth(2).getByTestId('eval-result-mark')).toHaveText('不合格');
    await expect(results.nth(2).getByTestId('eval-missing-phrases')).toHaveText('含まれなかった語句: 「存在しない語句」');
    await expect(rows.nth(0).getByTestId('eval-case-latest')).toHaveText('合格');
    await expect(rows.nth(1).getByTestId('eval-case-latest')).toHaveText('不合格');

    // 会話には残らない
    expect((await (await api.get('/api/sessions')).json()).sessions).toHaveLength(sessionsBefore);

    // 編集: 語句を直すと次の実行で合格になる
    await rows.nth(2).getByTestId('eval-edit').click();
    await expect(page.getByTestId('eval-phrases')).toHaveValue('どちらも調べる\n存在しない語句');
    await page.getByTestId('eval-phrases').fill('どちらも調べる');
    await page.getByTestId('eval-save').click();
    await expect(page.getByTestId('eval-notice')).toHaveText('質問を保存しました');

    // 削除: 確認を取り消せる
    page.once('dialog', (d) => void d.dismiss());
    await rows.nth(1).getByTestId('eval-delete').click();
    await expect(rows).toHaveCount(3);
    page.once('dialog', (d) => void d.accept());
    await rows.nth(1).getByTestId('eval-delete').click();
    await expect(rows).toHaveCount(2);

    await page.getByTestId('eval-run').click();
    await expect(summary).toContainText('合格 2 / 2', { timeout: 30_000 });
    await expect(summary).toContainText('完了');

    // 過去の実行を選べる(前の実行の結果は質問を消しても残る)
    const runs = page.getByTestId('eval-runs');
    await expect(runs.locator('option')).toHaveCount(2);
    await runs.selectOption({ index: 1 });
    await expect(summary).toContainText('合格 1 / 3');
    await expect(results).toHaveCount(3);
    await expect(results.nth(1)).toContainText('エラーを起こして');

    // 監査ログに残る
    const { logs } = (await (await api.get('/api/admin/audit-logs?limit=50')).json()) as { logs: Array<{ action: string }> };
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['eval_case_created', 'eval_case_updated', 'eval_case_deleted', 'eval_run_started', 'eval_run_finished']));
  });
});
