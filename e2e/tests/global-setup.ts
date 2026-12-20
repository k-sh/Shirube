import { request as pwRequest } from '@playwright/test';
import { ADMIN, xsrfToken } from './helpers';

/** 既定のモデル(初期値は空のため、質問するテストのために 3 つのサーバへ設定しておく) */
export const E2E_MODEL = 'gpt-oss:20b';

/**
 * 起動した各サーバ(単一・複数ナレッジ・サブパス)に、既定のモデルを設定する。
 * webServer の起動後に呼ばれる。
 */
export default async function globalSetup(): Promise<void> {
  const servers = [
    `http://127.0.0.1:${process.env.E2E_PORT ?? 3100}/`,
    `http://127.0.0.1:${process.env.E2E_MULTI_PORT ?? 3101}/`,
    `http://127.0.0.1:${process.env.E2E_SUBPATH_PORT ?? 3102}/knowledge/`,
  ];
  for (const baseURL of servers) {
    const request = await pwRequest.newContext({ baseURL });
    try {
      // 先頭の / を付けると baseURL のサブパスが外れるため、相対パスで呼ぶ
      await request.get('api/auth/me');
      const login = await request.post('api/auth/login', { data: ADMIN, headers: { 'X-XSRF-TOKEN': await xsrfToken(request) } });
      if (login.status() !== 200) throw new Error(`${baseURL} にログインできません: ${login.status()} ${await login.text()}`);
      const xsrf = await xsrfToken(request);
      const res = await request.put('api/admin/settings', { data: { llm: { model: E2E_MODEL } }, headers: { 'X-XSRF-TOKEN': xsrf } });
      if (res.status() !== 200) throw new Error(`${baseURL} の既定のモデルを設定できません: ${res.status()} ${await res.text()}`);
    } finally {
      await request.dispose();
    }
  }
}
