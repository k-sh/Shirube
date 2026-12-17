import { expect, test, type Page } from '@playwright/test';
import { ask, createUser, loginUi, newChat } from './helpers';

async function openDir(page: Page, name: string): Promise<void> {
  const dir = page.getByTestId('tree-dir').filter({ hasText: name });
  if ((await dir.getAttribute('aria-expanded')) !== 'true') await dir.click();
}

test.describe('Requirement 11: 根拠ファイルのリンクと原本', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
  });

  test('11.1〜11.3 / 12.1 作業ディレクトリからの相対パスの Markdown リンクの根拠はリンク化され、内容と原本 Excel(フロントマター指定)をシート指定で表示できる', async ({
    page,
  }) => {
    await ask(page, '運用手順 を教えて');
    const answer = page.getByTestId('message-assistant').last();
    // 本文中の knowledge:// 参照がリンクになる
    await expect(answer.locator('a.knowledge-link')).toHaveText('運用手順.md');
    await expect(answer.locator('a.knowledge-link')).toHaveAttribute('data-knowledge-path', 'default/system1/運用手順.md');
    const citation = answer.getByTestId('citation-link');
    await expect(citation).toContainText('system1/運用手順.md');
    await expect(answer.getByTestId('original-link')).toHaveText('原本 Excel');

    await citation.click();
    await expect(page).toHaveURL(/\/knowledge\?path=default/);
    await expect(page.getByTestId('viewer-title')).toHaveText('運用手順.md');
    await expect(page.getByTestId('knowledge-viewer').locator('h1')).toHaveText('システム1 運用手順');
    await page.goBack();
    await page.getByTestId('message-assistant').last().getByTestId('original-link').click();
    await expect(page).toHaveURL(/root=originals/);
    await expect(page).toHaveURL(/sheet=2/);
    await expect(page.getByTestId('viewer-title')).toHaveText('運用手順書.xlsx');
    // フロントマター sheet: 2 → 2 シート目(改訂履歴)を最初に表示
    await expect(page.getByRole('tab', { name: '改訂履歴' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.sheet-table')).toContainText('2026-01-01');
    // シート切替
    await page.getByRole('tab', { name: '日次バッチ' }).click();
    await expect(page.locator('.sheet-table')).toContainText('売上集計');
  });

  test('11.3 原本ディレクトリ内の同名 Excel も原本として見つかる', async ({ page }) => {
    await ask(page, '設定値一覧 を見せて');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer.getByTestId('citation-link')).toContainText('system2/設定値一覧.md');
    await answer.getByTestId('original-link').click();
    await expect(page.getByTestId('viewer-title')).toHaveText('設定値一覧.xlsx');
    await expect(page.locator('.sheet-table')).toContainText('timeout');
  });

  test('11.3 / 12.3 フロントマターの source で指した原本 PDF を、種類の名前の付いたリンクとボタンから開ける', async ({ page }) => {
    await ask(page, 'バックアップ手順 を教えて');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer.getByTestId('citation-link')).toContainText('manual/バックアップ手順.md');
    await expect(answer.getByTestId('original-link')).toHaveText('原本 PDF');
    await expect(answer.getByTestId('original-link')).not.toHaveAttribute('href', /sheet=/);
    await answer.getByTestId('citation-link').click();
    await expect(page.getByTestId('viewer-title')).toHaveText('バックアップ手順.md');
    await expect(page.getByTestId('viewer-original')).toHaveText('原本 PDF を表示');
    await page.getByTestId('viewer-original').click();
    await expect(page).toHaveURL(/root=originals/);
    await expect(page.getByTestId('viewer-title')).toHaveText('バックアップ手順書.pdf');
    await expect(page.locator('.pdf-page')).toHaveCount(3);
  });

  test('11.4 / 12.2 存在しない・ナレッジ外のパスはリンク化しない', async ({ page }) => {
    await ask(page, '存在しない ファイルを参照して');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer).toContainText('nope/none.md');
    await expect(answer.locator('a', { hasText: 'none.md' })).toHaveCount(0);
    await expect(answer.locator('a', { hasText: 'passwd' })).toHaveCount(0);
    // ナレッジ外(作業ディレクトリの AGENTS.md など)を指す相対リンクは表示名だけを残す
    await expect(answer).toContainText('AGENTS.md');
    await expect(answer.locator('a', { hasText: 'AGENTS.md' })).toHaveCount(0);
    await expect(answer.getByTestId('citation-link')).not.toContainText('none.md');
  });
});

