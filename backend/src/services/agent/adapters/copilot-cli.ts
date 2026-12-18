import path from 'node:path';
import { skillFromCommand } from '../../route.service';
import { AGENT_HOME } from '../agent-workspace';
import { commonEnv, type CliAdapter, type CliContext, type CliEvent } from '../cli-runner';

/**
 * GitHub Copilot CLI の設定(`COPILOT_HOME/settings.json`)。CLI に同梱された組み込みのスキルを止める
 * (回答に使うのは管理者が登録した SKILL だけ)。キーは書かない。
 */
export const COPILOT_SETTINGS = JSON.stringify({ disabledSkills: ['customize-cloud-agent', 'github-pr-media', 'pr-stack'] });

/** モデルに見せないツール(GitHub のドキュメントの取得・ワークフロー。回答に使わせない) */
const EXCLUDED_TOOLS = ['fetch_copilot_cli_documentation', 'run_dynamic_workflow', 'dynamic_workflows_manage'];

interface CopilotEvent {
  type?: string;
  ephemeral?: boolean;
  data?: {
    content?: string;
    message?: string;
    toolName?: string;
    toolRequests?: unknown[];
    arguments?: { command?: string; skill?: string; path?: string };
  };
}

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
        '--excluded-tools',
        ...EXCLUDED_TOOLS,
        // 作業ディレクトリの knowledge/<名前> はリンクのため、実体のディレクトリも読めるようにする
        ...workspace.knowledgeDirs().flatMap((dir) => ['--add-dir', dir]),
      ],
      env: {
        ...commonEnv(workspace),
        COPILOT_HOME: home,
        // 独自のモデル(BYOK)だけで使い、GitHub への認証・接続はしない。接続先は Shirube の中継(使い捨てトークン)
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
    if (ev.type === 'session.error') return [{ kind: 'error', message: data?.message ?? 'unknown error' }];
    // ツールを呼ぶ途中のメッセージは本文にしない(ツールの要求がない最後のメッセージが回答)
    if (ev.type === 'assistant.message') return data?.content && !data.toolRequests?.length ? [{ kind: 'final', text: data.content }] : [];
    if (ev.type !== 'tool.execution_start') return [];
    const args = data?.arguments;
    if (data?.toolName === 'bash' && args?.command) {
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
    return [{ kind: 'progress', text: 'ツールを実行しています…' }];
  },
};
