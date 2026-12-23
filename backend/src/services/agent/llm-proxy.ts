import crypto from 'node:crypto';
import type { Socket } from 'node:net';
import { Readable } from 'node:stream';
import type { Request, Response } from 'express';
import { joinUrl, type FetchFn } from '../llm-client';
import { serverRoot, type ApiFormat } from './runner-info';

/** Knowledge Compass 本体の中で受ける、CLI 向けの中継のパス(公開するサブパス BASE_PATH の外。ループバックからだけ受け付ける) */
export const PROXY_MOUNT = '/internal/llm';

/** 実行の終了後も、念のためトークンを生かしておく余裕(ミリ秒) */
const TTL_MARGIN_MS = 60_000;

/** CLI に渡す接続先(本物の接続先・キーではなく、Knowledge Compass 本体の中継と、実行ごとの使い捨てトークン) */
export interface LlmEndpoints {
  /** OpenAI 互換のベース URL(`/v1` を含む形)に当たる URL */
  base: string;
  /** サーバのルートに当たる URL(Anthropic / Gemini 形式。パスは CLI が `/v1/...` を付ける) */
  root: string;
  /** API キーとして CLI に渡す文字列(使い捨てトークン) */
  key: string;
}

/** 発行した使い捨てトークン */
export interface ProxyLease {
  endpoints: LlmEndpoints;
  /** トークンを失効させ、処理中の中継の要求を打ち切る */
  release(): void;
}

interface Lease {
  format: ApiFormat;
  baseUrl: string;
  apiKey: string;
  expires: number;
  active: Set<AbortController>;
}

/** 形式ごとの、中継を受けるパスの種類(`base`: 設定のベース URL の下、`root`: サーバのルートの下) */
const KIND: Record<ApiFormat, 'base' | 'root'> = {
  responses: 'base',
  'chat-completions': 'base',
  'anthropic-messages': 'root',
  gemini: 'root',
};

/**
 * 形式ごとに中継するパス(LLM の呼び出しとモデル一覧だけ。LiteLLM の管理 API など、同じキーで届く別の API は中継しない)。
 * パスは種類(`base`・`root`)の下の相対パス。
 */
const ALLOWED_PATH: Record<ApiFormat, RegExp> = {
  responses: /^\/(responses(\/[^/]+)*|models(\/[^/]+)?)$/,
  'chat-completions': /^\/(chat\/completions|models(\/[^/]+)?)$/,
  'anthropic-messages': /^\/v1\/(messages(\/count_tokens)?|models(\/[^/]+)?)$/,
  gemini: /^\/v1beta\/models(\/[^/]+)?$/,
};

/** CLI から本物の接続先へ転送する要求ヘッダー(これ以外は渡さない) */
const FORWARD_HEADERS = ['content-type', 'accept', 'anthropic-version', 'anthropic-beta'];
/** 転送しない応答ヘッダー(本文はこちらで復号・再送するため) */
const DROP_RESPONSE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'location']);

const LOOPBACK_RE = /^(::1|127\.|::ffff:127\.)/;
const SAFE_PATH_RE = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/;
const UNSAFE_ESCAPE_RE = /%(2e|5c|00)/i;

/**
 * 接続元が、サーバ自身(ループバック、またはサーバが待ち受けているアドレス)かを調べる。
 *
 * @param socket - 要求の接続
 * @returns サーバ自身からならば true
 */
export function isLocalSocket(socket: Pick<Socket, 'remoteAddress' | 'localAddress'>): boolean {
  const remote = socket.remoteAddress ?? '';
  return LOOPBACK_RE.test(remote) || (remote !== '' && remote === socket.localAddress);
}

/**
 * CLI がサーバへつなぐ URL の元(`http://<アドレス>:<ポート>`)。待ち受けが全アドレスなら 127.0.0.1 を使う。
 *
 * @param host - 待ち受けるアドレス(HOST)
 * @param port - ポート(PORT)
 * @returns オリジン
 */
export function proxyOrigin(host: string, port: number): string {
  const h = ['', '0.0.0.0', '::', 'localhost'].includes(host) ? '127.0.0.1' : host;
  return `http://${h.includes(':') ? `[${h}]` : h}:${port}`;
}

/**
 * パスを、本物の接続先へそのまま付けても安全な形かを調べる(`..`・エスケープした `.` `\` NUL を拒否)。
 *
 * @param path - クエリを除いたパス
 * @returns 安全ならば true
 */
export function isSafePath(path: string): boolean {
  return SAFE_PATH_RE.test(path) && !UNSAFE_ESCAPE_RE.test(path) && !path.split('/').some((seg) => seg === '..' || seg === '.');
}

function tokenOf(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7);
  const h = req.headers['x-api-key'] ?? req.headers['x-goog-api-key'];
  return typeof h === 'string' ? h : undefined;
}

