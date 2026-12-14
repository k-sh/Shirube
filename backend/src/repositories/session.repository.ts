import crypto from 'node:crypto';
import type { Db } from '../db/database';
import { likeContains, nowIso } from '../db/database';

export interface SessionRow {
  id: string;
  user_id: number;
  title: string;
  summary: string | null;
  summarized_count: number;
  /** 利用者が選択したモデル(null は既定のモデル) */
  model: string | null;
  /** 利用者が指定した対象システム(null は指定なし) */
  system: string | null;
  /** ピン留めした日時(null はピン留めなし) */
  pinned_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicSession {
  id: string;
  title: string;
  model: string | null;
  system: string | null;
  pinnedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toPublicSession(s: SessionRow): PublicSession {
  return { id: s.id, title: s.title, model: s.model, system: s.system, pinnedAt: s.pinned_at, createdAt: s.created_at, updatedAt: s.updated_at };
}

export class SessionRepository {
  constructor(private readonly db: Db) {}

  create(userId: number, title: string, model: string | null = null, system: string | null = null): SessionRow {
    const id = crypto.randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        'INSERT INTO chat_sessions (id, user_id, title, summary, summarized_count, model, system, created_at, updated_at) VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?)',
      )
      .run(id, userId, title, model, system, now, now);
    return this.findById(id) as SessionRow;
  }

  findById(id: string): SessionRow | undefined {
    return this.db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id) as SessionRow | undefined;
  }

  /**
   * セッションを、所有者が一致する場合だけ返す。
   *
   * @param id - セッションの ID
   * @param userId - 所有者であるはずの利用者の ID
   * @returns 見つかったセッション。ないか所有者が違えば undefined
   */
  findOwned(id: string, userId: number): SessionRow | undefined {
    return this.db.prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?').get(id, userId) as SessionRow | undefined;
  }

  /**
   * 利用者のセッションを、ピン留めしたもの(ピン留めした日時の新しい順)→ 残り(更新日時の新しい順)の順に返す。
   *
   * @param userId - 利用者の ID
   * @returns セッションの一覧
   */
  listByUser(userId: number): SessionRow[] {
    return this.db
      .prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY pinned_at IS NULL, pinned_at DESC, updated_at DESC, rowid DESC')
      .all(userId) as SessionRow[];
  }

  /**
   * 利用者のセッションから、名前がすべての語を含むものを返す。英字の大文字・小文字は区別しない。
   *
   * @param userId - 利用者の ID
   * @param terms - 探す語(1 つ以上)
   * @returns 名前が一致したセッション
   */
  searchTitles(userId: number, terms: string[]): SessionRow[] {
    const where = terms.map(() => "title LIKE ? ESCAPE '\\'").join(' AND ');
    return this.db.prepare(`SELECT * FROM chat_sessions WHERE user_id = ? AND ${where}`).all(userId, ...terms.map(likeContains)) as SessionRow[];
  }

  rename(id: string, title: string): void {
    this.db.prepare('UPDATE chat_sessions SET title = ?, updated_at = ? WHERE id = ?').run(title, nowIso(), id);
  }

  setModel(id: string, model: string | null): void {
    this.db.prepare('UPDATE chat_sessions SET model = ? WHERE id = ?').run(model, id);
  }

  setSystem(id: string, system: string | null): void {
    this.db.prepare('UPDATE chat_sessions SET system = ? WHERE id = ?').run(system, id);
  }

  /**
   * ピン留めを指定・解除する。更新日時は変えない。すでにピン留めのセッションを指定しても、ピン留めした日時は変えない。
   *
   * @param id - セッションの ID
   * @param pinned - ピン留めするなら true
   */
  setPinned(id: string, pinned: boolean): void {
    if (pinned) {
      this.db.prepare('UPDATE chat_sessions SET pinned_at = COALESCE(pinned_at, ?) WHERE id = ?').run(nowIso(), id);
    } else {
      this.db.prepare('UPDATE chat_sessions SET pinned_at = NULL WHERE id = ?').run(id);
    }
  }

  touch(id: string): void {
    this.db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(nowIso(), id);
  }

  saveSummary(id: string, summary: string, summarizedCount: number): void {
    this.db.prepare('UPDATE chat_sessions SET summary = ?, summarized_count = ? WHERE id = ?').run(summary, summarizedCount, id);
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(id);
  }
}
