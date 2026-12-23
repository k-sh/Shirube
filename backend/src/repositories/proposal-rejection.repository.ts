import type { Db } from '../db/database';
import { nowIso } from '../db/database';

/** 残す件数 */
export const REJECTION_KEEP = 50;

/** 採用しなかった改善案と、その理由 */
export interface ProposalRejection {
  id: number;
  createdAt: string;
  /** 操作した管理者(削除されたアカウントは null) */
  userName: string | null;
  /** 自動で作った改善案の ID(手で作ったものは null) */
  autoId: number | null;
  reason: string;
  summary: string;
  changes: Array<{ path: string; reason: string }>;
}

/** 採用しなかった改善案の保存 */
export class ProposalRejectionRepository {
  constructor(private readonly db: Db) {}

  /**
   * 保存し、古いものを消す。一覧に残っている自動の改善案の記録は、状態と理由を示すために残す。
   *
   * @param input - 操作した管理者・自動の改善案の ID・理由・改善案の要約と変更
   * @returns 保存した記録の ID
   */
  add(input: { userId: number; autoId: number | null; reason: string; summary: string; changes: ProposalRejection['changes'] }): number {
    const id = Number(
      this.db
        .prepare('INSERT INTO proposal_rejections (created_at, user_id, auto_proposal_id, reason, summary, changes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(nowIso(), input.userId, input.autoId, input.reason, input.summary, JSON.stringify(input.changes)).lastInsertRowid,
    );
    this.db
      .prepare(
        `DELETE FROM proposal_rejections WHERE id NOT IN (SELECT id FROM proposal_rejections ORDER BY id DESC LIMIT ?)
         AND (auto_proposal_id IS NULL OR auto_proposal_id NOT IN (SELECT id FROM improvement_proposals))`,
      )
      .run(REJECTION_KEEP);
    return id;
  }

  /**
   * 新しい順に返す。
   *
   * @param limit - 件数の上限(負の値は制限なし)
   * @returns 記録
   */
  list(limit: number = -1): ProposalRejection[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.created_at AS createdAt, u.username AS userName, r.auto_proposal_id AS autoId, r.reason, r.summary, r.changes
         FROM proposal_rejections r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.id DESC LIMIT ?`,
      )
      .all(limit) as Array<Omit<ProposalRejection, 'changes'> & { changes: string }>;
    return rows.map((r) => ({ ...r, changes: JSON.parse(r.changes) as ProposalRejection['changes'] }));
  }

  delete(id: number): boolean {
    return this.db.prepare('DELETE FROM proposal_rejections WHERE id = ?').run(id).changes > 0;
  }
}
