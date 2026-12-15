import { expect, test } from '@playwright/test';
import { ADMIN, loginApi, loginUi, openConfigFile, openHarness, treeItem, treeMenu } from './helpers';

// プロジェクト multi: サンプルのナレッジを system1 と system2 に分けたサーバ(KNOWLEDGE_DIR1 / KNOWLEDGE_DIR2)で動かす

test.describe('admin-view: 複数のナレッジ', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test('3.4 / 4.10 指示ファイル・SKILL の編集エリアにプレースホルダと環境変数の表を出す', async ({ page }) => {
    await openHarness(page, 'config');
    for (const file of ['AGENTS.md', '.agents/skills/knowledge-search/SKILL.md']) {
      await openConfigFile(page, file);
      await page.getByTestId('config-help').locator('summary').click();
      const rows = page.getByTestId('knowledge-vars').locator('tbody tr');
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(0).locator('td')).toHaveText([/^\{\{KNOWLEDGE_DIR1\}\}/, 'KNOWLEDGE_DIR1', 'system1', 'knowledge/system1/']);
      await expect(rows.nth(1).locator('td')).toHaveText(['{{KNOWLEDGE_DIR2}}', 'KNOWLEDGE_DIR2', 'system2', 'knowledge/system2/']);
      await expect(rows.nth(2).locator('td')).toHaveText(['{{KNOWLEDGE_ROOT}}', '—', 'すべてのナレッジ', 'knowledge/']);
    }
  });

  test('3.6 / 3.7 AGENTS.md を設定から自動生成し、保存するまで反映しない', async ({ page }) => {
    await openHarness(page, 'config');
    await openConfigFile(page, 'AGENTS.md');
    const editor = page.getByTestId('config-content');
    await expect(editor).toHaveValue(/KNOWLEDGE_LIST/);
    const original = await editor.inputValue();
    const xsrf = await loginApi(page.request, ADMIN.username, ADMIN.password);
    const saved = async () => (await (await page.request.get('/api/admin/agents-md')).json()).content as string;

    // 取り消すと編集欄は変わらない
    page.once('dialog', (d) => d.dismiss());
    await page.getByTestId('config-generate').click();
    await expect(editor).toHaveValue(original);

    page.once('dialog', (d) => {
      expect(d.message()).toContain('設定から自動生成した内容に置き換えますか');
      void d.accept();
    });
    await page.getByTestId('config-generate').click();
    await expect(page.getByTestId('config-message')).toContainText('自動生成した内容を編集欄に入れました');
    await expect(editor).toHaveValue(/## スキルの選び方/);
    await expect(editor).toHaveValue(/- `knowledge-search`: .*\(調べるナレッジ: すべてのナレッジ\(`\{\{KNOWLEDGE_ROOT\}\}`\)\)/);
    await expect(editor).toHaveValue(/\{\{KNOWLEDGE_DIR1\}\}運用手順\.md/);
    const generated = await editor.inputValue();
    expect(await saved()).toBe(original);

    try {
      await page.getByTestId('config-save').click();
      await expect(page.getByTestId('config-message')).toContainText('保存しました');
      expect(await saved()).toBe(generated);
    } finally {
      await page.request.put('/api/admin/agents-md', { data: { content: original }, headers: { 'X-XSRF-TOKEN': xsrf } });
    }
  });

  test('4.8 / 4.9 / 4.11 スキルの参照するナレッジはファイルの番号から決まり、設定されていない番号は保存できない', async ({ page }) => {
    await openHarness(page, 'config');
    page.on('dialog', (d) => void d.accept());
    await openConfigFile(page, '.agents/skills/knowledge-search/SKILL.md');
    // サンプルスキルは {{KNOWLEDGE_ROOT}}(すべてのナレッジ)を使う
    await expect(page.getByTestId('skill-knowledge')).toHaveText(
      'SKILL「knowledge-search」の参照するナレッジ: system1(KNOWLEDGE_DIR1)、system2(KNOWLEDGE_DIR2)',
    );
    await treeMenu(page, '.agents/skills', 'new-skill');
    await page.getByTestId('popup-name').fill('e2e-multi');
    await page.getByTestId('popup-name').press('Enter');
    await expect(page.getByTestId('editor-path')).toHaveText('.agents/skills/e2e-multi/SKILL.md');
    await expect(page.getByTestId('skill-knowledge')).toHaveText('SKILL「e2e-multi」の参照するナレッジ: なし');
    await expect(page.getByTestId('config-content')).toHaveValue(/name: e2e-multi/);

    // 設定されていない番号はエラーになり、内容は残る
    await page.getByTestId('config-content').fill('rg x {{KNOWLEDGE_DIR3}}');
    await page.getByTestId('config-save').click();
    await expect(page.getByTestId('config-error')).toContainText('KNOWLEDGE_DIR3');
    await expect(page.getByTestId('config-content')).toHaveValue('rg x {{KNOWLEDGE_DIR3}}');

    await page.getByTestId('config-content').fill('---\nname: e2e-multi\ndescription: d\n---\nrg x {{KNOWLEDGE_DIR2}}');
    await page.getByTestId('config-save').click();
    await expect(page.getByTestId('config-message')).toContainText('保存しました');
    await expect(page.getByTestId('skill-knowledge')).toHaveText('SKILL「e2e-multi」の参照するナレッジ: system2(KNOWLEDGE_DIR2)');
    await loginApi(page.request, ADMIN.username, ADMIN.password);
    const skills = (await (await page.request.get('/api/admin/skills')).json()).skills as { name: string; knowledge: unknown }[];
    expect(skills.find((s) => s.name === 'e2e-multi')?.knowledge).toEqual([{ variable: 'KNOWLEDGE_DIR2', name: 'system2' }]);

    // AGENTS.md も設定されていない番号は保存できない
    await openConfigFile(page, 'AGENTS.md');
    const editor = page.getByTestId('config-content');
    await expect(editor).toHaveValue(/KNOWLEDGE_LIST/);
    const original = await editor.inputValue();
    await editor.fill(`${original}\n{{KNOWLEDGE_DIR5}}`);
    await page.getByTestId('config-save').click();
    await expect(page.getByTestId('config-error')).toContainText('KNOWLEDGE_DIR5');

    // 保存していない変更を破棄して開き直し、SKILL を削除する
    await treeMenu(page, '.agents/skills/e2e-multi', 'delete');
    await expect(treeItem(page, '.agents/skills/e2e-multi')).toHaveCount(0);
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
