import type { Db } from '../db/database';
import { nowIso } from '../db/database';

export type FeedbackRating = 'good' | 'bad';
export type FeedbackStatus = 'open' | 'done';

export interface FeedbackRow {
  id: number;
  /** 評価した回答のメッセージ(会話が削除されたら null。写しは残る) */
  message_id: number | null;
  /** 評価した利用者(アカウントが削除されたら null) */
  user_id: number | null;
  rating: FeedbackRating;
  /** 任意のメモ(どう調べるとよかったかなど)。空文字は未記入 */
  memo: string;
  /** 写し: 質問の本文 */
  question: string;
  /** 写し: 質問の対象システム */
  system: string | null;
  /** 写し: 回答の本文(確認なら問いと選択肢を含む) */
  answer: string;
  /** 写し: 思考の過程(ThoughtStep[] の JSON) */
  thoughts: string | null;
  /** 写し: 経路(RouteStep[] の JSON) */
  routes: string | null;
  /** 写し: 回答に使ったモデル */
  model: string | null;
  /** 回答の統計用の記録の AGENT 設定の版の ID(写し。記録なしは null) */
  agent_version: number | null;
  /** 回答の統計用の記録のサブエージェントの呼び出し(写し) */
  subagents: string | null;
  status: FeedbackStatus;
  created_at: string;
  updated_at: string;
}

/** フィードバックを保存したときの写し */
export interface FeedbackSnapshot {
  question: string;
  system: string | null;
  answer: string;
  thoughts: string | null;
  routes: string | null;
  model: string | null;
  agentVersion: number | null;
  subagents: string | null;
}

export interface FeedbackFilter {
  rating?: FeedbackRating;
  status?: FeedbackStatus;
  /** true ならメモのあるものだけ */
  hasMemo?: boolean;
  limit: number;
  offset: number;
}

/** 一覧の行(利用者の表示名を付ける) */
export type FeedbackListRow = FeedbackRow & { display_name: string | null };

export class FeedbackRepository {
  constructor(private readonly db: Db) {}

  /**
   * 日時以降に付けたフィードバックの評価と経路の写しを返す(統計に使う)。
   *
   * @param fromIso - この日時(ISO 文字列)以降
   * @returns 評価・経路の写し・日時
   */
  listSince(fromIso: string): Array<Pick<FeedbackRow, 'rating' | 'routes' | 'agent_version' | 'subagents' | 'created_at'>> {
    return this.db
      .prepare('SELECT rating, routes, agent_version, subagents, created_at FROM feedback WHERE created_at >= ? ORDER BY created_at, id')
      .all(fromIso) as Array<Pick<FeedbackRow, 'rating' | 'routes' | 'agent_version' | 'subagents' | 'created_at'>>;
  }

  /**
   * 回答へのフィードバックを保存する。すでにあれば評価とメモを更新して状態を未対応に戻す(写しは最初のまま)。
   *
   * @param input - 回答・利用者・評価・メモと、新たに保存するときの写し
   * @returns 保存したフィードバック
   */
  upsert(input: { messageId: number; userId: number; rating: FeedbackRating; memo: string; snapshot: FeedbackSnapshot }): FeedbackRow {
    const now = nowIso();
    const s = input.snapshot;
    this.db
      .prepare(
        `INSERT INTO feedback (message_id, user_id, rating, memo, question, system, answer, thoughts, routes, model, agent_version, subagents, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
         ON CONFLICT(message_id) DO UPDATE SET rating = excluded.rating, memo = excluded.memo, status = 'open', updated_at = excluded.updated_at`,
      )
      .run(
        input.messageId,
        input.userId,
        input.rating,
        input.memo,
        s.question,
        s.system,
        s.answer,
        s.thoughts,
        s.routes,
        s.model,
        s.agentVersion,
        s.subagents,
        now,
        now,
      );
    return this.findByMessage(input.messageId) as FeedbackRow;
  }

