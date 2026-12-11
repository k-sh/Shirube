import { expect, test } from '@playwright/test';
import { ask, createUser, loginUi, newChat } from './helpers';

test.describe('Requirement 8: 回答のレンダリング', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
  });

  test('8.1 / 8.2 / 8.3 Markdown・mermaid・画像をレンダリングする', async ({ page }) => {
    await ask(page, '画像 付きで構成を説明して');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer.locator('h2')).toHaveText('モック回答');
    await expect(answer.locator('ul li').first()).toBeVisible();
    await expect(answer.locator('table td').first()).toHaveText('表');
    // mermaid は SVG 化され、ラベル文字列が残る
    const svg = answer.locator('.mermaid-diagram svg');
    await expect(svg).toBeVisible();
    await expect(svg).toContainText('ナレッジ検索');
    // 画像はナレッジ raw API 経由で読み込まれる
    const img = answer.locator('img[alt="構成図"]');
    await expect(img).toHaveAttribute('src', /\/api\/knowledge\/raw\?root=knowledge&path=system1%2Fimages%2F/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  });

  test('8.4 危険な HTML はサニタイズされスクリプトが実行されない', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await ask(page, 'XSS を試す');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer.locator('.mermaid-diagram svg')).toBeVisible();
    await expect(answer.locator('script')).toHaveCount(0);
    await expect(answer.locator('[onerror]')).toHaveCount(0);
    await expect(answer.locator('a[href^="javascript:"]')).toHaveCount(0);
    await answer.getByText('危険').click();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(dialogs).toEqual([]);
  });

  test('8.5 不正な mermaid は元のコードを表示し画面を壊さない', async ({ page }) => {
    await ask(page, '不正図 を描いて');
    const answer = page.getByTestId('message-assistant').last();
    await expect(answer.locator('.mermaid-error')).toBeVisible();
    await expect(answer.locator('pre code.language-mermaid')).toContainText('A[開始 -->');
    // 正常な図はそのまま描画され、続けて質問できる
    await expect(answer.locator('.mermaid-diagram svg')).toHaveCount(1);
    await ask(page, '続けての質問');
  });
});
