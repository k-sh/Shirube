import type { Db } from '../db/database';
import { nowIso } from '../db/database';

export interface ImprovementProposalRow {
  id: number;
  created_at: string;
  trigger: 'schedule' | 'manual';
  model: string;
  /** 使ったフィードバックの ID(JSON の配列) */
  feedback_ids: string;
  /** ProposalResult の JSON(失敗は null) */
  result: string | null;
  /** 失敗の理由(成功は null) */
  error: string | null;
}

/** 残す件数 */
export const PROPOSAL_KEEP = 30;

/** 自動で作った改善案の保存 */
export class ImprovementProposalRepository {
  constructor(private readonly db: Db) {}

  /**
   * 改善案(または失敗)を保存し、古いものを消す。
   *
   * @param input - 作った契機・モデル・使ったフィードバック・結果(JSON)・失敗の理由
   * @returns 保存した行
   */
  add(input: { trigger: 'schedule' | 'manual'; model: string; feedbackIds: number[]; result: string | null; error: string | null }): ImprovementProposalRow {
    const id = Number(
      this.db
        .prepare('INSERT INTO improvement_proposals (created_at, trigger, model, feedback_ids, result, error) VALUES (?, ?, ?, ?, ?, ?)')
        .run(nowIso(), input.trigger, input.model, JSON.stringify(input.feedbackIds), input.result, input.error).lastInsertRowid,
    );
    this.db.prepare('DELETE FROM improvement_proposals WHERE id NOT IN (SELECT id FROM improvement_proposals ORDER BY id DESC LIMIT ?)').run(PROPOSAL_KEEP);
    return this.find(id) as ImprovementProposalRow;
  }

  find(id: number): ImprovementProposalRow | undefined {
    return this.db.prepare('SELECT * FROM improvement_proposals WHERE id = ?').get(id) as ImprovementProposalRow | undefined;
  }

  /**
   * 新しい順に返す。
   *
   * @returns すべての行
   */
  list(): ImprovementProposalRow[] {
    return this.db.prepare('SELECT * FROM improvement_proposals ORDER BY id DESC').all() as ImprovementProposalRow[];
  }

  /**
   * 成功した改善案に使ったフィードバックの ID を返す。
   *
   * @returns ID の集合
   */
  usedFeedbackIds(): Set<number> {
    const rows = this.db.prepare('SELECT feedback_ids FROM improvement_proposals WHERE result IS NOT NULL').all() as Array<{ feedback_ids: string }>;
    return new Set(rows.flatMap((r) => JSON.parse(r.feedback_ids) as number[]));
  }
}
