import { AppError } from '../errors';
import type { Repositories } from '../repositories';
import type { FeedbackListRow, FeedbackRating, FeedbackSnapshot, FeedbackStatus } from '../repositories/feedback.repository';
import type { MessageRow } from '../repositories/message.repository';
import type { ThoughtStep } from './agent/agent-runner';
import type { Clarify, RouteStep } from './route.service';
import { truncate } from './summarizer.service';

/** メモの最大文字数 */
export const FEEDBACK_MEMO_MAX = 2000;
/** 管理画面の一覧で返す質問・回答・メモの冒頭の文字数 */
const EXCERPT_CHARS = 200;

/** 利用者に返す、自分のフィードバック */
export interface OwnFeedback {
  rating: FeedbackRating;
  memo: string;
}

/** 管理画面の一覧の 1 行 */
export interface FeedbackSummary {
  id: number;
  rating: FeedbackRating;
  memo: string;
  question: string;
  system: string | null;
  answer: string;
  thoughtCount: number;
  /** 利用者の表示名(アカウントが削除されていれば null) */
  userName: string | null;
  status: FeedbackStatus;
  /** 元の回答がまだあるか(会話が削除されていれば false) */
  messageExists: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 管理画面の詳細 */
export interface FeedbackDetail extends Omit<FeedbackSummary, 'thoughtCount'> {
  thoughts: ThoughtStep[];
  routes: RouteStep[];
  model: string | null;
}

/**
 * フィードバックを保存したときの回答の本文を作る(確認なら、問い・迷った理由・選択肢にする)。
 *
 * @param m - 回答のメッセージ
 * @returns 写しにする回答の本文
 */
function answerText(m: MessageRow): string {
  if (!m.clarify) return m.content;
  const c = JSON.parse(m.clarify) as Clarify;
  return [`確認: ${c.question}`, ...(c.reason ? [`理由: ${c.reason}`] : []), ...c.options.map((o) => `- ${o}`)].join('\n');
}

/**
 * 写しに残す質問の本文を作る。確認(問い返し)への回答として送られた質問なら、元の質問までさかのぼり、
 * 確認の問いと選んだ答えを添える(選んだ選択肢だけでは何を聞いたか分からないため)。
 *
 * @param list - セッションのメッセージ(古い順)
 * @param qi - 質問のメッセージの位置
 * @returns 質問の本文
 */
function questionText(list: MessageRow[], qi: number): string {
  const answers: string[] = [];
  let i = qi;
  // 直前が確認の回答で、その前に質問がある間はさかのぼる
  while (i >= 2 && list[i - 1].role === 'assistant' && list[i - 1].clarify && list[i - 2].role === 'user') {
    const c = JSON.parse(list[i - 1].clarify as string) as Clarify;
    answers.unshift(`(確認「${c.question}」への回答: ${list[i].content})`);
    i -= 2;
  }
  return [list[i].content, ...answers].join('\n');
}

export function toFeedbackSummary(r: FeedbackListRow): FeedbackSummary {
  return {
    id: r.id,
    rating: r.rating,
    memo: truncate(r.memo, EXCERPT_CHARS),
    question: truncate(r.question, EXCERPT_CHARS),
    system: r.system,
    answer: truncate(r.answer, EXCERPT_CHARS),
    thoughtCount: r.thoughts ? (JSON.parse(r.thoughts) as ThoughtStep[]).length : 0,
    userName: r.display_name,
    status: r.status,
    messageExists: r.message_id !== null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toFeedbackDetail(r: FeedbackListRow): FeedbackDetail {
  return {
    id: r.id,
    rating: r.rating,
    memo: r.memo,
    question: r.question,
    system: r.system,
    answer: r.answer,
    thoughts: r.thoughts ? (JSON.parse(r.thoughts) as ThoughtStep[]) : [],
    routes: r.routes ? (JSON.parse(r.routes) as RouteStep[]) : [],
    model: r.model,
    userName: r.display_name,
    status: r.status,
    messageExists: r.message_id !== null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/**
 * 回答へのフィードバック(利用者の操作)。
 */
export class FeedbackService {
  constructor(private readonly repos: Repositories) {}

  /**
   * フィードバックを保存する。新たに保存するときは、質問・思考の過程・回答などの写しを記録する。
   *
   * @param sessionId - 回答のあるセッション(所有者の確認は呼び出し側で済ませる)
   * @param messageId - 回答のメッセージの ID
   * @param userId - 評価した利用者
   * @param rating - 評価
   * @param memo - 任意のメモ
   * @returns 保存した評価とメモ
   * @throws AppError(NOT_FOUND) セッションにそのメッセージがないとき
   * @throws AppError(VALIDATION) 質問のメッセージ、または遮断・エラーの回答のとき
   */
  save(sessionId: string, messageId: number, userId: number, rating: FeedbackRating, memo: string): OwnFeedback {
    const list = this.repos.messages.listBySession(sessionId);
    const idx = this.target(list, messageId);
    const m = list[idx];
    const question = list
      .slice(0, idx)
      .reverse()
      .find((x) => x.role === 'user');
    const stat = this.repos.answerStats.findByMessage(messageId);
    const snapshot: FeedbackSnapshot = {
      question: question ? questionText(list, list.indexOf(question)) : '',
      system: question?.system ?? null,
      answer: answerText(m),
      thoughts: m.thoughts,
      routes: m.routes,
      model: m.model,
      agentVersion: stat?.agent_version ?? null,
      subagents: stat?.subagents ?? null,
    };
    const row = this.repos.feedback.upsert({ messageId, userId, rating, memo: memo.trim(), snapshot });
    return { rating: row.rating, memo: row.memo };
  }

  /**
   * フィードバックを取り消す。
   *
   * @param sessionId - 回答のあるセッション(所有者の確認は呼び出し側で済ませる)
   * @param messageId - 回答のメッセージの ID
   * @throws AppError(NOT_FOUND) セッションにそのメッセージがないとき
   * @throws AppError(VALIDATION) 質問のメッセージ、または遮断・エラーの回答のとき
   */
  remove(sessionId: string, messageId: number): void {
    this.target(this.repos.messages.listBySession(sessionId), messageId);
    this.repos.feedback.deleteByMessage(messageId);
  }

  private target(list: MessageRow[], messageId: number): number {
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) throw new AppError('NOT_FOUND', 'メッセージが見つかりません');
    const m = list[idx];
    if (m.role !== 'assistant' || m.status !== 'ok' || m.stopped) throw new AppError('VALIDATION', 'この回答にはフィードバックできません');
    return idx;
  }
}
