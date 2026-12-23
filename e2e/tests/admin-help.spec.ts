import { expect, test } from '@playwright/test';
import { ADMIN, loginUi } from './helpers';

test.describe('admin-view Requirement 32: ハーネス設計と管理者ガイドの表示', () => {
  test('32.1〜32.5 「i」とリンクからガイドを開き、目次と 2 つのガイドの間を移動できる', async ({ page }) => {
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-harness').click();
    await page.getByRole('button', { name: 'ファイル の説明' }).click();
    const panel = page.getByTestId('help-panel');
    await expect(panel).toContainText('右クリックで作成');
    await page.screenshot({ path: test.info().outputPath('help-button.png') });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.getByRole('button', { name: 'ファイル の説明' }).click();
    const [guide] = await Promise.all([page.waitForEvent('popup'), panel.getByRole('link').click()]);
    await expect(guide.getByTestId('guide')).toContainText('何をどこに書くか');
    await expect(guide.getByRole('heading', { name: 'ファイル', exact: true })).toBeInViewport();
    await guide.locator('.help-toc a', { hasText: '何をどこに書くか' }).click();
    await expect(guide.getByRole('heading', { name: '何をどこに書くか' })).toBeInViewport();
    await guide.screenshot({ path: test.info().outputPath('guide.png') });
    await guide.getByTestId('guide-other').click();
    await expect(guide.getByTestId('guide')).toContainText('環境変数');
    await expect(guide).toHaveURL(/\/help\/admin$/);
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('admin-guide-link')).toHaveAttribute('href', /\/help\/admin$/);
  });
});