/**
 * CLI(OpenCode・Claude Code・Gemini CLI)の LLM 呼び出しを中継する。
 *
 * これらの CLI はシェルを実行できるため、本物の API キーを渡すと、利用者の指示(プロンプトインジェクション)で
 * 環境変数から読み出されうる。そこで CLI には実行ごとの使い捨てトークンだけを渡し、キーは Knowledge Compass 本体だけが持つ。
 * トークンは実行の終了(または時間切れ)で失効し、決めた接続先・形式の要求にしか使えない。
 */
export class LlmProxy {
  private readonly leases = new Map<string, Lease>();

  constructor(
    private readonly origin: string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  /**
   * 使い捨てトークンを発行する。接続先・キーは、この時点の設定を使う(実行中に設定が変わっても影響しない)。
   *
   * @param format - 実行方式が使う API の形式
   * @param ep - 本物の接続先のベース URL とキー
   * @param ttlMs - トークンの有効期間(実行の時間切れまで)
   * @returns CLI に渡す接続先と、失効させる関数
   */
  issue(format: ApiFormat, ep: { baseUrl: string; apiKey: string }, ttlMs: number): ProxyLease {
    this.sweep();
    const token = crypto.randomBytes(32).toString('hex');
    const lease: Lease = { format, baseUrl: ep.baseUrl, apiKey: ep.apiKey, expires: Date.now() + ttlMs + TTL_MARGIN_MS, active: new Set() };
    this.leases.set(token, lease);
    return {
      endpoints: { base: `${this.origin}${PROXY_MOUNT}/base`, root: `${this.origin}${PROXY_MOUNT}/root`, key: token },
      release: () => {
        this.leases.delete(token);
        for (const ac of lease.active) ac.abort();
      },
    };
  }

  /** 有効なトークンの数(試験・診断用) */
  get size(): number {
    return this.leases.size;
  }

  private sweep(): void {
    const now = Date.now();
    for (const [token, lease] of this.leases) if (lease.expires < now) this.leases.delete(token);
  }

  // `PROXY_MOUNT` の下につなぐ処理(`req.url` はマウントの下のパス)
  readonly handler = async (req: Request, res: Response): Promise<void> => {
    const fail = (status: number, message: string): void => {
      res.status(status).json({ error: { message } });
    };
    // リバースプロキシを経由した要求(外部からの要求)は受けない
    if (req.headers['x-forwarded-for'] !== undefined || req.headers.forwarded !== undefined || !isLocalSocket(req.socket)) {
      return fail(403, 'forbidden');
    }
    const token = tokenOf(req);
    const lease = token === undefined ? undefined : this.leases.get(token);
    if (!lease || lease.expires < Date.now()) return fail(401, 'invalid token');
    if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'method not allowed');

    const q = req.url.indexOf('?');
    const pathPart = q < 0 ? req.url : req.url.slice(0, q);
    const query = q < 0 ? '' : req.url.slice(q);
    const m = /^\/(base|root)(\/.*)$/.exec(pathPart);
    if (!m || m[1] !== KIND[lease.format] || !isSafePath(m[2]) || !ALLOWED_PATH[lease.format].test(m[2])) return fail(404, 'not found');
    const url = (m[1] === 'base' ? joinUrl(lease.baseUrl, m[2]) : serverRoot(lease.baseUrl) + m[2]) + query;

    const headers: Record<string, string> = {};
    for (const name of FORWARD_HEADERS) {
      const v = req.headers[name];
      if (typeof v === 'string') headers[name] = v;
    }
    const key = lease.apiKey;
    if (key) {
      if (lease.format === 'gemini') headers['x-goog-api-key'] = key;
      else {
        headers.authorization = `Bearer ${key}`;
        if (lease.format === 'anthropic-messages') headers['x-api-key'] = key;
      }
    }

    const ac = new AbortController();
    lease.active.add(ac);
    // CLI が切断したら、本物の接続先への要求も打ち切る
    res.on('close', () => {
      lease.active.delete(ac);
      if (!res.writableFinished) ac.abort();
    });
    try {
      const init = {
        method: req.method,
        headers,
        signal: ac.signal,
        redirect: 'manual',
        ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
      } as RequestInit;
      const up = await this.fetchFn(url, init);
      // リダイレクトは中継しない(転送先へキーを送らないため)
      if (up.status >= 300 && up.status < 400) {
        await up.body?.cancel();
        return fail(502, 'upstream redirect is not allowed');
      }
      res.status(up.status);
      up.headers.forEach((value, name) => {
        if (!DROP_RESPONSE_HEADERS.has(name)) res.setHeader(name, value);
      });
      res.flushHeaders();
      if (!up.body) {
        res.end();
        return;
      }
      const out = Readable.fromWeb(up.body as never);
      out.on('error', () => res.destroy());
      out.pipe(res);
    } catch {
      if (res.headersSent) res.destroy();
      else fail(502, 'upstream request failed');
    }
  };
}
