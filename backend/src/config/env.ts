import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentRunnerKind } from '../services/agent/runner-info';
import { KNOWLEDGE_NAME_RE, type KnowledgeBase } from '../services/knowledge-bases';

/** サーバ起動時に固定される設定(管理画面からは変更できない値) */
export interface EnvConfig {
  port: number;
  host: string;
  dataDir: string;
  /** 登録順のナレッジ */
  knowledgeBases: KnowledgeBase[];
  /** 指定されていたが使われない番号なしの環境変数(`KNOWLEDGE_DIR`・`ORIGINALS_DIR`) */
  ignoredVars: string[];
  frontendDist: string | undefined;
  /** 画面と API を公開するサブパス(例 `/knowledge`)。ルートで公開するときは空 */
  basePath: string;
  jwtSecret: string;
  secureCookie: boolean;
  allowMockAgent: boolean;
  initialAdmin: { username: string; password: string | undefined };
  defaultRunner: AgentRunnerKind | undefined;
  loginRateLimit: number;
}

/** サブパスの規則(`/` で始まり、末尾は `/` でなく、`.` や `..` だけの名前を含まない) */
const BASE_PATH_RE = /^(?:\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9._~-]+)+$/;

/**
 * 環境変数 BASE_PATH を検証する。
 *
 * @param raw - 環境変数の値(未指定・空はルートでの公開)
 * @returns サブパス(ルートなら空)
 * @throws Error 規則に合わないとき(理由を示す)
 */
export function parseBasePath(raw: string | undefined): string {
  if (!raw) return '';
  if (!BASE_PATH_RE.test(raw)) {
    throw new Error(`BASE_PATH「${raw}」は使えません。/ で始まり、末尾は / なしで、英数字と - _ . ~ の名前を / でつないでください(例: /knowledge)`);
  }
  return raw;
}

function abs(p: string, base: string): string {
  return path.resolve(base, p);
}

/** 番号付きのナレッジの環境変数の名前 */
const NUMBERED_VAR_RE = /^(KNOWLEDGE_DIR|KNOWLEDGE_NAME|ORIGINALS_DIR)(\d+)$/;
/** ナレッジの番号の規則(1〜99、先頭に 0 を付けない) */
const KNOWLEDGE_INDEX_RE = /^[1-9][0-9]?$/;

/**
 * 環境変数の値を読む(前後の空白を除き、空なら指定なしとする)。
 *
 * @param env - 環境変数
 * @param name - 環境変数の名前
 * @returns 値。指定なしなら undefined
 */
function value(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = env[name]?.trim();
  return v ? v : undefined;
}

/**
 * ナレッジ・原本のディレクトリの環境変数を読む。
 * 番号付きの `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` / `ORIGINALS_DIR<番号>` だけを使い、
 * 番号なしの `KNOWLEDGE_DIR` / `ORIGINALS_DIR` は読まない(指定されていれば、使われない変数として返す)。
 *
 * @param env - 環境変数
 * @param cwd - 相対パスの基準のディレクトリ
 * @returns 番号の小さい順のナレッジと、指定されていたが使われない変数の名前
 * @throws Error 番号・名前の誤り、名前やディレクトリのない番号、ナレッジが 1 つもないなど、起動できない指定のとき
 */
