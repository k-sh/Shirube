import { expect, request as pwRequest, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

export const ADMIN = { username: 'admin', password: process.env.E2E_ADMIN_PASSWORD ?? 'AdminPass123' };
export const WORK_DIR = path.resolve(__dirname, '..', '.work');

let seq = 0;
/**
 * テスト間で衝突しない名前を作る。
 *
 * @param prefix - 名前の先頭に付ける文字列
 * @returns prefix に時刻と連番を付けた名前
 */
export function uniqueName(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq}`;
}

/**
 * 画面からログインし、チャット画面が開くまで待つ。
 *
 * @param page - 操作するページ
 * @param username - ユーザ名
 * @param password - パスワード
 */
export async function loginUi(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(username);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('logout')).toBeVisible();
}

/**
 * API でログインする(page.request を渡すと、ページと Cookie を共有する)。
 *
 * @param request - 要求に使う API のコンテキスト
 * @param username - ユーザ名
 * @param password - パスワード
 * @returns 状態を変える API に付ける CSRF トークン
 */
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

/**
 * テスト対象のページの Cookie に影響しない、独立した管理者のセッションで API を呼ぶ。
 *
 * @param fn - 管理者として行う処理。API のコンテキストと CSRF トークンを受け取る
 * @returns fn の戻り値
 */
async function asAdmin<T>(fn: (request: APIRequestContext, xsrf: string) => Promise<T>): Promise<T> {
  const request = await pwRequest.newContext({ baseURL: BASE_URL });
  try {
    const xsrf = await loginApi(request, ADMIN.username, ADMIN.password);
    return await fn(request, xsrf);
  } finally {
    await request.dispose();
  }
}

/**
 * 管理者の API で、スクリプトを 1 つ持つ SKILL を作る(`remove` を true にすると SKILL を消す)。
 *
 * @param name - SKILL の名前
 * @param file - スクリプトの相対パス
 * @param content - スクリプトの内容
 * @param remove - true なら SKILL を削除する
 */
export async function setScriptSkill(name: string, file: string, content: string, remove = false): Promise<void> {
  await asAdmin(async (request, xsrf) => {
    const headers = { 'X-XSRF-TOKEN': xsrf };
    if (remove) {
      expect((await request.delete(`/api/admin/skills/${name}`, { headers })).status()).toBe(200);
      return;
    }
    expect((await request.post('/api/admin/skills', { data: { name, description: 'E2E のスクリプトつき SKILL' }, headers })).status()).toBe(201);
    const res = await request.put(`/api/admin/skills/${name}/files`, { params: { path: file }, data: { content }, headers });
    expect(res.status(), await res.text()).toBe(200);
  });
}

/**
 * 管理者の API でアカウントを作成する。
 *
 * @param opts - ユーザ名・パスワード・ロール。省略するとユーザ名は自動で作り、パスワードは既定の値、ロールは一般の利用者にする
 * @returns 作成したアカウントのユーザ名とパスワード
 */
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

/**
 * 管理者の API で設定の一部を更新する。
 *
 * @param patch - 更新するセクションと値
 */
export async function updateSettings(patch: Record<string, unknown>): Promise<void> {
  await asAdmin(async (request, xsrf) => {
    const res = await request.put('/api/admin/settings', { data: patch, headers: { 'X-XSRF-TOKEN': xsrf } });
    expect(res.status(), await res.text()).toBe(200);
  });
}

/**
 * 管理画面のハーネス設計タブを開き、その中の切り替えを選ぶ。
 *
 * @param page - ページ
 * @param sub - 切り替え(AGENT 設定・フィードバック・改善案)
 */
export async function openHarness(page: Page, sub: 'config' | 'systems' | 'glossary' | 'feedback' | 'eval'): Promise<void> {
  await page.getByTestId('tab-harness').click();
  await page.getByTestId(`tab-${sub}`).click();
}

/**
 * AGENT 設定のファイルツリーの項目。
 *
 * @param page - ページ
 * @param path - 構成のパス
 * @returns 項目
 */
export function treeItem(page: Page, path: string): Locator {
  return page.locator(`[role=treeitem][data-path="${path}"]`);
}

/**
 * AGENT 設定のファイルツリーで、上のフォルダを開いてから項目を左クリックする。
 *
 * @param page - ページ
 * @param path - 構成のパス
 * @param skillsDir - SKILL のディレクトリ
 */
export async function openConfigFile(page: Page, path: string, skillsDir = '.agents/skills'): Promise<void> {
  if (path.startsWith(`${skillsDir}/`)) {
    const parts = path.slice(skillsDir.length + 1).split('/');
    for (let i = 1; i < parts.length; i++) {
      const up = treeItem(page, `${skillsDir}/${parts.slice(0, i).join('/')}`);
      if ((await up.getAttribute('aria-expanded')) === 'false') await up.click();
    }
  }
  await treeItem(page, path).click();
  await expect(page.getByTestId('editor-path')).toHaveText(path);
}

/**
 * AGENT 設定のファイルツリーの項目を右クリックし、メニューの操作を選ぶ。
 *
 * @param page - ページ
 * @param path - 構成のパス
 * @param item - メニューの操作
 */
export async function treeMenu(
  page: Page,
  path: string,
  item: 'new-skill' | 'new-subagent' | 'new-hook' | 'new-instructions' | 'new-file' | 'rename' | 'delete' | 'import' | 'export-all' | 'export',
): Promise<void> {
  await treeItem(page, path).click({ button: 'right' });
  await page.getByTestId(`menu-${item}`).click();
}

/**
 * AGENT 設定の未保存の変更を、メモを添えてまとめて保存する(帯の「変更を保存」)。
 *
 * @param page - ページ
 * @param note - 版のメモ(省略すると書かない)
 */
export async function saveDraft(page: Page, note?: string): Promise<void> {
  if (note !== undefined) await page.getByTestId('draft-note').fill(note);
  await page.getByTestId('draft-save').click();
}

/**
 * 「新しいチャット」を押して空の画面にする(セッションは最初の送信・添付時に作成される)。
 *
 * @param page - 操作するページ
 */
export async function newChat(page: Page): Promise<void> {
  await page.getByTestId('new-chat').click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByTestId('message-user')).toHaveCount(0);
}

/**
 * 表示中のセッションの ID を URL から取り出す。
 *
 * @param page - 操作するページ
 * @returns セッションの ID
 */
export async function currentSessionId(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/chat\/[\w-]+$/);
  return page.url().split('/').pop() as string;
}

/**
 * 質問を送信し、アシスタントの回答が表示されるまで待つ。
 *
 * @param page - 操作するページ
 * @param question - 質問の本文
 */
export async function ask(page: Page, question: string): Promise<void> {
  const before = await page.getByTestId('message-assistant').count();
  await page.getByTestId('chat-input').fill(question);
  await page.getByTestId('send').click();
  await expect(page.getByTestId('message-assistant')).toHaveCount(before + 1, { timeout: 20_000 });
  // 生成が終わる(送信できる状態に戻る)まで待つ
  await expect(page.getByTestId('progress')).toHaveCount(0);
}

/**
 * バックエンドの SQLite を直接開く(ファイルの期限切れを再現するときに使う)。
 *
 * @returns 開いた DB。使い終わったら close する
 */
export function openDb(): { prepare(sql: string): { run(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] }; close(): void } {
  const req = createRequire(__filename);
  const { DatabaseSync } = req('node:sqlite');
  return new DatabaseSync(path.join(WORK_DIR, 'data', 'app.db'));
}

/**
 * 無圧縮の zip を一時ファイルに作る(取り込みの試験用)。
 *
 * @param name - ファイル名(拡張子を除く)
 * @param entries - zip の中のパス → 内容
 * @returns 作った zip のパス
 */
export function writeZip(name: string, entries: Record<string, string>): string {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of Object.entries(entries)) {
    const n = Buffer.from(path, 'utf8');
    const data = Buffer.from(text, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(n.length, 28);
    head.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(head, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-zip-')), `${name}.zip`);
  fs.writeFileSync(file, Buffer.concat([...parts, dir, end]));
  return file;
}
