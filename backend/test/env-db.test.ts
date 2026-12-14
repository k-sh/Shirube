import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from '../src/config/env';
import { migrate, openDatabase } from '../src/db/database';
import { AppError, notFound } from '../src/errors';
import { tmpDir } from './helpers';

describe('loadEnv', () => {
  it('既定値を設定し、JWT 秘密鍵を生成・永続化する', () => {
    const base = tmpDir();
    const env = loadEnv({ DATA_DIR: 'd' }, base);
    expect(env.port).toBe(3000);
    expect(env.host).toBe('127.0.0.1');
    expect(env.dataDir).toBe(path.join(base, 'd'));
    expect(env.knowledgeBases).toEqual([{ index: 1, name: 'default', dir: path.join(base, 'knowledge') }]);
    expect(env.knowledgeNested).toBe(false);
    expect(env.frontendDist).toBeUndefined();
    expect(env.jwtSecret).toHaveLength(96);
    expect(env.initialAdmin).toEqual({ username: 'admin', password: undefined });
    expect(env.defaultRunner).toBeUndefined();
    expect(env.loginRateLimit).toBe(10);
    // 2 回目は同じ秘密鍵
    expect(loadEnv({ DATA_DIR: 'd' }, base).jwtSecret).toBe(env.jwtSecret);
  });

  it('環境変数を反映する', () => {
    const base = tmpDir();
    const env = loadEnv(
      {
        PORT: '8080',
        HOST: '0.0.0.0',
        DATA_DIR: '/x/data',
        KNOWLEDGE_DIR: 'k',
        ORIGINALS_DIR: 'o',
        FRONTEND_DIST: 'f',
        JWT_SECRET: 's',
        COOKIE_SECURE: '1',
        ALLOW_MOCK_AGENT: '1',
        INITIAL_ADMIN_USERNAME: 'root',
        INITIAL_ADMIN_PASSWORD: 'pw',
        AGENT_RUNNER: 'mock',
        LOGIN_RATE_LIMIT: '3',
      },
      base,
    );
    expect(env).toMatchObject({
      port: 8080,
      host: '0.0.0.0',
      dataDir: '/x/data',
      knowledgeBases: [{ index: 1, name: 'default', dir: path.join(base, 'k'), originalsDir: path.join(base, 'o') }],
      frontendDist: path.join(base, 'f'),
      jwtSecret: 's',
      secureCookie: true,
      allowMockAgent: true,
      initialAdmin: { username: 'root', password: 'pw' },
      defaultRunner: 'mock',
      loginRateLimit: 3,
    });
  });

  it.each([
    ['codex', undefined, 'codex'],
    ['direct', undefined, 'direct'],
    ['mock', undefined, undefined],
    ['bogus', '1', undefined],
  ])('AGENT_RUNNER=%s (mock許可=%s) → %s', (runner, allow, expected) => {
    expect(loadEnv({ JWT_SECRET: 'x', AGENT_RUNNER: runner, ALLOW_MOCK_AGENT: allow }, tmpDir()).defaultRunner).toBe(expected);
  });
});

describe('database', () => {
  it('ファイル DB を作成しマイグレーションを適用する(再適用は冪等)', () => {
    const file = path.join(tmpDir(), 'sub', 'a.db');
    const db = openDatabase(file);
    expect(fs.existsSync(file)).toBe(true);
    expect(db.pragma('user_version', { simple: true })).toBe(9);
    migrate(db);
    expect(db.pragma('user_version', { simple: true })).toBe(9);
    db.close();
  });
  it('v5〜v8: 既存の行の回答にかかった時間・思考の過程・対象システム・ピン留めは null になる', () => {
    const db = openDatabase(':memory:');
    db.exec("INSERT INTO users (username, display_name, password_hash, role, is_active, created_at) VALUES ('u', 'u', 'x', 'user', 1, 't')");
    db.exec("INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES ('s', 1, 't', 't', 't')");
    // v4 の状態に戻して既存の行を作る
    db.exec('ALTER TABLE messages DROP COLUMN duration_ms');
    db.exec('ALTER TABLE messages DROP COLUMN thoughts');
    db.exec('ALTER TABLE messages DROP COLUMN system');
    db.exec('ALTER TABLE chat_sessions DROP COLUMN system');
    db.exec('DROP TABLE feedback');
    db.exec('DROP INDEX idx_sessions_user_pinned');
    db.exec('ALTER TABLE chat_sessions DROP COLUMN pinned_at');
    db.pragma('user_version = 4');
    db.exec("INSERT INTO messages (session_id, role, content, status, created_at) VALUES ('s', 'assistant', 'a', 'ok', 't')");
    migrate(db);
    expect(db.pragma('user_version', { simple: true })).toBe(9);
    expect(db.prepare('SELECT duration_ms, thoughts, system FROM messages').get()).toEqual({ duration_ms: null, thoughts: null, system: null });
    expect(db.prepare('SELECT system, pinned_at FROM chat_sessions').get()).toEqual({ system: null, pinned_at: null });
  });
  it('インメモリ DB', () => {
    const db = openDatabase(':memory:');
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='users'").get()).toBeTruthy();
  });
});

describe('errors', () => {
  it('コードに応じた HTTP ステータス', () => {
    expect(new AppError('CONFLICT', 'x').status).toBe(409);
    expect(notFound().message).toBe('リソースが見つかりません');
    expect(notFound('ユーザ').status).toBe(404);
  });
});
