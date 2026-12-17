import { expect, test, type Page } from '@playwright/test';
import { ADMIN } from './helpers';

const BASE = '/knowledge';

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE}/login`);
  await page.getByTestId('login-username').fill(ADMIN.username);
  await page.getByTestId('login-password').fill(ADMIN.password);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('logout')).toBeVisible();
}

const knowledgeUrl = (path: string) => `${BASE}/knowledge?path=${encodeURIComponent(path)}`;

test.describe('knowledge-qa-system Requirement 41: サブパスでの公開', () => {
  test('41.3 画面と API はサブパスの下だけで応答し、外は NOT_FOUND。末尾の / のないサブパスは / つきへ向け直す', async ({ page }) => {
    expect((await page.request.get(`${BASE}/api/health`)).status()).toBe(200);
    for (const p of ['/', '/api/health', '/login']) {
      const res = await page.request.get(p);
      expect([p, res.status()]).toEqual([p, 404]);
      expect((await res.json()).error.code).toBe('NOT_FOUND');
    }
    await page.goto(BASE);
    await expect(page).toHaveURL(new RegExp(`${BASE}/login(\\?|$)`));
    await expect(page.getByTestId('login-submit')).toBeVisible();
    expect(await page.locator('base').getAttribute('href')).toBe(`${BASE}/`);
  });

  test('41.4 / 41.6 ログインして質問でき(生成中の受信)、Cookie の Path がサブパスで、再読み込みしても会話が残る', async ({ page, context }) => {
    await login(page);
    await expect(page).toHaveURL(new RegExp(`${BASE}/chat$`));
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'qa_token')?.path).toBe(`${BASE}/`);
    expect(cookies.find((c) => c.name === 'XSRF-TOKEN')?.path).toBe(`${BASE}/`);

    await page.getByTestId('new-chat').click();
    await page.getByTestId('chat-input').fill('system1 の運用手順を教えて');
    await page.getByTestId('send').click();
    await expect(page.getByTestId('message-assistant')).toHaveCount(1, { timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp(`${BASE}/chat/[\\w-]+$`));
    // 根拠のリンクは、ナレッジ画面(サブパスの下)を向く
    const link = page.getByTestId('message-assistant').last().locator('a.knowledge-link').first();
    expect(await link.getAttribute('href')).toMatch(new RegExp(`^${BASE}/knowledge\\?path=`));

    await page.reload();
    await expect(page.getByTestId('message-assistant')).toHaveCount(1);
    await expect(page.getByTestId('message-user')).toContainText('system1 の運用手順を教えて');

    await page.getByTestId('logout').click();
    await expect(page.getByTestId('login-submit')).toBeVisible();
    expect((await context.cookies()).find((c) => c.name === 'qa_token')).toBeUndefined();
  });

  test('41.4 / 41.5 ナレッジの画像・Excel の画像・HTML の表示・ダウンロードがサブパスの下から読める', async ({ page }) => {
    await login(page);
    // 画像
    await page.goto(knowledgeUrl('default/manual/logo.png'));
    const image = page.getByTestId('image-view');
    await expect(image).toBeVisible();
    expect(await image.getAttribute('src')).toMatch(new RegExp(`^${BASE}/api/knowledge/raw\\?`));
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    // Excel の中の画像
    await page.goto(knowledgeUrl('default/manual/図入り手順書.xlsx'));
    await expect(page.getByTestId('viewer-title')).toHaveText('図入り手順書.xlsx');
    await expect.poll(() => page.getByTestId('sheet-image').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(140);
    // HTML(枠の中の文書と、その相対リンクの画像)
    await page.goto(knowledgeUrl('default/web/docs/手順書.html'));
    const frame = page.getByTestId('html-frame');
    expect(await frame.getAttribute('src')).toMatch(new RegExp(`^${BASE}/api/knowledge/html/knowledge/`));
    await expect(page.frameLocator('[data-testid=html-frame]').locator('body')).not.toBeEmpty();
    // ダウンロード
    expect(await page.getByTestId('viewer-download').getAttribute('href')).toMatch(new RegExp(`^${BASE}/api/knowledge/raw\\?.*download=1`));
  });

  test('41.4 管理画面の API(設定の読み込み・保存)もサブパスの下で動く', async ({ page }) => {
    await login(page);
    await page.goto(`${BASE}/admin`);
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('save-settings').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
  });
});
