import crypto from 'node:crypto';
import { glossaryNote } from './glossary';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';
import { toPublicFile, type FileRow, type PublicFile } from '../repositories/file.repository';
import type { FeedbackRating } from '../repositories/feedback.repository';
import type { Repositories } from '../repositories';
import { toMessageView, type MessageView } from '../repositories/message.repository';
import type { SessionRow } from '../repositories/session.repository';
import type { UserRow } from '../repositories/user.repository';
import { AgentError, type AgentRunner, type Semaphore, type ThoughtStep } from './agent/agent-runner';
import { Orchestrator, type OrchestratorEvent } from './agent/orchestrator';
import type { AgentWorkspace } from './agent/agent-workspace';
import type { CitationService } from './citation.service';
import { extractRoute } from './route.service';
import type { KnowledgeSelection, KnowledgeSelector } from './knowledge-selector.service';
import type { PromptCommands } from './prompt-command';
import { SubagentCalls } from './subagent-calls';
import { renderPrompt, type ContextBuilder } from './context-builder.service';
import { sanitizeFileName, type FileStore } from './file-store.service';
import type { GuardrailService } from './guardrail.service';
import { resolveModel, resolveSystem, type AppSettings } from './settings.service';
import { truncate } from './summarizer.service';
import { removeRunDir } from './agent/knowledge-link';

export const DEFAULT_SESSION_TITLE = '新しいチャット';
const TITLE_MAX = 40;
const MAX_OUTPUT_FILES = 20;

export interface MessageWithFiles extends MessageView {
  files: PublicFile[];
  /** 自分のフィードバック(ある回答のみ) */
  feedback?: { rating: FeedbackRating; memo: string };
}

export type ChatEvent =
  | { type: 'user_message'; message: MessageWithFiles; session: { id: string; title: string } }
  | OrchestratorEvent
  | { type: 'assistant_message'; message: MessageWithFiles };

/** 中止した回答の本文 */
const STOPPED_MESSAGE = '回答の生成を中止しました';

export interface PreparedQuestion {
  user: UserRow;
  session: SessionRow;
  content: string;
  files: FileRow[];
}

export interface ChatDeps {
  repos: Repositories;
  getSettings: () => AppSettings;
  guardrail: GuardrailService;
  contextBuilder: ContextBuilder;
  fileStore: FileStore;
  workspace: AgentWorkspace;
  selector: KnowledgeSelector;
  prompts: PromptCommands;
  citation: CitationService;
  runners: Partial<Record<AppSettings['agent']['runner'], AgentRunner>>;
  semaphore: Semaphore;
}

/** 質問応答のオーケストレーション(ガードレール → 履歴構築 → エージェント実行 → 根拠リンク化) */
export class ChatService {
  /** 回答を生成中のセッションと、その回答を中止する合図・質問のメッセージの ID(保存する前は 0) */
  private readonly inFlight = new Map<string, { stop: AbortController; messageId: number }>();

  constructor(private readonly d: ChatDeps) {}

  /**
   * 質問を受け付ける前の検証を同期的に行う(失敗は SSE を始める前に、通常の JSON エラーで返す)。
   *
   * @param user - 質問する利用者
   * @param sessionId - 質問先のセッションの ID
   * @param content - 質問の本文
   * @param fileIds - 添付するファイルの ID
   * @returns 実行に必要な情報をまとめたもの
   * @throws AppError(NOT_FOUND) セッションがない、または添付ファイルがない・他人のもの・保存期限切れのとき
   * @throws AppError(VALIDATION) 本文が空のとき、または添付ファイルがこのセッションで送る前のアップロードでないとき
   * @throws AppError(CONFLICT) このセッションで回答の生成中のとき
   */
  prepare(user: UserRow, sessionId: string, content: string, fileIds: string[]): PreparedQuestion {
    const session = this.d.repos.sessions.findOwned(sessionId, user.id);
    if (!session) throw new AppError('NOT_FOUND', 'セッションが見つかりません');
    if (!content.trim()) throw new AppError('VALIDATION', '質問を入力してください');
    if (this.inFlight.has(session.id)) throw new AppError('CONFLICT', '回答の生成中です。完了までお待ちください');
    const files = fileIds.map((id) => {
      const f = this.d.fileStore.getOwned(id, user.id);
      if (f.session_id !== session.id || f.kind !== 'upload' || f.message_id !== null) {
        throw new AppError('VALIDATION', '添付ファイルが不正です');
      }
      return f;
    });
    return { user, session, content: content.trim(), files };
  }

