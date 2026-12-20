import { AgentError } from '../src/services/agent/agent-runner';
import { cosine, joinUrl, LlmClient, MODEL_ID_MAX_LENGTH, MODEL_LIST_MAX } from '../src/services/llm-client';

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

  it('listModels: モデル一覧を /models から取得し、認証ヘッダを付ける', async () => {
    const f = jest.fn().mockResolvedValue(res({ data: [{ id: 'a' }] }));
    expect(await new LlmClient(f as unknown as typeof fetch).listModels(ep)).toEqual({ models: ['a'], truncated: false });
    expect(f.mock.calls[0][0]).toBe('http://h/v1/models');
    expect(f.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer k' });
    const c3 = new LlmClient(jest.fn().mockResolvedValue(res({}, false, 401)) as unknown as typeof fetch);
    await expect(c3.listModels(ep)).rejects.toThrow('HTTP 401');
  });

  it('listModels: 空白・空・長すぎる ID と重複を除き、名前順に上限の件数まで返す', async () => {
    const list = (data: unknown) => new LlmClient(jest.fn().mockResolvedValue(res({ data })) as unknown as typeof fetch).listModels(ep);
    expect(
      await list([
        { id: 'b' },
        { id: ' a ' },
        { id: '' },
        { id: '  ' },
        { id: 'b' },
        { id: 'x'.repeat(MODEL_ID_MAX_LENGTH + 1) },
        { id: 'y'.repeat(MODEL_ID_MAX_LENGTH) },
      ]),
    ).toEqual({ models: ['a', 'b', 'y'.repeat(MODEL_ID_MAX_LENGTH)], truncated: true });
    expect(await list([])).toEqual({ models: [], truncated: false });
    expect(await list([{ id: 'a' }, { id: 'a' }])).toEqual({ models: ['a'], truncated: false });
    const many = Array.from({ length: MODEL_LIST_MAX + 5 }, (_, i) => ({ id: `m${String(i).padStart(5, '0')}` }));
    const got = await list(many.reverse());
    expect(got.models).toHaveLength(MODEL_LIST_MAX);
    expect(got.models[0]).toBe('m00000');
    expect(got.truncated).toBe(true);
    expect((await list(many.slice(0, MODEL_LIST_MAX))).truncated).toBe(false);
  });

  it('listModels: 応答の形式が不正なら例外', async () => {
    const list = (body: unknown) => new LlmClient(jest.fn().mockResolvedValue(res(body)) as unknown as typeof fetch).listModels(ep);
    for (const body of [{}, null, { data: {} }, { data: [{ id: 1 }] }, { data: [null] }]) {
      await expect(list(body)).rejects.toThrow('モデル一覧の応答形式が不正です');
    }
    const broken = { ok: true, status: 200, json: async () => Promise.reject(new SyntaxError('x')) } as unknown as Response;
    await expect(new LlmClient(jest.fn().mockResolvedValue(broken) as unknown as typeof fetch).listModels(ep)).rejects.toThrow(
      'モデル一覧の応答形式が不正です',
    );
  });

  it('既定の fetch を使える', () => {
    expect(new LlmClient()).toBeInstanceOf(LlmClient);
  });
  it('probe: 形式ごとの URL・ヘッダ・本文で 1 回だけ要求し、応答の形を確かめる', async () => {
    const run = async (format: 'responses' | 'chat-completions' | 'anthropic-messages' | 'gemini', body: unknown, e = ep) => {
      const f = jest.fn().mockResolvedValue(res(body));
      await new LlmClient(f as unknown as typeof fetch).probe(format, e);
      expect(f).toHaveBeenCalledTimes(1);
      return f.mock.calls[0] as [string, { headers: Record<string, string>; body: string }];
    };
    const [u1, i1] = await run('responses', { output: [] });
    expect(u1).toBe('http://h/v1/responses');
    expect(i1.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(i1.body)).toEqual({ model: 'm', input: 'OK', max_output_tokens: 16 });

    const [u2] = await run('chat-completions', { choices: [{ message: { content: 'x' } }] });
    expect(u2).toBe('http://h/v1/chat/completions');

    const [u3, i3] = await run('anthropic-messages', { content: [] });
    expect(u3).toBe('http://h/v1/messages');
    expect(i3.headers).toMatchObject({ 'x-api-key': 'k', Authorization: 'Bearer k', 'anthropic-version': '2023-06-01' });
    expect(JSON.parse(i3.body)).toMatchObject({ model: 'm', max_tokens: 16 });

    const [u4, i4] = await run('gemini', { candidates: [] }, { ...ep, model: 'gemini/pro 1' });
    expect(u4).toBe('http://h/v1beta/models/gemini%2Fpro%201:generateContent');
    expect(i4.headers['x-goog-api-key']).toBe('k');
    expect(JSON.parse(i4.body).generationConfig).toEqual({ maxOutputTokens: 16 });

    // API キーが空なら認証ヘッダを付けない
    const [, i5] = await run('anthropic-messages', { content: [] }, { ...ep, apiKey: '' });
    expect(i5.headers).toEqual({ 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' });
    const [, i6] = await run('gemini', { candidates: [] }, { ...ep, apiKey: '' });
    expect(i6.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('probe: 応答の形が違う・HTTP エラーは失敗にする', async () => {
    for (const [format, body] of [
      ['responses', {}],
      ['responses', null],
      ['anthropic-messages', { choices: [] }],
      ['gemini', { content: [] }],
    ] as const) {
      const c = new LlmClient(jest.fn().mockResolvedValue(res(body)) as unknown as typeof fetch);
      await expect(c.probe(format, ep)).rejects.toThrow('応答形式が不正です');
    }
    const bad = new LlmClient(jest.fn().mockResolvedValue(res('no', false, 404)) as unknown as typeof fetch);
    await expect(bad.probe('gemini', ep)).rejects.toThrow('HTTP 404');
  });
  describe('chatWithTools', () => {
    const tools = [{ type: 'function' as const, function: { name: 'f', description: 'd', parameters: { type: 'object' } } }];
    const msg = (m: unknown, finish: string | null = 'stop') => res({ choices: [{ message: m, finish_reason: finish }] });

    it('tools と tool_choice を送り、本文・ツール呼び出し・思考・終了の理由を取り出す', async () => {
      const f = jest
        .fn()
        .mockResolvedValue(
          msg(
            { content: null, reasoning_content: ' 考え中 ', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{"a":1}' } }] },
            'tool_calls',
          ),
        );
      const r = await new LlmClient(f as unknown as typeof fetch).chatWithTools(ep, [{ role: 'user', content: 'q' }], tools, { toolChoice: 'required' });
      expect(r).toEqual({ content: '', toolCalls: [{ id: 'c1', name: 'f', arguments: '{"a":1}' }], reasoning: '考え中', finish: 'tool_calls' });
      expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ model: 'm', stream: false, tools, tool_choice: 'required' });
    });

    it('tools が空なら付けない。reasoning も読み、tool_calls のない回答も受け付ける', async () => {
      const f = jest.fn().mockResolvedValue(msg({ content: '答え', reasoning: 'r' }));
      const r = await new LlmClient(f as unknown as typeof fetch).chatWithTools(ep, [], []);
      expect(r).toEqual({ content: '答え', toolCalls: [], reasoning: 'r', finish: 'stop' });
      const body = JSON.parse(f.mock.calls[0][1].body);
      expect(body.tools).toBeUndefined();
      expect(body.tool_choice).toBeUndefined();
    });

    it('欠けた id・名前・引数を補い、オブジェクトの引数は JSON にし、空の思考は無視する', async () => {
      const f = jest.fn().mockResolvedValue(msg({ content: 'x', reasoning: '  ', tool_calls: [{ function: { name: 'g', arguments: { b: 2 } } }, {}] }, null));
      const r = await new LlmClient(f as unknown as typeof fetch).chatWithTools(ep, [], tools);
      expect(r.toolCalls).toEqual([
        { id: 'call_0', name: 'g', arguments: '{"b":2}' },
        { id: 'call_1', name: '', arguments: '{}' },
      ]);
      expect(r.reasoning).toBeUndefined();
      expect(r.finish).toBe('');
    });

    it('HTTP エラーはツール呼び出しに対応していない可能性として示し、それ以外の失敗はそのまま、形が不正ならエラー', async () => {
      const http = new LlmClient(jest.fn().mockResolvedValue(res('bad tools', false, 400)) as unknown as typeof fetch);
      const e = await http.chatWithTools(ep, [], tools).catch((x: Error) => x);
      expect(e).toBeInstanceOf(AgentError);
      expect((e as Error).message).toBe('このモデルはツール呼び出しに対応していない可能性があります: HTTP 400: bad tools');
      const auth = new LlmClient(jest.fn().mockResolvedValue(res('bad key', false, 401)) as unknown as typeof fetch);
      const ea = await auth.chatWithTools(ep, [], tools).catch((x: Error) => x);
      expect(ea).toBeInstanceOf(AgentError);
      expect((ea as Error).message).toBe('AI の呼び出しに失敗しました: HTTP 401: bad key');
      const net = new LlmClient(jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) as unknown as typeof fetch);
      await expect(net.chatWithTools(ep, [], tools)).rejects.toThrow('ECONNREFUSED');
      await expect(net.chatWithTools(ep, [], tools)).rejects.not.toBeInstanceOf(AgentError);
      const bad = new LlmClient(jest.fn().mockResolvedValue(res({ choices: [] })) as unknown as typeof fetch);
      await expect(bad.chatWithTools(ep, [], tools)).rejects.toThrow('応答形式が不正');
      const nul = new LlmClient(jest.fn().mockResolvedValue(res(null)) as unknown as typeof fetch);
      await expect(nul.chatWithTools(ep, [], tools)).rejects.toThrow('応答形式が不正');
    });

    it('probe(tools): required で呼び、tool_calls が返れば成功。受け付けなければ auto でやり直し、返らなければエラー', async () => {
      const call = msg({ content: '', tool_calls: [{ id: 'c', function: { name: 'ping', arguments: '{}' } }] });
      const f1 = jest.fn().mockResolvedValue(call);
      await new LlmClient(f1 as unknown as typeof fetch).probe('chat-completions', ep, { tools: true });
      expect(f1).toHaveBeenCalledTimes(1);
      expect(JSON.parse(f1.mock.calls[0][1].body)).toMatchObject({ tool_choice: 'required', tools: [{ function: { name: 'ping' } }] });

      const f2 = jest
        .fn()
        .mockResolvedValueOnce(res('no required', false, 400))
        .mockResolvedValueOnce(call);
      await new LlmClient(f2 as unknown as typeof fetch).probe('chat-completions', ep, { tools: true });
      expect(f2).toHaveBeenCalledTimes(2);
      expect(JSON.parse(f2.mock.calls[1][1].body).tool_choice).toBe('auto');

      const f3 = jest.fn().mockResolvedValue(msg({ content: 'ping' }));
      await expect(new LlmClient(f3 as unknown as typeof fetch).probe('chat-completions', ep, { tools: true })).rejects.toThrow('tool_calls');

      const f4 = jest.fn().mockResolvedValue(res('nope', false, 400));
      await expect(new LlmClient(f4 as unknown as typeof fetch).probe('chat-completions', ep, { tools: true })).rejects.toThrow(
        'ツール呼び出しに対応していない',
      );
      expect(f4).toHaveBeenCalledTimes(2);
    });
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
