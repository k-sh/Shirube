import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, loginApi, loginUi, openHarness, saveDraft, treeItem, treeMenu } from './helpers';

// プロジェクト multi: ナレッジごとの AGENT 設定と、調べるナレッジの選択

/** サーバが読むナレッジのフォルダ(start-server.sh が用意する) */
const SYSTEM1 = path.resolve(__dirname, '..', '.work-multi', 'samples', 'knowledge', 'system1');

test.describe('knowledge-qa-system: ナレッジごとの AGENT 設定', () => {
  test.beforeAll(() => {
    fs.mkdirSync(path.join(SYSTEM1, '.claude', 'commands'), { recursive: true });
    fs.writeFileSync(
      path.join(SYSTEM1, '.claude', 'commands', 'incident.md'),
      '---\ndescription: 障害の一次対応を調べる\n---\nsystem1 の $ARGUMENTS の一次対応を調べて\n',
    );
  });
  test.afterAll(() => {
    fs.rmSync(path.join(SYSTEM1, '.claude'), { recursive: true, force: true });
  });
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
  });

  test('52 フォルダの設定は読み取り専用で出し、管理画面で指示と説明を登録できる', async ({ page }) => {
    await page.goto('/admin');
    await openHarness(page, 'config');
    await page.getByTestId('config-target').selectOption('system1');
    await expect(page.getByTestId('config-description')).toBeVisible();

    // ナレッジのフォルダのもの
    const folder = treeItem(page, 'knowledge/system1/.codex/prompts/incident.md');
    await expect(folder).toContainText('フォルダ');
    await folder.click();
    await expect(page.getByTestId('config-readonly')).toContainText('読み取り専用');
    await expect(page.getByTestId('config-content')).toHaveValue(/一次対応を調べて/);

    // 登録
    await treeMenu(page, 'knowledge/system1/AGENTS.md', 'new-instructions');
    await page.getByTestId('config-content').fill('# system1 の指示\n運用手順から調べる');
    await page.getByTestId('config-description').fill('受注システムの運用手順');
    await saveDraft(page);
    await expect(page.getByTestId('config-message')).toContainText('保存しました');
    await expect(treeItem(page, 'knowledge/system1/AGENTS.md')).toContainText('登録');
    await page.reload();
    await openHarness(page, 'config');
    await page.getByTestId('config-target').selectOption('system1');
    await expect(page.getByTestId('config-description')).toHaveValue('受注システムの運用手順');

    // 共通に戻すと、ナレッジのファイルは出ない
    await page.getByTestId('config-target').selectOption('');
    await expect(treeItem(page, 'AGENTS.md')).toBeVisible();
    await expect(treeItem(page, 'knowledge/system1/AGENTS.md')).toHaveCount(0);
  });

  test('52.8・53 / でプロンプトを呼び出し、調べたナレッジと理由を回答に出す', async ({ page }) => {
    const input = page.getByTestId('chat-input');
    await input.fill('/inc');
    await expect(page.getByTestId('prompt-list')).toContainText('障害の一次対応を調べる');
    await input.press('Enter');
    await expect(input).toHaveValue('/system1-incident ');
    await input.pressSequentially('夜間バッチ');
    await input.press('Enter');
    await expect(page.getByTestId('message-user')).toContainText('/system1-incident 夜間バッチ');
    const used = page.getByTestId('answer-knowledge');
    await expect(used).toContainText('system1');
    await expect(used).toContainText('AI が選択');
  });

  test('54 複数のナレッジは並行して調べ、状態を出してから 1 つの回答にまとめる', async ({ page }) => {
    await page.getByTestId('chat-input').fill('system1 と system2 の手順 遅延');
    await page.getByTestId('chat-input').press('Enter');
    const rows = page.getByTestId('research');
    await expect(rows).toContainText('system1');
    await expect(rows).toContainText('system2');
    await expect(rows).toContainText('調査中');
    await expect(page.getByTestId('answer-knowledge')).toContainText('system2');
    const summaries = page.getByTestId('thoughts').locator('summary');
    await expect(summaries).toHaveText([/system1|system2/, /system1|system2/, /まとめ/]);
    await expect(rows).toHaveCount(0);
  });

  test('54.9 一部の調査が失敗しても回答し、調べられなかったナレッジを示す', async ({ page }) => {
    await page.getByTestId('chat-input').fill('system1 と system2 の手順 調査失敗:system2');
    await page.getByTestId('chat-input').press('Enter');
    await expect(page.getByTestId('answer-knowledge')).toContainText('system2(調べられませんでした)');
    await expect(page.getByTestId('message-assistant')).toContainText('モック回答');
  });

  test('53.5 選べないときは、すべてのナレッジを調べる', async ({ page }) => {
    await page.getByTestId('chat-input').fill('連絡先を教えて');
    await page.getByTestId('chat-input').press('Enter');
    const used = page.getByTestId('answer-knowledge');
    await expect(used).toContainText('system1');
    await expect(used).toContainText('system2');
    await expect(used).toContainText('すべて調べました');
  });

  test('52.10・53.1 システムごとの構成で調べるナレッジが決まり、その質問はそのナレッジを調べる', async ({ page }) => {
    const xsrf = await loginApi(page.request, ADMIN.username, ADMIN.password);
    const save = async (app: Record<string, unknown>): Promise<void> => {
      const res = await page.request.put('/api/admin/settings', { data: { app }, headers: { 'X-XSRF-TOKEN': xsrf } });
      expect(res.status(), await res.text()).toBe(200);
    };
    const skill = path.join(SYSTEM1, '.claude', 'skills', 'runbook');
    fs.mkdirSync(skill, { recursive: true });
    fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: runbook\ndescription: 手順\n---\n手順\n');
    try {
      await save({ systems: ['受注システム'] });
      await page.goto('/admin');
      await openHarness(page, 'systems');
      const how = page.getByTestId('system-knowledge').locator('tbody tr', { hasText: '受注システム' }).getByTestId('system-knowledge-how');
      await expect(how).toHaveText('すべてのナレッジから AI が選ぶ');
      await page.getByLabel('受注システム で system1 を調べる').check();
      await expect(how).toHaveText('system1 を調べる');
      await page.screenshot({ path: test.info().outputPath('system-knowledge.png') });
      await page.getByTestId('system-knowledge-save').click();
      await expect(page.getByTestId('system-knowledge-saved')).toBeVisible();

      await page.goto('/chat');
      await page.getByTestId('system-select').selectOption('受注システム');
      await page.getByTestId('chat-input').fill('連絡先を教えて');
      await page.getByTestId('chat-input').press('Enter');
      const used = page.getByTestId('answer-knowledge');
      await expect(used).toContainText('対象システム「受注システム」の設定');
      await expect(used).not.toContainText('system2');
    } finally {
      await save({ systems: [], systemKnowledge: { unspecified: [], systems: {} } });
    }
  });
});
