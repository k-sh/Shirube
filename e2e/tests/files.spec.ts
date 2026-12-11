import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN, ask, createUser, currentSessionId, loginApi, loginUi, newChat, openDb, updateSettings, WORK_DIR } from './helpers';

type FileRow = { id: string; kind: string; created_at: string; expires_at: string };

function filesOf(sessionId: string): FileRow[] {
  const db = openDb();
  try {
    return db.prepare('SELECT id, kind, created_at, expires_at FROM files WHERE session_id = ? ORDER BY created_at').all(sessionId) as FileRow[];
  } finally {
    db.close();
  }
}

test.describe('Requirement 9: ファイル添付とダウンロード', () => {
  test('9.1 / 9.3 / 9.5 添付ファイルを AI が参照し、生成ファイルをダウンロードできる', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await page.getByTestId('file-input').setInputFiles({ name: 'メモ.txt', mimeType: 'text/plain', buffer: Buffer.from('添付ファイルの中身ABC') });
    await expect(page.getByTestId('pending-files')).toContainText('メモ.txt');
    await ask(page, 'ファイル を作って');
    const answer = page.getByTestId('message-assistant').last();
    // 9.1 AI(モック)が添付内容を読めている
    await expect(answer).toContainText('添付ファイルの中身ABC');
    await expect(page.getByTestId('pending-files')).toHaveCount(0);
    await expect(page.getByTestId('message-user').last().getByTestId('file-link')).toContainText('メモ.txt');

    // 9.3 生成ファイルのダウンロード
    const link = answer.getByTestId('file-link');
    await expect(link).toContainText('result.csv');
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe('result.csv');
    const saved = await download.path();
    expect(fs.readFileSync(saved, 'utf8')).toContain('1,テスト');
    // 回答本文中の outputs/ 参照もダウンロードリンクになる
    await expect(answer.locator('.bubble a[href^="/api/files/"]').first()).toBeVisible();

    // 9.5 有効期限が記録されている(既定 7 日)
    const id = await currentSessionId(page);
    const rows = filesOf(id);
    expect(rows.map((r) => r.kind).sort()).toEqual(['output', 'upload']);
    for (const r of rows) {
      const days = (Date.parse(r.expires_at) - Date.parse(r.created_at)) / 86_400_000;
      expect(days).toBeCloseTo(7, 3);
    }
  });

  test('9.2 許可されていない拡張子・上限超過のファイルは拒否される', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await page.getByTestId('file-input').setInputFiles({ name: 'evil.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await expect(page.getByTestId('chat-error')).toContainText('この形式のファイルは添付できません');
    await updateSettings({ files: { maxUploadMb: 0.01 } });
    try {
      await page.getByTestId('file-input').setInputFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.alloc(20_000, 'a') });
      await expect(page.getByTestId('chat-error')).toContainText('上限');
    } finally {
      await updateSettings({ files: { maxUploadMb: 20 } });
    }
    await expect(page.getByTestId('pending-files')).toHaveCount(0);
  });

  test('9.4 所有者以外はダウンロードできない(404)', async ({ page, browser }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, 'ファイル を作って');
    const href = await page.getByTestId('message-assistant').last().getByTestId('file-link').getAttribute('href');
    expect((await page.request.get(href!)).status()).toBe(200);

    const other = await createUser();
    const ctx = await browser.newContext();
    await loginApi(ctx.request, other.username, other.password);
    expect((await ctx.request.get(href!)).status()).toBe(404);
    await ctx.close();
    const anon = await browser.newContext();
    expect((await anon.request.get(href!)).status()).toBe(401);
    await anon.close();
  });
});

test.describe('Requirement 10: 一時ファイルの期限削除', () => {
  test('10.3 / 10.1 期限切れは画面で「期限切れ」と表示され 404、クリーンアップでディスクと DB から削除される', async ({ page, browser }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, 'ファイル を作って');
    const id = await currentSessionId(page);
    const href = (await page.getByTestId('message-assistant').last().getByTestId('file-link').getAttribute('href'))!;
    const [row] = filesOf(id);
    const blob = path.join(WORK_DIR, 'data', 'files', row.id);
    expect(fs.existsSync(blob)).toBe(true);

    // 有効期限を過去にする(時間経過の再現)
    const db = openDb();
    db.prepare('UPDATE files SET expires_at = ? WHERE session_id = ?').run(new Date(Date.now() - 60_000).toISOString(), id);
    db.close();

    await page.reload();
    await expect(page.getByTestId('message-files').last()).toContainText('期限切れ');
    await expect(page.getByTestId('message-assistant').last().getByTestId('file-link')).toHaveCount(0);
    const res = await page.request.get(href);
    expect(res.status()).toBe(404);
    expect((await res.json()).error.message).toContain('期限');

    // 10.1 管理画面からクリーンアップを実行
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await loginUi(admin, ADMIN.username, ADMIN.password);
    await admin.goto('/admin');
    await admin.getByTestId('tab-audit').click();
    await admin.getByTestId('run-cleanup').click();
    await expect(admin.getByTestId('audit-table')).toContainText('cleanup');
    await ctx.close();
    expect(fs.existsSync(blob)).toBe(false);
    expect(filesOf(id)).toEqual([]);
  });

  test('10.4 保持日数を管理画面から変更すると以降のファイルに適用される', async ({ page, browser }) => {
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await loginUi(admin, ADMIN.username, ADMIN.password);
    await admin.goto('/admin');
    await admin.getByTestId('tab-settings').click();
    await admin.getByTestId('retention-days').fill('2');
    await admin.getByTestId('save-settings').click();
    await expect(admin.getByTestId('settings-saved')).toBeVisible();

    try {
      const u = await createUser();
      await loginUi(page, u.username, u.password);
      await newChat(page);
      await ask(page, 'ファイル を作って');
      const [row] = filesOf(await currentSessionId(page));
      expect((Date.parse(row.expires_at) - Date.parse(row.created_at)) / 86_400_000).toBeCloseTo(2, 3);
    } finally {
      await updateSettings({ files: { retentionDays: 7 } });
      await ctx.close();
    }
  });
});
