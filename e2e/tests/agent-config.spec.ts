import { expect, test, type APIRequestContext } from '@playwright/test';
import fs from 'node:fs';
import { ADMIN, BASE_URL, loginApi, loginUi, openConfigFile, openHarness, saveDraft, treeItem, treeMenu, updateSettings, writeZip, xsrfToken } from './helpers';

/**
 * 最新の版の ID を返す。
 *
 * @param request - 管理者でログイン済みの要求
 * @returns 版の ID
 */
async function latestVersion(request: APIRequestContext): Promise<number> {
  const res = await request.get('/api/admin/agent-history?limit=1');
  expect(res.status()).toBe(200);
  return (await res.json()).items[0].id as number;
}

test.describe('admin-view Requirement 9 / 10: AGENT 設定の画面', () => {
  let api: APIRequestContext;
  let headers: Record<string, string>;
  let baseline: number;
  let original: string;

  test.beforeEach(async ({ page, playwright }) => {
    api = await playwright.request.newContext({ baseURL: BASE_URL });
    await loginApi(api, ADMIN.username, ADMIN.password);
    headers = { 'X-XSRF-TOKEN': await xsrfToken(api) };
    baseline = await latestVersion(api);
    original = (await (await api.get('/api/admin/agents-md')).json()).content as string;
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
  });

  test.afterEach(async () => {
    // この試験の前の状態に戻す
    const res = await api.post(`/api/admin/agent-history/${baseline}/restore`, { data: { base: await latestVersion(api) }, headers });
    expect(res.status()).toBe(200);
    expect((await (await api.get('/api/admin/agents-md')).json()).content).toBe(original);
    await api.dispose();
  });

  test('9.1〜9.4 / 9.10 / 10.1 ツリーのファイルを開いて編集し、帯の「変更を保存」で履歴に版が出る。右クリックで作成・名前の変更・削除ができる(保存までは未保存の変更)', async ({
    page,
  }) => {
    await expect(page.locator('.tabs [role=tab]')).toHaveText(['アカウント', '設定', 'ハーネス設計', '統計', '監査ログ / システム']);
    await openHarness(page, 'config');
    await expect(page.locator('.subtabs [role=tab]')).toHaveText(['AGENT 設定', 'フィードバック・改善案', '確認用の質問集']);
    await expect(page.getByTestId('history-note')).toContainText('最新の 100 個まで');
    await expect(page.getByTestId('editor-empty')).toHaveText('左のファイルを選んでください');
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    page.on('dialog', (d) => void d.accept());

    // 左クリックで開いて編集すると、未保存の変更として帯に出る。保存するまで版は増えない
    await openConfigFile(page, 'AGENTS.md');
    await page.getByTestId('config-content').fill(`${original}\n<!-- e2e 保存 -->\n`);
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 1 件/);
    await expect(treeItem(page, 'AGENTS.md').getByTestId('tree-change')).toHaveText('M');
    expect(await latestVersion(api)).toBe(baseline);
    await saveDraft(page);
    const rows = page.getByTestId('history-row');
    await expect(rows.first().getByTestId('history-action')).toHaveText('AGENTS.md を保存');
    await expect(rows.first().getByTestId('history-latest')).toHaveText('現在');
    await expect(rows.first()).toContainText('管理者 ・ 1 ファイル');
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');

    // 右クリック: 指示ファイルにはメニューを出さない
    await treeItem(page, 'AGENTS.md').click({ button: 'right' });
    await expect(page.getByTestId('context-menu')).toHaveCount(0);

    // 新しい SKILL → 新しいファイル(フォルダ付き) → フォルダの名前の変更。ここまで版は増えない
    const skill = `e2e-cfg-${Date.now()}`;
    const version = await latestVersion(api);
    await treeMenu(page, '.agents/skills', 'new-skill');
    await page.getByTestId('popup-name').fill(skill);
    await page.getByTestId('popup-desc').fill('AGENT 設定の画面');
    await page.getByTestId('popup-ok').click();
    await expect(page.getByTestId('editor-path')).toHaveText(`.agents/skills/${skill}/SKILL.md`);
    await expect(treeItem(page, `.agents/skills/${skill}/SKILL.md`).getByTestId('tree-change')).toHaveText('A');
    // SKILL.md には名前の変更・削除を出さない
    await treeItem(page, `.agents/skills/${skill}/SKILL.md`).click({ button: 'right' });
    await expect(page.getByTestId('context-menu')).toHaveCount(0);

    await treeMenu(page, `.agents/skills/${skill}`, 'new-file');
    await page.getByTestId('popup-name').fill('references/a.md');
    await page.getByTestId('popup-name').press('Enter');
    await expect(page.getByTestId('editor-path')).toHaveText(`.agents/skills/${skill}/references/a.md`);
    await page.getByTestId('config-content').fill('# A\n');

    // キーボード(Shift+F10)でメニューを出し、フォルダの名前を変える。開いていたファイルは新しいパスで開いたまま
    await treeItem(page, `.agents/skills/${skill}/references`).focus();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByTestId('popup-name').fill('refs');
    await page.getByTestId('popup-name').press('Enter');
    await expect(page.getByTestId('editor-path')).toHaveText(`.agents/skills/${skill}/refs/a.md`);
    await expect(treeItem(page, `.agents/skills/${skill}/refs/a.md`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 2 件/);
    expect(await latestVersion(api)).toBe(version);

    // 別のファイルを開いても、確認なしで未保存の変更は残る
    await treeItem(page, 'AGENTS.md').click();
    await expect(page.getByTestId('editor-path')).toHaveText('AGENTS.md');
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 2 件/);

    // まとめて保存すると、メモ付きの 1 つの版になる(SKILL の作成)
    await saveDraft(page, '新しい SKILL を作る');
    await expect(rows.first().getByTestId('history-action')).toHaveText(`SKILL「${skill}」を作成`);
    await expect(rows.first().getByTestId('history-note-text')).toHaveText('新しい SKILL を作る');
    expect(await latestVersion(api)).toBe(version + 1);
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    await expect(treeItem(page, `.agents/skills/${skill}/refs/a.md`)).toBeVisible();

    // 保存済みのファイルの削除は取り消し線で残り、「削除を取り消す」で戻せる
    await openConfigFile(page, `.agents/skills/${skill}/refs/a.md`);
    await treeMenu(page, `.agents/skills/${skill}/refs/a.md`, 'delete');
    await expect(treeItem(page, `.agents/skills/${skill}/refs/a.md`)).toHaveClass(/deleted/);
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 1 件/);
    await treeItem(page, `.agents/skills/${skill}/refs/a.md`).click({ button: 'right' });
    await page.getByTestId('menu-undelete').click();
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');

    // ファイルの削除も保存で 1 つの版になり、編集エリアを閉じる
    await openConfigFile(page, `.agents/skills/${skill}/refs/a.md`);
    await treeMenu(page, `.agents/skills/${skill}/refs/a.md`, 'delete');
    await expect(page.getByTestId('editor-empty')).toBeVisible();
    await saveDraft(page);
    await expect(treeItem(page, `.agents/skills/${skill}/refs/a.md`)).toHaveCount(0);
    await expect(rows.first().getByTestId('history-action')).toHaveText(`SKILL「${skill}」の refs/a.md を削除`);
  });

  test('17.1〜17.6 編集・作成・名前の変更・削除をまとめて、メモ付きの 1 つの版として保存する。SKILL の名前の変更だけなら「名前を変更」の版になる', async ({
    page,
  }) => {
    await openHarness(page, 'config');
    page.on('dialog', (d) => void d.accept());
    const rows = page.getByTestId('history-row');
    const skill = `e2e-batch-${Date.now()}`;
    const first = await latestVersion(api);

    // 編集 + 新しい SKILL + 新しいファイルを重ね、メモを添えて 1 度に保存する
    await openConfigFile(page, 'AGENTS.md');
    await page.getByTestId('config-content').fill(`${original}\n<!-- e2e まとめて -->\n`);
    await treeMenu(page, '.agents/skills', 'new-skill');
    await page.getByTestId('popup-name').fill(skill);
    await page.getByTestId('popup-name').press('Enter');
    await treeMenu(page, `.agents/skills/${skill}`, 'new-file');
    await page.getByTestId('popup-name').fill('references/a.md');
    await page.getByTestId('popup-name').press('Enter');
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 3 件/);
    await page.getByTestId('draft-toggle').click();
    await expect(page.getByTestId('draft-row')).toHaveCount(3);
    await page.getByTestId('draft-diff').first().click();
    await expect(page.getByTestId('diff-title')).toContainText('の未保存の変更');
    await page.getByTestId('diff-close').click();
    await page.getByTestId('draft-note').fill('参照を足して指示を直す');
    await page.getByTestId('draft-note').press('Enter');
    await expect(rows.first().getByTestId('history-action')).toHaveText('3 個のファイルを変更');
    await expect(rows.first().getByTestId('history-note-text')).toHaveText('参照を足して指示を直す');
    expect(await latestVersion(api)).toBe(first + 1);
    await rows.first().getByTestId('history-open').click();
    await expect(rows.first().getByTestId('history-file')).toHaveCount(3);

    // SKILL の名前の変更だけなら「名前を変更」の 1 つの版
    await treeMenu(page, `.agents/skills/${skill}`, 'rename');
    await expect(page.getByTestId('popup-name')).toHaveValue(skill);
    await page.getByTestId('popup-name').fill(`${skill}-2`);
    await page.getByTestId('popup-name').press('Enter');
    await expect(treeItem(page, `.agents/skills/${skill}-2`)).toBeVisible();
    await saveDraft(page, '名前を整える');
    await expect(rows.first().getByTestId('history-action')).toHaveText(/に名前を変更$/);
    expect(await latestVersion(api)).toBe(first + 2);
    await expect(treeItem(page, `.agents/skills/${skill}`)).toHaveCount(0);

    // 版のメモを後から書き直せる(履歴は読み直さない)
    // 3 個のファイルを変えた版は、さきほど開いたまま
    await rows.nth(1).getByTestId('history-note-edit').click();
    await expect(rows.nth(1).getByTestId('history-note-input')).toHaveValue('参照を足して指示を直す');
    await rows.nth(1).getByTestId('history-note-input').fill('参照の追加');
    await rows.nth(1).getByTestId('history-note-input').press('Enter');
    await expect(rows.nth(1).getByTestId('history-note-text')).toHaveText('参照の追加');
    const noted = (await (await api.get('/api/admin/agent-history?limit=3')).json()).items as { id: number; note: string | null }[];
    expect(noted.map((v) => v.note)).toEqual(['名前を整える', '参照の追加', null].slice(0, noted.length));

    // すべて破棄すると、未保存の変更もメモも消える
    await openHarness(page, 'config');
    await openConfigFile(page, 'AGENTS.md');
    await page.getByTestId('config-content').fill('破棄する');
    await page.getByTestId('draft-note').fill('捨てるメモ');
    await page.getByTestId('draft-discard').click();
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    await expect(page.getByTestId('config-content')).not.toHaveValue('破棄する');
    expect(await latestVersion(api)).toBe(first + 2);
  });

  test('9.5〜9.9 版の変わったファイルの差分を編集エリアに出し、ファイル・削除前・全体・SKILL を戻せる', async ({ page }) => {
    const skill = `e2e-hist-${Date.now()}`;
    expect((await api.put('/api/admin/agents-md', { data: { content: `${original}\n<!-- e2e A -->\n` }, headers })).status()).toBe(200);
    expect((await api.put('/api/admin/agents-md', { data: { content: `${original}\n<!-- e2e B -->\n` }, headers })).status()).toBe(200);
    expect((await api.post('/api/admin/skills', { data: { name: skill, description: '履歴の確認' }, headers })).status()).toBe(201);
    expect((await api.delete(`/api/admin/skills/${skill}`, { headers })).status()).toBe(200);

    await openHarness(page, 'config');
    const rows = page.getByTestId('history-row');
    await expect(rows.nth(0).getByTestId('history-action')).toHaveText(`SKILL「${skill}」を削除`);
    await expect(rows.nth(1).getByTestId('history-action')).toHaveText(`SKILL「${skill}」を作成`);
    await expect(rows.nth(2).getByTestId('history-action')).toHaveText('AGENTS.md を保存');

    // 編集欄に保存していない内容がある状態で、版の差分を見る
    await openConfigFile(page, 'AGENTS.md');
    await page.getByTestId('config-content').fill(`${original}\n<!-- 保存しない編集 -->\n`);
    await rows.nth(2).getByTestId('history-open').click();
    await expect(rows.nth(2).getByTestId('history-kind')).toHaveText(['変更']);
    await rows.nth(2).getByTestId('history-file').click();
    const diff = page.getByTestId('config-diff');
    await expect(diff.getByTestId('diff-title')).toHaveText(/^版 \d+ の AGENTS\.md$/);
    await expect(diff.locator('.diff-text', { hasText: 'e2e B' })).toBeVisible();
    await expect(diff.locator('.diff-text', { hasText: 'e2e A' })).toBeVisible();
    await expect(page.getByTestId('config-content')).toBeHidden();
    await diff.getByTestId('diff-close').click();
    await expect(page.getByTestId('config-content')).toHaveValue(/保存しない編集/);

    // ファイルを戻す: A の版の AGENTS.md に戻す。保存していない内容が失われることを確認で示す
    await rows.nth(3).getByTestId('history-open').click();
    await rows.nth(3).getByTestId('history-file').click();
    let asked = '';
    page.once('dialog', (d) => {
      asked = d.message();
      void d.accept();
    });
    await page.getByTestId('diff-restore').click();
    await expect(page.getByTestId('config-message')).toHaveText(/AGENTS\.md を版 \d+ の内容に戻しました/);
    expect(asked).toContain('未保存の変更 1 件は破棄されます。');
    await expect(rows.nth(0).getByTestId('history-action')).toHaveText(/^版 \d+ の AGENTS\.md に戻す$/);
    await expect(page.getByTestId('config-content')).toHaveValue(/e2e A/);
    await expect(page.getByTestId('config-content')).not.toHaveValue(/e2e B|保存しない編集/);

    // SKILL を削除前に戻す
    page.on('dialog', (d) => void d.accept());
    const deleted = rows.filter({ hasText: `SKILL「${skill}」を削除` });
    await deleted.getByTestId('history-open').click();
    await deleted.getByTestId('history-restore-skill').click();
    await expect(page.getByTestId('config-message')).toHaveText(new RegExp(`SKILL「${skill}」を版 \\d+ の内容に戻しました`));
    await expect(rows.nth(0).getByTestId('history-action')).toHaveText(new RegExp(`^版 \\d+ の SKILL「${skill}」に戻す$`));
    await expect(treeItem(page, `.agents/skills/${skill}`)).toBeVisible();

    // ファイルを削除した版から、削除前に戻す
    await openConfigFile(page, `.agents/skills/${skill}/SKILL.md`);
    await treeMenu(page, `.agents/skills/${skill}`, 'new-file');
    await page.getByTestId('popup-name').fill('gone.md');
    await page.getByTestId('popup-name').press('Enter');
    await page.getByTestId('config-content').fill('消すファイル\n');
    await saveDraft(page);
    await expect(rows.nth(0).getByTestId('history-action')).toHaveText(`SKILL「${skill}」の gone.md を保存`);
    await treeMenu(page, `.agents/skills/${skill}/gone.md`, 'delete');
    await saveDraft(page);
    await expect(rows.nth(0).getByTestId('history-action')).toHaveText(`SKILL「${skill}」の gone.md を削除`);
    await rows.nth(0).getByTestId('history-open').click();
    await expect(rows.nth(0).getByTestId('history-kind')).toHaveText(['削除']);
    await rows.nth(0).getByTestId('history-file').click();
    await expect(page.getByTestId('diff-restore')).toHaveText('このファイルを削除前に戻す');
    await page.getByTestId('diff-restore').click();
    await expect(treeItem(page, `.agents/skills/${skill}/gone.md`)).toBeVisible();

    // 全体を戻す: SKILL を作る前の版に戻すと SKILL がなくなる
    const before = rows.filter({ hasText: 'AGENTS.md を保存' }).first();
    await before.getByTestId('history-open').click();
    await before.getByTestId('history-restore').click();
    await expect(page.getByTestId('config-message')).toHaveText(/版 \d+ の状態に戻しました/);
    await expect(rows.nth(0).getByTestId('history-action')).toHaveText(/^版 \d+ に戻す$/);
    await expect(treeItem(page, `.agents/skills/${skill}`)).toHaveCount(0);
  });

  test('19.1〜19.6 SKILL を zip で書き出し、zip の SKILL を確かめて未保存の変更に加え、保存すると 1 つの版になる。置き換えは編集・削除・追加になる', async ({
    page,
  }) => {
    await openHarness(page, 'config');
    page.on('dialog', (d) => void d.accept());

    // 書き出し(保存済みの内容)。新しい SKILL には出さない
    const [one] = await Promise.all([page.waitForEvent('download'), treeMenu(page, '.agents/skills/knowledge-search', 'export')]);
    expect(one.suggestedFilename()).toBe('knowledge-search.zip');
    expect(
      fs
        .readFileSync((await one.path()) as string)
        .subarray(0, 2)
        .toString(),
    ).toBe('PK');
    const [all] = await Promise.all([page.waitForEvent('download'), treeMenu(page, '.agents/skills', 'export-all')]);
    expect(all.suggestedFilename()).toBe('skills.zip');

    // 取り込み: 新規の SKILL(取り込まないファイルは理由とともに出る)
    const skill = `e2e-imp-${Date.now()}`;
    const zip = writeZip(skill, {
      [`${skill}/SKILL.md`]: `---\nname: ${skill}\ndescription: 取り込み\n---\n\n手順\n`,
      [`${skill}/references/a.md`]: '# A\n',
      '__MACOSX/x': 'x',
    });
    await treeItem(page, '.agents/skills').click({ button: 'right' });
    await page.getByTestId('menu-import').click();
    await page.getByTestId('import-file').setInputFiles(zip);
    await expect(page.getByTestId('import-popup')).toContainText(`${skill}.zip から取り込む SKILL`);
    await expect(page.getByTestId('import-skill')).toHaveText(new RegExp(`${skill}\\s*新規\\s*2 ファイル`));
    await page.getByTestId('import-skipped').locator('summary').click();
    await expect(page.getByTestId('import-skipped')).toContainText('__MACOSX/x');
    await expect(page.getByTestId('import-skipped')).toContainText('不要なファイルです');
    // 取り消すと何も加わらない
    await page.getByTestId('import-cancel').click();
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    await treeItem(page, '.agents/skills').click({ button: 'right' });
    await page.getByTestId('menu-import').click();
    await page.getByTestId('import-file').setInputFiles(zip);
    const before = await latestVersion(api);
    await page.getByTestId('import-ok').click();
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 2 件/);
    await expect(page.getByTestId('draft-note')).toHaveValue(`取り込み: ${skill}`);
    await expect(page.getByTestId('editor-path')).toHaveText(`.agents/skills/${skill}/SKILL.md`);
    await expect(page.getByTestId('config-message')).toContainText('1 個の SKILL を取り込みました');
    expect(await latestVersion(api)).toBe(before);
    await saveDraft(page);
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    expect(await latestVersion(api)).toBeGreaterThan(before);
    const skills = ((await (await api.get('/api/admin/skills')).json()).skills as { name: string }[]).map((s) => s.name);
    expect(skills).toContain(skill);

    // 置き換え: 同じパスは変更、zip にないファイルは削除、ないパスは追加
    const again = writeZip(skill, {
      [`${skill}/SKILL.md`]: `---\nname: ${skill}\ndescription: 置き換え\n---\n\n新しい手順\n`,
      [`${skill}/references/b.md`]: '# B\n',
    });
    await treeItem(page, '.agents/skills').click({ button: 'right' });
    await page.getByTestId('menu-import').click();
    await page.getByTestId('import-file').setInputFiles(again);
    await expect(page.getByTestId('import-kind')).toHaveText('置き換え');
    await page.getByTestId('import-ok').click();
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 3 件/);
    await expect(page.getByTestId('draft-row').filter({ hasText: 'references/a.md' })).toContainText('削除');
    await expect(page.getByTestId('draft-row').filter({ hasText: 'references/b.md' })).toContainText('追加');
    await expect(page.getByTestId('draft-row').filter({ hasText: 'SKILL.md' })).toContainText('変更');
    // 書き出しは保存済みの内容(未保存の変更は含まれない)ことを確かめて続ける
    const [again1] = await Promise.all([page.waitForEvent('download'), treeMenu(page, `.agents/skills/${skill}`, 'export')]);
    expect(again1.suggestedFilename()).toBe(`${skill}.zip`);
    await page.getByTestId('draft-discard').click();
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');

    // SKILL.md のない zip は、何も加えずにエラー
    const none = writeZip('none', { 'readme.md': 'x' });
    await treeItem(page, '.agents/skills').click({ button: 'right' });
    await page.getByTestId('menu-import').click();
    await page.getByTestId('import-file').setInputFiles(none);
    await expect(page.getByTestId('config-error')).toContainText('none.zip を取り込めません: 取り込める SKILL がありません');
    await expect(page.getByTestId('import-popup')).toHaveCount(0);
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
  });

  test('20.1〜20.6 編集中にほかの画面が保存すると知らせる。同じファイルなら警告して保存を止め、承知すれば保存できる。別のファイルなら取り込み、未保存の変更は残る', async ({
    page,
  }) => {
    await openHarness(page, 'config');
    const saveOther = async (path: string, content: string) => {
      const res = await api.post('/api/admin/agent-config/commit', { data: { base: await latestVersion(api), changes: [{ path, content }] }, headers });
      expect(res.status(), await res.text()).toBe(200);
    };
    const check = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await openConfigFile(page, 'AGENTS.md');
    await page.getByTestId('config-content').fill(`${original}\n<!-- e2e 自分の変更 -->\n`);
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 1 件/);

    // 別のファイル: 取り込まれ、未保存の変更は残る
    const other = `e2e-other-${Date.now()}`;
    await saveOther(`.agents/skills/${other}/SKILL.md`, `---\nname: ${other}\ndescription: e2e の別の画面\n---\n\n# ${other}\n`);
    await check();
    await expect(page.getByTestId('config-message')).toContainText('を取り込みました');
    await expect(treeItem(page, `.agents/skills/${other}`)).toBeVisible();
    await expect(page.getByTestId('draft-toggle')).toHaveText(/未保存の変更 1 件/);
    await expect(page.getByTestId('draft-conflict')).toHaveCount(0);

    // 同じファイル: 警告が出て、保存できない
    await saveOther('AGENTS.md', `${original}\n<!-- e2e ほかの画面 -->\n`);
    await check();
    const box = page.getByTestId('draft-conflict');
    await expect(box).toContainText('ほかの画面で版');
    await expect(box).toContainText('AGENTS.md');
    await expect(page.getByTestId('draft-save')).toBeDisabled();
    await page.getByTestId('conflict-file').click();
    await expect(page.getByTestId('diff-title')).toContainText('AGENTS.md');
    await expect(page.getByTestId('config-diff')).toContainText('e2e ほかの画面');

    // 承知して続けると保存でき、自分の内容になる
    await page.getByTestId('conflict-continue').click();
    await expect(box).toHaveCount(0);
    await saveDraft(page);
    await expect(page.getByTestId('draft-count')).toHaveText('未保存の変更はありません');
    const md = (await (await api.get('/api/admin/agents-md')).json()).content as string;
    expect(md).toContain('e2e 自分の変更');
    expect(md).not.toContain('e2e ほかの画面');
  });

  test('16.1〜16.5 履歴で開いた版を別の版と比べ、2 つの版の差分から、そのファイルを開いた版に戻せる', async ({ page }) => {
    await openHarness(page, 'config');
    page.on('dialog', (d) => void d.accept());
    // 版を 2 つ作る(A → B)
    const rows = page.getByTestId('history-row');
    for (const text of ['e2e 比較 A', 'e2e 比較 B']) {
      const count = await rows.count();
      const last = await latestVersion(api);
      await openConfigFile(page, 'AGENTS.md');
      await page.getByTestId('config-content').fill(`${original}\n<!-- ${text} -->\n`);
      await saveDraft(page);
      // 履歴に新しい版が出るまで待つ(一覧の読み直しで行がずれるため)
      await expect.poll(() => latestVersion(api)).toBeGreaterThan(last);
      await expect(rows.first().getByTestId('history-action')).toHaveText('AGENTS.md を保存');
      await expect(rows.first().getByTestId('history-latest')).toHaveText('現在');
      if (count < 100) await expect(rows).toHaveCount(count + 1);
    }
    // 1 つ前の版(A)を開き、現在の版と比べる
    await rows.nth(1).getByTestId('history-open').click();
    const select = rows.nth(1).getByTestId('history-compare');
    await expect(select).toHaveValue('');
    await expect(select.locator('option').first()).toHaveText('直前の版');
    await expect(select.locator('option', { hasText: /\(現在\)$/ })).toHaveCount(1);
    await select.selectOption({ label: (await select.locator('option', { hasText: /\(現在\)$/ }).textContent())!.trim() });
    await expect(rows.nth(1).getByTestId('history-compare-title')).toHaveText(/^版 \d+ → 版 \d+ で変わったファイル$/);
    await expect(rows.nth(1).getByTestId('history-file')).toHaveText(['AGENTS.md']);
    // 2 つの版の差分
    await rows.nth(1).getByTestId('history-file').click();
    const diff = page.getByTestId('config-diff');
    await expect(diff.getByTestId('diff-title')).toHaveText(/^版 \d+ → 版 \d+ の AGENTS\.md$/);
    await expect(diff.getByTestId('diff-compare-note')).toContainText('を開いて比べています');
    await expect(diff.locator('.diff-text', { hasText: 'e2e 比較 A' })).toBeVisible();
    await expect(diff.locator('.diff-text', { hasText: 'e2e 比較 B' })).toBeVisible();
    // 開いた版(A)に戻す
    await expect(diff.getByTestId('diff-restore')).toHaveText(/^このファイルを版 \d+ に戻す$/);
    await diff.getByTestId('diff-restore').click();
    await expect(page.getByTestId('config-message')).toHaveText(/AGENTS\.md を版 \d+ の内容に戻しました/);
    expect((await (await api.get('/api/admin/agents-md')).json()).content).toContain('e2e 比較 A');
    // 戻すと比べていた状態は解ける
    await expect(page.getByTestId('config-diff')).toBeHidden();
    await expect(page.getByTestId('history-compare-title')).toHaveCount(0);
  });

  test('2.17 / 9.2 構成を Claude Code に変えると、ツリー・履歴のパスが .claude/skills と CLAUDE.md になる', async ({ page }) => {
    try {
      await page.getByTestId('tab-settings').click();
      await expect(page.getByTestId('agent-config-layout')).toHaveValue('codex');
      await page.getByTestId('agent-config-layout').selectOption('claude-code');
      await page.getByTestId('save-settings').click();
      await expect(page.getByTestId('settings-saved')).toBeVisible();

      await openHarness(page, 'config');
      await expect(treeItem(page, 'CLAUDE.md')).toBeVisible();
      await expect(treeItem(page, '.claude/skills')).toBeVisible();
      await expect(treeItem(page, 'AGENTS.md')).toHaveCount(0);
      await openConfigFile(page, '.claude/skills/knowledge-search/SKILL.md', '.claude/skills');
      await openConfigFile(page, 'CLAUDE.md', '.claude/skills');
      await expect(page.getByTestId('config-generate')).toBeVisible();
      await page.getByTestId('config-content').fill(`${original}\n<!-- e2e claude -->\n`);
      await saveDraft(page);
      const rows = page.getByTestId('history-row');
      await expect(rows.first().getByTestId('history-action')).toHaveText('CLAUDE.md を保存');
      await rows.first().getByTestId('history-open').click();
      await expect(rows.first().getByTestId('history-file')).toHaveText(['CLAUDE.md']);
      // 内容は構成によらず同じ
      expect((await (await api.get('/api/admin/agents-md')).json()).content).toContain('e2e claude');
    } finally {
      await updateSettings({ agent: { configLayout: 'codex' } });
    }
  });

  test('11.1〜11.5 試し実行: 編集中の AGENTS.md で質問でき、保存済みの設定・版・会話は変わらない', async ({ page }) => {
    const sessionsBefore = (await (await api.get('/api/sessions')).json()).sessions.length as number;
    await openHarness(page, 'config');
    await page.getByTestId('trial-toggle').click();
    await expect(page.getByTestId('config-trial')).toContainText('結果は会話・統計・フィードバックに残りません');
    // ファイルを開いていなければ保存済みの設定で
    await expect(page.getByTestId('trial-use-draft')).toBeDisabled();

    await openConfigFile(page, 'AGENTS.md');
    await page.getByTestId('config-content').fill(`# 試し実行の見出し\n${original}`);
    await expect(page.getByTestId('trial-use-draft')).toBeChecked();
    await page.getByTestId('trial-question').fill('手順を教えて');
    await page.getByTestId('trial-question').press('Control+Enter');
    await expect(page.getByTestId('trial-used')).toHaveText('未保存の変更(1 件)で実行');
    const result = page.getByTestId('trial-result');
    await expect(result).toContainText('AGENTS.md 先頭: # 試し実行の見出し');
    await expect(result).toContainText('履歴メッセージ数: 0');
    await expect(page.getByTestId('trial-meta')).toContainText('秒・');
    await expect(page.getByTestId('trial-run')).toBeEnabled();

    // 保存済みの設定・版・会話は変わらない
    expect((await (await api.get('/api/admin/agent-config/file?path=AGENTS.md')).json()).content).toBe(original);
    expect(await latestVersion(api)).toBe(baseline);
    expect((await (await api.get('/api/sessions')).json()).sessions).toHaveLength(sessionsBefore);
    await expect(page.getByTestId('editor-dirty')).toBeVisible();

    // チェックを外すと保存済みの内容で
    await page.getByTestId('trial-use-draft').uncheck();
    await page.getByTestId('trial-run').click();
    await expect(page.getByTestId('trial-used')).toHaveText('保存済みの設定で実行');
    await expect(result).toContainText(`AGENTS.md 先頭: ${original.split('\n')[0]}`);

    // 閉じると欄がなくなり、編集欄の内容は残る
    await page.getByTestId('trial-toggle').click();
    await expect(page.getByTestId('config-trial')).toHaveCount(0);
    await expect(page.getByTestId('config-content')).toHaveValue(/^# 試し実行の見出し/);
  });

  test('12.1〜12.4 AI に渡る内容: 保存していない AGENTS.md のプレースホルダを置き換えた姿と渡す SKILL が出て、編集に戻ると内容が残る', async ({ page }) => {
    await openHarness(page, 'config');
    await openConfigFile(page, 'AGENTS.md');
    const draft = '# プレビュー\nS={{SYSTEMS}} O={{OUTPUT_DIR}} X={{KNOWLEDGE_DIR9}}\n{{KNOWLEDGE_LIST}}\n';
    await page.getByTestId('config-content').fill(draft);
    await page.getByTestId('view-preview').check();
    const preview = page.getByTestId('config-preview');
    await expect(preview).toContainText('O=outputs/');
    await expect(preview).toContainText('X={{KNOWLEDGE_DIR9}}');
    await expect(preview).toContainText('- `knowledge/default/`(default、KNOWLEDGE_DIR1)');
    await expect(preview).not.toContainText('{{SYSTEMS}}');
    await expect(page.getByTestId('preview-skills')).toContainText('AI に渡す SKILL: knowledge-search');
    await expect(page.getByTestId('preview-missing')).toContainText('KNOWLEDGE_DIR9');
    await expect(page.getByTestId('config-content')).toBeHidden();
    // 保存していない
    expect((await (await api.get('/api/admin/agents-md')).json()).content).toBe(original);
    expect(await latestVersion(api)).toBe(baseline);

    await page.getByTestId('view-edit').check();
    await expect(page.getByTestId('config-content')).toHaveValue(draft);
    await expect(page.getByTestId('config-preview')).toHaveCount(0);

    // SKILL のファイルでは SKILL の一覧を出さない。ファイルを開き直すと編集に戻る
    page.on('dialog', (d) => void d.accept());
    await openConfigFile(page, '.agents/skills/knowledge-search/SKILL.md');
    await expect(page.getByTestId('view-edit')).toBeChecked();
    await page.getByTestId('view-preview').check();
    await expect(page.getByTestId('config-preview')).toContainText('knowledge/');
    await expect(page.getByTestId('config-preview')).not.toContainText('{{KNOWLEDGE_ROOT}}');
    await expect(page.getByTestId('preview-skills')).toHaveCount(0);
  });

  test('13.1〜13.3 点検: 保存していない SKILL.md の誤りが行とともに出て、指摘を押すとその行が選ばれる。直すと指摘が消える', async ({ page }) => {
    await openHarness(page, 'config');
    await openConfigFile(page, '.agents/skills/knowledge-search/SKILL.md');
    const lint = page.getByTestId('config-lint');
    await expect(page.getByTestId('lint-none')).toBeVisible();
    const editor = page.getByTestId('config-content');
    const saved = await editor.inputValue();
    const draft = saved.replace(/^name: .*$/m, 'name: other-name').replace(/\n---\n/, '\n---\n{{SYSTEM}} [参考](references/none.md)\n');
    await editor.fill(draft);
    await expect(page.getByTestId('lint-counts')).toHaveText('エラー 1・警告 2');
    const items = lint.getByTestId('lint-item');
    await expect(items.nth(0)).toContainText('2 行');
    await expect(items.nth(0)).toContainText('name「other-name」が SKILL のフォルダの名前「knowledge-search」と違います');
    await expect(lint).toContainText('{{SYSTEM}} は知られていないプレースホルダです');
    await expect(lint).toContainText('リンク先 references/none.md が SKILL の中にありません');
    // 保存していない
    expect(await latestVersion(api)).toBe(baseline);

    // プレビューから指摘を押すと編集に戻り、その行が選ばれる
    await page.getByTestId('view-preview').check();
    await items.nth(0).click();
    await expect(page.getByTestId('view-edit')).toBeChecked();
    await expect(editor).toBeFocused();
    const selected = await editor.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd));
    expect(selected).toBe('name: other-name');

    await editor.fill(saved);
    await expect(page.getByTestId('lint-none')).toBeVisible();
    await expect(page.getByTestId('lint-counts')).toHaveText('');
  });
});
