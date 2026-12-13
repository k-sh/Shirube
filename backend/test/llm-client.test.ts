import { cosine, joinUrl, LlmClient } from '../src/services/llm-client';

function res(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) } as unknown as Response;
}

describe('LlmClient', () => {
  const ep = { baseUrl: 'http://h/v1/', apiKey: 'k', model: 'm' };

  it('embed: index 順に並べ替え、認証ヘッダを付与する', async () => {
    const f = jest.fn().mockResolvedValue(
      res({
        data: [
          { embedding: [2], index: 1 },
          { embedding: [1], index: 0 },
        ],
      }),
    );
    const c = new LlmClient(f as unknown as typeof fetch);
    expect(await c.embed(ep, ['a', 'b'])).toEqual([[1], [2]]);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('http://h/v1/embeddings');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer k', 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ model: 'm', input: ['a', 'b'] });
  });

  it('embed: index 無しも可', async () => {
    const c = new LlmClient(jest.fn().mockResolvedValue(res({ data: [{ embedding: [1] }, { embedding: [2] }] })) as unknown as typeof fetch);
    expect(await c.embed({ ...ep, apiKey: '' }, ['a', 'b'])).toEqual([[1], [2]]);
  });

  it('embed: 形式不正はエラー', async () => {
    const c = new LlmClient(jest.fn().mockResolvedValue(res({ data: [] })) as unknown as typeof fetch);
    await expect(c.embed(ep, ['a'])).rejects.toThrow('Embedding API の応答形式が不正です');
    const c2 = new LlmClient(jest.fn().mockResolvedValue(res({})) as unknown as typeof fetch);
    await expect(c2.embed(ep, ['a'])).rejects.toThrow('Embedding API');
  });

  it('chat: content を返す / 形式不正はエラー', async () => {
    const f = jest.fn().mockResolvedValue(res({ choices: [{ message: { content: 'hi' } }] }));
    const c = new LlmClient(f as unknown as typeof fetch);
    const ac = new AbortController();
    expect(await c.chat(ep, [{ role: 'user', content: 'x' }], { signal: ac.signal, timeoutMs: 1000 })).toBe('hi');
    expect(f.mock.calls[0][0]).toBe('http://h/v1/chat/completions');
    const c2 = new LlmClient(jest.fn().mockResolvedValue(res({ choices: [] })) as unknown as typeof fetch);
    await expect(c2.chat(ep, [])).rejects.toThrow('Chat API の応答形式が不正です');
  });

  it('HTTP エラーは本文付きで例外', async () => {
    const c = new LlmClient(jest.fn().mockResolvedValue(res('bad', false, 500)) as unknown as typeof fetch);
    await expect(c.chat(ep, [])).rejects.toThrow('HTTP 500: bad');
    const broken = { ok: false, status: 502, text: async () => Promise.reject(new Error('x')) } as unknown as Response;
    const c2 = new LlmClient(jest.fn().mockResolvedValue(broken) as unknown as typeof fetch);
    await expect(c2.chat(ep, [])).rejects.toThrow('HTTP 502: ');
  });

  it('ping: モデル一覧', async () => {
    const c = new LlmClient(jest.fn().mockResolvedValue(res({ data: [{ id: 'a' }] })) as unknown as typeof fetch);
    expect(await c.ping(ep)).toEqual(['a']);
    const c2 = new LlmClient(jest.fn().mockResolvedValue(res({})) as unknown as typeof fetch);
    expect(await c2.ping(ep)).toEqual([]);
    const c3 = new LlmClient(jest.fn().mockResolvedValue(res({}, false, 401)) as unknown as typeof fetch);
    await expect(c3.ping(ep)).rejects.toThrow('HTTP 401');
  });

  it('既定の fetch を使える', () => {
    expect(new LlmClient()).toBeInstanceOf(LlmClient);
  });
});

describe('utils', () => {
  it('cosine', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });
  it('joinUrl', () => {
    expect(joinUrl('http://a//', '/b')).toBe('http://a/b');
  });
});
