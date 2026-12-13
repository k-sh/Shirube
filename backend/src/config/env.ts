import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { KNOWLEDGE_NAME_RE, SINGLE_KNOWLEDGE_NAME, type KnowledgeBase } from '../services/knowledge-bases';

/** サーバ起動時に固定される設定(管理画面からは変更できない値) */
export interface EnvConfig {
  port: number;
  host: string;
  dataDir: string;
  knowledgeDir: string;
  originalsDir: string | undefined;
  /** 登録順のナレッジ(単一構成では名前 `default` の 1 件) */
  knowledgeBases: KnowledgeBase[];
  /** 複数構成(`KNOWLEDGE_DIRS`)なら true */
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

/**
 * `名前=パス` を `,` で区切った並びを読む(前後の空白と空の項目は無視する)。
 *
 * @param value - 環境変数の値
 * @param varName - 環境変数の名前(エラーの文言に使う)
 * @param cwd - 相対パスの基準のディレクトリ
 * @returns 名前と絶対パスの組(書いた順)
 * @throws Error 項目の書式・名前の規則・名前の重複・空のパスの誤り
 */
function parseNamedDirs(value: string, varName: string, cwd: string): { name: string; dir: string }[] {
  const out: { name: string; dir: string }[] = [];
  for (const item of value.split(',').map((s) => s.trim())) {
    if (!item) continue;
    const eq = item.indexOf('=');
    if (eq < 0) throw new Error(`${varName}: 「${item}」は「名前=パス」の形で指定します`);
    const name = item.slice(0, eq).trim();
    const dir = item.slice(eq + 1).trim();
    if (!KNOWLEDGE_NAME_RE.test(name))
      throw new Error(`${varName}: ナレッジの名前「${name}」は英小文字・数字・ハイフン(先頭は英小文字か数字、64 文字以内)で指定します`);
    if (out.some((d) => d.name === name)) throw new Error(`${varName}: ナレッジの名前「${name}」が重複しています`);
    if (!dir) throw new Error(`${varName}: 「${name}」のパスが空です`);
    out.push({ name, dir: abs(dir, cwd) });
  }
  return out;
}

/**
 * ナレッジ・原本のディレクトリの環境変数を読む。
 * `KNOWLEDGE_DIRS` / `ORIGINALS_DIRS`(複数構成)と、従来の `KNOWLEDGE_DIR` / `ORIGINALS_DIR`(単一構成)のどちらかを使う。
 *
 * @param env - 環境変数
 * @param cwd - 相対パスの基準のディレクトリ
 * @returns 登録順のナレッジと、複数構成かどうか
 * @throws Error 書式・名前の誤り、新旧の指定の併用、登録されていない名前の原本など、起動できない指定のとき
 */
export function parseKnowledgeDirs(env: NodeJS.ProcessEnv, cwd: string): { bases: KnowledgeBase[]; nested: boolean } {
  if (env.KNOWLEDGE_DIRS === undefined) {
    if (env.ORIGINALS_DIRS) throw new Error('ORIGINALS_DIRS は KNOWLEDGE_DIRS と組で指定します');
    const base: KnowledgeBase = { name: SINGLE_KNOWLEDGE_NAME, dir: abs(env.KNOWLEDGE_DIR ?? './knowledge', cwd) };
    if (env.ORIGINALS_DIR) base.originalsDir = abs(env.ORIGINALS_DIR, cwd);
    return { bases: [base], nested: false };
  }
  if (env.KNOWLEDGE_DIR) throw new Error('KNOWLEDGE_DIRS と KNOWLEDGE_DIR は同時に指定できません');
  if (env.ORIGINALS_DIR) throw new Error('ORIGINALS_DIRS と ORIGINALS_DIR は同時に指定できません');
  const bases: KnowledgeBase[] = parseNamedDirs(env.KNOWLEDGE_DIRS, 'KNOWLEDGE_DIRS', cwd);
  if (bases.length === 0) throw new Error('KNOWLEDGE_DIRS にナレッジが 1 つもありません');
  for (const o of parseNamedDirs(env.ORIGINALS_DIRS ?? '', 'ORIGINALS_DIRS', cwd)) {
    const base = bases.find((b) => b.name === o.name);
    if (!base) throw new Error(`ORIGINALS_DIRS: 「${o.name}」は KNOWLEDGE_DIRS に登録されていません`);
    base.originalsDir = o.dir;
  }
  return { bases, nested: true };
}

/**
 * 環境変数から設定を読み込む。
 * KNOWLEDGE_DIR / ORIGINALS_DIR はセキュリティ上、環境変数でのみ指定可能。
 *
 * @param env - 読み込む環境変数
 * @param cwd - 相対パスで書かれたディレクトリの基準にするディレクトリ
 * @returns サーバ起動時に固定される設定
 */
export function loadEnv(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): EnvConfig {
  const dataDir = abs(env.DATA_DIR ?? './data', cwd);
  const knowledge = parseKnowledgeDirs(env, cwd);
  const knowledgeDir = knowledge.bases[0].dir;
  const originalsDir = knowledge.bases[0].originalsDir;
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
    knowledgeDir,
    originalsDir,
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
