import { expect, test } from '@playwright/test';
import { ADMIN, loginApi, loginUi } from './helpers';

// プロジェクト multi: サンプルのナレッジを system1 と system2 に分けたサーバ(KNOWLEDGE_DIR1 / KNOWLEDGE_DIR2)で動かす

test.describe('admin-view: 複数のナレッジ', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test('3.4 / 4.10 AGENTS.md・SKILL タブにプレースホルダと環境変数の表を出す', async ({ page }) => {
    for (const tab of ['tab-agents', 'tab-skills']) {
      await page.getByTestId(tab).click();
      const rows = page.getByTestId('knowledge-vars').locator('tbody tr');
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(0).locator('td')).toHaveText([/^\{\{KNOWLEDGE_DIR1\}\}/, 'KNOWLEDGE_DIR1', 'system1', 'knowledge/system1/']);
      await expect(rows.nth(1).locator('td')).toHaveText(['{{KNOWLEDGE_DIR2}}', 'KNOWLEDGE_DIR2', 'system2', 'knowledge/system2/']);
      await expect(rows.nth(2).locator('td')).toHaveText(['{{KNOWLEDGE_ROOT}}', '—', 'すべてのナレッジ', 'knowledge/']);
    }
  });

  test('4.8 / 4.11 スキルの参照するナレッジはファイルの番号から決まり、設定されていない番号は保存できない', async ({ page }) => {
    await page.getByTestId('tab-skills').click();
    const item = page.getByTestId('skill-list').locator('li', { hasText: 'knowledge-search' }).first();
    // サンプルスキルは {{KNOWLEDGE_ROOT}}(すべてのナレッジ)を使う
    await expect(item.getByTestId('skill-knowledge')).toHaveText('参照するナレッジ: system1(KNOWLEDGE_DIR1)、system2(KNOWLEDGE_DIR2)');
    await page.getByTestId('skill-name').fill('e2e-multi');
    await page.getByTestId('create-skill').click();
    const created = page.getByTestId('skill-list').locator('li', { hasText: 'e2e-multi' }).first();
    await expect(created.getByTestId('skill-knowledge')).toHaveText('参照するナレッジ: なし');
    await expect(page.getByTestId('skill-content')).toHaveValue(/name: e2e-multi/);

    // 設定されていない番号はエラーになり、内容は残る
    await page.getByTestId('skill-content').fill('rg x {{KNOWLEDGE_DIR3}}');
    await page.getByTestId('save-skill-file').click();
    await expect(page.getByTestId('skills-error')).toContainText('KNOWLEDGE_DIR3');
    await expect(page.getByTestId('skill-content')).toHaveValue('rg x {{KNOWLEDGE_DIR3}}');

    await page.getByTestId('skill-content').fill('---\nname: e2e-multi\ndescription: d\n---\nrg x {{KNOWLEDGE_DIR2}}');
    await page.getByTestId('save-skill-file').click();
    await expect(page.getByRole('status')).toContainText('保存しました');
    await expect(created.getByTestId('skill-knowledge')).toHaveText('参照するナレッジ: system2(KNOWLEDGE_DIR2)');
    await loginApi(page.request, ADMIN.username, ADMIN.password);
    const skills = (await (await page.request.get('/api/admin/skills')).json()).skills as { name: string; knowledge: unknown }[];
    expect(skills.find((s) => s.name === 'e2e-multi')?.knowledge).toEqual([{ variable: 'KNOWLEDGE_DIR2', name: 'system2' }]);

    // AGENTS.md も設定されていない番号は保存できない
    await page.getByTestId('tab-agents').click();
    const editor = page.getByTestId('agents-md');
    await expect(editor).toHaveValue(/KNOWLEDGE_LIST/);
    const original = await editor.inputValue();
    await editor.fill(`${original}\n{{KNOWLEDGE_DIR5}}`);
    await page.getByTestId('save-agents-md').click();
    await expect(page.getByRole('alert')).toContainText('KNOWLEDGE_DIR5');

    await page.getByTestId('tab-skills').click();
    page.once('dialog', (d) => d.accept());
    await page.getByTestId('skill-list').locator('li', { hasText: 'e2e-multi' }).getByTestId('delete-skill').click();
    await expect(page.getByTestId('skill-list')).not.toContainText('e2e-multi');
  });

  test('5.1 システム情報にナレッジごとの番号と環境変数の名前・値を表示する', async ({ page }) => {
    await page.getByTestId('tab-audit').click();
    const table = page.getByTestId('sys-knowledge-bases');
    await expect(table.locator('th')).toHaveText(['番号', '名前', 'ナレッジディレクトリ', '原本ディレクトリ']);
    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator('td')).toHaveText([
      '1',
      'KNOWLEDGE_NAME1 system1',
      /^KNOWLEDGE_DIR1 .*knowledge\/system1$/,
      /^ORIGINALS_DIR1 .*originals$/,
    ]);
    await expect(rows.nth(1).locator('td')).toHaveText([
      '2',
      'KNOWLEDGE_NAME2 system2',
      /^KNOWLEDGE_DIR2 .*knowledge\/system2$/,
      'ORIGINALS_DIR2 なし(未設定)',
    ]);
  });
});
