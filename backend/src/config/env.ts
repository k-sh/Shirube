import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** サーバ起動時に固定される設定(管理画面からは変更できない値) */
export interface EnvConfig {
  port: number;
  host: string;
  dataDir: string;
  knowledgeDir: string;
  originalsDir: string | undefined;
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
 * 環境変数から設定を読み込む。
 * KNOWLEDGE_DIR / ORIGINALS_DIR はセキュリティ上、環境変数でのみ指定可能。
 *
 * @param env - 読み込む環境変数
 * @param cwd - 相対パスで書かれたディレクトリの基準にするディレクトリ
 * @returns サーバ起動時に固定される設定
 */
export function loadEnv(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): EnvConfig {
  const dataDir = abs(env.DATA_DIR ?? './data', cwd);
  const knowledgeDir = abs(env.KNOWLEDGE_DIR ?? './knowledge', cwd);
  const originalsDir = env.ORIGINALS_DIR ? abs(env.ORIGINALS_DIR, cwd) : undefined;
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