  isBusy(sessionId: string): boolean {
    return this.inFlight.has(sessionId);
  }

  /**
   * 生成中の回答を中止する。その質問の回答を生成中でなければ何もしない(遅れて届いた中止で、次の質問を止めない)。
   *
   * @param sessionId - セッションの ID
   * @param messageId - 回答を止める質問のメッセージの ID
   */
  stop(sessionId: string, messageId: number): void {
    const running = this.inFlight.get(sessionId);
    if (running?.messageId === messageId) running.stop.abort();
  }

  async execute(q: PreparedQuestion, emit: (e: ChatEvent) => void, disconnected: AbortSignal): Promise<void> {
    const { repos } = this.d;
    const { user, session } = q;
    // 回答にかかった時間は、質問を受け付けたときから計る(時計の変更の影響を受けない単調な時刻を使う)
    const startedAt = performance.now();
    const elapsed = (): number => Math.round(performance.now() - startedAt);
    const stop = new AbortController();
    const running = { stop, messageId: 0 };
    this.inFlight.set(session.id, running);
    const signal = AbortSignal.any([disconnected, stop.signal]);
    // 中止の合図を渡せない処理(Embedding による要約)は、終わりを待たずに打ち切る
    const stopped = new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(stop.signal.reason as Error), { once: true }));
    stopped.catch(() => {});
    const unlessStopped = <T>(work: Promise<T>): Promise<T> => Promise.race([work, stopped]);
    let runDir: string | undefined;
    let model: string | null = null;
    // 実行を始めたときの AGENT 設定の版(遮断・始める前の失敗は null)
    let agentVersion: number | null = null;
    // 思考の過程(失敗しても残す。履歴と要約には使わない)
    const thoughts: ThoughtStep[] = [];
    let system: string | null = null;
    const calls = new SubagentCalls();
    let selection: KnowledgeSelection | undefined;
    try {
      const isFirst = repos.messages.countBySession(session.id) === 0;
      // 対象システムは受け付けたときのものを質問に記録する(外されたシステムは指定なし)
      system = resolveSystem(this.d.getSettings(), session.system);
      const userMsg = repos.messages.add(session.id, 'user', q.content, 'ok', [], null, { system });
      repos.files.attachToMessage(
        q.files.map((f) => f.id),
        userMsg.id,
      );
      if (isFirst && session.title === DEFAULT_SESSION_TITLE) {
        repos.sessions.rename(session.id, truncate(q.content.replace(/\s+/g, ' '), TITLE_MAX));
      } else {
        repos.sessions.touch(session.id);
      }
      running.messageId = userMsg.id;
      const title = (repos.sessions.findById(session.id) as SessionRow).title;
      emit({ type: 'user_message', message: this.withFiles(session.id, userMsg.id), session: { id: session.id, title } });

      // 1. ガードレール
      // 遮断の確認は中止されても終わりまで待つ(遮断する質問の記録を残すため)
      const verdict = await this.d.guardrail.check(q.content);
      if (!verdict.allowed) {
        repos.audit.log(user.id, 'guardrail_blocked', {
          sessionId: session.id,
          reason: verdict.reason,
          detail: verdict.detail,
          score: verdict.score,
          question: truncate(q.content, 200),
        });
        const msg = repos.messages.add(session.id, 'assistant', this.d.getSettings().guardrail.blockMessage, 'blocked', [], null, {
          durationMs: elapsed(),
        });
        repos.answerStats.addFromMessage(msg, user.id, system, agentVersion);
        emit({ type: 'assistant_message', message: this.withFiles(session.id, msg.id) });
        return;
      }
      stop.signal.throwIfAborted();
      agentVersion = repos.agentHistory.latest()?.id ?? null;
      if (verdict.reason === 'embedding_unavailable') {
        repos.audit.log(user.id, 'guardrail_degraded', { detail: verdict.detail });
      }

      // 2. コンテキスト(必要なら履歴を要約圧縮)
      emit({ type: 'progress', text: '会話履歴を整理しています…' });
      const ctx = await unlessStopped(this.d.contextBuilder.build(repos.sessions.findById(session.id) as SessionRow, userMsg.id, signal));

      // 3. 調べるナレッジ(プロンプトの呼び出しは本文に展開し、そのナレッジを加える)
      const expanded = this.d.prompts.expand(q.content);
      const previous = repos.messages
        .listBySession(session.id)
        .reverse()
        .find((m) => m.role === 'assistant' && !m.stopped)?.knowledge;
      selection = await this.d.selector.select({
        question: expanded.content,
        system,
        model: resolveModel(this.d.getSettings(), session.model),
        previous: previous ? (JSON.parse(previous) as KnowledgeSelection).names : [],
        summary: ctx.summary,
        signal,
        onSelecting: () => emit({ type: 'progress', text: '調べるナレッジを選んでいます…' }),
      });
      if (expanded.knowledge && !selection.names.includes(expanded.knowledge)) {
        // どれも選ばれていなければ、選んだ理由(調べない理由)は出さない
        selection = selection.names.length
          ? { ...selection, names: [...selection.names, expanded.knowledge] }
          : { names: [expanded.knowledge], source: 'system', reason: 'プロンプトの指定' };
      }
      if (selection.source !== 'single' && selection.names.length) emit({ type: 'progress', text: `調べるナレッジ: ${selection.names.join('、')}` });

      // 4. 実行ディレクトリと、5. エージェント実行(ナレッジごとに並行して調べ、2 つ以上ならまとめる)
      runDir = path.join(this.d.fileStore.runsDir, crypto.randomUUID());
      const agent = this.d.getSettings().agent;
      model = resolveModel(this.d.getSettings(), session.model);
      const runner = this.d.runners[agent.runner];
      if (!runner) throw new AgentError('エージェントが設定されていません');
      const aliases = this.d.workspace.agentAliases();
      const question = expanded.content;
      const result = await new Orchestrator(
        {
          workspace: this.d.workspace,
          runner,
          semaphore: this.d.semaphore,
          maxConcurrent: this.d.getSettings().llm.maxConcurrent,
          citation: this.d.citation,
        },
        {
          runDir,
          names: selection.names,
          others: this.d.workspace.candidateSummaries(agent.configLayout, system),
          layout: agent.configLayout,
          runnerKind: agent.runner,
          system,
          systems: this.d.getSettings().app.systems,
          model,
          signal,
          attach: (dir) => this.copyAttachments(q.files, dir),
          prompt: (attachments, attachmentsPath) =>
            renderPrompt(ctx, question, attachments, system, attachmentsPath, glossaryNote(question, this.d.getSettings().app.glossary)),
          emit: (e) => {
            if (e.type === 'thought') thoughts.push(e.step);
            emit(e);
          },
          onSubagent: (name) => calls.add(aliases.get(name) ?? name),
          audit: (action, detail) => repos.audit.log(user.id, action, { sessionId: session.id, ...detail }),
        },
      ).run();
      // 中止の後に終わった実行の結果は使わない
      stop.signal.throwIfAborted();
      const { text, skills } = result;
      if (result.added.length || result.failed.length) {
        selection = {
          ...selection,
          names: [...selection.names, ...result.added],
          ...(result.added.length ? { added: result.added } : {}),
          ...(result.failed.length ? { failed: result.failed } : {}),
        };
      }

      // 6. 生成ファイル登録と根拠リンク化
      const outputs = this.collectOutputs(user.id, session.id, result.outputDir);
      const urlMap = new Map(outputs.map((f) => [f.original_name, `/api/files/${f.id}/content`]));
      // 経路・確認のブロックは根拠の検出対象にしないため、先に取り出す
      const route = extractRoute(text, { skills, systems: this.d.getSettings().app.systems });
      const { content, citations } = this.d.citation.linkify(route.content, urlMap, result.citationBase);
      const msg = repos.messages.add(session.id, 'assistant', content, 'ok', citations, model, {
        routes: route.routes.length ? route.routes : result.routes,
        clarify: route.clarify,
        durationMs: elapsed(),
        thoughts,
        knowledge: selection?.names.length ? selection : undefined,
      });
      repos.answerStats.addFromMessage(msg, user.id, system, agentVersion, calls.toJson());
      repos.files.attachToMessage(
        outputs.map((f) => f.id),
        msg.id,
      );
      repos.sessions.touch(session.id);
      emit({ type: 'assistant_message', message: this.withFiles(session.id, msg.id) });
    } catch (e) {
      if (stop.signal.aborted) {
        repos.audit.log(user.id, 'answer_stopped', { sessionId: session.id });
        const msg = repos.messages.add(session.id, 'assistant', STOPPED_MESSAGE, 'ok', [], model, {
          durationMs: elapsed(),
          thoughts,
          knowledge: selection?.names.length ? selection : undefined,
          stopped: true,
        });
        repos.sessions.touch(session.id);
        emit({ type: 'assistant_message', message: this.withFiles(session.id, msg.id) });
        return;
      }
      const known = e instanceof AgentError || e instanceof AppError;
      if (!known) console.error('[chat] unexpected error', e);
      const message = known ? (e as Error).message : '内部エラーが発生しました';
      repos.audit.log(user.id, 'agent_error', { sessionId: session.id, message: (e as Error).message });
      const msg = repos.messages.add(session.id, 'assistant', `エラー: ${message}`, 'error', [], model, {
        durationMs: elapsed(),
        thoughts,
        knowledge: selection?.names.length ? selection : undefined,
      });
      repos.answerStats.addFromMessage(msg, user.id, system, agentVersion, calls.toJson());
      emit({ type: 'assistant_message', message: this.withFiles(session.id, msg.id) });
    } finally {
      this.inFlight.delete(session.id);
      if (runDir) removeRunDir(runDir);
    }
  }

  listMessages(sessionId: string): MessageWithFiles[] {
    const files = this.d.repos.files.listBySession(sessionId);
    const now = new Date();
    const feedback = this.d.repos.feedback.mapBySession(sessionId);
    return this.d.repos.messages.listBySession(sessionId).map((m) => {
      const fb = feedback.get(m.id);
      return {
        ...toMessageView(m),
        files: files.filter((f) => f.message_id === m.id).map((f) => toPublicFile(f, now)),
        ...(fb ? { feedback: { rating: fb.rating, memo: fb.memo } } : {}),
      };
    });
  }

  private withFiles(sessionId: string, messageId: number): MessageWithFiles {
    return this.listMessages(sessionId).find((m) => m.id === messageId) as MessageWithFiles;
  }

  private copyAttachments(files: FileRow[], dir: string): string[] {
    const used = new Set<string>();
    return files.map((f) => {
      let name = sanitizeFileName(f.original_name);
      const ext = path.extname(name);
      const stem = name.slice(0, name.length - ext.length);
      for (let i = 2; used.has(name); i++) name = `${stem}_${i}${ext}`;
      used.add(name);
      fs.copyFileSync(this.d.fileStore.blobPath(f.id), path.join(dir, name));
      return name;
    });
  }

  /**
   * AI の生成ファイルを登録する。
   * 件数は MAX_OUTPUT_FILES まで、1 ファイルは添付と同じサイズ上限まで(超えたものは登録せず監査ログに残す)。
   *
   * @param userId - 質問した利用者の ID
   * @param sessionId - セッションの ID
   * @param outputDir - AI がファイルを書き出したディレクトリ
   * @returns 登録したファイル
   */
  private collectOutputs(userId: number, sessionId: string, outputDir: string): FileRow[] {
    if (!fs.existsSync(outputDir)) return [];
    const max = this.d.fileStore.maxUploadBytes();
    const rows: FileRow[] = [];
    for (const d of fs.readdirSync(outputDir, { withFileTypes: true })) {
      if (rows.length >= MAX_OUTPUT_FILES) break;
      if (!d.isFile() || d.name.startsWith('.')) continue;
      const src = path.join(outputDir, d.name);
      const size = fs.statSync(src).size;
      if (size > max) {
        this.d.repos.audit.log(userId, 'output_too_large', { sessionId, name: d.name, size });
        continue;
      }
      rows.push(this.d.fileStore.registerOutput(userId, sessionId, src, d.name));
    }
    return rows;
  }
}
