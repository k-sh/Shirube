import type { Db } from '../db/database';
import { likeContains, nowIso } from '../db/database';
import type { ThoughtStep } from '../services/agent/agent-runner';
import type { Clarify, RouteStep } from '../services/route.service';
import type { KnowledgeSelection } from '../services/knowledge-selector.service';

export type MessageRole = 'user' | 'assistant';
export type MessageStatus = 'ok' | 'blocked' | 'error';

export interface Citation {
  path: string;
  original?: string;
  /** 原本 Excel のシート(1 始まりの番号またはシート名) */
  originalSheet?: string;
}

export interface MessageRow {
  id: number;
  session_id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  citations: string | null;
  /** 回答に使ったモデル(アシスタントのメッセージのみ) */
  model: string | null;
  /** 選んだ経路(RouteStep[] の JSON) */
  routes: string | null;
  /** 問い返し(Clarify の JSON) */
  clarify: string | null;
  /** 質問を受け付けてから回答を保存するまでの時間(ミリ秒)。質問のメッセージと、記録前の回答は null */
  duration_ms: number | null;
  /** 思考の過程(ThoughtStep[] の JSON)。AI に渡す履歴と要約には使わない */
  thoughts: string | null;
  /** 質問を受け付けたときの対象システム(質問のメッセージのみ。null は指定なし) */
  system: string | null;
  /** 回答で調べたナレッジ(KnowledgeSelection の JSON。回答のメッセージのみ) */
  knowledge?: string | null;
  /** 利用者が回答の生成を中止した回答なら 1 */
  stopped?: number | null;
  created_at: string;
}

export interface AssistantExtras {
  routes?: RouteStep[];
  clarify?: Clarify;
  /** 質問を受け付けてから回答を保存するまでの時間(ミリ秒) */
  durationMs?: number;
  /** 思考の過程(空なら保存しない) */
  thoughts?: ThoughtStep[];
  /** 対象システム(質問のメッセージに使う。null・undefined は指定なし) */
  system?: string | null;
  /** 回答で調べたナレッジ(1 つだけのときは保存しない) */
  knowledge?: KnowledgeSelection;
  /** 利用者が回答の生成を中止した */
  stopped?: boolean;
}

export interface MessageView {
  id: number;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  citations: Citation[];
  model: string | null;
  routes?: RouteStep[];
  clarify?: Clarify;
  /** 回答にかかった時間(ミリ秒)。質問のメッセージと、記録前の回答は null */
  durationMs: number | null;
  /** 思考の過程(ある回答のみ) */
  thoughts?: ThoughtStep[];
  /** 対象システム(指定した質問のみ) */
  system?: string;
  /** 回答で調べたナレッジ(ある回答のみ) */
  knowledge?: KnowledgeSelection;
  /** 利用者が生成を中止した回答(中止したもののみ) */
  stopped?: boolean;
  createdAt: string;
}

export function toMessageView(m: MessageRow): MessageView {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    status: m.status,
    citations: m.citations ? (JSON.parse(m.citations) as Citation[]) : [],
    model: m.model,
    ...(m.routes ? { routes: JSON.parse(m.routes) as RouteStep[] } : {}),
    ...(m.clarify ? { clarify: JSON.parse(m.clarify) as Clarify } : {}),
    durationMs: m.duration_ms,
    ...(m.thoughts ? { thoughts: JSON.parse(m.thoughts) as ThoughtStep[] } : {}),
    ...(m.system ? { system: m.system } : {}),
    ...(m.knowledge ? { knowledge: JSON.parse(m.knowledge) as KnowledgeSelection } : {}),
    ...(m.stopped ? { stopped: true } : {}),
    createdAt: m.created_at,
  };
}

/** 質問履歴の検索で一致した質問 */
export interface QuestionHitRow {
  id: number;
  session_id: string;
  content: string;
  created_at: string;
}

export class MessageRepository {
  constructor(private readonly db: Db) {}

  add(
    sessionId: string,
    role: MessageRole,
    content: string,
    status: MessageStatus = 'ok',
    citations: Citation[] = [],
    model: string | null = null,
    extras: AssistantExtras = {},
  ): MessageRow {
    const info = this.db
      .prepare(
        'INSERT INTO messages (session_id, role, content, status, citations, model, routes, clarify, duration_ms, thoughts, system, knowledge, stopped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        sessionId,
        role,
        content,
        status,
        citations.length ? JSON.stringify(citations) : null,
        model,
        extras.routes?.length ? JSON.stringify(extras.routes) : null,
        extras.clarify ? JSON.stringify(extras.clarify) : null,
        extras.durationMs ?? null,
        extras.thoughts?.length ? JSON.stringify(extras.thoughts) : null,
        extras.system ?? null,
        extras.knowledge && extras.knowledge.source !== 'single' ? JSON.stringify(extras.knowledge) : null,
        extras.stopped ? 1 : null,
        nowIso(),
      );
    return this.db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid)) as MessageRow;
  }

  listBySession(sessionId: string): MessageRow[] {
    return this.db.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY id').all(sessionId) as MessageRow[];
  }

  countBySession(sessionId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM messages WHERE session_id = ?').get(sessionId) as { c: number }).c;
  }

  /**
   * 利用者のセッションの質問(利用者が送ったメッセージ)から、すべての語を含むものを新しい順に返す。英字の大文字・小文字は区別しない。
   *
   * @param userId - 利用者の ID
   * @param terms - 探す語(1 つ以上)
   * @returns 一致した質問
   */
  searchQuestions(userId: number, terms: string[]): QuestionHitRow[] {
    const where = terms.map(() => "m.content LIKE ? ESCAPE '\\'").join(' AND ');
    return this.db
      .prepare(
        `SELECT m.id, m.session_id, m.content, m.created_at FROM messages m JOIN chat_sessions s ON s.id = m.session_id
         WHERE s.user_id = ? AND m.role = 'user' AND ${where} ORDER BY m.created_at DESC, m.id DESC`,
      )
      .all(userId, ...terms.map(likeContains)) as QuestionHitRow[];
  }
}
