import path from 'node:path';
import type { EnvConfig } from './config/env';
import { openDatabase, type Db } from './db/database';
import { createRepositories, type Repositories } from './repositories';
import { Semaphore, type AgentRunner } from './services/agent/agent-runner';
import { AgentWorkspace } from './services/agent/agent-workspace';
import { claudeCodeAdapter } from './services/agent/adapters/claude-code';
import { copilotCliAdapter } from './services/agent/adapters/copilot-cli';
import { geminiCliAdapter } from './services/agent/adapters/gemini-cli';
import { opencodeAdapter } from './services/agent/adapters/opencode';
import { CliRunner } from './services/agent/cli-runner';
import { CodexRunner } from './services/agent/codex-runner';
import { OriginalAgentRunner } from './services/agent/original-agent/original-agent-runner';
import { LlmProxy, proxyOrigin } from './services/agent/llm-proxy';
import { MockRunner } from './services/agent/mock-runner';
import { AuthService, UserAdminService } from './services/auth.service';
import { AgentTrialService } from './services/agent-trial.service';
import { ChatService } from './services/chat.service';
import { KnowledgeSelector } from './services/knowledge-selector.service';
import { PromptCommands } from './services/prompt-command';
import { EvalService } from './services/eval.service';
import { FeedbackService } from './services/feedback.service';
import { AutoProposalService } from './services/auto-proposal.service';
import { ImprovementService } from './services/improvement.service';
import { absoluteMounts, CitationService } from './services/citation.service';
import { ContextBuilder } from './services/context-builder.service';
import { FileStore } from './services/file-store.service';
import { GuardrailService } from './services/guardrail.service';
import { KnowledgeBases } from './services/knowledge-bases';
import { KnowledgeService } from './services/knowledge.service';
import { SearchService } from './services/search/search.service';
import { LlmClient } from './services/llm-client';
import { SettingsService, type AppSettings } from './services/settings.service';
import { AgentHistoryService, type AgentChangeAction, type AgentChangeDetail } from './services/agent-history.service';
import { StatsService } from './services/stats.service';
import { Summarizer } from './services/summarizer.service';

export interface Container {
  env: EnvConfig;
  db: Db;
  repos: Repositories;
  settings: SettingsService;
  auth: AuthService;
  userAdmin: UserAdminService;
  llm: LlmClient;
  fileStore: FileStore;
  knowledge: KnowledgeService;
  search: SearchService;
  workspace: AgentWorkspace;
  prompts: PromptCommands;
  semaphore: Semaphore;
  chat: ChatService;
  agentTrial: AgentTrialService;
  feedback: FeedbackService;
  improvement: ImprovementService;
  autoProposals: AutoProposalService;
  stats: StatsService;
  agentHistory: AgentHistoryService;
  evals: EvalService;
  llmProxy: LlmProxy;
}

export interface ContainerOverrides {
  llm?: LlmClient;
  runners?: Partial<Record<AppSettings['agent']['runner'], AgentRunner>>;
  now?: () => Date;
}

/**
 * 依存関係を組み立てる。
 *
 * @param env - 環境変数から読み込んだ設定
 * @param overrides - 差し替える外部境界(テストで LLM・エージェントの実行などを模擬するときに使う)
 * @returns 組み立てたサービス・リポジトリ一式
 */
