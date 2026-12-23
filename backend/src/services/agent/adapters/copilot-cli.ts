import path from 'node:path';
import { skillFromCommand } from '../../route.service';
import { AGENT_HOME } from '../agent-workspace';
import { commonEnv, type CliAdapter, type CliContext, type CliEvent } from '../cli-runner';

/**
 * GitHub Copilot CLI の設定(`COPILOT_HOME/settings.json`)。CLI に同梱された組み込みのスキルを止める
 * (回答に使うのは管理者が登録した SKILL だけ)。キーは書かない。
 */
export const COPILOT_SETTINGS = JSON.stringify({ disabledSkills: ['customize-cloud-agent', 'github-pr-media', 'pr-stack'] });

/**
 * モデルに見せるツール(許可リスト)。シェル・ファイルの読み書き・検索・SKILL だけ。
 * CLI の新しい版が組み込みのツール(ドキュメントの取得・ワークフロー・サブエージェント等)を足しても、ここになければ使われない。
 */
const AVAILABLE_TOOLS = ['bash', 'read_bash', 'stop_bash', 'list_bash', 'powershell', 'view', 'create', 'edit', 'skill', 'grep', 'glob'];

/** サブエージェントを呼び出し、結果を読むツール(サブエージェントを置いた実行だけ加える) */
const SUBAGENT_TOOLS = ['task', 'read_agent', 'write_agent', 'list_agents'];

/** シェルを実行するツール名(OS により違う) */
const SHELL_TOOLS = ['bash', 'powershell'];

interface CopilotEvent {
  type?: string;
  data?: {
    content?: string;
    message?: string;
    toolName?: string;
    toolCallId?: string;
    agentName?: string;
    parentToolCallId?: string;
    toolRequests?: unknown[];
    arguments?: { command?: string; skill?: string; path?: string };
  };
}

/**
 * `--deny-tool write(<パス>/**)` のパスの書き方。`*`・`?`・`[` は `[ ]` で包んで文字そのものにする。
 * `(`・`)` は規則の書式を壊す(CLI が起動しない)ため、任意の 1 文字(`?`)にする(実機で確認。余分に当たるのは安全側)。
 * @param dir - ナレッジの実体のディレクトリ
 * @returns 書き込みを拒否する規則
 */
export const denyWriteRule = (dir: string): string => `write(${dir.replace(/[*?[]/g, (c) => `[${c}]`).replace(/[()]/g, '?')}/**)`;

export const copilotCliAdapter: CliAdapter = {
  id: 'copilot-cli',
  label: 'GitHub Copilot CLI',
  viaProxy: true,
  configFiles: () => ({ 'settings.json': COPILOT_SETTINGS }),
  invocation({ s, input, workspace, llm }: CliContext) {
    const home = input.configHome ?? path.join(input.runDir, AGENT_HOME);
    return {
      command: s.agent.copilotPath,
      args: [
        '--output-format',
        'json',
        // シェルとファイルの書き込みは確認なしにする。URL は許可しない(ウェブの取得は拒否される)
        '--allow-tool',
        'shell',
        '--allow-tool',
        'write',
        '--no-ask-user',
        '--disable-builtin-mcps',
        '--disable-client-telemetry',
        '--no-auto-update',
        '--available-tools',
        ...AVAILABLE_TOOLS,
        ...(input.subagents?.length ? SUBAGENT_TOOLS : []),
        // 置いたサブエージェント・フックは、実行ディレクトリを信頼しないと読み込まれない(この実行だけで、保存しない)
        ...(input.subagents?.length || input.hooks ? ['--trust-folder'] : []),
        // 作業ディレクトリの knowledge/<名前> はリンクのため、実体のディレクトリも読めるようにする
        ...[...workspace.knowledgeDirs(input.knowledge), ...(input.extraDirs ?? []), ...(input.readDirs ?? [])].flatMap((dir) => ['--add-dir', dir]),
        // ナレッジは読み取り専用: ファイルの作成・編集ツールでは書けないようにする(リンク先の実体のパスで照合される)。
        // シェルからの書き込みは止められない(OS のサンドボックスがないため。専用の OS ユーザー・コンテナで動かす前提)
        ...workspace.knowledgeDirs(input.knowledge).flatMap((dir) => ['--deny-tool', denyWriteRule(dir)]),
      ],
      env: {
        ...commonEnv(workspace),
        COPILOT_HOME: home,
        // 独自のモデル(BYOK)だけで使い、GitHub への認証・接続はしない。接続先は Knowledge Compass の中継(使い捨てトークン)
        COPILOT_OFFLINE: 'true',
        COPILOT_PROVIDER_BASE_URL: llm.base,
        COPILOT_PROVIDER_TYPE: 'openai',
        COPILOT_PROVIDER_WIRE_API: s.llm.wireApi === 'responses' ? 'responses' : 'completions',
        COPILOT_PROVIDER_BEARER_TOKEN: llm.key,
        COPILOT_MODEL: input.model,
        COPILOT_AUTO_UPDATE: 'false',
        COPILOT_DISABLE_LOGIN_SHELL_ENV: '1',
      },
      // プロンプトは標準入力(`-p` を付けないパイプの入力は、非対話で実行される)
      stdin: input.prompt,
      cwd: input.runDir,
    };
  },
  parse(line, skills): CliEvent[] {
    let ev: CopilotEvent;
    try {
      ev = JSON.parse(line) as CopilotEvent;
    } catch {
      return [];
    }
    if (typeof ev !== 'object' || ev === null) return [];
    const data = ev.data;
    if (ev.type === 'subagent.started' && data?.agentName) return [{ kind: 'subagent', id: data.toolCallId as string, name: data.agentName }];
    // サブエージェントの発言・ツールは、この回答の本文や進捗にしない
    if (data?.parentToolCallId) return [];
    if (ev.type === 'session.error') return [{ kind: 'error', message: data?.message ?? 'unknown error' }];
    // ツールを呼ぶ途中のメッセージは本文にしない(ツールの要求がない最後のメッセージが回答)
    if (ev.type === 'assistant.message') return data?.content && !data.toolRequests?.length ? [{ kind: 'final', text: data.content }] : [];
    if (ev.type !== 'tool.execution_start') return [];
    const args = data?.arguments;
    if (SHELL_TOOLS.includes(data?.toolName ?? '') && args?.command) {
      const out: CliEvent[] = [
        { kind: 'progress', text: 'スキルを実行しています…' },
        { kind: 'thought', step: { kind: 'command', text: args.command } },
      ];
      const skill = skillFromCommand(args.command, skills);
      if (skill) out.push({ kind: 'skill', name: skill });
      return out;
    }
    if (data?.toolName === 'skill' && args?.skill) {
      return [{ kind: 'progress', text: 'スキルを実行しています…' }, ...(skills.includes(args.skill) ? [{ kind: 'skill', name: args.skill } as const] : [])];
    }
    if (data?.toolName === 'view' && args?.path) {
      const skill = skillFromCommand(args.path, skills);
      return skill ? [{ kind: 'skill', name: skill }] : [];
    }
    if (data?.toolName === 'create' || data?.toolName === 'edit') return [{ kind: 'progress', text: 'ファイルを作成しています…' }];
    // 内部のツール(意図の報告など)は、利用者に見せる情報がない
    if (data?.toolName === 'report_intent') return [];
    return [{ kind: 'progress', text: 'ツールを実行しています…' }];
  },
};
