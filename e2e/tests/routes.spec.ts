import { expect, test } from '@playwright/test';
import { ask, createUser, loginUi, newChat, updateSettings } from './helpers';

test.describe('chat-view Requirement 7 / 8: 経路の表示と確認(問い返し)', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
  });

  test('7.1 / 7.2 / 7.3 / 7.5 / 7.6 生成中は途中の経路、完了後は確定した経路と選んだ理由を表示する', async ({ page }) => {
    await page.getByTestId('chat-input').fill('遅延 運用手順を教えて');
    await page.getByTestId('send').click();
    // 生成中: 「見極め中」+ 途中で受け取ったエージェント
    const pending = page.getByTestId('route-pending');
    await expect(pending).toContainText('見極め中');
    await expect(pending).toContainText('knowledge-search');
    await expect(page.getByTestId('announce')).toHaveText('knowledge-search を選びました');
    await expect(page.getByTestId('message-assistant')).toHaveCount(1, { timeout: 20_000 });
    await expect(pending).toHaveCount(0);

    const line = page.getByTestId('message-assistant').getByTestId('route-line');
    await expect(line).toHaveCount(1);
    await expect(line.locator('.route-step')).toHaveText(['system1', '本番', 'knowledge-search']);
    await expect(line.getByRole('list', { name: '選んだ経路' })).toBeVisible();
    // 回答の本文には経路のブロックが残らない
    await expect(page.getByTestId('message-assistant')).not.toContainText('original-agent');
    await expect(page.getByTestId('announce')).toHaveText('system1・本番・knowledge-searchを選びました');
    // 選んだ理由は既定で閉じ、開くと表示される
    const reason = line.getByTestId('route-reason');
    await expect(reason.locator('p')).toBeHidden();
    await reason.locator('summary').click();
    await expect(reason.locator('p')).toHaveText('モック: 質問の言葉から system1 を選びました');
  });

  test('7.4 経路を取り出せなかった回答には経路を出さない', async ({ page }) => {
    await ask(page, '経路不正 運用手順');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer.locator('h2')).toHaveText('モック回答');
    await expect(answer.getByTestId('route-trail')).toHaveCount(0);
  });

  test('8.1 / 8.2 / 8.4 / 8.5 確認の選択肢を押すと質問として送られ、回答済みになる', async ({ page }) => {
    await ask(page, 'どちらの夜間バッチ?');
    const card = page.getByTestId('clarify-card');
    await expect(card).toContainText('どのシステムについての質問ですか?');
    await expect(card).toContainText('モック: 対象のシステムを決めきれませんでした');
    await expect(page.getByTestId('announce')).toHaveText('確認があります: どのシステムについての質問ですか?');
    const options = card.getByTestId('clarify-option');
    await expect(options).toHaveText(['system1', 'system2', 'どちらも調べる']);
    await expect(card.locator('button.primary')).toHaveCount(0);

    await options.nth(0).click();
    await expect(page.getByTestId('message-user').last().locator('.user-text')).toHaveText('system1');
    await expect(page.getByTestId('message-assistant')).toHaveCount(2, { timeout: 20_000 });
    await expect(options.nth(0)).toHaveClass(/chosen/);
    for (let i = 0; i < 3; i++) await expect(options.nth(i)).toBeDisabled();
    await expect(page.getByTestId('message-assistant').last().getByTestId('route-line')).toHaveCount(1);
  });

  test('8.3 確認中も入力欄から自由に質問できる(回答済みにはならない)', async ({ page }) => {
    await ask(page, 'どちらの手順?');
    await expect(page.getByTestId('chat-input')).toBeEnabled();
    await ask(page, '障害対応 の手順');
    const options = page.getByTestId('clarify-card').getByTestId('clarify-option');
    await expect(options.first()).toBeEnabled();
    await expect(page.locator('.clarify-option.chosen')).toHaveCount(0);
  });
});

test.describe('chat-view Requirement 2.7: ウェルカムの案内できるシステム', () => {
  test('案内できるシステムを設定するとウェルカムに一覧が出る', async ({ page }) => {
    const u = await createUser();
    await updateSettings({ app: { systems: ['system1', 'system2'] } });
    try {
      await loginUi(page, u.username, u.password);
      await newChat(page);
      await expect(page.getByTestId('welcome-systems').locator('li')).toHaveText(['system1', 'system2']);
    } finally {
      await updateSettings({ app: { systems: [] } });
    }
    await page.reload();
    await expect(page.getByTestId('welcome-systems')).toHaveCount(0);
  });
});

test.describe('chat-view Requirement 10 / knowledge-qa-system 24: 対象システムの指定', () => {
  test.beforeEach(async () => {
    await updateSettings({ app: { systems: ['system1', 'system2'] } });
  });
  test.afterEach(async () => {
    await updateSettings({ app: { systems: [] } });
  });

  test('10.1 / 10.3 / 10.6 / 24.3 対象システムを選んで送ると AI に指定が渡り、質問に名前が出て、再読み込み後も残る', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    const select = page.getByTestId('system-select');
    await expect(select.locator('option')).toHaveText(['自動(質問から判断)', 'system1', 'system2']);
    await expect(select).toHaveValue('');
    await select.selectOption('system2');
    await ask(page, '運用手順を教えて');
    const question = page.getByTestId('message-user').last();
    await expect(question.getByTestId('question-system')).toHaveText(/system2/);
    // モックは、AI に渡った指定を経路のシステムにする
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer).toContainText('対象システムの指定: system2');
    await expect(answer.getByTestId('route-line').locator('.route-step').first()).toHaveText('system2');

    // 自動に戻して送ると、その質問には出ない
    await select.selectOption('');
    await ask(page, '運用手順をもう一度');
    await expect(page.getByTestId('message-user').last().getByTestId('question-system')).toHaveCount(0);
    await expect(page.getByTestId('message-assistant').last()).toContainText('対象システムの指定: なし');

    await select.selectOption('system1');
    await page.reload();
    await expect(page.getByTestId('system-select')).toHaveValue('system1');
    await expect(page.getByTestId('question-system')).toHaveCount(1);
    await expect(page.getByTestId('message-user').first().getByTestId('question-system')).toHaveText(/system2/);
  });

  test('10.7 ウェルカムのシステムを押すと対象システムに選ばれる', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    const chip = page.getByTestId('welcome-systems').getByRole('button', { name: 'system1' });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('system-select')).toHaveValue('system1');
  });
});
