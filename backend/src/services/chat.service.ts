import crypto from 'node:crypto';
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
import { ThoughtCollector } from './agent/thoughts';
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
  | { type: 'progress'; text: string }
  | { type: 'route'; agent: string }
  | { type: 'thought'; step: ThoughtStep }
  | { type: 'assistant_message'; message: MessageWithFiles };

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
  private readonly inFlight = new Set<string>();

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

  async execute(q: PreparedQuestion, emit: (e: ChatEvent) => void, signal: AbortSignal): Promise<void> {
    const { repos } = this.d;
    const { user, session } = q;
    // 回答にかかった時間は、質問を受け付けたときから計る(時計の変更の影響を受けない単調な時刻を使う)
    const startedAt = performance.now();
    const elapsed = (): number => Math.round(performance.now() - startedAt);
    this.inFlight.add(session.id);
    let runDir: string | undefined;
    let model: string | null = null;
    // 実行を始めたときの AGENT 設定の版(遮断・始める前の失敗は null)
    let agentVersion: number | null = null;
    // 思考の過程(作業ディレクトリを用意してから集める。履歴と要約には使わない)
    let thoughts: ThoughtCollector | undefined;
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
      const title = (repos.sessions.findById(session.id) as SessionRow).title;
      emit({ type: 'user_message', message: this.withFiles(session.id, userMsg.id), session: { id: session.id, title } });

      // 1. ガードレール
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
      agentVersion = repos.agentHistory.latest()?.id ?? null;
      if (verdict.reason === 'embedding_unavailable') {
        repos.audit.log(user.id, 'guardrail_degraded', { detail: verdict.detail });
      }

      // 2. コンテキスト(必要なら履歴を要約圧縮)
      emit({ type: 'progress', text: '会話履歴を整理しています…' });
      const ctx = await this.d.contextBuilder.build(repos.sessions.findById(session.id) as SessionRow, userMsg.id);

      // 3. 調べるナレッジ(プロンプトの呼び出しは本文に展開し、そのナレッジを加える)
      const expanded = this.d.prompts.expand(q.content);
      const previous = repos.messages
        .listBySession(session.id)
        .reverse()
        .find((m) => m.knowledge)?.knowledge;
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
        selection = { ...selection, names: [...selection.names, expanded.knowledge] };
      }
      if (selection.source !== 'single') emit({ type: 'progress', text: `調べるナレッジ: ${selection.names.join('、')}` });

      // 4. 実行ディレクトリ
      runDir = path.join(this.d.fileStore.runsDir, crypto.randomUUID());
      const agent = this.d.getSettings().agent;
      const { outputDir, attachmentsDir, skills, subagents, hooks, configHome, harness, ready, picked, noScripts } = this.d.workspace.prepareRun(
        runDir,
        agent.configLayout,
        agent.runner,
        system,
        selection.names,
      );
      await ready;
      thoughts = new ThoughtCollector(this.d.workspace.pathMasks(runDir, agent.runner));
      const collector = thoughts;
      const aliases = this.d.workspace.agentAliases();
      const attachmentNames = this.copyAttachments(q.files, attachmentsDir);
      const prompt = renderPrompt(ctx, expanded.content, attachmentNames, system, picked.skills, picked.subagents);

      // 5. エージェント実行(同時実行数制限)
      model = resolveModel(this.d.getSettings(), session.model);
      const runner = this.d.runners[this.d.getSettings().agent.runner];
      if (!runner) throw new AgentError('エージェントが設定されていません');
      if (this.d.semaphore.running >= this.d.getSettings().llm.maxConcurrent) {
        emit({ type: 'progress', text: '他の質問を処理中のため順番待ちしています…' });
      }
      const release = await this.d.semaphore.acquire();
      let text: string;
      try {
        ({ text } = await runner.run({
          prompt,
          knowledge: selection.names,
          noScripts,
          model,
          runDir,
          outputDir,
          attachments: attachmentNames,
          signal,
          onProgress: (t) => emit({ type: 'progress', text: t }),
          onRoute: (agent) => emit({ type: 'route', agent }),
          onThought: (step) => {
            const added = collector.add(step);
            if (added) emit({ type: 'thought', step: added });
          },
          skills,
          subagents,
          hooks,
          harness,
          onSubagent: (name) => calls.add(aliases.get(name) ?? name),
          configHome,
          audit: (action, detail) => repos.audit.log(user.id, action, { sessionId: session.id, ...detail }),
        }));
      } finally {
        release();
      }

      // 6. 生成ファイル登録と根拠リンク化
      const outputs = this.collectOutputs(user.id, session.id, outputDir);
      const urlMap = new Map(outputs.map((f) => [f.original_name, `/api/files/${f.id}/content`]));
      // 経路・確認のブロックは根拠の検出対象にしないため、先に取り出す
      const route = extractRoute(text, { skills, systems: this.d.getSettings().app.systems });
      const { content, citations } = this.d.citation.linkify(route.content, urlMap);
      const msg = repos.messages.add(session.id, 'assistant', content, 'ok', citations, model, {
        routes: route.routes,
        clarify: route.clarify,
        durationMs: elapsed(),
        thoughts: collector.steps,
        knowledge: selection,
      });
      repos.answerStats.addFromMessage(msg, user.id, system, agentVersion, calls.toJson());
      repos.files.attachToMessage(
        outputs.map((f) => f.id),
        msg.id,
      );
      repos.sessions.touch(session.id);
      emit({ type: 'assistant_message', message: this.withFiles(session.id, msg.id) });
    } catch (e) {
      const known = e instanceof AgentError || e instanceof AppError;
      if (!known) console.error('[chat] unexpected error', e);
      const message = known ? (e as Error).message : '内部エラーが発生しました';
      repos.audit.log(user.id, 'agent_error', { sessionId: session.id, message: (e as Error).message });
      const msg = repos.messages.add(session.id, 'assistant', `エラー: ${message}`, 'error', [], model, {
        durationMs: elapsed(),
        thoughts: thoughts?.steps,
        knowledge: selection,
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
