import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN, ask, BASE_URL, createUser, currentSessionId, loginApi, loginUi, newChat, xsrfToken } from './helpers';

interface Stats {
  summary: { questions: number; feedback: { good: number; bad: number } };
  skills: Array<{ name: string; uses: number; good: number }>;
  noRoute: { uses: number; good: number };
}

/**
 * 管理者として直近 7 日の統計を API で取得する(画面と同じ時差で数える)。
 *
 * @param request - 管理者でログイン済みの要求
 * @param tz - 時差(分)
 * @returns 統計
 */
async function fetchStats(request: APIRequestContext, tz: number): Promise<Stats> {
  const res = await request.get(`/api/admin/stats?days=7&tz=${tz}`);
  expect(res.status()).toBe(200);
  return (await res.json()).stats as Stats;
}

const kpi = (page: Page, id: string) => page.getByTestId(id).locator('.stats-kpi-value');

test.describe('admin-view Requirement 8: 統計タブ', () => {
  test('8.1 / 8.2 / 8.5 質問とフィードバックが統計タブの数値と SKILL の表に反映され、会話を削除しても数は変わらない', async ({ page, playwright }) => {
    const tz = await page.evaluate(() => new Date().getTimezoneOffset());
    const admin = await playwright.request.newContext({ baseURL: BASE_URL });
    await loginApi(admin, ADMIN.username, ADMIN.password);
    const before = await fetchStats(admin, tz);

    // 利用者が質問し、「役に立った」を付ける
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, 'system1 の運用手順を教えて');
    const sessionId = await currentSessionId(page);
    await page.getByTestId('message-assistant').last().getByTestId('feedback-good').click();
    await expect(page.getByTestId('message-assistant').last().getByTestId('feedback-good')).toHaveAttribute('aria-pressed', 'true');

    const after = await fetchStats(admin, tz);
    expect(after.summary.questions).toBe(before.summary.questions + 1);
    expect(after.summary.feedback.good).toBe(before.summary.feedback.good + 1);
    const used = after.skills.find((s) => s.uses === (before.skills.find((b) => b.name === s.name)?.uses ?? 0) + 1);
    expect(used, 'この質問で使った SKILL').toBeDefined();
    expect(used!.good).toBe((before.skills.find((b) => b.name === used!.name)?.good ?? 0) + 1);

    // 会話を削除しても数は残る
    const xsrf = await xsrfToken(page.request);
    expect((await page.request.delete(`/api/sessions/${sessionId}`, { headers: { 'X-XSRF-TOKEN': xsrf } })).status()).toBeLessThan(300);
    await page.getByTestId('logout').click();

    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await expect(page.getByTestId('tab-stats')).toBeVisible();
    const tabs = await page.getByRole('tab').allTextContents();
    expect(tabs.map((t) => t.trim()).indexOf('統計')).toBe(tabs.map((t) => t.trim()).indexOf('フィードバック') + 1);
    await page.getByTestId('tab-stats').click();
    await expect(page.getByTestId('stats-days')).toHaveValue(/30/);
    await page.getByTestId('stats-days').selectOption({ label: '直近 7 日' });
    await expect(kpi(page, 'kpi-questions')).toHaveText(String(after.summary.questions));
    const fb = after.summary.feedback;
    await expect(page.getByTestId('kpi-rate')).toContainText(`評価 ${fb.good + fb.bad} 件`);
    const row = page.getByTestId('stats-skill-row').filter({ has: page.locator('code', { hasText: new RegExp(`^${used!.name}$`) }) });
    await expect(row.locator('td').nth(1)).toHaveText(String(used!.uses));
    await expect(row.locator('td').nth(2)).toHaveText(String(used!.good));
    await expect(page.getByTestId('stats-noroute-row')).toContainText('(経路なし)');
    await expect(page.getByTestId('stats-note')).toContainText('記録は会話やアカウントを削除しても残ります');

    // グラフ: 今日の質問の数を吹き出しとキーボードで確かめる
    const chart = page.getByTestId('chart-questions');
    await expect(chart.getByTestId('chart-hit')).toHaveCount(7);
    await chart.getByTestId('chart-plot').focus();
    await page.keyboard.press('End');
    await expect(chart.getByTestId('chart-tooltip')).toBeVisible();
    await chart.getByText('表で見る').click();
    await expect(chart.getByTestId('chart-table').locator('tbody tr')).toHaveCount(7);
    await admin.dispose();
  });
});
