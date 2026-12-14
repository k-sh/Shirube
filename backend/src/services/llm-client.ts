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
