import { AppError } from '../errors';
import type { FeedbackStatus } from '../repositories/feedback.repository';
import type { ImprovementProposalRow } from '../repositories/improvement-proposal.repository';
import type { Repositories } from '../repositories';
import { PROPOSAL_MAX_FEEDBACK, type ImprovementService, type ProposalResult } from './improvement.service';
import { NO_MODEL_MESSAGE, resolveModel, validateModel, type AppSettings } from './settings.service';

/** 自動で作った改善案の状態(失敗 / 理由を付けて不採用 / 使ったフィードバックがすべて対応済み・削除済み / 確かめていない) */
export type AutoProposalStatus = 'open' | 'done' | 'rejected' | 'failed';

export interface AutoProposalSummary {
  id: number;
  createdAt: string;
  trigger: 'schedule' | 'manual';
  model: string;
  feedbackIds: number[];
  /** 失敗は null */
  summary: string | null;
  changeCount: number;
  /** 失敗の理由(成功は null) */
  error: string | null;
  status: AutoProposalStatus;
  /** 採用しなかった理由(不採用でなければ null) */
  rejectionReason: string | null;
}

export interface AutoProposal extends AutoProposalSummary {
  /** 失敗は null */
  proposal: ProposalResult | null;
}

/**
 * 日時を `YYYY-MM-DD` と `HH:MM`(サーバの時刻)にする。
 *
 * @param d - 日時
 * @returns 日付と時刻
 */
function localParts(d: Date): { date: string; time: string } {
  const p = (n: number): string => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

/** その日に自動作成を済ませたことの保存先 */
const LAST_KEY = 'improvement.lastAutoDate';
/** 時刻を確かめる間隔(ミリ秒) */
const TICK_MS = 60_000;

/**
 * 毎日決まった時刻に、未対応のフィードバックから改善案を自動で作って保存する。
 */
export class AutoProposalService {
  private running = false;

  constructor(
    private readonly d: {
      repos: Repositories;
      improvement: Pick<ImprovementService, 'propose'>;
      getSettings: () => AppSettings;
      now: () => Date;
    },
  ) {}

  /**
   * 有効で、設定した時刻を過ぎていて、その日にまだ行っていなければ、自動作成を行う。
   * 対象がなくても失敗しても、その日は済んだものとする。
   *
   * @returns 完了(行わなかったときもすぐ返る)
   */
  async tick(): Promise<void> {
    const s = this.d.getSettings().improvement;
    const { date, time } = localParts(this.d.now());
    if (!s.autoEnabled || this.running || time < s.autoTime || this.d.repos.settings.get<string>(LAST_KEY) === date) return;
    this.d.repos.settings.set(LAST_KEY, date);
    await this.run('schedule', null);
  }

  /**
   * 自動作成を行う。
   *
   * @param trigger - 時刻による(schedule)か、管理者の求めによる(manual)か
   * @param actor - 求めた管理者(時刻によるものは null)
   * @returns 作った(失敗を含む)改善案。対象のフィードバックがなければ null
   * @throws AppError(CONFLICT) 別の作成の途中のとき
   */
  async run(trigger: 'schedule' | 'manual', actor: number | null): Promise<AutoProposal | null> {
    if (this.running) throw new AppError('CONFLICT', '改善案を作っています。終わってからやり直してください');
    this.running = true;
    try {
      const ids = this.d.repos.feedback.listOpenIds(this.d.repos.proposals.usedFeedbackIds(), PROPOSAL_MAX_FEEDBACK);
      if (!ids.length) return null;
      const s = this.d.getSettings();
      let model = s.improvement.autoModel ?? s.llm.model;
      let result: string | null = null;
      let error: string | null = null;
      try {
        try {
          model = resolveModel(s, validateModel(s, s.improvement.autoModel));
        } catch (e) {
          throw new Error((e as Error).message === NO_MODEL_MESSAGE ? NO_MODEL_MESSAGE : `モデル ${model} は選択可能ではありません`, { cause: e });
        }
        result = JSON.stringify(await this.d.improvement.propose(ids, model));
      } catch (e) {
        error = (e as Error).message;
      }
      const row = this.d.repos.proposals.add({ trigger, model, feedbackIds: ids, result, error });
      this.d.repos.audit.log(trigger === 'manual' ? actor : null, 'feedback_proposal_auto', { count: ids.length, trigger, failed: error !== null });
      return this.toItem(row);
    } finally {
      this.running = false;
    }
  }

  /**
   * 自動で作った改善案を新しい順に返す。
   *
   * @returns 一覧(改善案の本体を除く)
   */
  list(): AutoProposalSummary[] {
    return this.d.repos.proposals.list().map((r) => this.toSummary(r));
  }

  /**
   * 自動で作った改善案を 1 件返す。
   *
   * @param id - 改善案の ID
   * @returns 改善案
   * @throws AppError(NOT_FOUND) ないとき
   */
  get(id: number): AutoProposal {
    const row = this.d.repos.proposals.find(id);
    if (!row) throw new AppError('NOT_FOUND', '改善案が見つかりません');
    return this.toItem(row);
  }

  /**
   * 起動時と一定の間隔ごとに時刻を確かめる。
   *
   * @returns 止める関数
   */
  startScheduler(): () => void {
    const tick = (): void => {
      this.tick().catch((e: unknown) => console.error('[auto-proposal] failed', e));
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    timer.unref();
    return () => clearInterval(timer);
  }

  private toSummary(r: ImprovementProposalRow): AutoProposalSummary {
    const feedbackIds = JSON.parse(r.feedback_ids) as number[];
    const proposal = r.result ? (JSON.parse(r.result) as ProposalResult) : null;
    const rejectionReason = this.d.repos.rejections.list().find((x) => x.autoId === r.id)?.reason ?? null;
    let status: AutoProposalStatus = 'failed';
    if (!r.error) {
      const states: Map<number, FeedbackStatus> = this.d.repos.feedback.statusOf(feedbackIds);
      // 理由を残しても、フィードバックが未対応のうちは未確認のまま(対応完了の操作を続けられる)
      status = 'open';
      if ([...states.values()].every((v) => v === 'done')) status = rejectionReason === null ? 'done' : 'rejected';
    }
    return {
      id: r.id,
      createdAt: r.created_at,
      trigger: r.trigger,
      model: r.model,
      feedbackIds,
      summary: proposal?.summary ?? null,
      changeCount: proposal?.changes.length ?? 0,
      error: r.error,
      status,
      rejectionReason,
    };
  }

  private toItem(r: ImprovementProposalRow): AutoProposal {
    return { ...this.toSummary(r), proposal: r.result ? (JSON.parse(r.result) as ProposalResult) : null };
  }
}
