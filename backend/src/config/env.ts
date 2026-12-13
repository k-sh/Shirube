import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { KNOWLEDGE_NAME_RE, SINGLE_KNOWLEDGE_NAME, type KnowledgeBase } from '../services/knowledge-bases';

/** サーバ起動時に固定される設定(管理画面からは変更できない値) */
export interface EnvConfig {
  port: number;
  host: string;
  dataDir: string;
  /** 登録順のナレッジ(単一構成では名前 `default` の 1 件) */
  knowledgeBases: KnowledgeBase[];
  /** 複数構成(`KNOWLEDGE_DIR<番号>`)なら true */
  knowledgeNested: boolean;
  frontendDist: string | undefined;
  jwtSecret: string;
  secureCookie: boolean;
  allowMockAgent: boolean;
  initialAdmin: { username: string; password: string | undefined };
  defaultRunner: 'codex' | 'direct' | 'mock' | undefined;
  loginRateLimit: number;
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
 * 番号付きの `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` / `ORIGINALS_DIR<番号>`(複数構成)と、
 * 従来の `KNOWLEDGE_DIR` / `ORIGINALS_DIR`(単一構成。番号 1・名前 `default`)のどちらかを使う。
 *
 * @param env - 環境変数
 * @param cwd - 相対パスの基準のディレクトリ
 * @returns 番号の小さい順のナレッジと、複数構成かどうか
 * @throws Error 番号・名前の誤り、名前やディレクトリのない番号、新旧の指定の併用、廃止した `KNOWLEDGE_DIRS` / `ORIGINALS_DIRS` など、起動できない指定のとき
 */
export function parseKnowledgeDirs(env: NodeJS.ProcessEnv, cwd: string): { bases: KnowledgeBase[]; nested: boolean } {
  // 開発中の書き方が残っていたら、黙って単一構成で起動しない
  for (const old of ['KNOWLEDGE_DIRS', 'ORIGINALS_DIRS']) {
    if (value(env, old)) throw new Error(`${old} は使えません。KNOWLEDGE_DIR<番号> / KNOWLEDGE_NAME<番号> / ORIGINALS_DIR<番号> で指定してください`);
  }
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
  if (numbered.size === 0) {
    const base: KnowledgeBase = { index: 1, name: SINGLE_KNOWLEDGE_NAME, dir: abs(value(env, 'KNOWLEDGE_DIR') ?? './knowledge', cwd) };
    const originals = value(env, 'ORIGINALS_DIR');
    if (originals) base.originalsDir = abs(originals, cwd);
    return { bases: [base], nested: false };
  }
  if (value(env, 'KNOWLEDGE_DIR')) throw new Error('KNOWLEDGE_DIR(番号なし)と KNOWLEDGE_DIR<番号> は同時に指定できません');
  if (value(env, 'ORIGINALS_DIR')) throw new Error('ORIGINALS_DIR(番号なし)と KNOWLEDGE_DIR<番号> は同時に指定できません');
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
  return { bases, nested: true };
}

/**
 * 環境変数から設定を読み込む。
 * ナレッジ・原本のディレクトリ(KNOWLEDGE_DIR<番号> / KNOWLEDGE_NAME<番号> / ORIGINALS_DIR<番号>、KNOWLEDGE_DIR / ORIGINALS_DIR)はセキュリティ上、環境変数でのみ指定可能。
 *
 * @param env - 読み込む環境変数
 * @param cwd - 相対パスで書かれたディレクトリの基準にするディレクトリ
 * @returns サーバ起動時に固定される設定
 */
export function loadEnv(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): EnvConfig {
  const dataDir = abs(env.DATA_DIR ?? './data', cwd);
  const knowledge = parseKnowledgeDirs(env, cwd);
  const frontendDist = env.FRONTEND_DIST ? abs(env.FRONTEND_DIST, cwd) : undefined;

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
    knowledgeNested: knowledge.nested,
    frontendDist,
    jwtSecret,
    secureCookie: env.COOKIE_SECURE === '1',
    allowMockAgent: env.ALLOW_MOCK_AGENT === '1',
    initialAdmin: {
      username: env.INITIAL_ADMIN_USERNAME ?? 'admin',
      password: env.INITIAL_ADMIN_PASSWORD,
    },
    defaultRunner: runner === 'codex' || runner === 'direct' || (runner === 'mock' && env.ALLOW_MOCK_AGENT === '1') ? runner : undefined,
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT ?? 10),
  };
}