export function createContainer(env: EnvConfig, overrides: ContainerOverrides = {}): Container {
  const db = openDatabase(path.join(env.dataDir, 'app.db'));
  const repos = createRepositories(db);
  const settings = new SettingsService(repos.settings, { allowMockAgent: env.allowMockAgent, defaultRunner: env.defaultRunner });
  const getSettings = (): AppSettings => settings.get();
  const llm = overrides.llm ?? new LlmClient();
  const auth = new AuthService(repos.users, repos.audit, env.jwtSecret);
  const fileStore = new FileStore(env.dataDir, repos.files, repos.audit, getSettings, overrides.now);
  const userAdmin = new UserAdminService(repos.users, repos.files, fileStore, auth, repos.audit);
  const bases = new KnowledgeBases(env.knowledgeBases);
  const knowledge = new KnowledgeService(bases, undefined, () => getSettings().app.formatRules);
  const search = new SearchService(
    bases,
    () => getSettings().app.formatRules,
    {},
    undefined,
    () => getSettings().app.glossary,
  );
  const workspace = new AgentWorkspace(
    env.dataDir,
    bases,
    () => getSettings().app.systems,
    () => getSettings().app.systemKnowledge,
  );
  const semaphore = new Semaphore(() => getSettings().llm.maxConcurrent);
  const summarizer = new Summarizer(getSettings, llm);
  // 設定のひな形(Claude Code・Gemini CLI)は、アダプタを登録すると sync が書く
  for (const adapter of [opencodeAdapter, claudeCodeAdapter, geminiCliAdapter, copilotCliAdapter]) workspace.registerAdapter(adapter);
  const llmProxy = new LlmProxy(proxyOrigin(env.host, env.port));
  const runners: Partial<Record<AppSettings['agent']['runner'], AgentRunner>> = {
    codex: new CodexRunner(getSettings, workspace, llmProxy),
    opencode: new CliRunner(opencodeAdapter, getSettings, workspace, llmProxy),
    'claude-code': new CliRunner(claudeCodeAdapter, getSettings, workspace, llmProxy),
    'gemini-cli': new CliRunner(geminiCliAdapter, getSettings, workspace, llmProxy),
    'copilot-cli': new CliRunner(copilotCliAdapter, getSettings, workspace, llmProxy),
    'original-agent': new OriginalAgentRunner(getSettings, llm, knowledge, search),
    ...(env.allowMockAgent ? { mock: new MockRunner(bases) } : {}),
    ...overrides.runners,
  };
  const citation = new CitationService(knowledge, absoluteMounts(bases));
  const selector = new KnowledgeSelector(getSettings, workspace, llm);
  const prompts = new PromptCommands(getSettings, workspace, () => bases.list().map((b) => b.name));
  const chat = new ChatService({
    selector,
    prompts,
    repos,
    getSettings,
    guardrail: new GuardrailService(getSettings, llm),
    contextBuilder: new ContextBuilder(getSettings, repos.sessions, repos.messages, summarizer),
    fileStore,
    workspace,
    citation,
    runners,
    semaphore,
  });
  const agentTrial = new AgentTrialService({
    selector,
    prompts,
    getSettings,
    workspace,
    citation,
    runners,
    semaphore,
    runsDir: fileStore.runsDir,
    audit: repos.audit,
  });
  const feedback = new FeedbackService(repos);
  const improvement = new ImprovementService({ getSettings, rejections: repos.rejections, feedback: repos.feedback, workspace, llm, semaphore });
  const now = overrides.now ?? (() => new Date());
  const autoProposals = new AutoProposalService({ repos, improvement, getSettings, now });
  const stats = new StatsService({
    answerStats: repos.answerStats,
    feedback: repos.feedback,
    skillNames: () => workspace.listSkills().map((s) => s.name),
    subagentNames: () => workspace.listAgents().map((a) => a.name),
    versionInfo: (ids) => {
      const out = new Map<number, { createdAt: string; action: AgentChangeAction; detail: AgentChangeDetail | null; note: string | null }>();
      for (const id of ids) {
        const row = repos.agentHistory.find(id);
        if (row)
          out.set(id, {
            createdAt: row.created_at,
            action: row.action as AgentChangeAction,
            detail: row.detail ? (JSON.parse(row.detail) as AgentChangeDetail) : null,
            note: row.note,
          });
      }
      return out;
    },
    now,
  });
  const agentHistory = new AgentHistoryService(repos.agentHistory, workspace);
  return {
    env,
    db,
    repos,
    settings,
    auth,
    userAdmin,
    llm,
    fileStore,
    knowledge,
    search,
    workspace,
    prompts,
    semaphore,
    chat,
    agentTrial,
    feedback,
    improvement,
    autoProposals,
    stats,
    agentHistory,
    llmProxy,
    evals: new EvalService({
      repo: repos.evals,
      audit: repos.audit,
      getSettings,
      trial: agentTrial,
      latestVersion: () => repos.agentHistory.latest()?.id ?? null,
    }),
  };
}
