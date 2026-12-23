import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuditRepository } from '../repositories/audit.repository';
import { AppError } from '../errors';
import { AgentError, type AgentRunner, type Semaphore, type ThoughtStep } from './agent/agent-runner';
import { fromLayoutPath } from './agent/agent-layout';
import type { AgentWorkspace, InternalChange } from './agent/agent-workspace';
import { ThoughtCollector } from './agent/thoughts';
import type { CitationService } from './citation.service';
import type { KnowledgeSelector } from './knowledge-selector.service';
import type { PromptCommands } from './prompt-command';
import { renderPrompt } from './context-builder.service';
import { extractRoute, type Clarify, type RouteStep } from './route.service';
import { resolveModel, validateModel, validateSystem, type AppSettings } from './settings.service';
import { removeRunDir } from './agent/knowledge-link';

/** 試し実行で重ねる変更(構成のパス) */
export type ConfigChange = { path: string; content: string } | { path: string; from: string } | { path: string; deleted: true };

/** 重ねる変更を解いたもの */
export interface TrialPlan {
  writes: Map<string, string>;
  removes: string[];
}

/** 試し実行の要求 */
export interface AgentTrialRequest {
  question: string;
  /** 選択可能なモデル。省略時は既定 */
  model?: string | null;
  /** 案内できるシステム。省略時は指定なし */
  system?: string | null;
  /** 保存済みの設定に重ねる、編集中の変更(構成のパス。書き込み・写し・削除) */
  changes?: ConfigChange[];
}

/** 試し実行の経過と結果 */
export type AgentTrialEvent =
  | { type: 'progress'; text: string }
  | { type: 'route'; agent: string }
  | { type: 'thought'; step: ThoughtStep }
  | {
      type: 'trial_result';
      content: string;
      routes: RouteStep[];
      clarify: Clarify | null;
      durationMs: number;
      model: string;
      outputs: string[];
      /** 重ねた変更の件数(保存済みのままなら 0) */
      changes: number;
    }
  | { type: 'error'; message: string };

/** 試し実行の経過 */
export type TrialProgressEvent = Extract<AgentTrialEvent, { type: 'progress' | 'route' | 'thought' }>;

/** 1 回の実行の結果 */
export type TrialOutcome = Omit<Extract<AgentTrialEvent, { type: 'trial_result' }>, 'type' | 'changes'>;

/**
 * 実行のエラーを画面に出す文にする(想定外のエラーは中身を出さず、ログに残す)。
 *
 * @param e - エラー
 * @returns 画面に出す文
 */
export function trialErrorMessage(e: unknown): string {
  if (e instanceof AgentError || e instanceof AppError) return e.message;
  console.error('[trial] unexpected error', e);
  return '内部エラーが発生しました';
}

/** 試し実行で返す出力ファイルの名前の数の上限 */
const MAX_OUTPUT_NAMES = 20;

export interface AgentTrialDeps {
  getSettings: () => AppSettings;
  workspace: AgentWorkspace;
  selector: KnowledgeSelector;
  prompts: PromptCommands;
  citation: CitationService;
  runners: Partial<Record<AppSettings['agent']['runner'], AgentRunner>>;
  semaphore: Semaphore;
  runsDir: string;
  audit: AuditRepository;
}

/** 検証済みの試し実行の要求 */
export interface PreparedTrial {
  userId: number;
  question: string;
  model: string;
  system: string | null;
  /** 重ねる変更の件数 */
  changes: number;
  /** 重ねる変更を解いたもの(書くファイルと消すファイル) */
  plan: TrialPlan | null;
}

/** AGENT 設定の試し実行(保存済みの設定に編集中のファイルを重ね、記録を残さずに 1 回だけ実行する) */
export class AgentTrialService {
  private readonly running = new Set<number>();

  constructor(private readonly d: AgentTrialDeps) {}

  /**
   * 試し実行を受け付ける前の検証を行う(失敗は SSE を始める前に、通常の JSON エラーで返す)。
   *
   * @param userId - 管理者の ID
   * @param req - 要求
   * @returns 検証済みの要求
   * @throws AppError(VALIDATION) 質問が空、または選べないモデル・システムのとき
   * @throws AppError(BAD_PATH) 編集中の変更のパスが構成のパスでないとき
   * @throws AppError(VALIDATION) 編集中の変更が規則に違反するとき(設定されていない番号のプレースホルダなど)
   * @throws AppError(NOT_FOUND) ない写し元・ないファイルの削除があるとき
   * @throws AppError(CONFLICT) 同じ管理者の試し実行が実行中のとき
   */
  prepare(userId: number, req: AgentTrialRequest): PreparedTrial {
    const s = this.d.getSettings();
    const question = req.question.trim();
    if (!question) throw new AppError('VALIDATION', '質問を入力してください', [{ path: 'question', message: '質問を入力してください' }]);
    const model = resolveModel(s, validateModel(s, req.model));
    const system = validateSystem(s, req.system ?? null);
    const changes = req.changes ?? [];
    const internal = changes.map((ch) => ({
      ...ch,
      path: fromLayoutPath(s.agent.configLayout, ch.path),
      ...('from' in ch ? { from: fromLayoutPath(s.agent.configLayout, ch.from) } : {}),
    })) as InternalChange[];
    const plan = changes.length ? this.d.workspace.planConfigChanges(internal, this.d.workspace.readConfigFiles()) : null;
    if (this.running.has(userId)) throw new AppError('CONFLICT', '試し実行の実行中です。終わるまでお待ちください');
    return { userId, question, model, system, changes: changes.length, plan };
  }

