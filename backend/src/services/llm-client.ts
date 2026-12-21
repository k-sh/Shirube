import { AgentError } from './agent/agent-runner';
import { serverRoot, type ApiFormat } from './agent/runner-info';

/** OpenAI 互換 API(Ollama / LiteLLM / OpenAI)の最小クライアント */
export interface Endpoint {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** assistant が求めたツールの呼び出し(Chat Completions API の形) */
export interface ToolCallMessage {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** assistant がツールを呼んだとき */
  tool_calls?: ToolCallMessage[];
  /** `tool` の役割の、どの呼び出しへの結果か */
  tool_call_id?: string;
}

/** モデルに渡すツールの定義(Chat Completions API の `tools`) */
export interface ToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** モデルが求めたツールの呼び出し(`arguments` は JSON の文字列のまま) */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolChatResult {
  content: string;
  toolCalls: ToolCall[];
  /** モデルの思考の要約(`reasoning_content` / `reasoning`)。なければ undefined */
  reasoning?: string;
  finish: string;
}

export type FetchFn = typeof fetch;

/** モデル一覧で返すモデル ID の最大件数 */
export const MODEL_LIST_MAX = 1000;
/** モデル一覧で返すモデル ID の最大の長さ(文字数)。超えるものは除く */
export const MODEL_ID_MAX_LENGTH = 200;

export class LlmClient {
  constructor(
    private readonly fetchFn: FetchFn = fetch,
    private readonly defaultTimeoutMs = 60_000,
  ) {}

  async embed(ep: Endpoint, inputs: string[]): Promise<number[][]> {
    const json = (await this.post(ep, '/embeddings', { model: ep.model, input: inputs })) as {
      data?: Array<{ embedding: number[]; index?: number }>;
    };
    if (!Array.isArray(json.data) || json.data.length !== inputs.length) {
      throw new Error('Embedding API の応答形式が不正です');
    }
    return [...json.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding);
  }

