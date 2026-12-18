import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { isLocalSocket, isSafePath, LlmProxy, PROXY_MOUNT, proxyOrigin } from '../src/services/agent/llm-proxy';
import type { ApiFormat } from '../src/services/agent/runner-info';

interface Seen {
  url: string;
  init: RequestInit;
  body: string;
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

let server: http.Server;
let port: number;
let seen: Seen[];
let upstream: (url: string, init: RequestInit) => Promise<Response>;
let proxy: LlmProxy;

beforeEach(async () => {
  seen = [];
  upstream = async () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
  proxy = new LlmProxy('http://127.0.0.1:3000', (async (url: string, init: RequestInit) => {
    const body = init.body ? await new Response(init.body as ConstructorParameters<typeof Response>[0]).text() : '';
    seen.push({ url, init, body });
    return upstream(url, init);
  }) as unknown as typeof fetch);
  const app = express();
  app.use(PROXY_MOUNT, proxy.handler);
  server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  port = (server.address() as AddressInfo).port;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

function request(path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path, method: opts.method ?? 'POST', headers: opts.headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode as number, headers: res.headers, body }));
      res.on('error', reject);
    });
    r.on('error', reject);
    r.end(opts.body);
  });
}

function issue(format: ApiFormat, apiKey = 'real-key', baseUrl = 'http://llm:4000/v1', ttlMs = 60_000) {
  return proxy.issue(format, { baseUrl, apiKey }, ttlMs);
}

const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });

describe('LlmProxy: 発行', () => {
  it('トークンは実行ごとに別で、接続先は中継の URL。本物のキー・接続先は含まない', () => {
    const a = issue('chat-completions');
    const b = issue('chat-completions');
    expect(a.endpoints.key).not.toBe(b.endpoints.key);
    expect(a.endpoints.key).toMatch(/^[0-9a-f]{64}$/);
    expect(a.endpoints.base).toBe('http://127.0.0.1:3000/internal/llm/base');
    expect(a.endpoints.root).toBe('http://127.0.0.1:3000/internal/llm/root');
    expect(JSON.stringify(a.endpoints)).not.toContain('real-key');
    expect(JSON.stringify(a.endpoints)).not.toContain('llm:4000');
    expect(proxy.size).toBe(2);
    a.release();
    expect(proxy.size).toBe(1);
  });

  it('期限が切れたトークンは、次の発行のときに掃除される', () => {
    issue('chat-completions', 'k', 'http://l/v1', -120_000);
    expect(proxy.size).toBe(1);
    issue('chat-completions');
    expect(proxy.size).toBe(1);
  });
});

