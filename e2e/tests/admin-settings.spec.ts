import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN,
  ask,
  createUser,
  loginUi,
  newChat,
  updateSettings,
  WORK_DIR,
  xsrfToken,
  openHarness,
  openConfigFile,
  treeItem,
  treeMenu,
  saveDraft,
} from './helpers';

test.describe('Requirement 13 / 7: 管理者設定とエージェント設定', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test('13.1 設定を保存すると即時反映される(タイトル)', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('app-title').fill('チーム Knowledge Compass');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    try {
      await page.getByTestId('nav-chat').click();
      await page.reload();
      await expect(page.locator('header.topbar')).toContainText('チーム Knowledge Compass');
    } finally {
      await updateSettings({ app: { title: 'Knowledge Compass' } });
    }
  });

  test('admin-view 2.11 表示形式の規則を管理画面で保存すると、ナレッジ画面の表示形式に反映される', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('rule-add').click();
    await expect(page.getByTestId('format-rule')).toHaveCount(1);
    const row = page.getByTestId('format-rule').first();
    await row.getByTestId('rule-type').selectOption('ext');
    await row.getByTestId('rule-value').fill('.ddl');
    await row.getByTestId('rule-format').selectOption('sql');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    try {
      await page.goto('/knowledge?path=' + encodeURIComponent('default/code/sql/テーブル定義.ddl'));
      await expect(page.getByTestId('viewer-format')).toHaveText('SQL');
      // 再表示で同じ規則が戻り、不正な値は行にエラーが出る
      await page.goto('/admin');
      await page.getByTestId('tab-settings').click();
      await expect(page.getByTestId('format-rule')).toHaveCount(1);
      await expect(page.getByTestId('rule-value')).toHaveValue('.ddl');
      await page.getByTestId('rule-add').click();
      await expect(page.getByTestId('format-rule')).toHaveCount(2);
      const bad = page.getByTestId('format-rule').nth(1);
      await bad.getByTestId('rule-type').selectOption('dir');
      await bad.getByTestId('rule-value').fill('../etc');
      await page.getByTestId('save-settings').click();
      await expect(bad.getByTestId('rule-error')).toBeVisible();
      await expect(page.getByTestId('format-rule').first().getByTestId('rule-error')).toHaveCount(0);
    } finally {
      await updateSettings({ app: { formatRules: [] } });
    }
  });

  test('admin-view 2.10 案内できるシステムを 1 行 1 件で保存すると、ログイン済みのアプリ設定に反映される', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('app-systems').fill(' system1 \n\nsystem2\n');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    try {
      expect((await (await page.request.get('/api/config')).json()).systems).toEqual(['system1', 'system2']);
      await page.reload();
      await page.getByTestId('tab-settings').click();
      await expect(page.getByTestId('app-systems')).toHaveValue('system1\nsystem2');
      // 上限違反は保存されず、不正な項目が示される
      await page.getByTestId('app-systems').fill('a\na');
      await page.getByTestId('save-settings').click();
      await expect(page.getByTestId('settings-error')).toContainText('app.systems');
    } finally {
      await updateSettings({ app: { systems: [] } });
    }
  });

  test('13.2 不正な設定値は拒否されエラー箇所が表示される', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('compress-threshold').fill('5');
    await page.getByTestId('keep-recent').fill('9');
    await page.getByTestId('blocked-patterns').fill('(未閉じ');
    await page.getByTestId('save-settings').click();
    const err = page.getByTestId('settings-error');
    await expect(err).toBeVisible();
    await expect(err).toContainText('history.keepRecent');
    await expect(err).toContainText('guardrail.blockedPatterns');
    const s = await (await page.request.get('/api/admin/settings')).json();
    expect(s.settings.history.keepRecent).toBe(4);
  });

  test('13.6 API キーは画面に平文で再表示されない', async ({ page }) => {
    await updateSettings({ llm: { apiKey: 'sk-very-secret-key' } });
    try {
      await loginUi(page, ADMIN.username, ADMIN.password);
      await page.goto('/admin');
      await page.getByTestId('tab-settings').click();
      await expect(page.locator('input[name="llmApiKey"]')).toHaveValue('********');
      const body = await (await page.request.get('/api/admin/settings')).text();
      expect(body).not.toContain('sk-very-secret-key');
      // マスク値のまま保存しても既存のキーは保持される
      await page.getByTestId('save-settings').click();
      await expect(page.getByTestId('settings-saved')).toBeVisible();
      const toml = fs.readFileSync(path.join(WORK_DIR, 'data', 'agent', 'codex-home', 'config.toml'), 'utf8');
      expect(toml).not.toContain('sk-very-secret-key');
    } finally {
      await updateSettings({ llm: { apiKey: '' } });
    }
  });

  test('13.7 接続テストの結果が表示される', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    // E2E 環境では LLM / Embedding は起動していないため、失敗結果が表示されることを確認する
    await page.getByRole('button', { name: '接続テスト' }).click();
    await expect(page.getByTestId('test-result-llm')).not.toBeEmpty();
    await page.getByRole('button', { name: 'Embedding テスト' }).click();
    await expect(page.getByTestId('test-result-embedding')).not.toBeEmpty();
  });

  test('13.7 接続テストは保存前の編集中の値で確かめ、要約モデルが空なら要約モデルテストは押せない', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    // 保存せずに不正なベース URL へ変えると、その値が検証される(保存済みの値では確かめない)
    await page.getByTestId('llm-baseurl').fill('not-a-url');
    await page.getByTestId('test-llm').click();
    await expect(page.getByTestId('test-result-llm')).toContainText('llm.baseUrl');
    await page.getByTestId('lm-baseurl').fill('not-a-url');
    await page.getByTestId('test-embedding').click();
    await expect(page.getByTestId('test-result-embedding')).toContainText('lightModel.baseUrl');
    // 要約モデルが空なら押せず、入れると押せる
    const summary = page.getByTestId('test-summary');
    await expect(summary).toBeDisabled();
    await page.locator('input[name=summaryModel]').fill('tiny');
    await expect(summary).toBeEnabled();
    await page.locator('input[name=summaryModel]').fill(' ');
    await expect(summary).toBeDisabled();
  });

  test('軽量モデル(ガードレール・要約)も接続先種別を選べ、ベース URL の既定値と OpenAI の API キー必須が AI 接続先と同じく働く', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    const provider = page.getByTestId('lm-provider');
    await expect(provider).toHaveValue('ollama');
    await expect(provider.locator('option')).toHaveText(['Ollama', 'LiteLLM', 'vLLM', 'llama.cpp', 'OpenAI 互換', 'OpenAI']);
    // 既定値のベース URL は種別に合わせて置き換わる
    await provider.selectOption('litellm');
    await expect(page.getByTestId('lm-baseurl')).toHaveValue('http://127.0.0.1:4000/v1');
    await provider.selectOption('openai');
    await expect(page.getByTestId('lm-baseurl')).toHaveValue('https://api.openai.com/v1');
    await expect(page.getByTestId('lm-apikey-error')).toHaveText('OpenAI では API キーが必要です');
    await expect(page.getByTestId('save-settings')).toBeDisabled();
    await page.getByTestId('lm-apikey').fill('sk-e2e');
    await expect(page.getByTestId('lm-apikey-error')).toHaveCount(0);
    await expect(page.getByTestId('save-settings')).toBeEnabled();
  });

  test('13.3 / 7.2 AGENTS.md を保存するとワークスペースへ反映される', async ({ page }) => {
    await openHarness(page, 'config');
    await openConfigFile(page, 'AGENTS.md');
    const editor = page.getByTestId('config-content');
    await expect(editor).toHaveValue(/ナレッジ/);
    const original = await editor.inputValue();
    await editor.fill(`${original}\n\n## E2E 追記\n- 回答は丁寧語で行うこと\n`);
    await expect(page.getByTestId('editor-dirty')).toBeVisible();
    await saveDraft(page);
    await expect(page.getByTestId('config-message')).toContainText('1 件の変更を保存しました');
    await expect(page.getByTestId('editor-dirty')).toHaveCount(0);
    const agentsMd = fs.readFileSync(path.join(WORK_DIR, 'data', 'agent', 'AGENTS.md'), 'utf8');
    expect(agentsMd).toContain('E2E 追記');
    await page.reload();
    await openHarness(page, 'config');
    await openConfigFile(page, 'AGENTS.md');
    await expect(page.getByTestId('config-content')).toHaveValue(/E2E 追記/);
  });

  test('13.4 / 13.5 / 7.3 SKILL を右クリックのメニューで作成・編集・削除し、規則違反は拒否する', async ({ page }) => {
    await openHarness(page, 'config');
    await expect(treeItem(page, '.agents/skills/knowledge-search')).toBeVisible();
    page.on('dialog', (d) => void d.accept());

    // 規則違反の名前
    await treeMenu(page, '.agents/skills', 'new-skill');
    await page.getByTestId('popup-name').fill('Bad_Name');
    await page.getByTestId('popup-desc').fill('不正');
    await page.getByTestId('popup-ok').click();
    await expect(page.getByTestId('popup-error')).toContainText('小文字の英数字');
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');

    // 入力欄の誤りを直すと、そのまま作れる(保存するまでは未保存の変更)
    await page.getByTestId('popup-name').fill('e2e-skill');
    await page.getByTestId('popup-desc').fill('E2E 用のスキル');
    await page.getByTestId('popup-ok').click();
    // 作った SKILL の SKILL.md を開く
    await expect(page.getByTestId('editor-path')).toHaveText('.agents/skills/e2e-skill/SKILL.md');
    await expect(page.getByTestId('config-content')).toHaveValue(/name: e2e-skill/);
    await expect(page.getByTestId('draft-toggle')).toHaveText(/1 件/);
    const skillDir = path.join(WORK_DIR, 'data', 'agent', 'skills', 'e2e-skill');
    expect(fs.existsSync(skillDir)).toBe(false);
    await saveDraft(page);
    await expect(page.getByTestId('config-message')).toContainText('1 件の変更を保存しました');
    await expect(treeItem(page, '.agents/skills/e2e-skill')).toHaveAttribute('title', 'E2E 用のスキル');
    expect(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8')).toMatch(/^---\nname: e2e-skill\ndescription: E2E 用のスキル/);
    // Codex 用に同期されている
    const synced = path.join(WORK_DIR, 'data', 'agent', 'codex-home', 'skills', 'e2e-skill', 'SKILL.md');
    // 写し先は作り直されることがあるため、そろうまで待って読む
    await expect.poll(() => fs.existsSync(synced)).toBe(true);

    // 編集
    await page.getByTestId('config-content').fill('---\nname: e2e-skill\ndescription: 更新後\n---\n\n# 更新\n');
    await saveDraft(page);
    await expect(page.getByTestId('config-message')).toContainText('1 件の変更を保存しました');
    await expect.poll(() => (fs.existsSync(synced) ? fs.readFileSync(synced, 'utf8') : '')).toContain('# 更新');

    // 「新しいファイル」で既にあるパス(SKILL.md)を入れても上書きしない
    await treeMenu(page, '.agents/skills/e2e-skill', 'new-file');
    await page.getByTestId('popup-name').fill('SKILL.md');
    await page.getByTestId('popup-name').press('Enter');
    await expect(page.getByTestId('popup-error')).toContainText('既にあります');
    await page.getByTestId('popup-name').press('Escape');
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    expect(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8')).toContain('# 更新');

    // 不正なファイルパスは API で拒否
    const xsrf = await xsrfToken(page.request);
    for (const p of ['.agents/skills/e2e-skill/..%2F..%2Fescape.md', '..%2Fescape.md']) {
      const bad = await page.request.put(`/api/admin/agent-config/file?path=${p}`, { data: { content: 'x' }, headers: { 'X-XSRF-TOKEN': xsrf } });
      expect(bad.status()).toBe(400);
    }

    // 削除
    await treeMenu(page, '.agents/skills/e2e-skill', 'delete');
    await expect(page.getByTestId('editor-empty')).toBeVisible();
    // 保存するまでは、ファイルは残る(取り消し線で出る)
    expect(fs.existsSync(skillDir)).toBe(true);
    await saveDraft(page);
    await expect(treeItem(page, '.agents/skills/e2e-skill')).toHaveCount(0);
    expect(fs.existsSync(skillDir)).toBe(false);
    expect(fs.existsSync(synced)).toBe(false);
  });

  test('14.5 ナレッジ・原本ディレクトリは表示のみで画面から変更できない', async ({ page }) => {
    await page.getByTestId('tab-audit').click();
    const table = page.getByTestId('sys-knowledge-bases');
    await expect(table.locator('th')).toHaveText(['番号', '名前', 'ナレッジディレクトリ', '原本ディレクトリ']);
    // 環境変数の名前と値を出す
    await expect(table.locator('tbody td')).toHaveText(['1', /^KNOWLEDGE_NAME1 default$/, /^KNOWLEDGE_DIR1 .*knowledge$/, /^ORIGINALS_DIR1 .*originals$/]);
    await expect(page.locator('input[name*="knowledge" i]')).toHaveCount(0);
    const xsrf = await xsrfToken(page.request);
    const res = await page.request.put('/api/admin/settings', { data: { knowledgeDir: '/' }, headers: { 'X-XSRF-TOKEN': xsrf } });
    const s = await (await page.request.get('/api/admin/settings')).json();
    expect(JSON.stringify(s)).not.toContain('knowledgeDir');
    expect([200, 400]).toContain(res.status());
  });
});

