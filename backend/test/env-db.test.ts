import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from '../src/config/env';
import { migrate, openDatabase } from '../src/db/database';
import { AppError, notFound } from '../src/errors';
import { tmpDir } from './helpers';

/** 後の版の移行をもう一度動かすために、v18 で加えた列を消す */
function dropSubagentColumns(db: ReturnType<typeof openDatabase>): void {
  db.exec('ALTER TABLE answer_stats DROP COLUMN subagents');
  db.exec('ALTER TABLE feedback DROP COLUMN subagents');
}

describe('loadEnv', () => {
  it('既定値を設定し、JWT 秘密鍵を生成・永続化する', () => {
    const base = tmpDir();
    const env = loadEnv({ DATA_DIR: 'd', KNOWLEDGE_DIR1: 'knowledge', KNOWLEDGE_NAME1: 'default' }, base);
    expect(env.port).toBe(3000);
    expect(env.host).toBe('127.0.0.1');
    expect(env.dataDir).toBe(path.join(base, 'd'));
    expect(env.knowledgeBases).toEqual([{ index: 1, name: 'default', dir: path.join(base, 'knowledge') }]);
    expect(env.ignoredVars).toEqual([]);
    expect(env.frontendDist).toBeUndefined();
    expect(env.jwtSecret).toHaveLength(96);
    expect(env.initialAdmin).toEqual({ username: 'admin', password: undefined });
    expect(env.defaultRunner).toBeUndefined();
    expect(env.loginRateLimit).toBe(10);
    // 2 回目は同じ秘密鍵
    expect(loadEnv({ DATA_DIR: 'd', KNOWLEDGE_DIR1: 'knowledge', KNOWLEDGE_NAME1: 'default' }, base).jwtSecret).toBe(env.jwtSecret);
  });

  it('環境変数を反映する', () => {
    const base = tmpDir();
    const env = loadEnv(
      {
        PORT: '8080',
        HOST: '0.0.0.0',
        DATA_DIR: '/x/data',
        KNOWLEDGE_DIR1: 'k',
        KNOWLEDGE_NAME1: 'default',
        ORIGINALS_DIR1: 'o',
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
    ['original-agent', undefined, 'original-agent'],
    // 廃止した direct は不明な値として扱う
    ['direct', undefined, undefined],
    ['opencode', undefined, 'opencode'],
    ['claude-code', undefined, 'claude-code'],
    ['gemini-cli', undefined, 'gemini-cli'],
    ['copilot-cli', undefined, 'copilot-cli'],
    ['mock', '1', 'mock'],
    [undefined, undefined, undefined],
    ['mock', undefined, undefined],
    ['bogus', '1', undefined],
  ])('AGENT_RUNNER=%s (mock許可=%s) → %s', (runner, allow, expected) => {
    expect(
      loadEnv({ JWT_SECRET: 'x', KNOWLEDGE_DIR1: 'k', KNOWLEDGE_NAME1: 'default', AGENT_RUNNER: runner, ALLOW_MOCK_AGENT: allow }, tmpDir()).defaultRunner,
    ).toBe(expected);
  });
});

describe('database', () => {
  it('ファイル DB を作成しマイグレーションを適用する(再適用は冪等)', () => {
    const file = path.join(tmpDir(), 'sub', 'a.db');
    const db = openDatabase(file);
    expect(fs.existsSync(file)).toBe(true);
    expect(db.pragma('user_version')).toBe(19);
    migrate(db);
    expect(db.pragma('user_version')).toBe(19);
    db.close();
  });
  it('トランザクション: 結果を返し、例外ならもとに戻し、入れ子は内側だけをもとに戻せる', () => {
    const db = openDatabase(':memory:');
    db.exec('CREATE TABLE t (a INTEGER)');
    const count = (): number => (db.prepare('SELECT COUNT(*) AS c FROM t').get() as { c: number }).c;
    const add = (n: number): void => void db.prepare('INSERT INTO t (a) VALUES (?)').run(n);
    // 正常: 戻り値が返り、変更が残る
    expect(db.transaction(() => (add(1), 'ok'))()).toBe('ok');
    expect(count()).toBe(1);
    // 例外: 例外がそのまま出て、変更はもとに戻る
    expect(() =>
      db.transaction(() => {
        add(2);
        throw new Error('boom');
      })(),
    ).toThrow('boom');
    expect(count()).toBe(1);
    // 入れ子: 内側の例外を外側で受ければ、内側の変更だけがもとに戻り、外側の変更は残る
    db.transaction(() => {
      add(3);
      expect(() =>
        db.transaction(() => {
          add(4);
          throw new Error('inner');
        })(),
      ).toThrow('inner');
      db.transaction(() => add(5))();
    })();
    expect(db.prepare('SELECT a FROM t ORDER BY a').all()).toEqual([{ a: 1 }, { a: 3 }, { a: 5 }]);
    // 例外のあとも、新しいトランザクションが始められる
    db.transaction(() => add(6))();
    expect(count()).toBe(4);
    db.close();
  });
  it('トランザクション: 確定に失敗してももとに戻って使い続けられ、もとに戻せなくてももとの例外が出る', () => {
    const db = openDatabase(':memory:');
    db.exec('CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (pid INTEGER REFERENCES p(id)); PRAGMA defer_foreign_keys = ON;');
    // 確定(COMMIT)で外部キーの違反が見つかる: 例外が出て、変更はもとに戻る
    expect(() => db.transaction(() => void db.prepare('INSERT INTO c (pid) VALUES (?)').run(99))()).toThrow(/FOREIGN KEY/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM c').get()).toEqual({ n: 0 });
    // そのあとも、普通にトランザクションが使える(深さが狂っていない)
    db.transaction(() => void db.prepare('INSERT INTO p (id) VALUES (1)').run())();
    expect(db.prepare('SELECT COUNT(*) AS n FROM p').get()).toEqual({ n: 1 });
    // 関数の中で SQLite 側がトランザクションを終えていても、もとの例外が出る(もとに戻す処理の失敗で隠れない)
    expect(() =>
      db.transaction(() => {
        db.exec('ROLLBACK');
        throw new Error('original');
      })(),
    ).toThrow('original');
    db.transaction(() => void db.prepare('INSERT INTO p (id) VALUES (2)').run())();
    expect(db.prepare('SELECT COUNT(*) AS n FROM p').get()).toEqual({ n: 2 });
    db.close();
  });
  it('PRAGMA: 読み出しは値を返し、設定は何も返さない。run の件数と行の ID は数値', () => {
    const db = openDatabase(':memory:');
    expect(db.pragma('foreign_keys')).toBe(1);
    expect(db.pragma('foreign_keys = OFF')).toBeUndefined();
    expect(db.pragma('foreign_keys')).toBe(0);
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT)');
    expect(db.prepare('INSERT INTO t (a) VALUES (?)').run('x')).toEqual({ changes: 1, lastInsertRowid: 1 });
    expect(db.prepare('SELECT * FROM t WHERE id = ?').get(99)).toBeUndefined();
    // 名前つきの引数
    db.prepare('INSERT INTO t (a) VALUES (@a)').run({ a: 'y' });
    expect(db.prepare('SELECT a FROM t WHERE id = 2').get()).toEqual({ a: 'y' });
    db.close();
  });
  it('v16: 保存済みの接続先種別 openai(OpenAI 互換)を openai-compatible に移し、移行の後の openai は変えない', () => {
    const db = openDatabase(':memory:');
    const set = (v: unknown): void => void db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app', ?)").run(JSON.stringify(v));
    const read = (): unknown => JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value: string }).value);
    const restore = (): void => {
      dropSubagentColumns(db);
      db.pragma('user_version = 15');
    };
    // 互換として使っていた設定は移り、ほかの項目は変わらない
    set({ llm: { provider: 'openai', baseUrl: 'http://h/v1', apiKey: 'k', model: 'm' }, app: { title: 'T' } });
    restore();
    migrate(db);
    expect(read()).toEqual({ llm: { provider: 'openai-compatible', baseUrl: 'http://h/v1', apiKey: 'k', model: 'm' }, app: { title: 'T' } });
    // 2 回目(user_version が 16)は何もしない: 移行の後に保存した openai(OpenAI の API)は変わらない
    set({ llm: { provider: 'openai', baseUrl: 'https://api.openai.com/v1' } });
    migrate(db);
    expect(read()).toEqual({ llm: { provider: 'openai', baseUrl: 'https://api.openai.com/v1' } });
    // ほかの値・llm のない設定は変わらない
    for (const v of [{ llm: { provider: 'ollama' } }, { app: { title: 'T' } }, { llm: { provider: 'litellm' } }]) {
      set(v);
      restore();
      migrate(db);
      expect(read()).toEqual(v);
    }
    // 設定のない DB でも落ちない
    db.exec('DELETE FROM settings');
    restore();
    expect(() => migrate(db)).not.toThrow();
    expect(db.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });
  it('v19: 改名の前の実行方式と、初期値のままのタイトルを移し、変えたタイトルは残す', () => {
    const db = openDatabase(':memory:');
    const set = (v: unknown): void => void db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app', ?)").run(JSON.stringify(v));
    const read = (): unknown => JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value: string }).value);
    for (const [before, after] of [
      [
        { agent: { runner: 'shirube' }, app: { title: 'Shirube', welcomeMessage: 'ナレッジの AI 司書です。ようこそ' } },
        { agent: { runner: 'original-agent' }, app: { title: 'Knowledge Compass', welcomeMessage: 'ナレッジの案内人です。ようこそ' } },
      ],
      [
        { agent: { runner: 'codex' }, app: { title: '社内 QA' } },
        { agent: { runner: 'codex' }, app: { title: '社内 QA' } },
      ],
    ]) {
      set(before);
      db.pragma('user_version = 18');
      migrate(db);
      expect(read()).toEqual(after);
    }
  });

  it('v17: 保存済みの実行方式 direct を original-agent に移し、ほかの値は変えない', () => {
    const db = openDatabase(':memory:');
    const set = (v: unknown): void => void db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('app', ?)").run(JSON.stringify(v));
    const read = (): unknown => JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'app'").get() as { value: string }).value);
    const restore = (): void => {
      dropSubagentColumns(db);
      db.pragma('user_version = 16');
    };
    set({ agent: { runner: 'direct', timeoutSec: 5 }, app: { title: 'T' } });
    restore();
    migrate(db);
    expect(read()).toEqual({ agent: { runner: 'original-agent', timeoutSec: 5 }, app: { title: 'T' } });
    for (const v of [{ agent: { runner: 'codex' } }, { app: { title: 'T' } }]) {
      set(v);
      restore();
      migrate(db);
      expect(read()).toEqual(v);
    }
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
    db.exec('DROP TABLE agent_versions');
    db.exec('DROP TABLE agent_blobs');
    db.exec('DROP TABLE answer_stats');
    db.exec('DROP TABLE eval_results');
    db.exec('DROP TABLE eval_runs');
    db.exec('DROP TABLE eval_cases');
    db.exec('DROP TABLE improvement_proposals');
    db.exec('DROP TABLE feedback');
    db.exec('DROP INDEX idx_sessions_user_pinned');
    db.exec('ALTER TABLE chat_sessions DROP COLUMN pinned_at');
    db.pragma('user_version = 4');
    db.exec("INSERT INTO messages (session_id, role, content, status, created_at) VALUES ('s', 'assistant', 'a', 'ok', 't')");
    migrate(db);
    expect(db.pragma('user_version')).toBe(19);
    expect(db.prepare('SELECT duration_ms, thoughts, system FROM messages').get()).toEqual({ duration_ms: null, thoughts: null, system: null });
    expect(db.prepare('SELECT system, pinned_at FROM chat_sessions').get()).toEqual({ system: null, pinned_at: null });
  });
  it('v10: 既存の回答から統計用の記録を作る(対象システムは直前の質問の指定)', () => {
    const db = openDatabase(':memory:');
    db.exec("INSERT INTO users (username, display_name, password_hash, role, is_active, created_at) VALUES ('u', 'u', 'x', 'user', 1, 't')");
    db.exec("INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES ('s', 1, 't', 't', 't')");
    db.exec('DROP TABLE answer_stats');
    db.exec('DROP TABLE agent_versions');
    db.exec('DROP TABLE agent_blobs');
    db.exec('DROP TABLE eval_results');
    db.exec('DROP TABLE eval_runs');
    db.exec('DROP TABLE eval_cases');
    db.exec('DROP TABLE improvement_proposals');
    db.exec('ALTER TABLE feedback DROP COLUMN agent_version');
    db.exec('ALTER TABLE feedback DROP COLUMN subagents');
    db.pragma('user_version = 9');
    const add = db.prepare(
      'INSERT INTO messages (session_id, role, content, status, model, routes, clarify, duration_ms, system, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    add.run('s', 'user', 'q1', 'ok', null, null, null, null, 'system1', '2026-01-01T00:00:00.000Z');
    add.run('s', 'assistant', 'a1', 'ok', 'm', '[{"system":"system1","agent":"k"}]', null, 1200, null, '2026-01-01T00:00:01.000Z');
    add.run('s', 'user', 'q2', 'ok', null, null, null, null, null, '2026-01-01T00:00:02.000Z');
    add.run('s', 'assistant', 'a2', 'ok', 'm', null, '{"question":"どれ","options":["a","b"]}', null, null, '2026-01-01T00:00:03.000Z');
    add.run('s', 'assistant', 'a3', 'error', null, null, null, 5, null, '2026-01-01T00:00:04.000Z');
    migrate(db);
    expect(db.pragma('user_version')).toBe(19);
    expect(
      db
        .prepare('SELECT message_id, user_id, status, clarify, model, system, routes, duration_ms, agent_version, created_at FROM answer_stats ORDER BY id')
        .all(),
    ).toEqual([
      {
        message_id: 2,
        user_id: 1,
        status: 'ok',
        clarify: 0,
        model: 'm',
        system: 'system1',
        routes: '[{"system":"system1","agent":"k"}]',
        duration_ms: 1200,
        agent_version: null,
        created_at: '2026-01-01T00:00:01.000Z',
      },
      {
        message_id: 4,
        user_id: 1,
        status: 'ok',
        clarify: 1,
        model: 'm',
        system: null,
        routes: null,
        duration_ms: null,
        agent_version: null,
        created_at: '2026-01-01T00:00:03.000Z',
      },
      {
        message_id: 5,
        user_id: 1,
        status: 'error',
        clarify: 0,
        model: null,
        system: null,
        routes: null,
        duration_ms: 5,
        agent_version: null,
        created_at: '2026-01-01T00:00:04.000Z',
      },
    ]);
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