  async chat(ep: Endpoint, messages: ChatMessage[], opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<string> {
    const json = (await this.post(ep, '/chat/completions', { model: ep.model, messages, stream: false }, opts)) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('Chat API の応答形式が不正です');
    return content;
  }

  /**
   * `tools` つきの Chat Completions を 1 回呼ぶ(Shirube エージェントの 1 手番)。
   *
   * @param ep - 接続先とモデル
   * @param messages - これまでのやりとり(`tool` の結果を含む)
   * @param tools - モデルに使わせるツール。空なら `tools` を付けない
   * @param opts - 中止の合図と時間切れ(ミリ秒)。`toolChoice` で `tool_choice` を指定できる
   * @returns 本文・ツールの呼び出し・思考の要約・終了の理由
   * @throws AgentError HTTP エラー(400・422 はツール呼び出しに対応していない可能性を添える)・応答の形が不正なとき
   */
  async chatWithTools(
    ep: Endpoint,
    messages: ChatMessage[],
    tools: ToolDef[],
    opts: { signal?: AbortSignal; timeoutMs?: number; toolChoice?: 'auto' | 'required' } = {},
  ): Promise<ToolChatResult> {
    const body: Record<string, unknown> = { model: ep.model, messages, stream: false };
    if (tools.length > 0) {
      body['tools'] = tools;
      body['tool_choice'] = opts.toolChoice ?? 'auto';
    }
    let json: unknown;
    try {
      json = await this.post(ep, '/chat/completions', body, opts);
    } catch (e) {
      const m = /^HTTP (\d+)/.exec((e as Error).message);
      if (!m) throw e;
      // 400・422 は、ツールの指定を受け付けないサーバ・モデルの可能性が高い(認証・接続先の誤りなどは、そのままの理由を示す)
      const hint = m[1] === '400' || m[1] === '422' ? 'このモデルはツール呼び出しに対応していない可能性があります: ' : 'AI の呼び出しに失敗しました: ';
      throw new AgentError(`${hint}${(e as Error).message}`);
    }
    const choice = (json as { choices?: Array<{ message?: Record<string, unknown>; finish_reason?: string }> } | null)?.choices?.[0];
    const msg = choice?.message;
    if (!msg) throw new AgentError('Chat API の応答形式が不正です');
    const content = typeof msg['content'] === 'string' ? msg['content'] : '';
    const raw = Array.isArray(msg['tool_calls']) ? (msg['tool_calls'] as Array<{ id?: unknown; function?: { name?: unknown; arguments?: unknown } }>) : [];
    const toolCalls: ToolCall[] = raw.map((t, i) => ({
      id: typeof t.id === 'string' && t.id ? t.id : `call_${i}`,
      name: typeof t.function?.name === 'string' ? t.function.name : '',
      arguments: typeof t.function?.arguments === 'string' ? t.function.arguments : JSON.stringify(t.function?.arguments ?? {}),
    }));
    const reasoningRaw = msg['reasoning_content'] ?? msg['reasoning'];
    const reasoning = typeof reasoningRaw === 'string' && reasoningRaw.trim() ? reasoningRaw.trim() : undefined;
    return { content, toolCalls, reasoning, finish: choice.finish_reason ?? '' };
  }

  /**
   * 接続先とモデルが、指定した API の形式で応答するかを確かめる(接続テスト用。1 回だけ短い要求を送る)。
   *
   * @param format - 実行方式が使う API の形式
   * @param ep - 接続先のベース URL(OpenAI 互換の `/v1` を含む形)・API キー・モデル
   * @param opts - `tools: true` なら、ツール呼び出し(`tool_calls`)が返るかまで確かめる(`chat-completions` のときだけ)
   * @returns なし(失敗は例外で知らせる)
   * @throws Error 接続できない・時間切れ・HTTP エラー・応答の形が違う・ツールを呼ばないとき
   */
  async probe(format: ApiFormat, ep: Endpoint, opts: { tools?: boolean } = {}): Promise<void> {
    const key = ep.apiKey;
    let json: unknown;
    let valid: boolean;
    if (format === 'chat-completions') {
      if (opts.tools) return this.probeTools(ep);
      await this.chat(ep, [{ role: 'user', content: 'OK' }]);
      return;
    }
    if (format === 'responses') {
      json = await this.post(ep, '/responses', { model: ep.model, input: 'OK', max_output_tokens: 16 });
      valid = Array.isArray((json as { output?: unknown } | null)?.output);
    } else if (format === 'anthropic-messages') {
      json = await this.send(
        `${serverRoot(ep.baseUrl)}/v1/messages`,
        { ...(key ? { 'x-api-key': key, ...headers(key) } : {}), 'anthropic-version': '2023-06-01' },
        { model: ep.model, max_tokens: 16, messages: [{ role: 'user', content: 'OK' }] },
      );
      valid = Array.isArray((json as { content?: unknown } | null)?.content);
    } else {
      json = await this.send(`${serverRoot(ep.baseUrl)}/v1beta/models/${encodeURIComponent(ep.model)}:generateContent`, key ? { 'x-goog-api-key': key } : {}, {
        contents: [{ role: 'user', parts: [{ text: 'OK' }] }],
        generationConfig: { maxOutputTokens: 16 },
      });
      valid = Array.isArray((json as { candidates?: unknown } | null)?.candidates);
    }
    if (!valid) throw new Error('応答形式が不正です');
  }

  /**
   * ダミーのツールを `required` で呼ばせ(受け付けなければ `auto` でやり直し)、`tool_calls` が返ることを確かめる。
   *
   * @param ep - 接続先とモデル
   * @returns なし(失敗は例外で知らせる)
   */
  private async probeTools(ep: Endpoint): Promise<void> {
    const ping: ToolDef = {
      type: 'function',
      function: { name: 'ping', description: '接続の確認用。必ず呼ぶ', parameters: { type: 'object', properties: {} } },
    };
    const messages: ChatMessage[] = [{ role: 'user', content: 'ping ツールを呼んでください' }];
    let r: ToolChatResult;
    try {
      r = await this.chatWithTools(ep, messages, [ping], { toolChoice: 'required' });
    } catch {
      // tool_choice: required を受け付けないモデルもあるため、auto で 1 回だけやり直す(これも失敗なら、その誤りを返す)
      r = await this.chatWithTools(ep, messages, [ping], { toolChoice: 'auto' });
    }
    if (r.toolCalls.length === 0) throw new Error('このモデルはツール呼び出し(tool_calls)を返しませんでした。ツール呼び出しに対応したモデルを選んでください');
  }

  /**
   * OpenAI 互換 API のモデル一覧(`GET <ベース URL>/models`)を取得する。接続テストにも使う。
   *
   * 前後の空白を除いた ID から、空のもの・{@link MODEL_ID_MAX_LENGTH} 文字を超えるもの・重複を除き、名前順に並べて
   * 先頭の {@link MODEL_LIST_MAX} 件を返す。
   *
   * @param ep - 接続先のベース URL と API キー
   * @returns モデル ID の一覧と、長すぎる ID・上限を超えた分を除いたかどうか(`truncated`)
   * @throws Error 接続できない・時間切れ・HTTP エラー、または応答に `data` の配列がない・`id` が文字列でない項目があるとき
   */
  async listModels(ep: Pick<Endpoint, 'baseUrl' | 'apiKey'>): Promise<{ models: string[]; truncated: boolean }> {
    const res = await this.fetchFn(joinUrl(ep.baseUrl, '/models'), {
      headers: headers(ep.apiKey),
      signal: AbortSignal.timeout(this.defaultTimeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const invalid = new Error('モデル一覧の応答形式が不正です');
    const json: unknown = await res.json().catch(() => {
      throw invalid;
    });
    const data = (json as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) throw invalid;
    const ids = new Set<string>();
    let tooLong = false;
    for (const m of data as unknown[]) {
      const id = (m as { id?: unknown } | null)?.id;
      if (typeof id !== 'string') throw invalid;
      const t = id.trim();
      if (t.length > MODEL_ID_MAX_LENGTH) tooLong = true;
      else if (t) ids.add(t);
    }
    return { models: [...ids].sort().slice(0, MODEL_LIST_MAX), truncated: tooLong || ids.size > MODEL_LIST_MAX };
  }

  private post(ep: Endpoint, path: string, body: unknown, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<unknown> {
    return this.send(joinUrl(ep.baseUrl, path), headers(ep.apiKey), body, opts);
  }

  private async send(
    url: string,
    extraHeaders: Record<string, string>,
    body: unknown,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<unknown> {
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? this.defaultTimeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: { ...extraHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return res.json();
  }
}

function headers(apiKey: string): Record<string, string> {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

export function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + path;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
}