describe('LlmProxy: 中継', () => {
  it('Chat Completions: ベース URL の下へ、本物のキーを付けて本文ごと転送し、応答をそのまま返す', async () => {
    const lease = issue('chat-completions');
    const res = await request('/internal/llm/base/chat/completions?x=1', {
      headers: { ...bearer(lease.endpoints.key), accept: 'text/event-stream', cookie: 'secret', 'x-other': '1' },
      body: '{"model":"m"}',
    });
    expect(res.status).toBe(200);
    expect(res.body).toBe('{"ok":true}');
    expect(res.headers['content-type']).toBe('application/json');
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('http://llm:4000/v1/chat/completions?x=1');
    expect(seen[0].body).toBe('{"model":"m"}');
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.authorization).toBe('Bearer real-key');
    expect(h['x-api-key']).toBeUndefined();
    expect(h.accept).toBe('text/event-stream');
    // 許可した以外のヘッダー(Cookie など)は転送しない
    expect(h.cookie).toBeUndefined();
    expect(h['x-other']).toBeUndefined();
  });

  it('モデル一覧・トークン数の数え上げも中継する', async () => {
    const chat = issue('chat-completions');
    const ant = issue('anthropic-messages');
    await request('/internal/llm/base/models', { method: 'GET', headers: bearer(chat.endpoints.key) });
    await request('/internal/llm/root/v1/messages/count_tokens', { headers: bearer(ant.endpoints.key), body: '{}' });
    expect(seen.map((x) => x.url)).toEqual(['http://llm:4000/v1/models', 'http://llm:4000/v1/messages/count_tokens']);
  });

  it('Responses 形式も、ベース URL の下へ転送する', async () => {
    const lease = issue('responses', 'k', 'https://api.openai.com/v1/');
    await request('/internal/llm/base/responses', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(seen[0].url).toBe('https://api.openai.com/v1/responses');
  });

  it('Anthropic Messages: サーバのルートの下へ、x-api-key と Bearer を付けて転送する', async () => {
    const lease = issue('anthropic-messages');
    await request('/internal/llm/root/v1/messages', {
      headers: { authorization: `Bearer ${lease.endpoints.key}`, 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'x' },
      body: '{}',
    });
    expect(seen[0].url).toBe('http://llm:4000/v1/messages');
    const h = seen[0].init.headers as Record<string, string>;
    expect(h['x-api-key']).toBe('real-key');
    expect(h.authorization).toBe('Bearer real-key');
    expect(h['anthropic-version']).toBe('2023-06-01');
    expect(h['anthropic-beta']).toBe('x');
  });

  it('Anthropic Messages: x-api-key でもトークンを受け取る', async () => {
    const lease = issue('anthropic-messages');
    const res = await request('/internal/llm/root/v1/messages', { headers: { 'x-api-key': lease.endpoints.key }, body: '{}' });
    expect(res.status).toBe(200);
  });

  it('Gemini: サーバのルートの下へ、クエリを保ち、x-goog-api-key を付けて転送する(GET も可)', async () => {
    const lease = issue('gemini');
    const res = await request('/internal/llm/root/v1beta/models/qa%2Fm:streamGenerateContent?alt=sse', {
      method: 'GET',
      headers: { 'x-goog-api-key': lease.endpoints.key },
    });
    expect(res.status).toBe(200);
    expect(seen[0].url).toBe('http://llm:4000/v1beta/models/qa%2Fm:streamGenerateContent?alt=sse');
    const h = seen[0].init.headers as Record<string, string>;
    expect(h['x-goog-api-key']).toBe('real-key');
    expect(h.authorization).toBeUndefined();
    expect(seen[0].init.body).toBeUndefined();
  });

  it('キーが空なら、認証のヘッダーを付けない', async () => {
    const lease = issue('anthropic-messages', '');
    await request('/internal/llm/root/v1/messages', { headers: bearer(lease.endpoints.key), body: '{}' });
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.authorization).toBeUndefined();
    expect(h['x-api-key']).toBeUndefined();
  });

  it('応答の本文は段階的に流し、圧縮・長さ・転送先の Location のヘッダーは返さない', async () => {
    const lease = issue('chat-completions');
    upstream = async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('data: 1\n\n'));
            c.enqueue(new TextEncoder().encode('data: 2\n\n'));
            c.close();
          },
        }),
        { status: 201, headers: { 'content-type': 'text/event-stream', 'content-encoding': 'gzip', 'x-req': 'a' } },
      );
    const res = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(res.status).toBe(201);
    expect(res.body).toBe('data: 1\n\ndata: 2\n\n');
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.headers['x-req']).toBe('a');
  });

  it('本文のない応答も返せる', async () => {
    const lease = issue('chat-completions');
    upstream = async () => new Response(null, { status: 204 });
    const res = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(res.status).toBe(204);
  });

  it('本物の接続先の HTTP エラーは、状態と本文をそのまま返す', async () => {
    const lease = issue('chat-completions');
    upstream = async () => new Response('{"error":"bad"}', { status: 429 });
    const res = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(res.status).toBe(429);
    expect(res.body).toBe('{"error":"bad"}');
  });

  it('接続できなければ 502(本物のキー・接続先を含めない)', async () => {
    const lease = issue('chat-completions');
    upstream = async () => {
      throw new Error('connect ECONNREFUSED http://llm:4000 real-key');
    };
    const res = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(res.status).toBe(502);
    expect(res.body).not.toContain('real-key');
    expect(res.body).not.toContain('llm:4000');
  });

  it('リダイレクトは中継しない(502)', async () => {
    const lease = issue('chat-completions');
    upstream = async () => new Response(null, { status: 302, headers: { location: 'http://evil/' } });
    const res = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(res.status).toBe(502);
    expect(res.headers.location).toBeUndefined();
  });

  it('応答の途中で本物の接続先が切れたら、接続を切る', async () => {
    const lease = issue('chat-completions');
    upstream = async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('data: 1\n\n'));
            setTimeout(() => c.error(new Error('boom')), 20);
          },
        }),
        { status: 200 },
      );
    await expect(request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' })).rejects.toThrow();
  });

  it('応答の本文を読めない形で返されたら、ヘッダー送信後でも接続を切る', async () => {
    const lease = issue('chat-completions');
    upstream = async () => ({ status: 200, headers: new Headers(), body: {} }) as unknown as Response;
    await expect(request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' })).rejects.toThrow();
  });

  it('トークンの失効で、処理中の要求を打ち切る', async () => {
    const lease = issue('chat-completions');
    upstream = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        setTimeout(() => lease.release(), 20);
      });
    const res = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect(res.status).toBe(502);
  });

  it('CLI が切断したら、本物の接続先への要求も打ち切る', async () => {
    const lease = issue('chat-completions');
    let signal: AbortSignal | undefined;
    upstream = (_url, init) => {
      signal = init.signal as AbortSignal;
      return new Promise(() => undefined);
    };
    const r = http.request({ host: '127.0.0.1', port, path: '/internal/llm/base/chat/completions', method: 'POST', headers: bearer(lease.endpoints.key) });
    r.on('error', () => undefined);
    r.end('{}');
    await new Promise((resolve) => setTimeout(resolve, 50));
    r.destroy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(signal?.aborted).toBe(true);
  });
});

