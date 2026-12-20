import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { ADMIN, ask, createUser, currentSessionId, loginUi, newChat, updateSettings } from './helpers';

test.describe('Requirement 16: モデルの選択', () => {
  test.beforeAll(async () => {
    await updateSettings({ llm: { model: 'gpt-oss:20b', models: ['qwen3:8b', 'llama3.1:8b'] } });
  });
  test.afterAll(async () => {
    await updateSettings({ llm: { model: 'gpt-oss:20b', models: [] } });
  });

  test('モデルの表があっても、設定タブはページの中だけがスクロールし、ページ全体は伸びない(保存の帯の下に余白が出ない)', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('provider-model')).toHaveCount(3);
    // 表の中の読み上げ用の文字(.sr-only・絶対配置)が文書全体を伸ばさない
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
    const bar = await page.locator('.save-bar').boundingBox();
    expect(Math.round(bar!.y + bar!.height)).toBe(page.viewportSize()!.height);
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
    await expect(wireApi).toHaveValue('Responses API(/v1/responses)');
    await expect(wireApi).toHaveAttribute('readonly', '');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('http://127.0.0.1:11434/v1');

    await page.getByTestId('llm-provider').selectOption('litellm');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('http://127.0.0.1:4000/v1');
    await expect(wireApi).toHaveValue('Responses API(/v1/responses)');
    for (const m of ['model-a', 'model-b']) {
      await page.getByTestId('provider-model-new').fill(m);
      await page.getByTestId('provider-model-add').click();
    }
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

test.describe('admin-view Requirement 2.12〜2.16: 接続先のモデル一覧からの選択', () => {
  // テスト用の OpenAI 互換の接続先(GET /v1/models だけを返す)
  let server: Server;
  let fail = false;
  const auth: Array<string | undefined> = [];
  test.beforeAll(async () => {
    server = createServer((req, res) => {
      auth.push(req.headers.authorization);
      if (fail || req.url !== '/v1/models') {
        res.writeHead(fail ? 500 : 404).end('error');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3:8b' }, { id: 'llama3.1:8b' }, { id: 'phi4' }, { id: 'qwen3:8b' }] }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    await updateSettings({ llm: { baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'e2e-key', model: 'gpt-oss:20b', models: [] } });
  });
  test.afterAll(async () => {
    await updateSettings({ llm: { baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'gpt-oss:20b', models: [] } });
    await new Promise((r) => server.close(r));
  });

  test('2.12〜2.15 モデルの表で保存済みの行を確かめ、接続先から取得した行から選んで保存すると利用者の選択肢に反映される', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-settings').click();
    // 入れ口は表だけで、保存済みの既定のモデルが未確認の行として出る
    await expect(page.getByTestId('llm-model')).toHaveCount(0);
    await expect(page.getByTestId('llm-models')).toHaveCount(0);
    const rows = page.getByTestId('provider-model');
    await expect(rows.locator('code')).toHaveText(['gpt-oss:20b']);
    await expect(rows.first()).toHaveAttribute('data-status', 'unknown');
    await expect(page.getByTestId('provider-models')).toContainText('保存済みの接続先から取得します');
    await page.getByTestId('provider-models-fetch').click();

    // 接続先にない既定のモデルが先頭、取得した行は重複を除いて名前順
    await expect(rows.locator('code')).toHaveText(['gpt-oss:20b', 'llama3.1:8b', 'phi4', 'qwen3:8b']);
    expect(auth.at(-1)).toBe('Bearer e2e-key');
    const row = (m: string) => rows.filter({ has: page.locator('code', { hasText: m }) });
    await expect(row('gpt-oss:20b')).toHaveAttribute('data-status', 'missing');
    await expect(row('gpt-oss:20b').getByTestId('provider-model-status')).toContainText('接続先に見つかりません');
    await expect(row('phi4')).toHaveAttribute('data-status', 'found');
    await expect(page.getByTestId('provider-models-missing')).toHaveText('接続先に見つからないモデル: gpt-oss:20b');

    // 絞り込み
    await page.getByTestId('provider-models-filter').fill('QWEN');
    await expect(rows.locator('code')).toHaveText(['qwen3:8b']);
    await expect(page.getByTestId('provider-models-count')).toContainText('4 件中 1 件を表示');
    await page.getByTestId('provider-model-selectable').check();
    await page.getByTestId('provider-models-filter').fill('');

    // 既定のモデルを接続先にあるものに変えると、見つからない警告が消え、前の既定の行は削除できる
    await row('llama3.1:8b').getByTestId('provider-model-default').check();
    await expect(row('llama3.1:8b').getByTestId('provider-model-selectable')).toBeDisabled();
    await expect(page.getByTestId('provider-models-missing')).toHaveCount(0);
    await row('gpt-oss:20b').getByTestId('provider-model-remove').click();
    await expect(rows.locator('code')).toHaveText(['llama3.1:8b', 'phi4', 'qwen3:8b']);
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();

    // 利用者のモデルの選択肢に反映される
    const u = await createUser();
    const ctx = await page.context().browser()!.newContext();
    const user = await ctx.newPage();
    try {
      await loginUi(user, u.username, u.password);
      await newChat(user);
      await expect(user.getByTestId('model-select').locator('option')).toHaveText(['llama3.1:8b(既定)', 'qwen3:8b']);
    } finally {
      await ctx.close();
    }
  });

  test('2.14 / 2.16 取得できないときは理由を表示し、行を追加して保存できる', async ({ page }) => {
    fail = true;
    await updateSettings({ llm: { model: 'gpt-oss:20b', models: [] } });
    try {
      await loginUi(page, ADMIN.username, ADMIN.password);
      await page.goto('/admin');
      await page.getByTestId('tab-settings').click();
      await page.getByTestId('provider-models-fetch').click();
      await expect(page.getByTestId('provider-models-error')).toContainText('HTTP 500');
      await page.getByTestId('provider-model-new').fill('manual-model');
      await page.getByTestId('provider-model-new').press('Enter');
      const added = page.getByTestId('provider-model').filter({ has: page.locator('code', { hasText: 'manual-model' }) });
      await expect(added).toHaveAttribute('data-status', 'unknown');
      await expect(added.getByTestId('provider-model-selectable')).toBeChecked();
      await expect(page.getByTestId('settings-saved')).toHaveCount(0);
      await page.getByTestId('save-settings').click();
      await expect(page.getByTestId('settings-saved')).toBeVisible();
      const s = (await (await page.request.get('/api/admin/settings')).json()).settings;
      expect(s.llm.models).toEqual(['manual-model']);
    } finally {
      fail = false;
    }
  });
});