test.describe('Requirement 7: エージェント実行基盤(画面から確認できる範囲)', () => {
  test('7.2 / 7.3 保存した AGENTS.md と SKILL が次回の質問から実行ディレクトリへ配置される', async ({ page, browser }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, '運用手順 について');
    const answer = () => page.getByTestId('message-assistant').last();
    await expect(answer()).toContainText('AGENTS.md 先頭: # Knowledge Compass ナレッジ検索エージェント');
    await expect(answer()).toContainText(/スキル: .*knowledge-search/);

    // 管理者が AGENTS.md と SKILL を変更
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await loginUi(admin, ADMIN.username, ADMIN.password);
    const xsrf = await xsrfToken(admin.request);
    const original = (await (await admin.request.get('/api/admin/agents-md')).json()).content as string;
    try {
      expect((await admin.request.put('/api/admin/agents-md', { data: { content: '# 変更後の指示\n' }, headers: { 'X-XSRF-TOKEN': xsrf } })).status()).toBe(
        200,
      );
      expect(
        (await admin.request.post('/api/admin/skills', { data: { name: 'zz-extra', description: '追加' }, headers: { 'X-XSRF-TOKEN': xsrf } })).status(),
      ).toBe(201);

      await ask(page, '運用手順 について再度');
      await expect(answer()).toContainText('AGENTS.md 先頭: # 変更後の指示');
      await expect(answer()).toContainText(/スキル: .*knowledge-search.*, zz-extra/);
    } finally {
      await admin.request.put('/api/admin/agents-md', { data: { content: original }, headers: { 'X-XSRF-TOKEN': xsrf } });
      await admin.request.delete('/api/admin/skills/zz-extra', { headers: { 'X-XSRF-TOKEN': xsrf } });
      await ctx.close();
    }
  });
});