test.describe('Requirement 12: ナレッジブラウザ', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.getByTestId('nav-knowledge').click();
    await expect(page.getByTestId('knowledge-tree')).toBeVisible();
  });

  test('12.1 ツリー表示(ディレクトリ優先・隠しファイル除外)', async ({ page }) => {
    const tree = page.getByTestId('knowledge-tree');
    await expect(page.getByTestId('tree-dir')).toHaveText([/code/, /manual/, /office/, /system1/, /system2/, /web/]);
    await expect(tree).not.toContainText('.hidden');
    // ナレッジが 1 つの構成では選択欄を出さない(knowledge-view 9.2)
    await expect(page.getByTestId('kb-select')).toHaveCount(0);
    await openDir(page, 'system1');
    await expect(page.getByTestId('tree-dir').filter({ hasText: 'images' })).toBeVisible();
    await expect(page.getByTestId('tree-file').filter({ hasText: '運用手順.md' })).toBeVisible();
    // 再クリックで折りたたむ
    await page.getByTestId('tree-dir').filter({ hasText: 'system1' }).click();
    await expect(page.getByTestId('tree-file').filter({ hasText: '運用手順.md' })).toHaveCount(0);
  });

  test('12.2 Markdown は表・mermaid・相対パス画像を含めてレンダリングする', async ({ page }) => {
    await openDir(page, 'system1');
    await page.getByTestId('tree-file').filter({ hasText: '運用手順.md' }).click();
    const viewer = page.getByTestId('knowledge-viewer');
    await expect(viewer.locator('table')).toContainText('売上集計');
    await expect(viewer.locator('.mermaid-diagram svg')).toBeVisible();
    // フロントマターは本文に出さない
    await expect(viewer.locator('.viewer-body')).not.toContainText('original:');
    const img = viewer.locator('img[alt="構成図"]');
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(160);
    await expect(page.getByTestId('viewer-original')).toHaveText('原本 Excel を表示');
    await expect(page.getByTestId('viewer-original')).toHaveAttribute('href', /sheet=2/);
    // ダウンロード: 日本語ファイル名は RFC 5987 形式(filename*)で返す。
    // ※ E2E 環境のヘッドレス Chromium は filename* の非 ASCII 名を採用せず "download" とするため、ヘッダで検証する
    const href = (await page.getByTestId('viewer-download').getAttribute('href'))!;
    const res = await page.request.get(href);
    expect(res.headers()['content-disposition']).toBe(`attachment; filename="____.md"; filename*=UTF-8''${encodeURIComponent('運用手順.md')}`);
    expect(await res.text()).toContain('# システム1 運用手順');
    // ASCII 名のファイルでブラウザのダウンロード動作を確認
    await page.goto('/knowledge?path=default%2Fsystem2%2FFAQ.md');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('viewer-download').click()]);
    expect(download.suggestedFilename()).toBe('FAQ.md');
  });

  test('12.3〜12.6 画像・テキスト・Excel(参照専用)・非対応形式', async ({ page }) => {
    await openDir(page, 'manual');
    await page.getByTestId('tree-file').filter({ hasText: 'logo.png' }).click();
    await expect.poll(() => page.getByTestId('image-view').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(64);

    await page.getByTestId('tree-file').filter({ hasText: 'リリースノート.txt' }).click();
    await expect(page.getByTestId('text-view')).toHaveText('v1.0 初版\nv1.1 不具合修正\n');

    await page.getByTestId('tree-file').filter({ hasText: '料金表.xlsx' }).click();
    const table = page.locator('.sheet-table');
    await expect(table).toContainText('ベーシック');
    await expect(table.locator('input, textarea, [contenteditable="true"]')).toHaveCount(0);

    await page.getByTestId('tree-file').filter({ hasText: 'data.bin' }).click();
    await expect(page.getByTestId('unsupported')).toHaveText('プレビュー非対応の形式です。');
  });

  test('12.x URL 直接指定でツリーが展開され選択状態になる', async ({ page }) => {
    await page.goto('/knowledge?path=default%2Fsystem2%2FFAQ.md');
    await expect(page.getByTestId('viewer-title')).toHaveText('FAQ.md');
    await expect(page.locator('a.tree-item.active')).toContainText('FAQ.md');
  });
});
