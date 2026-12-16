import { AppError } from '../errors';
import type { AuditRepository } from '../repositories/audit.repository';
import type { EvalCaseRow, EvalRepository, EvalResultRow, EvalRunRow, EvalRunStatus } from '../repositories/eval.repository';
import { trialErrorMessage, type AgentTrialService, type TrialOutcome } from './agent-trial.service';
import type { Clarify, RouteStep } from './route.service';
import { type AppSettings, resolveModel, validateModel, validateSystem } from './settings.service';

/** 確認用の質問の数の上限 */
export const EVAL_CASES_MAX = 100;

/** 確認用の質問(画面に返す形) */
export interface EvalCase {
  id: number;
  question: string;
  system: string | null;
  skills: string[];
  phrases: string[];
  memo: string;
  createdAt: string;
  updatedAt: string;
}

/** 確認用の質問の入力(形は呼び出し側で検証済み) */
export interface EvalCaseInput {
  question: string;
  system?: string | null;
  skills?: string[];
  phrases?: string[];
  memo?: string;
}

/** 残す実行の数 */
export const EVAL_RUNS_KEEP = 20;

/** 質問ごとの結果(質問は実行したときの写し) */
export interface EvalResult {
  caseId: number;
  question: string;
  system: string | null;
  skills: string[];
  phrases: string[];
  passed: boolean;
  /** 期待したのに経路にない SKILL */
  missingSkills: string[];
  /** 期待したのに回答にない語句 */
  missingPhrases: string[];
  content: string;
  routes: RouteStep[];
  clarify: Clarify | null;
  durationMs: number;
  /** 実行のエラー(なければ null) */
  error: string | null;
}

/** 実行の概要 */
export interface EvalRunSummary {
  id: number;
  createdAt: string;
  finishedAt: string | null;
  userName: string | null;
  agentVersion: number | null;
  model: string;
  status: EvalRunStatus;
  total: number;
  passed: number;
  /** 結果のある質問の数 */
  done: number;
}

/** 実行の全体(実行中なら今の質問を添える) */
export interface EvalRun extends EvalRunSummary {
  current: { index: number; question: string } | null;
  results: EvalResult[];
}

/** 合否 */
export interface EvalJudgement {
  passed: boolean;
  missingSkills: string[];
  missingPhrases: string[];
}

export interface EvalDeps {
  repo: EvalRepository;
  audit: AuditRepository;
  getSettings: () => AppSettings;
  trial: Pick<AgentTrialService, 'execute'>;
  /** 今の AGENT 設定の版(記録がなければ null) */
  latestVersion: () => number | null;
}

/** 実行中の実行 */
interface ActiveRun {
  id: number;
  controller: AbortController;
  current: { index: number; question: string } | null;
  finished: Promise<void>;
}

/**
 * 回答の合否を決める。エラーなら不合格(期待したものはすべて足りないとする)。
 * 語句は大文字と小文字を区別せず、本文(確認なら本文の後に問いと選択肢を改行でつないだもの)に含まれるかを見る。
 *
 * @param c - 期待する SKILL と語句
 * @param c.skills - 経路で使われるはずの SKILL
 * @param c.phrases - 回答に含まれるはずの語句
 * @param outcome - 実行の結果(エラーなら null)
 * @returns 合否と、足りない SKILL・語句
 */
export function judgeEval(c: { skills: string[]; phrases: string[] }, outcome: Pick<TrialOutcome, 'content' | 'routes' | 'clarify'> | null): EvalJudgement {
  if (!outcome) return { passed: false, missingSkills: [...c.skills], missingPhrases: [...c.phrases] };
  const agents = new Set(outcome.routes.map((r) => r.agent));
  const missingSkills = c.skills.filter((x) => !agents.has(x));
  const text = [outcome.content, ...(outcome.clarify ? [outcome.clarify.question, ...outcome.clarify.options] : [])].join('\n').toLowerCase();
  const missingPhrases = c.phrases.filter((x) => !text.includes(x.trim().toLowerCase()));
  return { passed: missingSkills.length === 0 && missingPhrases.length === 0, missingSkills, missingPhrases };
}

/**
 * 実行の行を画面に返す形にする。
 *
 * @param r - 行
 * @returns 実行の概要
 */
function toSummary(r: EvalRunRow): EvalRunSummary {
  return {
    id: r.id,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    userName: r.user_name,
    agentVersion: r.agent_version,
    model: r.model,
    status: r.status,
    total: r.total,
    passed: r.passed,
    done: r.done,
  };
}

