import crypto from 'node:crypto';
import type { Db } from '../db/database';
import { nowIso } from '../db/database';

export interface SessionRow {
  id: string;
  user_id: number;
  title: string;
  summary: string | null;
  summarized_count: number;
  /** 利用者が選択したモデル(null は既定のモデル) */
  model: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicSession {
  id: string;
  title: string;
  model: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toPublicSession(s: SessionRow): PublicSession {
  return { id: s.id, title: s.title, model: s.model, createdAt: s.created_at, updatedAt: s.updated_at };
}

export class SessionRepository {
  constructor(private readonly db: Db) {}

  create(userId: number, title: string, model: string | null = null): SessionRow {
    const id = crypto.randomUUID();
    const now = nowIso();
    this.db
      .prepare('INSERT INTO chat_sessions (id, user_id, title, summary, summarized_count, model, created_at, updated_at) VALUES (?, ?, ?, NULL, 0, ?, ?, ?)')
      .run(id, userId, title, model, now, now);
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

  listByUser(userId: number): SessionRow[] {
    return this.db.prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC').all(userId) as SessionRow[];
  }

  rename(id: string, title: string): void {
    this.db.prepare('UPDATE chat_sessions SET title = ?, updated_at = ? WHERE id = ?').run(title, nowIso(), id);
  }

  setModel(id: string, model: string | null): void {
    this.db.prepare('UPDATE chat_sessions SET model = ? WHERE id = ?').run(model, id);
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
