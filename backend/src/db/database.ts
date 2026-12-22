import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

/** SQL に渡す値(位置引数、または名前つきの引数のオブジェクト) */
type Param = unknown;

/** 実行する SQL(`Db.prepare` の戻り値)。`run` の件数は number で返す */
export class Statement {
  constructor(private readonly stmt: StatementSync) {}

  run(...params: Param[]): { changes: number; lastInsertRowid: number } {
    const r = this.stmt.run(...(params as SQLInputValue[]));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get(...params: Param[]): unknown {
    return this.stmt.get(...(params as SQLInputValue[]));
  }

  all(...params: Param[]): unknown[] {
    return this.stmt.all(...(params as SQLInputValue[]));
  }
}

/**
 * SQLite のデータベース(`node:sqlite` を、リポジトリが使う最小の形で包んだもの)。
 * 同期 API。トランザクションは入れ子にでき、内側は SAVEPOINT になる。
 */
export class Db {
  private readonly raw: DatabaseSync;
  private depth = 0;

  constructor(file: string) {
    this.raw = new DatabaseSync(file);
  }

  prepare(sql: string): Statement {
    return new Statement(this.raw.prepare(sql));
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  /**
   * PRAGMA を実行する。
   *
   * @param sql - `名前` の読み出し、または `名前 = 値` の設定
   * @returns 読み出しのときは値(設定のときは undefined)
   */
  pragma(sql: string): unknown {
    const row = this.raw.prepare(`PRAGMA ${sql}`).get() as Record<string, unknown> | undefined;
    return row ? Object.values(row)[0] : undefined;
  }

  /**
   * 関数をトランザクションの中で実行するものにする。例外が出たらやり直し(ROLLBACK)、入れ子では SAVEPOINT を使う。
   *
   * @param fn - トランザクションの中で実行する関数
   * @returns 呼ぶとトランザクションの中で `fn` を実行する関数
   */
  transaction<T>(fn: () => T): () => T {
    return () => {
      const outer = this.depth === 0;
      const name = `sp${this.depth}`;
      this.raw.exec(outer ? 'BEGIN' : `SAVEPOINT ${name}`);
      this.depth++;
      // もとに戻す(失敗しても、もとの例外を隠さない。たとえば SQLite が自分で取り消したあと)
      const undo = (): void => {
        try {
          this.raw.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
        } catch {
          // もとの例外を優先する
        }
      };
      let result: T;
      try {
        result = fn();
      } catch (e) {
        this.depth--;
        undo();
        throw e;
      }
      this.depth--;
      try {
        this.raw.exec(outer ? 'COMMIT' : `RELEASE ${name}`);
      } catch (e) {
        // 確定できなかった(遅延した外部キーの違反など)ときも、もとに戻す
        undo();
        throw e;
      }
      return result;
    };
  }

  close(): void {
    this.raw.close();
  }
}

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','user')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  CREATE TABLE chat_sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT,
    summarized_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_sessions_user ON chat_sessions(user_id, updated_at);
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','blocked','error')),
    citations TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_messages_session ON messages(session_id, id);
  CREATE TABLE files (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE,
    message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('upload','output')),
    original_name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX idx_files_expires ON files(expires_at);
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL
  );
  `,
  // v2: セッションごとの選択モデルと、回答に使ったモデル
  `
  ALTER TABLE chat_sessions ADD COLUMN model TEXT;
  ALTER TABLE messages ADD COLUMN model TEXT;
  `,
  // v3: 回答で選んだ経路と、問い返し(確認)
  `
  ALTER TABLE messages ADD COLUMN routes TEXT;
  ALTER TABLE messages ADD COLUMN clarify TEXT;
  `,
  // v4: トークンの版(パスワードの変更・リセットで上げ、それより前に発行したトークンを使えなくする)
  `
  ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
  `,
  // v5: 回答にかかった時間(ミリ秒。質問のメッセージと、これより前の回答は NULL)
  `
  ALTER TABLE messages ADD COLUMN duration_ms INTEGER;
  `,
  // v6: 思考の過程(ThoughtStep[] の JSON。AI に渡す履歴と要約には使わない)
  `
  ALTER TABLE messages ADD COLUMN thoughts TEXT;
  `,
  // v7: 対象システム(セッションの指定と、質問を受け付けたときの指定。NULL は指定なし)
  `
  ALTER TABLE chat_sessions ADD COLUMN system TEXT;
  ALTER TABLE messages ADD COLUMN system TEXT;
  `,
  // v8: セッションのピン留め(ピン留めした日時。NULL はピン留めなし)
  `
  ALTER TABLE chat_sessions ADD COLUMN pinned_at TEXT;
  CREATE INDEX idx_sessions_user_pinned ON chat_sessions(user_id, pinned_at IS NULL, pinned_at DESC, updated_at DESC);
  `,
  // v9: 回答へのフィードバックと、保存したときの質問・思考の過程・回答の写し(会話・アカウントを消しても残す)
  `
  CREATE TABLE feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER UNIQUE REFERENCES messages(id) ON DELETE SET NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    rating TEXT NOT NULL CHECK (rating IN ('good', 'bad')),
    memo TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL,
    system TEXT,
    answer TEXT NOT NULL,
    thoughts TEXT,
    routes TEXT,
    model TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_feedback_status ON feedback(status, created_at);
  `,
  // v10: 統計用の回答ごとの記録(本文は持たない。会話・アカウントを消しても残す)。既存の回答から作る
  `
  CREATE TABLE answer_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER UNIQUE REFERENCES messages(id) ON DELETE SET NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK (status IN ('ok', 'blocked', 'error')),
    clarify INTEGER NOT NULL DEFAULT 0,
    model TEXT,
    system TEXT,
    routes TEXT,
    duration_ms INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_answer_stats_created ON answer_stats(created_at);
  INSERT INTO answer_stats (message_id, user_id, status, clarify, model, system, routes, duration_ms, created_at)
  SELECT m.id, s.user_id, m.status, CASE WHEN m.clarify IS NULL THEN 0 ELSE 1 END, m.model,
    (SELECT u.system FROM messages u WHERE u.session_id = m.session_id AND u.role = 'user' AND u.id < m.id ORDER BY u.id DESC LIMIT 1),
    m.routes, m.duration_ms, m.created_at
  FROM messages m JOIN chat_sessions s ON s.id = m.session_id
  WHERE m.role = 'assistant'
  ORDER BY m.id;
  `,
  // v11: AGENT 設定(AGENTS.md と SKILL のファイル)の版。内容は同じものを 1 行にまとめて持つ
  `
  CREATE TABLE agent_blobs (
    hash TEXT PRIMARY KEY,
    content TEXT NOT NULL
  );
  CREATE TABLE agent_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT,
    files TEXT NOT NULL
  );
  `,
  // v12: 回答・フィードバックを作ったときの AGENT 設定の版の ID(NULL は記録なし。古い版は消えるため外部キーにしない)
  `
  ALTER TABLE answer_stats ADD COLUMN agent_version INTEGER;
  ALTER TABLE feedback ADD COLUMN agent_version INTEGER;
  `,
  // v13: 確認用の質問集(質問と、まとめて実行した結果。結果は質問の写しを持ち、質問を消しても残す)
  `
  CREATE TABLE eval_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    system TEXT,
    skills TEXT NOT NULL DEFAULT '[]',
    phrases TEXT NOT NULL DEFAULT '[]',
    memo TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE eval_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    agent_version INTEGER,
    model TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'done', 'aborted', 'interrupted')),
    total INTEGER NOT NULL,
    passed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE eval_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
    case_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    question TEXT NOT NULL,
    system TEXT,
    skills TEXT NOT NULL,
    phrases TEXT NOT NULL,
    passed INTEGER NOT NULL,
    missing_skills TEXT NOT NULL,
    missing_phrases TEXT NOT NULL,
    content TEXT NOT NULL,
    routes TEXT NOT NULL,
    clarify TEXT,
    duration_ms INTEGER NOT NULL,
    error TEXT
  );
  CREATE INDEX idx_eval_results_run ON eval_results(run_id, position);
  `,
  // v14: AGENT 設定の版のメモ(コミットメッセージのような一言。NULL はメモなし)
  `
  ALTER TABLE agent_versions ADD COLUMN note TEXT;
  `,
  // v15: 自動で作った改善案(result は ProposalResult の JSON。失敗は NULL で error に理由)
  `
  CREATE TABLE improvement_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    trigger TEXT NOT NULL,
    model TEXT NOT NULL,
    feedback_ids TEXT NOT NULL,
    result TEXT,
    error TEXT
  );
  `,
  // v16: 接続先種別の値の改名。これまでの 'openai'(OpenAI 互換)を 'openai-compatible' に移す(新しい 'openai' は OpenAI の API)。
  // マイグレーションは 1 回だけ実行されるため、移行の後に保存された新しい 'openai' は書き換わらない
  `
  UPDATE settings SET value = json_set(value, '$.llm.provider', 'openai-compatible')
    WHERE key = 'app' AND json_extract(value, '$.llm.provider') = 'openai';
  `,
  // v17: 実行方式「直接呼び出し」(direct)を「original-agent」に置き換えたため、保存済みの値を移す
  `
  UPDATE settings SET value = json_set(value, '$.agent.runner', 'original-agent')
    WHERE key = 'app' AND json_extract(value, '$.agent.runner') = 'direct';
  `,
  // v18: 回答で呼び出したサブエージェント({"名前": 回数} の JSON。呼び出しがなければ NULL)
  `
  ALTER TABLE answer_stats ADD COLUMN subagents TEXT;
  ALTER TABLE feedback ADD COLUMN subagents TEXT;
  `,
  // v19: アプリ名の変更(Shirube → Knowledge Compass)。保存済みの実行方式と、初期値のままの画面のタイトル・ようこそのメッセージの書き出しを移す
  `
  UPDATE settings SET value = json_set(value, '$.agent.runner', 'original-agent')
    WHERE key = 'app' AND json_extract(value, '$.agent.runner') = 'shirube';
  UPDATE settings SET value = json_set(value, '$.app.title', 'Knowledge Compass')
    WHERE key = 'app' AND json_extract(value, '$.app.title') = 'Shirube';
  UPDATE settings SET value = json_set(value, '$.app.welcomeMessage', replace(json_extract(value, '$.app.welcomeMessage'), 'ナレッジの AI 司書です。', 'ナレッジの案内人です。'))
    WHERE key = 'app' AND json_extract(value, '$.app.welcomeMessage') LIKE 'ナレッジの AI 司書です。%';
  `,
];

/**
 * DB を開いてマイグレーションを適用する。
 *
 * @param file - DB ファイルのパス。':memory:' を渡すとメモリ上の DB を使う
 * @returns 開いた DB
 */
export function openDatabase(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Db(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  const version = db.pragma('user_version') as number;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

/**
 * 文字列を含むかを調べる LIKE のパターンを作る。`%`・`_`・`\` は `\` で無効にするため、`ESCAPE '\'` と組み合わせて使う。
 *
 * @param term - 探す文字列
 * @returns `%<term>%` の形のパターン
 */
export function likeContains(term: string): string {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
