/** OpenAI 互換 API(Ollama / LiteLLM)の最小クライアント */
export interface Endpoint {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type FetchFn = typeof fetch;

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
   * 接続を確かめる(OpenAI 互換 API のモデル一覧を取得する)。
   *
   * @param ep - 接続先のベース URL と API キー
   * @returns 接続先が返したモデル ID の一覧
   */
  async ping(ep: Pick<Endpoint, 'baseUrl' | 'apiKey'>): Promise<string[]> {
    const res = await this.fetchFn(joinUrl(ep.baseUrl, '/models'), {
      headers: headers(ep.apiKey),
      signal: AbortSignal.timeout(this.defaultTimeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { data?: Array<{ id: string }> };
    return (json.data ?? []).map((m) => m.id);
  }

  private async post(ep: Endpoint, path: string, body: unknown, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<unknown> {
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? this.defaultTimeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    const res = await this.fetchFn(joinUrl(ep.baseUrl, path), {
      method: 'POST',
      headers: { ...headers(ep.apiKey), 'Content-Type': 'application/json' },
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
