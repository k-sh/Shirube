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
  /** 呼び出したサブエージェント({"名前": 回数} の JSON。なければ null) */
  subagents: string | null;
  /** 回答のための実行を始めたときの AGENT 設定の版の ID(遮断・この機能より前は null) */
  agent_version: number | null;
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
   * @param agentVersion - 実行を始めたときの AGENT 設定の版の ID(AI を使わなかった回答は null)
   * @param subagents - 呼び出したサブエージェント({"名前": 回数} の JSON。なければ null)
   */
  addFromMessage(msg: MessageRow, userId: number, system: string | null, agentVersion: number | null, subagents: string | null = null): void {
    this.db
      .prepare(
        'INSERT INTO answer_stats (message_id, user_id, status, clarify, model, system, routes, duration_ms, agent_version, created_at, subagents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(msg.id, userId, msg.status, msg.clarify ? 1 : 0, msg.model, system, msg.routes, msg.duration_ms, agentVersion, msg.created_at, subagents);
  }

  /**
   * 回答のメッセージの統計用の記録を返す。
   *
   * @param messageId - 回答のメッセージの ID
   * @returns 記録(なければ undefined)
   */
  findByMessage(messageId: number): AnswerStatRow | undefined {
    return this.db.prepare('SELECT * FROM answer_stats WHERE message_id = ?').get(messageId) as AnswerStatRow | undefined;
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
