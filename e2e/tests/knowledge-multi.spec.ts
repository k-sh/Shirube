import { expect, test, type Page } from '@playwright/test';
import { ADMIN, ask, loginUi, newChat } from './helpers';

// プロジェクト multi: サンプルのナレッジを system1 と system2 に分けたサーバ(KNOWLEDGE_DIR1 / KNOWLEDGE_DIR2)で動かす。
// 利用者を作る helpers.createUser は単一構成のサーバに作るため、ここでは初期管理者で操作する

const select = (page: Page) => page.getByTestId('kb-select');
const treeFiles = (page: Page) => page.getByTestId('tree-file');

async function search(page: Page, q: string): Promise<void> {
  await page.getByTestId('search-q').fill(q);
  await page.getByTestId('search-q').press('Enter');
  await expect(page.getByTestId('search-searching')).toHaveCount(0);
}

test.describe('knowledge-view Requirement 9: 表示するナレッジの切替', () => {
  test.beforeEach(async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
  });

  test('9.1 / 9.3 / 9.9 最初のナレッジを表示し、選択欄で切り替えるとツリーが替わり、開いていたファイルが閉じる', async ({ page }) => {
    await page.goto('/knowledge');
    await expect(select(page)).toHaveValue('system1');
    await expect(select(page).locator('option')).toHaveText(['system1', 'system2']);
    await expect(treeFiles(page).filter({ hasText: '運用手順.md' })).toBeVisible();
    await treeFiles(page).filter({ hasText: '障害対応.md' }).click();
    await expect(page.getByTestId('viewer-title')).toHaveText('障害対応.md');

    await select(page).selectOption('system2');
    await expect(page).toHaveURL(/\/knowledge\?kb=system2$/);
    await expect(treeFiles(page).filter({ hasText: 'FAQ.md' })).toBeVisible();
    await expect(treeFiles(page).filter({ hasText: '運用手順.md' })).toHaveCount(0);
    await expect(page.getByTestId('viewer-title')).toHaveCount(0);
    await expect(page.getByTestId('knowledge-viewer')).toContainText('左の一覧からファイルを選んでください。');
  });

  test('9.3 / 9.4 検索は選択中のナレッジの中だけで行い、切り替えると結果を閉じる', async ({ page }) => {
    await page.goto('/knowledge');
    await search(page, '手順');
    const files = page.getByTestId('search-file');
    await expect(files.first()).toBeVisible();
    for (const t of await files.allTextContents()) expect(t).toContain('system1/');

    await select(page).selectOption('system2');
    await expect(page.getByTestId('search-results')).toHaveCount(0);
    await expect(page.getByTestId('search-q')).toHaveValue('手順');
    await search(page, '手順');
    await expect(files.first()).toBeVisible();
    for (const t of await files.allTextContents()) expect(t).toContain('system2/');
  });

  test('9.5 / 9.6 チャットの根拠リンクから別のナレッジのファイルを開くと、そのナレッジを選び、名前を表示する(再読込でも同じ)', async ({ page }) => {
    await newChat(page);
    await ask(page, '画面一覧 を教えて');
    const citation = page.getByTestId('message-assistant').last().getByTestId('citation-link');
    await expect(citation).toContainText('system2/画面一覧.md');
    await citation.click();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面一覧.md');
    await expect(select(page)).toHaveValue('system2');
    await expect(page.locator('.viewer-meta')).toContainText('ナレッジ: system2 ・ 画面一覧.md');
    // ツリーは選択中のナレッジで、開いたファイルが選ばれている
    await expect(treeFiles(page).filter({ hasText: '画面一覧.md' })).toHaveClass(/active/);
    await page.reload();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面一覧.md');
    await expect(select(page)).toHaveValue('system2');
  });

  test('9.5 原本 Excel もナレッジパスで開き、そのナレッジを選ぶ', async ({ page }) => {
    await page.goto('/knowledge?kb=system2');
    await page.goto('/knowledge?path=' + encodeURIComponent('system1/運用手順.md'));
    await expect(select(page)).toHaveValue('system1');
    await page.getByTestId('viewer-original').click();
    await expect(page).toHaveURL(/root=originals/);
    await expect(page.getByTestId('viewer-title')).toHaveText('運用手順書.xlsx');
    await expect(page.locator('.viewer-meta')).toContainText('原本: system1 ・ system1/運用手順書.xlsx');
    await expect(page.getByRole('tab', { name: '改訂履歴' })).toHaveAttribute('aria-selected', 'true');
    await expect(select(page)).toHaveValue('system1');
  });

  test('9.7 Markdown の相対リンクは同じナレッジの中のファイルとして開く(別のナレッジへは出ない)', async ({ page }) => {
    await page.goto('/knowledge?path=' + encodeURIComponent('system2/他のナレッジへ.md'));
    const viewer = page.getByTestId('knowledge-viewer');
    await expect(viewer.getByRole('link', { name: 'system1 の運用手順' })).toHaveAttribute('data-knowledge-path', 'system2/system1/運用手順.md');
    await expect(viewer.getByRole('link', { name: '同じナレッジの FAQ' })).toHaveAttribute('data-knowledge-path', 'system2/FAQ.md');
    await viewer.getByRole('link', { name: 'system1 の運用手順' }).click();
    await expect(page.getByTestId('viewer-error')).toHaveText(/ファイルが見つかりません/);
    await expect(select(page)).toHaveValue('system2');
    await page.goBack();
    await viewer.getByRole('link', { name: '同じナレッジの FAQ' }).click();
    await expect(page.getByTestId('viewer-title')).toHaveText('FAQ.md');
  });

  test('9.8 URL のナレッジが登録されていなければ「ナレッジが見つかりません」と表示し、選択欄で選び直せる', async ({ page }) => {
    await page.goto('/knowledge?kb=nope');
    await expect(page.getByTestId('kb-missing')).toContainText('ナレッジが見つかりません');
    await expect(page.getByTestId('tree-file')).toHaveCount(0);
    await page.goto('/knowledge?path=' + encodeURIComponent('nope/a.md'));
    await expect(page.getByTestId('kb-missing')).toBeVisible();
    await expect(page.getByTestId('viewer-title')).toHaveCount(0);
    await select(page).selectOption('system1');
    await expect(page.getByTestId('kb-missing')).toHaveCount(0);
    await expect(treeFiles(page).filter({ hasText: '運用手順.md' })).toBeVisible();
  });
});