  /**
   * 試し実行する。経過と結果は emit で送り、エラーは `error` イベントにする(中止では送らない)。
   *
   * @param t - 検証済みの要求
   * @param emit - イベントを送る関数
   * @param signal - 中止の合図
   */
  async run(t: PreparedTrial, emit: (e: AgentTrialEvent) => void, signal: AbortSignal): Promise<void> {
    const startedAt = performance.now();
    this.running.add(t.userId);
    let result: 'ok' | 'clarify' | 'error' | 'aborted' = 'error';
    try {
      emit({ type: 'progress', text: '試し実行の準備をしています…' });
      const outcome = await this.execute(t.question, t.model, t.system, t.plan, emit, signal);
      result = outcome.clarify ? 'clarify' : 'ok';
      emit({ type: 'trial_result', ...outcome, changes: t.changes });
    } catch (e) {
      if (signal.aborted) result = 'aborted';
      else emit({ type: 'error', message: trialErrorMessage(e) });
    } finally {
      this.running.delete(t.userId);
      this.d.audit.log(t.userId, 'agent_trial', {
        length: t.question.length,
        changes: t.changes,
        model: t.model,
        system: t.system,
        result,
        durationMs: Math.round(performance.now() - startedAt),
      });
    }
  }

  /**
   * 保存済みの設定(と重ねる変更)の写しで 1 回だけ実行する。会話・統計・監査ログには何も残さない。
   *
   * @param question - 質問(前後の空白を除いたもの)
   * @param model - 使うモデル(検証済み)
   * @param system - 対象システム(検証済み。null は指定なし)
   * @param plan - 保存済みの設定に重ねる変更(内部のパス)。null は保存済みのまま
   * @param emit - 経過を送る関数
   * @param signal - 中止の合図
   * @returns 回答・経路・確認・所要時間・モデル・出力ファイルの名前
   * @throws AgentError エージェントが設定されていない、または実行に失敗したとき
   */
  async execute(
    question: string,
    model: string,
    system: string | null,
    plan: TrialPlan | null,
    emit: (e: TrialProgressEvent) => void,
    signal: AbortSignal,
  ): Promise<TrialOutcome> {
    const startedAt = performance.now();
    const id = crypto.randomUUID();
    const runDir = path.join(this.d.runsDir, `trial-${id}`);
    const homeBase = path.join(this.d.runsDir, `trial-${id}-home`);
    try {
      const s = this.d.getSettings();
      const runner = this.d.runners[s.agent.runner];
      if (!runner) throw new AgentError('エージェントが設定されていません');
      // 選ぶ手がかり(ナレッジの説明・紐付け)は保存済みの設定を使う
      const expanded = this.d.prompts.expand(question, plan);
      const selection = await this.d.selector.select({
        question: expanded.content,
        system,
        model,
        signal,
        onSelecting: () => emit({ type: 'progress', text: '調べるナレッジを選んでいます…' }),
      });
      const names = expanded.knowledge && !selection.names.includes(expanded.knowledge) ? [...selection.names, expanded.knowledge] : selection.names;
      if (selection.source !== 'single') emit({ type: 'progress', text: `調べるナレッジ: ${names.join('、')}` });
      const run = this.d.workspace.prepareTrialRun(runDir, homeBase, s.agent.configLayout, s, plan, system, names);
      await run.ready;
      const thoughts = new ThoughtCollector(run.masks);
      const prompt = renderPrompt({ summary: null, recent: [], compressed: false }, expanded.content, [], system, run.picked.skills, run.picked.subagents);
      if (this.d.semaphore.running >= s.llm.maxConcurrent) {
        emit({ type: 'progress', text: '他の質問を処理中のため順番待ちしています…' });
      }
      const release = await this.d.semaphore.acquire();
      let text: string;
      try {
        ({ text } = await runner.run({
          prompt,
          knowledge: names,
          noScripts: run.noScripts,
          model,
          runDir,
          outputDir: run.outputDir,
          attachments: [],
          signal,
          onProgress: (x) => emit({ type: 'progress', text: x }),
          onRoute: (agent) => emit({ type: 'route', agent }),
          onThought: (step) => {
            const added = thoughts.add(step);
            if (added) emit({ type: 'thought', step: added });
          },
          skills: run.skills,
          subagents: run.subagents,
          hooks: run.hooks,
          harness: run.harness,
          configHome: run.configHome,
        }));
      } finally {
        release();
      }
      const route = extractRoute(text, { skills: run.skills, systems: s.app.systems });
      const { content } = this.d.citation.linkify(route.content, new Map());
      return {
        content,
        routes: route.routes,
        clarify: route.clarify ?? null,
        durationMs: Math.round(performance.now() - startedAt),
        model,
        outputs: this.outputNames(run.outputDir),
      };
    } finally {
      removeRunDir(runDir);
      fs.rmSync(homeBase, { recursive: true, force: true });
    }
  }

  /**
   * AI が書き出したファイルの名前を返す(登録はしない)。
   *
   * @param outputDir - 出力先
   * @returns ファイルの名前(名前の順、最大 MAX_OUTPUT_NAMES 件)
   */
  private outputNames(outputDir: string): string[] {
    if (!fs.existsSync(outputDir)) return [];
    return fs
      .readdirSync(outputDir, { withFileTypes: true })
      .filter((d) => d.isFile() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort()
      .slice(0, MAX_OUTPUT_NAMES);
  }
}
