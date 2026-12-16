import { expect, test, type Page } from '@playwright/test';
import { ADMIN, ask, createUser, loginUi, newChat, xsrfToken, openConfigFile, openHarness, saveDraft } from './helpers';

const lastAnswer = (page: Page) => page.getByTestId('message-assistant').last();

test.describe('chat-view Requirement 12: 回答へのフィードバック', () => {
  test('12.2 / 12.4 / 12.7 「役に立たなかった」とメモを保存し、再読み込み後も出て、取り消せる', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, 'system1 の運用手順を教えて');
    const answer = lastAnswer(page);
    const bad = answer.getByTestId('feedback-bad');
    await expect(bad).toHaveAttribute('aria-pressed', 'false');
    await bad.click();
    await expect(bad).toHaveAttribute('aria-pressed', 'true');
    await expect(answer.getByTestId('feedback-form')).toContainText('どう調べるとよかったか(任意)');
    await expect(answer.getByTestId('feedback-form')).toContainText('管理者に共有されます');
    await answer.getByTestId('feedback-memo').fill('system2 の運用手順書も見てほしかった');
    await answer.getByTestId('feedback-save').click();
    await expect(answer.getByTestId('feedback-memo-view')).toContainText('メモ: system2 の運用手順書も見てほしかった');

    await page.reload();
    const reloaded = lastAnswer(page);
    await expect(reloaded.getByTestId('feedback-bad')).toHaveAttribute('aria-pressed', 'true');
    await expect(reloaded.getByTestId('feedback-memo-view')).toContainText('system2 の運用手順書も見てほしかった');

    // 選択中をもう一度押すと取り消す
    await reloaded.getByTestId('feedback-bad').click();
    await expect(reloaded.getByTestId('feedback-bad')).toHaveAttribute('aria-pressed', 'false');
    await expect(reloaded.getByTestId('feedback-memo-view')).toHaveCount(0);
    await page.reload();
    await expect(lastAnswer(page).getByTestId('feedback-bad')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('admin-view Requirement 6 / 7: フィードバックタブと改善案', () => {
  test('6.1 / 6.4 / 7.3 / 7.4 / 7.6 付けたフィードバックが一覧と詳細に出て、改善案を仮適用して保存すると対応済みになり一覧から消える', async ({ page }) => {
    // 利用者がフィードバックを付ける
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    const question = `フィードバックの確認 ${Date.now()}`;
    await ask(page, question);
    await lastAnswer(page).getByTestId('feedback-bad').click();
    await lastAnswer(page).getByTestId('feedback-memo').fill('言い換えでも探してほしい');
    await lastAnswer(page).getByTestId('feedback-save').click();
    await expect(lastAnswer(page).getByTestId('feedback-memo-view')).toBeVisible();
    await page.getByTestId('logout').click();

    await loginUi(page, ADMIN.username, ADMIN.password);
    const xsrf = await xsrfToken(page.request);
    const original = (await (await page.request.get('/api/admin/agents-md')).json()).content as string;
    const skill = ((await (await page.request.get('/api/admin/skills')).json()).skills as { name: string }[])[0].name;
    const refPath = 'references/feedback-notes.md';
    try {
      await page.goto('/admin');
      await openHarness(page, 'feedback');
      const row = page.getByTestId('feedback-row').filter({ hasText: question });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('役に立たなかった');
      await expect(row).toContainText('言い換えでも探してほしい');
      await expect(row).toContainText(`表示_${u.username}`);
      await expect(row.getByTestId('feedback-status')).toHaveText('未対応');

      // 詳細
      await row.getByTestId('feedback-open').click();
      const detail = page.getByTestId('feedback-detail');
      await expect(detail).toContainText(question);
      await expect(detail.getByTestId('thought-step').first()).toBeVisible();
      await expect(detail.getByTestId('detail-memo')).toHaveText('言い換えでも探してほしい');

      // 改善案(モック)
      await row.getByTestId('feedback-select').check();
      await page.getByTestId('propose').click();
      await expect(page.getByTestId('proposal-summary')).toContainText('1 件のフィードバック');
      const changes = page.getByTestId('proposal-change');
      await expect(changes).toHaveCount(2);
      await expect(changes.nth(0)).toContainText('AGENTS.md');
      await expect(changes.nth(0).getByTestId('change-action')).toHaveText('更新');
      await expect(changes.nth(0).locator('.diff-add')).toContainText(['フィードバックからの補足']);
      await expect(changes.nth(1).getByTestId('proposal-path')).toHaveText(`.agents/skills/${skill}/${refPath}`);
      await expect(changes.nth(1).getByTestId('change-action')).toHaveText('新規');

      // 仮適用: AGENT 設定へ移り、未保存の変更に 2 件が入る。保存済みの内容はまだ変わらない
      await expect(page.getByTestId('apply-change')).toHaveCount(0);
      await page.getByTestId('proposal-stage').click();
      await expect(page.getByTestId('draft-toggle')).toContainText('未保存の変更 2 件');
      await expect(page.getByTestId('draft-row')).toHaveCount(2);
      await expect(page.getByTestId('draft-note')).toHaveValue(/^改善案: /);
      await expect(page.getByTestId('config-content')).toHaveValue(/フィードバックからの補足/);
      expect(await (await page.request.get('/api/admin/agents-md')).text()).not.toContain('フィードバックからの補足');

      // 保存すると版として履歴に残り、フィードバックが対応済みになる
      await saveDraft(page);
      await expect(page.getByTestId('draft-count')).toContainText('未保存の変更はありません');
      await openConfigFile(page, 'AGENTS.md');
      await expect(page.getByTestId('config-content')).toHaveValue(/フィードバックからの補足/);
      await openHarness(page, 'feedback');
      await expect(page.getByTestId('feedback-row').filter({ hasText: question })).toHaveCount(0);
      await page.getByTestId('filter-status').selectOption('done');
      await expect(page.getByTestId('feedback-row').filter({ hasText: question }).getByTestId('feedback-status')).toHaveText('対応済み');
    } finally {
      await page.request.put('/api/admin/agents-md', { data: { content: original }, headers: { 'X-XSRF-TOKEN': xsrf } });
      await page.request.delete(`/api/admin/skills/${skill}/files?path=${encodeURIComponent(refPath)}`, { headers: { 'X-XSRF-TOKEN': xsrf } });
    }
  });

  test('18.4 / 18.5 修整を取り入れず対応完了にでき、改善案の後に内容が変わっていれば仮適用しない', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    const question = `取り入れない確認 ${Date.now()}`;
    await ask(page, question);
    await lastAnswer(page).getByTestId('feedback-bad').click();
    await lastAnswer(page).getByTestId('feedback-memo').fill('補足がほしい');
    await lastAnswer(page).getByTestId('feedback-save').click();
    await expect(lastAnswer(page).getByTestId('feedback-memo-view')).toBeVisible();
    await page.getByTestId('logout').click();

    await loginUi(page, ADMIN.username, ADMIN.password);
    const xsrf = await xsrfToken(page.request);
    const original = (await (await page.request.get('/api/admin/agents-md')).json()).content as string;
    try {
      await page.goto('/admin');
      await openHarness(page, 'feedback');
      const row = page.getByTestId('feedback-row').filter({ hasText: question });
      await row.getByTestId('feedback-select').check();
      await page.getByTestId('propose').click();
      await expect(page.getByTestId('proposal-change').first()).toBeVisible();
      // 改善案を作った後に、保存済みの AGENTS.md が変わった
      await page.request.put('/api/admin/agents-md', { data: { content: `${original}\n別の管理者の変更\n` }, headers: { 'X-XSRF-TOKEN': xsrf } });
      await page.getByTestId('proposal-stage').click();
      await expect(page.getByTestId('proposal-error')).toContainText('AGENTS.md');
      await expect(page.getByTestId('proposal-stage')).toBeVisible();
      // 取り入れずに対応完了
      await page.getByTestId('mark-done').click();
      await expect(page.getByTestId('feedback-row').filter({ hasText: question })).toHaveCount(0);
    } finally {
      await page.request.put('/api/admin/agents-md', { data: { content: original }, headers: { 'X-XSRF-TOKEN': xsrf } });
    }
  });
});
