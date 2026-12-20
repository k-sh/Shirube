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

/** 監査ログの検索条件 */
export interface AuditFilter {
  q?: string;
  action?: string;
  /** この日時以上(ISO 8601) */
  from?: string;
  /** この日時より前(ISO 8601) */
  to?: string;
  limit: number;
}

export class AuditRepository {
  constructor(private readonly db: Db) {}

  log(userId: number | null, action: string, detail?: unknown): void {
    this.db
      .prepare('INSERT INTO audit_logs (user_id, action, detail, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, action, detail === undefined ? null : typeof detail === 'string' ? detail : JSON.stringify(detail), nowIso());
  }

  list(limit: number): AuditRow[] {
    return this.search({ limit }).rows;
  }

  /**
   * 監査ログを条件で絞り込む(新しい順)。値はすべてプレースホルダで渡す。
   *
   * @param f - 条件。q は空白(全角を含む)で区切った語をすべて、ユーザ名・操作・詳細のどれかに含む。from 以上 to 未満(ISO 8601)
   * @returns 新しい順に limit 件までの記録と、条件に一致した全件数
   */
  search(f: AuditFilter): { rows: AuditRow[]; total: number } {
    const where: string[] = [];
    const params: Array<string | number> = [];
    for (const word of (f.q ?? '').split(/\s+/).filter(Boolean)) {
      const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(`(COALESCE(u.username, '') LIKE ? ESCAPE '\\' OR a.action LIKE ? ESCAPE '\\' OR COALESCE(a.detail, '') LIKE ? ESCAPE '\\')`);
      params.push(like, like, like);
    }
    if (f.action) {
      where.push('a.action = ?');
      params.push(f.action);
    }
    if (f.from) {
      where.push('a.created_at >= ?');
      params.push(f.from);
    }
    if (f.to) {
      where.push('a.created_at < ?');
      params.push(f.to);
    }
    const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const from = 'FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id';
    const rows = this.db
      .prepare(`SELECT a.id, a.user_id, u.username, a.action, a.detail, a.created_at ${from} ${cond} ORDER BY a.id DESC LIMIT ?`)
      .all(...params, f.limit) as AuditRow[];
    const total = (this.db.prepare(`SELECT COUNT(*) AS n ${from} ${cond}`).get(...params) as { n: number }).n;
    return { rows, total };
  }

  /**
   * 記録にある操作名。
   *
   * @returns 操作名(重複なし・名前順)
   */
  actions(): string[] {
    return (this.db.prepare('SELECT DISTINCT action FROM audit_logs ORDER BY action').all() as Array<{ action: string }>).map((r) => r.action);
  }
}