export function parseKnowledgeDirs(env: NodeJS.ProcessEnv, cwd: string): { bases: KnowledgeBase[]; ignored: string[] } {
  const numbered = new Map<number, { dir?: string; name?: string; originals?: string }>();
  for (const key of Object.keys(env).sort()) {
    const m = NUMBERED_VAR_RE.exec(key);
    const v = m ? value(env, key) : undefined;
    if (!m || v === undefined) continue;
    if (!KNOWLEDGE_INDEX_RE.test(m[2])) throw new Error(`${key}: 番号は 1〜99 で、先頭に 0 を付けずに指定します`);
    const entry = numbered.get(Number(m[2])) ?? {};
    if (m[1] === 'KNOWLEDGE_DIR') entry.dir = v;
    else if (m[1] === 'KNOWLEDGE_NAME') entry.name = v;
    else entry.originals = v;
    numbered.set(Number(m[2]), entry);
  }
  const ignored = ['KNOWLEDGE_DIR', 'ORIGINALS_DIR'].filter((k) => value(env, k) !== undefined);
  if (numbered.size === 0) throw new Error('ナレッジが指定されていません。KNOWLEDGE_DIR1 と KNOWLEDGE_NAME1 を指定してください');
  const bases: KnowledgeBase[] = [];
  for (const [index, e] of [...numbered].sort(([a], [b]) => a - b)) {
    if (e.dir === undefined) {
      const which = e.name !== undefined ? `KNOWLEDGE_NAME${index}` : `ORIGINALS_DIR${index}`;
      throw new Error(`${which}: 対応する KNOWLEDGE_DIR${index} が指定されていません`);
    }
    if (e.name === undefined) throw new Error(`KNOWLEDGE_DIR${index}: ナレッジの名前を KNOWLEDGE_NAME${index} で指定してください`);
    if (!KNOWLEDGE_NAME_RE.test(e.name))
      throw new Error(`KNOWLEDGE_NAME${index}: ナレッジの名前「${e.name}」は英小文字・数字・ハイフン(先頭は英小文字か数字、64 文字以内)で指定します`);
    const dup = bases.find((b) => b.name === e.name);
    if (dup) throw new Error(`KNOWLEDGE_NAME${index}: ナレッジの名前「${e.name}」が KNOWLEDGE_NAME${dup.index} と重複しています`);
    const base: KnowledgeBase = { index, name: e.name, dir: abs(e.dir, cwd) };
    if (e.originals !== undefined) base.originalsDir = abs(e.originals, cwd);
    bases.push(base);
  }
  return { bases, ignored };
}

const RUNNER_VALUES: readonly string[] = ['codex', 'opencode', 'claude-code', 'gemini-cli', 'copilot-cli', 'shirube'];

/**
 * 環境変数 AGENT_RUNNER の値を実行方式に直す。
 *
 * @param raw - 環境変数の値
 * @param allowMock - mock を許すか(ALLOW_MOCK_AGENT=1)
 * @returns 実行方式。未指定・不明な値・許されない mock は undefined
 */
export function parseRunner(raw: string | undefined, allowMock: boolean): AgentRunnerKind | undefined {
  if (raw === undefined) return undefined;
  // 「直接呼び出し」(direct)は Shirube エージェントに置き換えた(これまでの指定はそのまま使えるようにする)
  if (raw === 'direct') return 'shirube';
  if (RUNNER_VALUES.includes(raw) || (raw === 'mock' && allowMock)) return raw as AgentRunnerKind;
  return undefined;
}

/**
 * 環境変数から設定を読み込む。
 * ナレッジ・原本のディレクトリ(KNOWLEDGE_DIR<番号> / KNOWLEDGE_NAME<番号> / ORIGINALS_DIR<番号>)はセキュリティ上、環境変数でのみ指定可能。
 *
 * @param env - 読み込む環境変数
 * @param cwd - 相対パスで書かれたディレクトリの基準にするディレクトリ
 * @returns サーバ起動時に固定される設定
 */
export function loadEnv(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): EnvConfig {
  const dataDir = abs(env.DATA_DIR ?? './data', cwd);
  const knowledge = parseKnowledgeDirs(env, cwd);
  const frontendDist = env.FRONTEND_DIST ? abs(env.FRONTEND_DIST, cwd) : undefined;
  const basePath = parseBasePath(env.BASE_PATH);

  let jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    // 永続化された秘密鍵を利用(なければ生成)。再起動でログインが切れないようにする
    const secretFile = path.join(dataDir, '.jwt-secret');
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(secretFile)) {
      jwtSecret = fs.readFileSync(secretFile, 'utf8').trim();
    } else {
      jwtSecret = crypto.randomBytes(48).toString('hex');
      fs.writeFileSync(secretFile, jwtSecret, { mode: 0o600 });
    }
  }

  const runner = env.AGENT_RUNNER;
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '127.0.0.1',
    dataDir,
    knowledgeBases: knowledge.bases,
    ignoredVars: knowledge.ignored,
    frontendDist,
    basePath,
    jwtSecret,
    secureCookie: env.COOKIE_SECURE === '1',
    allowMockAgent: env.ALLOW_MOCK_AGENT === '1',
    initialAdmin: {
      username: env.INITIAL_ADMIN_USERNAME ?? 'admin',
      password: env.INITIAL_ADMIN_PASSWORD,
    },
    defaultRunner: parseRunner(runner, env.ALLOW_MOCK_AGENT === '1'),
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT ?? 10),
  };
}