describe('LlmProxy: 拒否', () => {
  it('トークンがない・違う・失効・期限切れは 401(本物の接続先へ転送しない)', async () => {
    const lease = issue('chat-completions');
    const none = await request('/internal/llm/base/chat/completions', { body: '{}' });
    const wrong = await request('/internal/llm/base/chat/completions', { headers: bearer('nope'), body: '{}' });
    const expired = issue('chat-completions', 'k', 'http://l/v1', -120_000);
    const old = await request('/internal/llm/base/chat/completions', { headers: bearer(expired.endpoints.key), body: '{}' });
    lease.release();
    const released = await request('/internal/llm/base/chat/completions', { headers: bearer(lease.endpoints.key), body: '{}' });
    expect([none.status, wrong.status, old.status, released.status]).toEqual([401, 401, 401, 401]);
    expect(seen).toHaveLength(0);
  });

  it('リバースプロキシを経由した要求(転送のヘッダー付き)は 403', async () => {
    const lease = issue('chat-completions');
    const a = await request('/internal/llm/base/chat/completions', { headers: { ...bearer(lease.endpoints.key), 'x-forwarded-for': '10.0.0.1' }, body: '{}' });
    const b = await request('/internal/llm/base/chat/completions', { headers: { ...bearer(lease.endpoints.key), forwarded: 'for=10.0.0.1' }, body: '{}' });
    expect([a.status, b.status]).toEqual([403, 403]);
    expect(seen).toHaveLength(0);
  });

  it('GET・POST 以外は 405', async () => {
    const lease = issue('chat-completions');
    const res = await request('/internal/llm/base/chat/completions', { method: 'DELETE', headers: bearer(lease.endpoints.key) });
    expect(res.status).toBe(405);
  });

  it('形式に合わない種類・知らないパス・危険なパスは 404', async () => {
    const chat = issue('chat-completions');
    const gem = issue('gemini');
    const paths: Array<[string, string]> = [
      [chat.endpoints.key, '/internal/llm/root/v1/messages'],
      [gem.endpoints.key, '/internal/llm/base/chat/completions'],
      [chat.endpoints.key, '/internal/llm/other/x'],
      [chat.endpoints.key, '/internal/llm/base'],
      [chat.endpoints.key, '/internal/llm/base/../../admin'],
      [chat.endpoints.key, '/internal/llm/base/key/generate'],
      [gem.endpoints.key, '/internal/llm/root/v1/key/info'],
      [chat.endpoints.key, '/internal/llm/base/%2e%2e/x'],
      [chat.endpoints.key, '/internal/llm/base/a%5cb'],
    ];
    for (const [token, p] of paths) {
      const res = await request(p, { headers: bearer(token), body: '{}' });
      expect([p, res.status]).toEqual([p, 404]);
    }
    expect(seen).toHaveLength(0);
  });
});

describe('補助', () => {
  it('isLocalSocket: ループバックと、サーバ自身のアドレスだけ true', () => {
    expect(isLocalSocket({ remoteAddress: '127.0.0.1', localAddress: '10.0.0.5' })).toBe(true);
    expect(isLocalSocket({ remoteAddress: '::1', localAddress: '10.0.0.5' })).toBe(true);
    expect(isLocalSocket({ remoteAddress: '::ffff:127.0.0.1', localAddress: '10.0.0.5' })).toBe(true);
    expect(isLocalSocket({ remoteAddress: '10.0.0.5', localAddress: '10.0.0.5' })).toBe(true);
    expect(isLocalSocket({ remoteAddress: '10.0.0.9', localAddress: '10.0.0.5' })).toBe(false);
    expect(isLocalSocket({ remoteAddress: undefined, localAddress: undefined })).toBe(false);
  });

  it('proxyOrigin: 全アドレスの待ち受けは 127.0.0.1、IPv6 は括弧で囲む', () => {
    expect(proxyOrigin('127.0.0.1', 3000)).toBe('http://127.0.0.1:3000');
    expect(proxyOrigin('0.0.0.0', 8080)).toBe('http://127.0.0.1:8080');
    expect(proxyOrigin('::', 8080)).toBe('http://127.0.0.1:8080');
    expect(proxyOrigin('localhost', 1)).toBe('http://127.0.0.1:1');
    expect(proxyOrigin('::1', 3000)).toBe('http://[::1]:3000');
    expect(proxyOrigin('10.0.0.5', 3000)).toBe('http://10.0.0.5:3000');
  });

  it('isSafePath', () => {
    expect(isSafePath('/chat/completions')).toBe(true);
    expect(isSafePath('/v1beta/models/m:generateContent')).toBe(true);
    expect(isSafePath('/a/../b')).toBe(false);
    expect(isSafePath('/a/./b')).toBe(false);
    expect(isSafePath('/a/%2E%2e/b')).toBe(false);
    expect(isSafePath('/a%00')).toBe(false);
    expect(isSafePath('a')).toBe(false);
    expect(isSafePath('/a b')).toBe(false);
  });

  it('既定の fetch を使える', () => {
    expect(new LlmProxy('http://127.0.0.1:1').size).toBe(0);
  });
});
