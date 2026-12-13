import { expect, test } from '@playwright/test';
import { ADMIN, ask, createUser, currentSessionId, loginUi, newChat, updateSettings } from './helpers';

test.describe('Requirement 16: モデルの選択', () => {
  test.beforeAll(async () => {
    await updateSettings({ llm: { model: 'gpt-oss:20b', models: ['qwen3:8b', 'llama3.1:8b'] } });
  });
  test.afterAll(async () => {
    await updateSettings({ llm: { model: 'gpt-oss:20b', models: [] } });
  });

  test('16.1〜16.4 利用者がモデルを選び、セッションに保存され、回答に使ったモデルが表示される', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    const select = page.getByTestId('model-select');
    // 既定のモデル + 管理者が許可したモデル
    await expect(select.locator('option')).toHaveText(['gpt-oss:20b(既定)', 'qwen3:8b', 'llama3.1:8b']);
    await expect(select).toHaveValue('');

    // 新しいチャットで選んだモデルで回答する
    await select.selectOption('qwen3:8b');
    await ask(page, '運用手順 について');
    const last = () => page.getByTestId('message-assistant').last();
    await expect(last()).toContainText('モデル: qwen3:8b');
    await expect(last().getByTestId('answer-model')).toHaveText('qwen3:8b');
    const id = await currentSessionId(page);

    // 途中で切り替えると次の質問から反映
    await select.selectOption('');
    await ask(page, '続けて質問');
    await expect(last()).toContainText('モデル: gpt-oss:20b');
    await select.selectOption('llama3.1:8b');

    // 再読込してもセッションの選択が残り、過去の回答のモデル表示も残る
    await page.reload();
    await expect(page.getByTestId('model-select')).toHaveValue('llama3.1:8b');
    await expect(page.getByTestId('answer-model')).toHaveText(['qwen3:8b', 'gpt-oss:20b']);

    // 別のセッションは既定のまま
    await newChat(page);
    await ask(page, '別セッション');
    await expect(last()).toContainText('モデル: gpt-oss:20b');

    // 許可されていないモデルは API で拒否
    const xsrf = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')!.value;
    const res = await page.request.patch(`/api/sessions/${id}`, { data: { model: 'not-allowed' }, headers: { 'X-XSRF-TOKEN': xsrf } });
    expect(res.status()).toBe(400);
  });

  test('16.5 管理者が選択肢から外したモデルのセッションは既定のモデルで回答する', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await page.getByTestId('model-select').selectOption('llama3.1:8b');
    await ask(page, '最初の質問');
    await expect(page.getByTestId('message-assistant').last()).toContainText('モデル: llama3.1:8b');
    await updateSettings({ llm: { models: ['qwen3:8b'] } });
    try {
      await page.reload();
      await expect(page.getByTestId('model-select')).toHaveValue('');
      await ask(page, '次の質問');
      await expect(page.getByTestId('message-assistant').last()).toContainText('モデル: gpt-oss:20b');
    } finally {
      await updateSettings({ llm: { models: ['qwen3:8b', 'llama3.1:8b'] } });
    }
  });
});

test.describe('Requirement 13 / 7: LLM 接続設定', () => {
  test.afterAll(async () => {
    await updateSettings({ llm: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', maxConcurrent: 2, timeoutSec: 300, models: [] } });
  });

  test('13.8 接続先種別を選ぶと API 形式(とベース URL)が自動入力され、同時接続数・タイムアウトを設定できる', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-settings').click();
    const wireApi = page.getByTestId('llm-wireapi');
    await expect(wireApi).toHaveValue('Responses API');
    await expect(wireApi).toHaveAttribute('readonly', '');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('http://127.0.0.1:11434/v1');

    await page.getByTestId('llm-provider').selectOption('litellm');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('http://127.0.0.1:4000/v1');
    await expect(wireApi).toHaveValue('Responses API');
    await page.getByTestId('llm-models').fill('model-a\nmodel-b');
    await page.getByTestId('llm-max-concurrent').fill('3');
    await page.getByTestId('llm-timeout').fill('120');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();

    const s = (await (await page.request.get('/api/admin/settings')).json()).settings;
    expect(s.llm).toMatchObject({
      provider: 'litellm',
      baseUrl: 'http://127.0.0.1:4000/v1',
      wireApi: 'responses',
      models: ['model-a', 'model-b'],
      maxConcurrent: 3,
      timeoutSec: 120,
    });
    // 範囲外は拒否
    await page.getByTestId('llm-max-concurrent').fill('0');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-error')).toContainText('llm.maxConcurrent');
  });

  test('7.6 同時接続数はシステム全体(全アカウント合計)で制限され、超えた質問は順番待ちになる', async ({ browser }) => {
    await updateSettings({ llm: { maxConcurrent: 1 } });
    const users = [await createUser(), await createUser()];
    const pages = await Promise.all(
      users.map(async (u) => {
        const ctx = await browser.newContext();
        const p = await ctx.newPage();
        await loginUi(p, u.username, u.password);
        await newChat(p);
        return p;
      }),
    );
    try {
      // 1 人目が処理中(1.5 秒)の間に 2 人目が質問する
      await pages[0].getByTestId('chat-input').fill('遅延 する質問 1');
      await pages[0].getByTestId('send').click();
      await expect(pages[0].getByTestId('progress')).toBeVisible();
      await pages[1].getByTestId('chat-input').fill('遅延 する質問 2');
      await pages[1].getByTestId('send').click();
      await expect(pages[1].getByTestId('progress')).toContainText('順番待ち');
      for (const p of pages) await expect(p.getByTestId('message-assistant')).toHaveCount(1, { timeout: 15_000 });
    } finally {
      await updateSettings({ llm: { maxConcurrent: 2 } });
      for (const p of pages) await p.context().close();
    }
  });
});
