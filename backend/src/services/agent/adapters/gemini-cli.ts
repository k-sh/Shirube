import path from 'node:path';
import { skillFromCommand } from '../../route.service';
import { AGENT_HOME } from '../agent-workspace';
import { commonEnv, type CliAdapter, type CliContext, type CliEvent } from '../cli-runner';

/**
 * Gemini CLI の設定(`GEMINI_CLI_HOME/.gemini/settings.json`)。
 * 認証方式を API キーにし、自動更新・利用状況の送信・テレメトリ・ウェブのツールを止める。キーは書かない。
 */
export const GEMINI_SETTINGS = JSON.stringify({
  security: { auth: { selectedType: 'gemini-api-key' } },
  general: { enableAutoUpdate: false },
  privacy: { usageStatisticsEnabled: false },
  telemetry: { enabled: false },
  tools: { exclude: ['web_fetch', 'google_web_search'] },
});

interface GeminiEvent {
  type?: string;
  role?: string;
  content?: string;
  status?: string;
  message?: string;
  error?: { message?: string };
  tool_name?: string;
  parameters?: { command?: string; name?: string; file_path?: string };
}

export const geminiCliAdapter: CliAdapter = {
  id: 'gemini-cli',
  label: 'Gemini CLI',
  viaProxy: true,
  configFiles: () => ({ '.gemini/settings.json': GEMINI_SETTINGS }),
  invocation({ s, input, workspace, llm }: CliContext) {
    const home = input.configHome ?? path.join(input.runDir, AGENT_HOME);
    return {
      command: s.agent.geminiPath,
      args: [
        '-p',
        '',
        '-o',
        'stream-json',
        '-m',
        input.model,
        '--approval-mode',
        'yolo',
        '--skip-trust',
        ...[...(input.extraDirs ?? []), ...(input.readDirs ?? [])].flatMap((dir) => ['--include-directories', dir]),
      ],
      env: {
        ...commonEnv(workspace),
        GEMINI_CLI_HOME: home,
        GOOGLE_GEMINI_BASE_URL: llm.root,
        GEMINI_API_KEY: llm.key,
      },
      stdin: input.prompt,
      cwd: input.runDir,
    };
  },
  // ツールの呼び出しの前の発言は途中の独り言のため、本文に含めない(最後のツールの後の発言だけが回答)
  resetTextOn: (line) => parse(line)?.type === 'tool_use',
  parse(line, skills): CliEvent[] {
    const ev = parse(line);
    if (!ev) return [];
    const params = ev.parameters;
    if (ev.type === 'message' && ev.role === 'assistant' && ev.content) return [{ kind: 'text', text: ev.content }];
    if (ev.type === 'tool_use') {
      if (ev.tool_name === 'run_shell_command' && params?.command) {
        const out: CliEvent[] = [
          { kind: 'progress', text: 'スキルを実行しています…' },
          { kind: 'thought', step: { kind: 'command', text: params.command } },
        ];
        const skill = skillFromCommand(params.command, skills);
        if (skill) out.push({ kind: 'skill', name: skill });
        return out;
      }
      if (ev.tool_name === 'activate_skill' && params?.name) {
        return [
          { kind: 'progress', text: 'スキルを実行しています…' },
          ...(skills.includes(params.name) ? [{ kind: 'skill', name: params.name } as const] : []),
        ];
      }
      if (ev.tool_name === 'read_file' && params?.file_path) {
        const skill = skillFromCommand(params.file_path, skills);
        return skill ? [{ kind: 'skill', name: skill }] : [];
      }
      if (ev.tool_name === 'write_file' || ev.tool_name === 'replace') return [{ kind: 'progress', text: 'ファイルを作成しています…' }];
      return [{ kind: 'progress', text: 'ツールを実行しています…' }];
    }
    if (ev.type === 'result' && ev.status !== 'success') return [{ kind: 'error', message: ev.error?.message ?? ev.message ?? ev.status ?? 'unknown error' }];
    if (ev.type === 'error') return [{ kind: 'error', message: ev.message ?? ev.error?.message ?? 'unknown error' }];
    return [];
  },
};

function parse(line: string): GeminiEvent | undefined {
  try {
    const v = JSON.parse(line) as unknown;
    return typeof v === 'object' && v !== null ? (v as GeminiEvent) : undefined;
  } catch {
    return undefined;
  }
}
