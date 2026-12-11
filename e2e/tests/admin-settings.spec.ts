import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN, ask, createUser, loginUi, newChat, updateSettings, WORK_DIR, xsrfToken } from './helpers';

test.describe('Requirement 13 / 7: 管理者設定とエージェント設定', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test('13.1 設定を保存すると即時反映される(タイトル)', async ({ page }) => {
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('app-title').fill('社内ナレッジ QA');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    try {
      await page.getByTestId('nav-chat').click();
      await page.reload();
      await expect(page.locator('header')).toContainText('社内ナレッジ QA');
    } finally {
      await updateSettings({ app: { title: 'ナレッジ QA' } });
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

  test('13.3 / 7.2 AGENTS.md を保存するとワークスペースへ反映される', async ({ page }) => {
    await page.getByTestId('tab-agents').click();
    const editor = page.getByTestId('agents-md');
    await expect(editor).toHaveValue(/ナレッジ/);
    const original = await editor.inputValue();
    await editor.fill(`${original}\n\n## E2E 追記\n- 回答は丁寧語で行うこと\n`);
    await page.getByTestId('save-agents-md').click();
    await expect(page.locator('.success')).toBeVisible();
    const agentsMd = fs.readFileSync(path.join(WORK_DIR, 'data', 'agent', 'AGENTS.md'), 'utf8');
    expect(agentsMd).toContain('E2E 追記');
    await page.reload();
    await page.getByTestId('tab-agents').click();
    await expect(page.getByTestId('agents-md')).toHaveValue(/E2E 追記/);
  });

  test('13.4 / 13.5 / 7.3 SKILL を Copilot 互換構成で作成・編集・削除し、規則違反は拒否する', async ({ page }) => {
    await page.getByTestId('tab-skills').click();
    await expect(page.getByTestId('skill-list')).toContainText('knowledge-search');

    // 規則違反の名前
    await page.getByTestId('skill-name').fill('Bad_Name');
    await page.getByTestId('skill-desc').fill('不正');
    await page.getByTestId('create-skill').click();
    await expect(page.getByTestId('skills-error')).toBeVisible();

    await page.getByTestId('skill-name').fill('e2e-skill');
    await page.getByTestId('skill-desc').fill('E2E 用のスキル');
    await page.getByTestId('create-skill').click();
    await expect(page.getByTestId('skill-list')).toContainText('e2e-skill');
    const skillDir = path.join(WORK_DIR, 'data', 'agent', 'skills', 'e2e-skill');
    expect(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8')).toMatch(/^---\nname: e2e-skill\ndescription: E2E 用のスキル/);
    // Codex 用に同期されている
    const synced = path.join(WORK_DIR, 'data', 'agent', 'codex-home', 'skills', 'e2e-skill', 'SKILL.md');
    expect(fs.existsSync(synced)).toBe(true);

    // 編集
    // ファイルを選択し、読み込み完了を待ってから編集する
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/skills/e2e-skill/files') && r.request().method() === 'GET'),
      page.getByTestId('skill-list').locator('li', { hasText: 'e2e-skill' }).getByTestId('skill-file').first().click(),
    ]);
    await expect(page.getByTestId('skill-content')).toHaveValue(/name: e2e-skill/);
    await page.getByTestId('skill-content').fill('---\nname: e2e-skill\ndescription: 更新後\n---\n\n# 更新\n');
    await page.getByTestId('save-skill-file').click();
    await expect(page.locator('.success')).toHaveText('保存しました');
    expect(fs.readFileSync(synced, 'utf8')).toContain('# 更新');

    // 不正なファイルパスは API で拒否
    const xsrf = await xsrfToken(page.request);
    const bad = await page.request.put('/api/admin/skills/e2e-skill/files?path=..%2Fescape.md', {
      data: { content: 'x' },
      headers: { 'X-XSRF-TOKEN': xsrf },
    });
    expect(bad.status()).toBe(400);

    // 削除
    page.once('dialog', (d) => d.accept());
    await page.getByTestId('skill-list').locator('li', { hasText: 'e2e-skill' }).getByTestId('delete-skill').click();
    await expect(page.getByTestId('skill-list')).not.toContainText('e2e-skill');
    expect(fs.existsSync(skillDir)).toBe(false);
    expect(fs.existsSync(synced)).toBe(false);
  });

  test('14.5 ナレッジ・原本ディレクトリは表示のみで画面から変更できない', async ({ page }) => {
    await page.getByTestId('tab-audit').click();
    await expect(page.getByTestId('sys-knowledge')).toContainText('knowledge');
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
    await expect(answer()).toContainText('AGENTS.md 先頭: # ナレッジ QA エージェント');
    await expect(answer()).toContainText(/スキル: .*knowledge-search/);

    // 管理者が AGENTS.md と SKILL を変更
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await loginUi(admin, ADMIN.username, ADMIN.password);
    const xsrf = await xsrfToken(admin.request);
    const original = (await (await admin.request.get('/api/admin/agents-md')).json()).content as string;
    try {
      expect((await admin.request.put('/api/admin/agents-md', { data: { content: '# 変更後の指示\n' }, headers: { 'X-XSRF-TOKEN': xsrf } })).status()).toBe(200);
      expect((await admin.request.post('/api/admin/skills', { data: { name: 'zz-extra', description: '追加' }, headers: { 'X-XSRF-TOKEN': xsrf } })).status()).toBe(201);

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
