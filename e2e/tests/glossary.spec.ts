import { expect, test } from '@playwright/test';
import { ADMIN, loginUi, openHarness, updateSettings } from './helpers';

test.describe('admin-view Requirement 34 / knowledge-view Requirement 14: 用語辞書', () => {
  test.afterEach(async () => {
    await updateSettings({ app: { glossary: [] } });
  });

  test('34.1〜34.3・14.1・14.2 登録すると、同じ意味の言葉でも検索し、入力した言葉だけにも戻せる', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await openHarness(page, 'glossary');
    await page.getByTestId('glossary-add').click();
    await page.getByTestId('glossary-term').fill('ぐっさりー語');
    await page.getByTestId('glossary-save').click();
    await expect(page.getByTestId('glossary-problems')).toContainText('1 行目: 同じ意味の言葉か説明を入力してください');
    await page.getByTestId('glossary-synonyms').fill('再起動');
    await page.getByTestId('glossary-save').click();
    await expect(page.getByTestId('glossary-save')).toBeDisabled();
    await page.reload();
    await openHarness(page, 'glossary');
    await expect(page.getByTestId('glossary-synonyms')).toHaveValue('再起動');

    await page.goto('/knowledge');
    await page.getByTestId('search-q').fill('ぐっさりー語');
    await page.getByTestId('search-run').click();
    await expect(page.getByTestId('search-expanded')).toContainText('「再起動」でも検索しました');
    await expect(page.getByTestId('search-file').first()).toBeVisible();
    await page.getByTestId('search-exact').click();
    await expect(page.getByTestId('search-empty')).toBeVisible();
    await expect(page.getByTestId('search-expanded')).toHaveCount(0);
  });
});
