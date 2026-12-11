import { expect, request as pwRequest, type APIRequestContext, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';

export const ADMIN = { username: 'admin', password: process.env.E2E_ADMIN_PASSWORD ?? 'AdminPass123' };
export const WORK_DIR = path.resolve(__dirname, '..', '.work');

let seq = 0;
/** テスト間で衝突しないユーザ名 */
export function uniqueName(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq}`;
}

/** 画面からログインしてチャット画面に到達する */
export async function loginUi(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(username);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('logout')).toBeVisible();
}

/** API 経由でログインし、CSRF トークンを返す(page.request と Cookie を共有) */
export async function loginApi(request: APIRequestContext, username: string, password: string): Promise<string> {
  await request.get('/api/auth/me');
  const xsrf = await xsrfToken(request);
  const res = await request.post('/api/auth/login', { data: { username, password }, headers: { 'X-XSRF-TOKEN': xsrf } });
  expect(res.status(), await res.text()).toBe(200);
  return xsrfToken(request);
}

export async function xsrfToken(request: APIRequestContext): Promise<string> {
  const state = await request.storageState();
  return state.cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
}

export const BASE_URL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3100}`;

/** テスト対象ページの Cookie に影響しない、独立した管理者 API セッションで処理する */
async function asAdmin<T>(fn: (request: APIRequestContext, xsrf: string) => Promise<T>): Promise<T> {
  const request = await pwRequest.newContext({ baseURL: BASE_URL });
  try {
    const xsrf = await loginApi(request, ADMIN.username, ADMIN.password);
    return await fn(request, xsrf);
  } finally {
    await request.dispose();
  }
}

/** 管理者 API でユーザを作成する */
export async function createUser(
  opts: { username?: string; password?: string; role?: 'admin' | 'user' } = {},
): Promise<{ username: string; password: string }> {
  const username = opts.username ?? uniqueName('u');
  const password = opts.password ?? 'UserPass123';
  await asAdmin(async (request, xsrf) => {
    const res = await request.post('/api/admin/users', {
      data: { username, displayName: `表示_${username}`, password, role: opts.role ?? 'user' },
      headers: { 'X-XSRF-TOKEN': xsrf },
    });
    expect(res.status(), await res.text()).toBe(201);
  });
  return { username, password };
}

/** 管理者 API で設定の一部を更新する */
export async function updateSettings(patch: Record<string, unknown>): Promise<void> {
  await asAdmin(async (request, xsrf) => {
    const res = await request.put('/api/admin/settings', { data: patch, headers: { 'X-XSRF-TOKEN': xsrf } });
    expect(res.status(), await res.text()).toBe(200);
  });
}

/** 「新しいチャット」を押して空の画面にする(セッションは最初の送信・添付時に作成される) */
export async function newChat(page: Page): Promise<void> {
  await page.getByTestId('new-chat').click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByTestId('message-user')).toHaveCount(0);
}

/** 現在表示中のセッション ID(URL から取得) */
export async function currentSessionId(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/chat\/[\w-]+$/);
  return page.url().split('/').pop() as string;
}

/** 質問を送信し、アシスタントの回答が表示されるまで待つ */
export async function ask(page: Page, question: string): Promise<void> {
  const before = await page.getByTestId('message-assistant').count();
  await page.getByTestId('chat-input').fill(question);
  await page.getByTestId('send').click();
  await expect(page.getByTestId('message-assistant')).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByTestId('chat-input')).toBeEnabled();
}

/** バックエンドの SQLite を直接操作する(期限切れの再現用) */
export function openDb(): { prepare(sql: string): { run(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] }; close(): void } {
  const req = createRequire(path.resolve(__dirname, '../../backend/package.json'));
  const Database = req('better-sqlite3');
  return new Database(path.join(WORK_DIR, 'data', 'app.db'));
}
