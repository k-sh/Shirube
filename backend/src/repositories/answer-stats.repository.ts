import type { Db } from '../db/database';
import type { MessageRow } from './message.repository';

/** 統計用の回答ごとの記録(本文は持たない。会話・アカウントを消しても残す) */
export interface AnswerStatRow {
  id: number;
  /** 回答のメッセージ(会話が削除されたら null) */
  message_id: number | null;
  /** 質問した利用者(アカウントが削除されたら null) */
  user_id: number | null;
  status: 'ok' | 'blocked' | 'error';
  /** 確認(問い返し)の回答なら 1 */
  clarify: 0 | 1;
  model: string | null;
  /** 質問の対象システムの指定(null は指定なし) */
  system: string | null;
  /** 経路(RouteStep[] の JSON) */
  routes: string | null;
  duration_ms: number | null;
  /** 回答のメッセージの日時 */
  created_at: string;
}

export class AnswerStatsRepository {
  constructor(private readonly db: Db) {}

  /**
   * 保存した回答から統計用の記録を作る。
   *
   * @param msg - 保存した回答のメッセージ
   * @param userId - 質問した利用者の ID
   * @param system - 質問の対象システムの指定(null は指定なし)
   */
  addFromMessage(msg: MessageRow, userId: number, system: string | null): void {
    this.db
      .prepare(
        'INSERT INTO answer_stats (message_id, user_id, status, clarify, model, system, routes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(msg.id, userId, msg.status, msg.clarify ? 1 : 0, msg.model, system, msg.routes, msg.duration_ms, msg.created_at);
  }

  /**
   * 日時以降の記録を古い順に返す。
   *
   * @param fromIso - この日時(ISO 文字列)以降
   * @returns 記録
   */
  listSince(fromIso: string): AnswerStatRow[] {
    return this.db.prepare('SELECT * FROM answer_stats WHERE created_at >= ? ORDER BY created_at, id').all(fromIso) as AnswerStatRow[];
  }
}
