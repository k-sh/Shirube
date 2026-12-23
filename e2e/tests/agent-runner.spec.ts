import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginUi, updateSettings } from './helpers';

/** 設定タブを開く */
async function openSettings(page: Page): Promise<void> {
  await loginUi(page, ADMIN.username, ADMIN.password);
  await page.goto('/admin');
  await page.getByTestId('tab-settings').click();
  await expect(page.getByTestId('agent-runner')).toBeVisible();
}

test.describe('Requirement 22: エージェント方式と接続先の組み合わせ', () => {
  test.afterAll(async () => {
    // 他のテストのため、実行方式をモックへ、接続先を Ollama へ戻す
    await updateSettings({ agent: { runner: 'mock' }, llm: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '' } });
  });

  test('22.8 「エージェント」が「AI 接続先」より上に並び、22.1 実行方式の選択肢に 4 つの CLI がある', async ({ page }) => {
    await openSettings(page);
    const legends = await page.locator('form.settings legend').allTextContents();
    expect(legends.indexOf('エージェント')).toBe(0);
    expect(legends.indexOf('AI 接続先(エージェントが使用)')).toBe(1);
    const options = await page.getByTestId('agent-runner').locator('option').allTextContents();
    expect(options).toEqual(expect.arrayContaining(['Codex CLI', 'OpenCode', 'Claude Code', 'Gemini CLI', 'GitHub Copilot CLI', 'original-agent(CLI 不要)']));
    // 並びは、original-agentが先頭、続けてアルファベット順(モックは開発用なので最後)
    expect(options.map((o) => o.replace(/\(.*$/, ''))).toEqual([
      'original-agent',
      'Claude Code',
      'Codex CLI',
      'Gemini CLI',
      'GitHub Copilot CLI',
      'OpenCode',
      'モック',
    ]);
  });

  test('22.2・22.3 方式ごとに実行ファイルの欄と説明が変わり、OS のサンドボックスがない方式には注意が出る', async ({ page }) => {
    await openSettings(page);
    const runner = page.getByTestId('agent-runner');
    await runner.selectOption('codex');
    await expect(page.getByTestId('agent-runner-info')).toContainText('AGENTS.md');
    await expect(page.getByTestId('agent-runner-info')).toContainText('サンドボックスで制限します');
    await expect(page.getByTestId('agent-runner-warning')).toHaveCount(0);
    await expect(page.getByTestId('agent-runner-path')).toHaveValue('codex');
    await expect(page.locator('textarea[name=extraConfigToml]')).toBeVisible();

    await runner.selectOption('opencode');
    await expect(page.getByTestId('agent-runner-warning')).toContainText('OpenCode はコマンドを OS のサンドボックスで制限しません');
    await expect(page.getByTestId('agent-runner-path')).toHaveValue('opencode');
    await expect(page.locator('textarea[name=extraConfigToml]')).toHaveCount(0);

    await runner.selectOption('claude-code');
    await expect(page.getByTestId('agent-runner-info')).toContainText('CLAUDE.md');
    await expect(page.getByTestId('agent-runner-warning')).toBeVisible();

    await runner.selectOption('copilot-cli');
    await expect(page.getByTestId('agent-runner-info')).toContainText('.github/skills');
    await expect(page.getByTestId('agent-runner-warning')).toContainText('GitHub Copilot CLI はコマンドを OS のサンドボックスで制限しません');
    await expect(page.getByTestId('agent-runner-path')).toHaveValue('copilot');
    // OpenAI の API も使える(接続先種別のエラーなし)
    await page.getByTestId('llm-provider').selectOption('openai');
    await expect(page.getByTestId('llm-provider-error')).toHaveCount(0);

    // original-agent: 指示ファイルと SKILL の場所は出すが、実行ファイルの欄も注意もない(CLI を使わない)
    await runner.selectOption('original-agent');
    await expect(page.getByTestId('agent-runner-info')).toContainText('AGENTS.md');
    await expect(page.getByTestId('agent-runner-warning')).toHaveCount(0);
    await expect(page.getByTestId('agent-runner-path')).toHaveCount(0);
  });

  test('22.4〜22.6 Claude Code + OpenAI 互換はエラーで保存できず、LiteLLM にすると API 形式が決まって保存できる', async ({ page }) => {
    await openSettings(page);
    await page.getByTestId('agent-runner').selectOption('claude-code');
    await page.getByTestId('llm-provider').selectOption('openai-compatible');
    await expect(page.getByTestId('llm-provider-error')).toContainText('Claude Code で使える接続先種別は Ollama・LiteLLM・vLLM・llama.cpp です');
    await expect(page.getByTestId('save-settings')).toBeDisabled();
    await expect(page.getByTestId('llm-provider').locator('option[value=openai]')).toHaveText('OpenAI(Claude Code では使えません)');

    await page.getByTestId('llm-provider').selectOption('litellm');
    await expect(page.getByTestId('llm-provider-error')).toHaveCount(0);
    await expect(page.getByTestId('llm-wireapi')).toHaveValue('Anthropic Messages API(/v1/messages)');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    const s = (await (await page.request.get('/api/admin/settings')).json()).settings;
    expect(s.agent.runner).toBe('claude-code');
    expect(s.llm).toMatchObject({ provider: 'litellm', wireApi: 'anthropic-messages' });
  });

  test('22.6 Gemini CLI は LiteLLM だけ。Ollama はエラーになる', async ({ page }) => {
    await openSettings(page);
    await page.getByTestId('agent-runner').selectOption('gemini-cli');
    await page.getByTestId('llm-provider').selectOption('ollama');
    await expect(page.getByTestId('llm-provider-error')).toContainText('Gemini CLI で使える接続先種別は LiteLLM です');
    await expect(page.getByTestId('save-settings')).toBeDisabled();
    await page.getByTestId('llm-provider').selectOption('litellm');
    await expect(page.getByTestId('llm-wireapi')).toHaveValue('Gemini API(/v1beta/models/…)');
    await expect(page.getByTestId('save-settings')).toBeEnabled();
  });

  test('22.10 vLLM・llama.cpp は、選ぶと既定のベース URL と API 形式が入り、Claude Code でも保存できる。Gemini CLI では使えない', async ({ page }) => {
    await openSettings(page);
    await page.getByTestId('agent-runner').selectOption('codex');
    await expect(page.getByTestId('llm-provider').locator('option')).toHaveText(['Ollama', 'LiteLLM', 'vLLM', 'llama.cpp', 'OpenAI 互換', 'OpenAI']);
    await page.getByTestId('llm-provider').selectOption('vllm');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('http://127.0.0.1:8000/v1');
    await expect(page.getByTestId('llm-wireapi')).toHaveValue('Responses API(/v1/responses)');
    await page.getByTestId('llm-provider').selectOption('llamacpp');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('http://127.0.0.1:8080/v1');
    // Claude Code では Anthropic Messages API で使え、保存できる
    await page.getByTestId('agent-runner').selectOption('claude-code');
    await expect(page.getByTestId('llm-provider-error')).toHaveCount(0);
    await expect(page.getByTestId('llm-wireapi')).toHaveValue('Anthropic Messages API(/v1/messages)');
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    const s = (await (await page.request.get('/api/admin/settings')).json()).settings;
    expect(s.llm).toMatchObject({ provider: 'llamacpp', baseUrl: 'http://127.0.0.1:8080/v1', wireApi: 'anthropic-messages' });
    // Gemini CLI では使えない
    await page.getByTestId('agent-runner').selectOption('gemini-cli');
    await expect(page.getByTestId('llm-provider-error')).toContainText('Gemini CLI で使える接続先種別は LiteLLM です');
    await expect(page.getByTestId('save-settings')).toBeDisabled();
  });

  test('22.7 OpenAI は API キーが必須で、入れると保存できる', async ({ page }) => {
    await openSettings(page);
    await page.getByTestId('agent-runner').selectOption('codex');
    await page.getByTestId('llm-provider').selectOption('openai');
    await expect(page.getByTestId('llm-baseurl')).toHaveValue('https://api.openai.com/v1');
    await expect(page.getByTestId('llm-apikey-error')).toContainText('OpenAI では API キーが必要です');
    await expect(page.getByTestId('save-settings')).toBeDisabled();
    await page.getByTestId('llm-apikey').fill('sk-e2e-key');
    await expect(page.getByTestId('llm-apikey-error')).toHaveCount(0);
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    const s = (await (await page.request.get('/api/admin/settings')).json()).settings;
    expect(s.llm.provider).toBe('openai');
    expect(JSON.stringify(s)).not.toContain('sk-e2e-key');
  });

  test('22.9 システム情報に、選んだ方式の設定の場所が出る', async ({ page }) => {
    await updateSettings({ agent: { runner: 'opencode' }, llm: { provider: 'ollama', apiKey: '' } });
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-audit').click();
    await expect(page.locator('dl.kv dt', { hasText: 'OPENCODE_CONFIG_DIR' })).toBeVisible();
    await expect(page.locator('dl.kv dt', { hasText: 'CODEX_HOME' })).toHaveCount(0);
  });

  test('29.1〜29.3 サブエージェントとフックが使われるかを表で示し、使われないときは理由を出す', async ({ page }) => {
    await openSettings(page);
    const runner = page.getByTestId('agent-runner');
    const info = page.getByTestId('agent-runner-info');
    await page.getByTestId('agent-config-layout').selectOption('claude-code');
    await runner.selectOption('codex');
    await expect(info.getByRole('row', { name: 'サブエージェント' })).toContainText('使わない');
    await expect(page.getByTestId('agent-extras-note')).toContainText('構成を「Codex」にすると使われます');
    await runner.selectOption('original-agent');
    await expect(info.getByRole('row', { name: 'フック' })).toContainText('.claude/hooks/');
    await expect(info.getByRole('row', { name: 'フック' })).not.toContainText('使わない');
    await expect(page.getByTestId('agent-hooks-warning')).toBeVisible();
    await expect(page.getByTestId('agent-extras-note')).toHaveCount(0);
  });
});