/**
 * 結果の行を画面に返す形にする。
 *
 * @param r - 行
 * @returns 結果
 */
function toResult(r: EvalResultRow): EvalResult {
  return {
    caseId: r.case_id,
    question: r.question,
    system: r.system,
    skills: JSON.parse(r.skills) as string[],
    phrases: JSON.parse(r.phrases) as string[],
    passed: r.passed === 1,
    missingSkills: JSON.parse(r.missing_skills) as string[],
    missingPhrases: JSON.parse(r.missing_phrases) as string[],
    content: r.content,
    routes: JSON.parse(r.routes) as RouteStep[],
    clarify: r.clarify === null ? null : (JSON.parse(r.clarify) as Clarify),
    durationMs: r.duration_ms,
    error: r.error,
  };
}

/**
 * 確認用の質問の行を画面に返す形にする。
 *
 * @param row - 行
 * @returns 確認用の質問
 */
export function toEvalCase(row: EvalCaseRow): EvalCase {
  return {
    id: row.id,
    question: row.question,
    system: row.system,
    skills: JSON.parse(row.skills) as string[],
    phrases: JSON.parse(row.phrases) as string[],
    memo: row.memo,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 確認用の質問集(質問の管理と、まとめての実行) */
export class EvalService {
  private active: ActiveRun | null = null;

  constructor(private readonly d: EvalDeps) {}

  listCases(): EvalCase[] {
    return this.d.repo.listCases().map(toEvalCase);
  }

  /**
   * 確認用の質問を登録する。
   *
   * @param userId - 管理者の ID
   * @param input - 内容
   * @returns 登録した質問
   * @throws AppError(VALIDATION) 質問が空、指定できないシステム、または質問が上限に達しているとき
   */
  createCase(userId: number, input: EvalCaseInput): EvalCase {
    const values = this.values(input);
    if (this.d.repo.countCases() >= EVAL_CASES_MAX) throw new AppError('VALIDATION', `確認用の質問は ${EVAL_CASES_MAX} 件までです`);
    const row = this.d.repo.createCase(values);
    this.d.audit.log(userId, 'eval_case_created', { id: row.id });
    return toEvalCase(row);
  }

  /**
   * 確認用の質問を変える。
   *
   * @param userId - 管理者の ID
   * @param id - 質問の ID
   * @param input - 内容
   * @returns 変えた質問
   * @throws AppError(VALIDATION) 質問が空、または指定できないシステムのとき
   * @throws AppError(NOT_FOUND) 質問がないとき
   */
  updateCase(userId: number, id: number, input: EvalCaseInput): EvalCase {
    const row = this.d.repo.updateCase(id, this.values(input));
    if (!row) throw new AppError('NOT_FOUND', '確認用の質問が見つかりません');
    this.d.audit.log(userId, 'eval_case_updated', { id });
    return toEvalCase(row);
  }

  /**
   * 確認用の質問を消す(過去の実行の結果は残る)。
   *
   * @param userId - 管理者の ID
   * @param id - 質問の ID
   * @throws AppError(NOT_FOUND) 質問がないとき
   */
  deleteCase(userId: number, id: number): void {
    if (!this.d.repo.deleteCase(id)) throw new AppError('NOT_FOUND', '確認用の質問が見つかりません');
    this.d.audit.log(userId, 'eval_case_deleted', { id });
  }

  /**
   * 登録した質問をまとめて実行し始める(実行は応答の後も続く)。版とモデルは始めるときに決める。
   *
   * @param userId - 管理者の ID
   * @param model - 選択可能なモデル。省略時は既定
   * @returns 作った実行の概要
   * @throws AppError(CONFLICT) 実行中のとき
   * @throws AppError(VALIDATION) 選べないモデル、または質問がないとき
   */
  startRun(userId: number, model?: string | null): EvalRunSummary {
    if (this.active) throw new AppError('CONFLICT', '確認用の質問の実行中です。終わるまでお待ちください');
    const s = this.d.getSettings();
    const m = resolveModel(s, validateModel(s, model));
    const cases = this.listCases();
    if (cases.length === 0) throw new AppError('VALIDATION', '確認用の質問を登録してください');
    const agentVersion = this.d.latestVersion();
    const id = this.d.repo.createRun({ userId, agentVersion, model: m, total: cases.length }, EVAL_RUNS_KEEP);
    this.d.audit.log(userId, 'eval_run_started', { id, model: m, total: cases.length, agentVersion });
    const active: ActiveRun = { id, controller: new AbortController(), current: null, finished: Promise.resolve() };
    this.active = active;
    active.finished = this.loop(userId, active, cases, m);
    return toSummary(this.d.repo.findRun(id)!);
  }

  /**
   * 実行を止める(止めた質問の結果は残さない)。終わった実行には何もしない。
   *
   * @param id - 実行の ID
   * @returns 実行の概要
   * @throws AppError(NOT_FOUND) 実行がないとき
   */
  stopRun(id: number): EvalRunSummary {
    const row = this.d.repo.findRun(id);
    if (!row) throw new AppError('NOT_FOUND', '実行が見つかりません');
    if (this.active?.id === id) this.active.controller.abort();
    return toSummary(row);
  }

  listRuns(): EvalRunSummary[] {
    return this.d.repo.listRuns().map(toSummary);
  }

  /**
   * 実行の全体を返す。
   *
   * @param id - 実行の ID
   * @returns 概要・今の質問・結果
   * @throws AppError(NOT_FOUND) 実行がないとき
   */
  getRun(id: number): EvalRun {
    const row = this.d.repo.findRun(id);
    if (!row) throw new AppError('NOT_FOUND', '実行が見つかりません');
    const current = this.active?.id === id ? this.active.current : null;
    return { ...toSummary(row), current, results: this.d.repo.listResults(id).map(toResult) };
  }

  /**
   * サーバが止まって実行中のまま残った実行を中断にする(起動時に呼ぶ)。
   *
   * @returns 中断にした数
   */
  recoverInterrupted(): number {
    return this.d.repo.interruptRunning();
  }

  /** 実行中の実行が終わるのを待つ(なければすぐ返す) */
  async whenIdle(): Promise<void> {
    await this.active?.finished;
  }

  /**
   * 質問を 1 件ずつ実行し、終わるたびに結果を書く。
   *
   * @param userId - 管理者の ID
   * @param active - 実行中の実行
   * @param cases - 実行する質問(始めたときの写し)
   * @param model - モデル
   */
  private async loop(userId: number, active: ActiveRun, cases: EvalCase[], model: string): Promise<void> {
    const signal = active.controller.signal;
    let status: Exclude<EvalRunStatus, 'running'> = 'done';
    try {
      for (const [index, c] of cases.entries()) {
        if (signal.aborted) {
          status = 'aborted';
          break;
        }
        active.current = { index, question: c.question };
        let outcome: TrialOutcome | null = null;
        let error: string | null = null;
        try {
          const system = validateSystem(this.d.getSettings(), c.system);
          outcome = await this.d.trial.execute(c.question, model, system, null, () => undefined, signal);
        } catch (e) {
          if (signal.aborted) {
            status = 'aborted';
            break;
          }
          error = trialErrorMessage(e);
        }
        const j = judgeEval(c, outcome);
        this.d.repo.addResult(active.id, {
          case_id: c.id,
          position: index,
          question: c.question,
          system: c.system,
          skills: JSON.stringify(c.skills),
          phrases: JSON.stringify(c.phrases),
          passed: j.passed ? 1 : 0,
          missing_skills: JSON.stringify(j.missingSkills),
          missing_phrases: JSON.stringify(j.missingPhrases),
          content: outcome?.content ?? '',
          routes: JSON.stringify(outcome?.routes ?? []),
          clarify: outcome?.clarify ? JSON.stringify(outcome.clarify) : null,
          duration_ms: outcome?.durationMs ?? 0,
          error,
        });
      }
    } catch (e) {
      console.error('[eval] unexpected error', e);
      status = 'aborted';
    } finally {
      this.active = null;
      this.d.repo.finishRun(active.id, status);
      const row = this.d.repo.findRun(active.id)!;
      this.d.audit.log(userId, 'eval_run_finished', { id: active.id, status, passed: row.passed, total: row.total });
    }
  }

  /**
   * 入力を保存する値にする(前後の空白を除き、空と重複の語句・SKILL を除く)。
   *
   * @param input - 入力
   * @returns 保存する値
   * @throws AppError(VALIDATION) 質問が空、または指定できないシステムのとき
   */
  private values(input: EvalCaseInput): { question: string; system: string | null; skills: string[]; phrases: string[]; memo: string } {
    const question = input.question.trim();
    if (!question) throw new AppError('VALIDATION', '質問を入力してください', [{ path: 'question', message: '質問を入力してください' }]);
    const uniq = (xs: string[] = []): string[] => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
    return {
      question,
      system: validateSystem(this.d.getSettings(), input.system ?? null),
      skills: uniq(input.skills),
      phrases: uniq(input.phrases),
      memo: (input.memo ?? '').trim(),
    };
  }
}
