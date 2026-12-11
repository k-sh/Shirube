import type { Db } from '../db/database';
import { nowIso } from '../db/database';

export interface AuditRow {
  id: number;
  user_id: number | null;
  username: string | null;
  action: string;
  detail: string | null;
  created_at: string;
}

export class AuditRepository {
  constructor(private readonly db: Db) {}

  log(userId: number | null, action: string, detail?: unknown): void {
    this.db
      .prepare('INSERT INTO audit_logs (user_id, action, detail, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, action, detail === undefined ? null : typeof detail === 'string' ? detail : JSON.stringify(detail), nowIso());
  }

  list(limit: number): AuditRow[] {
    return this.db
      .prepare(
        `SELECT a.id, a.user_id, u.username, a.action, a.detail, a.created_at
         FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`,
      )
      .all(limit) as AuditRow[];
  }
}
