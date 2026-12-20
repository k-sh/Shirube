import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { ADMIN, ask, createUser, loginUi, newChat, updateSettings } from './helpers';

/**
 * ツール呼び出しに対応した模擬の LLM(Chat Completions)。
 * ツールの結果が 0 件なら検索を、1 件なら読み取りを呼び、2 件なら根拠のリンクつきの回答を返す。
 * 「ツールなし」の呼び出し(接続テスト以外)には回答だけを返す。
 */
function startFakeLlm(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const j = JSON.parse(body || '{}') as { messages?: Array<{ role: string; content?: string }>; tools?: unknown[]; tool_choice?: string };
      const done = (j.messages ?? []).filter((m) => m.role === 'tool').length;
      const call = (id: string, name: string, args: unknown) => ({
        content: null,
        tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      });
      const wantsFile = (j.messages ?? []).some((m) => m.role === 'user' && m.content?.includes('ファイルを作って'));
      let message: Record<string, unknown>;
      if (wantsFile && j.tools?.length) {
        const offered = (j.tools as Array<{ function: { name: string } }>).some((t) => t.function.name === 'write_file');
        message = !offered
          ? { content: 'ファイルは作れません。' }
          : done === 0
            ? call('w1', 'write_file', { name: '手順メモ.md', content: '# 手順メモ\n再起動する' })
            : { content: '手順メモを作成しました。' };
      } else if (!j.tools?.length) message = { content: 'ここまでの内容です。' };
      else if (j.tool_choice === 'required') message = call('p', 'ping', {});
      else if (done === 0)
        message = { ...call('c1', 'search_knowledge', { q: '運用手順', kb: 'default', mode: 'name' }), reasoning_content: '運用手順を探します' };
      else if (done === 1) message = call('c2', 'read_file', { kb: 'default', path: 'system1/運用手順.md' });
      else message = { content: '運用手順は次のとおりです。\n\n根拠: [運用手順](knowledge/default/system1/運用手順.md)' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test.describe('Requirement 48: Shirube エージェント', () => {
  let llm: http.Server;
  let baseUrl: string;

  test.beforeAll(async () => {
    llm = await startFakeLlm();
    baseUrl = `http://127.0.0.1:${(llm.address() as AddressInfo).port}/v1`;
    await updateSettings({ agent: { runner: 'shirube' }, llm: { provider: 'openai-compatible', baseUrl, apiKey: '', model: 'fake' } });
  });

  test.afterAll(async () => {
    await updateSettings({ agent: { runner: 'mock' }, llm: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '' } });
    await new Promise((r) => llm.close(r));
  });

  test('48.2・48.3・48.5 ナレッジを検索して読み、根拠つきで回答する。検索と読み取りが思考の過程に残る', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, '運用手順を教えて');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer).toContainText('運用手順は次のとおりです');
    await expect(answer.getByTestId('citation-link')).toHaveCount(1);
    await expect(answer.getByTestId('citation-link')).toContainText('運用手順.md');
    const thoughts = answer.getByTestId('thoughts');
    await expect(thoughts).toContainText('運用手順を探します');
    await expect(thoughts).toContainText('search_knowledge(');
    await expect(thoughts).toContainText('read_file(');
  });

  test('48.9〜48.11 ファイル出力は既定で無効。有効にすると、作ったファイルが回答に付く', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    // 無効: ツールが渡らないため、ファイルは付かない
    await newChat(page);
    await ask(page, 'ファイルを作って');
    await expect(page.getByTestId('message-assistant').last()).toContainText('ファイルは作れません');
    await expect(page.getByTestId('message-files')).toHaveCount(0);
    // 管理画面で有効にする
    const admin = await page.context().newPage();
    await loginUi(admin, ADMIN.username, ADMIN.password);
    await admin.goto('/admin');
    await admin.getByTestId('tab-settings').click();
    await expect(admin.getByTestId('agent-file-output')).not.toBeChecked();
    await admin.getByTestId('agent-file-output').check();
    await admin.getByRole('button', { name: '保存' }).first().click();
    await admin.close();
    await newChat(page);
    await ask(page, 'ファイルを作って');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer).toContainText('手順メモを作成しました');
    await expect(answer.getByTestId('message-files')).toContainText('手順メモ.md');
    await updateSettings({ agent: { fileOutput: false } });
  });

  test('48.7・48.8 接続テストは、ツール呼び出しが返ることまで確かめる', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-settings').click();
    await page.getByRole('button', { name: '接続テスト' }).click();
    await expect(page.getByTestId('test-result-llm')).toContainText('ツール呼び出し対応');
  });
});