  findByMessage(messageId: number): FeedbackRow | undefined {
    return this.db.prepare('SELECT * FROM feedback WHERE message_id = ?').get(messageId) as FeedbackRow | undefined;
  }

  /**
   * セッションの回答へのフィードバックを返す。
   *
   * @param sessionId - セッションの ID
   * @returns 回答のメッセージ ID → フィードバック
   */
  mapBySession(sessionId: string): Map<number, FeedbackRow> {
    const rows = this.db.prepare('SELECT f.* FROM feedback f JOIN messages m ON m.id = f.message_id WHERE m.session_id = ?').all(sessionId) as FeedbackRow[];
    return new Map(rows.map((r) => [r.message_id as number, r]));
  }

  deleteByMessage(messageId: number): void {
    this.db.prepare('DELETE FROM feedback WHERE message_id = ?').run(messageId);
  }

  /**
   * フィードバックを新しい順に返す。
   *
   * @param f - 絞り込みとページ
   * @returns 該当するフィードバック(利用者の表示名付き)と、絞り込みに該当する件数
   */
  list(f: FeedbackFilter): { items: FeedbackListRow[]; total: number } {
    const where: string[] = [];
    const args: unknown[] = [];
    if (f.rating) {
      where.push('f.rating = ?');
      args.push(f.rating);
    }
    if (f.status) {
      where.push('f.status = ?');
      args.push(f.status);
    }
    if (f.hasMemo) where.push("f.memo <> ''");
    const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (this.db.prepare(`SELECT COUNT(*) AS c FROM feedback f ${cond}`).get(...args) as { c: number }).c;
    const items = this.db
      .prepare(
        `SELECT f.*, u.display_name AS display_name FROM feedback f LEFT JOIN users u ON u.id = f.user_id ${cond}
         ORDER BY f.created_at DESC, f.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...args, f.limit, f.offset) as FeedbackListRow[];
    return { items, total };
  }

  findById(id: number): FeedbackListRow | undefined {
    return this.db.prepare('SELECT f.*, u.display_name AS display_name FROM feedback f LEFT JOIN users u ON u.id = f.user_id WHERE f.id = ?').get(id) as
      FeedbackListRow | undefined;
  }

  /**
   * 状態を変える。
   *
   * @param ids - フィードバックの ID
   * @param status - 新しい状態
   * @returns 変えた件数
   */
  setStatus(ids: number[], status: FeedbackStatus): number {
    const stmt = this.db.prepare('UPDATE feedback SET status = ?, updated_at = ? WHERE id = ?');
    const now = nowIso();
    return this.db.transaction(() => ids.reduce((n, id) => n + stmt.run(status, now, id).changes, 0))();
  }

  /**
   * 未対応のフィードバックの ID を古い順に返す。
   *
   * @param exclude - 除く ID
   * @param limit - 件数の上限
   * @returns ID(作成日時・ID の古い順)
   */
  listOpenIds(exclude: ReadonlySet<number>, limit: number): number[] {
    const rows = this.db.prepare("SELECT id FROM feedback WHERE status = 'open' ORDER BY created_at, id").all() as Array<{ id: number }>;
    return rows
      .map((r) => r.id)
      .filter((id) => !exclude.has(id))
      .slice(0, limit);
  }

  /**
   * フィードバックの状態を返す。
   *
   * @param ids - フィードバックの ID
   * @returns ID → 状態(削除済みは含まない)
   */
  statusOf(ids: number[]): Map<number, FeedbackStatus> {
    const stmt = this.db.prepare('SELECT status FROM feedback WHERE id = ?');
    const out = new Map<number, FeedbackStatus>();
    for (const id of ids) {
      const row = stmt.get(id) as { status: FeedbackStatus } | undefined;
      if (row) out.set(id, row.status);
    }
    return out;
  }

  delete(id: number): boolean {
    return this.db.prepare('DELETE FROM feedback WHERE id = ?').run(id).changes > 0;
  }
}
