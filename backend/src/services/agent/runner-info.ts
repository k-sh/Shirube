import type { LlmProvider } from '../settings.service';

/** エージェントの実行方式 */
export type AgentRunnerKind = 'codex' | 'opencode' | 'claude-code' | 'gemini-cli' | 'copilot-cli' | 'original-agent' | 'mock';

/** 接続先に対する API の形式 */
export type ApiFormat = 'responses' | 'chat-completions' | 'anthropic-messages' | 'gemini';

export const API_FORMATS: readonly ApiFormat[] = ['responses', 'chat-completions', 'anthropic-messages', 'gemini'];

/** API の形式の表示名 */
export const API_FORMAT_LABELS: Record<ApiFormat, string> = {
  responses: 'Responses API',
  'chat-completions': 'Chat Completions API',
  'anthropic-messages': 'Anthropic Messages API',
  gemini: 'Gemini API',
};

export interface RunnerInfo {
  id: AgentRunnerKind;
  label: string;
  /** この方式が読む指示ファイル(direct・mock は null) */
  instructions: string | null;
  /** この方式が SKILL を探すディレクトリ(direct・mock は null) */
  skillsDir: string | null;
  /** コマンドを OS の機能で制限するか(direct・mock は null) */
  osSandbox: boolean | null;
  /** サブエージェント・フックを使える構成(same-layout は CLI と同じディレクトリ構成だけ、any-layout はどの構成でも) */
  extras: 'same-layout' | 'any-layout' | 'none';
  /** 実行ファイルのパスを入れる設定の項目 */
  pathKey: 'codexPath' | 'opencodePath' | 'claudePath' | 'geminiPath' | 'copilotPath' | null;
  /** 設定の場所を渡す環境変数の名前(システム情報に出す) */
  configEnv: string | null;
  /** 使える接続先種別と、そのときの API の形式 */
  providers: Partial<Record<LlmProvider, ApiFormat>>;
}

const ALL = (format: ApiFormat): RunnerInfo['providers'] => ({
  ollama: format,
  litellm: format,
  vllm: format,
  llamacpp: format,
  'openai-compatible': format,
  openai: format,
});

/** 実行方式と接続先種別の対応表(バックエンドの唯一の正本。画面にも `/api/admin/settings` で渡す) */
const RUNNERS: readonly RunnerInfo[] = [
  {
    // CLI を使わず、Knowledge Compass 本体が LLM をツールつきで呼ぶ(Chat Completions API)
    id: 'original-agent',
    label: 'original-agent',
    instructions: 'AGENTS.md',
    skillsDir: '.agents/skills',
    osSandbox: null,
    extras: 'any-layout',
    pathKey: null,
    configEnv: null,
    providers: ALL('chat-completions'),
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    instructions: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    osSandbox: false,
    extras: 'same-layout',
    pathKey: 'claudePath',
    configEnv: 'CLAUDE_CONFIG_DIR',
    providers: { ollama: 'anthropic-messages', litellm: 'anthropic-messages', vllm: 'anthropic-messages', llamacpp: 'anthropic-messages' },
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    instructions: 'AGENTS.md',
    skillsDir: '.agents/skills',
    osSandbox: true,
    extras: 'same-layout',
    pathKey: 'codexPath',
    configEnv: 'CODEX_HOME',
    providers: ALL('responses'),
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    instructions: 'GEMINI.md',
    skillsDir: '.gemini/skills',
    osSandbox: false,
    extras: 'none',
    pathKey: 'geminiPath',
    configEnv: 'GEMINI_CLI_HOME',
    providers: { litellm: 'gemini' },
  },
  {
    id: 'copilot-cli',
    label: 'GitHub Copilot CLI',
    instructions: 'AGENTS.md',
    skillsDir: '.github/skills',
    osSandbox: false,
    extras: 'same-layout',
    pathKey: 'copilotPath',
    configEnv: 'COPILOT_HOME',
    // 独自のモデル(BYOK)だけで使う。OpenAI の API は Responses API(GPT-5 系に必要)、ほかは Chat Completions API
    providers: {
      ollama: 'chat-completions',
      litellm: 'chat-completions',
      vllm: 'chat-completions',
      llamacpp: 'chat-completions',
      'openai-compatible': 'chat-completions',
      openai: 'responses',
    },
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    instructions: 'AGENTS.md',
    skillsDir: '.opencode/skills',
    osSandbox: false,
    extras: 'none',
    pathKey: 'opencodePath',
    configEnv: 'OPENCODE_CONFIG_DIR',
    providers: ALL('chat-completions'),
  },
  {
    id: 'mock',
    label: 'モック',
    instructions: null,
    skillsDir: null,
    osSandbox: null,
    extras: 'none',
    pathKey: null,
    configEnv: null,
    providers: ALL('responses'),
  },
];

/**
 * 実行方式の情報の一覧を返す。
 *
 * @returns 対応表のコピー(呼び出し側が変えても正本は変わらない)
 */
export function runnerInfos(): RunnerInfo[] {
  return structuredClone(RUNNERS) as RunnerInfo[];
}

/**
 * 値が、対応表にある実行方式かを調べる(保存値・入力のように、型を信用できない値の確認に使う)。
 *
 * @param value - 調べる値
 * @returns 実行方式ならば true
 */
export function isRunner(value: unknown): value is AgentRunnerKind {
  return RUNNERS.some((r) => r.id === value);
}

/**
 * 実行方式の情報を引く。
 *
 * @param runner - 実行方式
 * @returns その方式の情報
 */
export function runnerInfo(runner: AgentRunnerKind): RunnerInfo {
  return RUNNERS.find((r) => r.id === runner) as RunnerInfo;
}

/**
 * 実行方式と接続先種別の組み合わせで使う API の形式を返す。
 *
 * @param runner - 実行方式
 * @param provider - 接続先種別
 * @returns API の形式。使えない組み合わせは null
 */
export function apiFormat(runner: AgentRunnerKind, provider: LlmProvider): ApiFormat | null {
  return runnerInfo(runner).providers[provider] ?? null;
}

/**
 * 実行方式で使える接続先種別を返す。
 *
 * @param runner - 実行方式
 * @returns 使える接続先種別(表の順)
 */
export function compatibleProviders(runner: AgentRunnerKind): LlmProvider[] {
  return Object.keys(runnerInfo(runner).providers) as LlmProvider[];
}

/**
 * OpenAI 互換のベース URL から、サーバのルート(末尾の `/` と `/v1` を除いたもの)を作る。
 * Claude Code・Gemini CLI は自分でパス(`/v1/messages`・`/v1beta/...`)を足すため、ルートを渡す。
 *
 * @param baseUrl - 設定のベース URL(例 `http://127.0.0.1:4000/v1`)
 * @returns ルートの URL
 */
export function serverRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
}
