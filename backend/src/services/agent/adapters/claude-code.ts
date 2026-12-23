import path from 'node:path';
import { skillFromCommand } from '../../route.service';
import { AGENT_HOME } from '../agent-workspace';
import { commonEnv, type CliAdapter, type CliContext, type CliEvent } from '../cli-runner';

/**
 * Claude Code の設定(`permissions.deny` だけ)。ウェブ取得・検索を拒否する。
 * Claude Code のサンドボックスは使わない(依存がなければ警告だけで続行するため。管理画面の注意で扱う)。
 */
export const CLAUDE_SETTINGS = JSON.stringify({ permissions: { deny: ['WebFetch', 'WebSearch'] } });

/** 許可する組み込みのツール(これ以外と、登録外の SKILL は確認せず拒否する) */
const ALLOWED_TOOLS = ['Bash', 'Read', 'Glob', 'Grep', 'Write', 'Edit'];

/** サブエージェントを呼ぶツール(Claude Code の版によって Agent か Task) */
const SUBAGENT_TOOLS = ['Agent', 'Task'];

interface ClaudeBlock {
  type?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: { command?: string; skill?: string; file_path?: string; subagent_type?: string };
}

interface ClaudeEvent {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  message?: { content?: unknown };
}

export const claudeCodeAdapter: CliAdapter = {
  id: 'claude-code',
  label: 'Claude Code',
  viaProxy: true,
  configFiles: () => ({ 'settings.json': CLAUDE_SETTINGS }),
  invocation({ s, input, workspace, llm }: CliContext) {
    const home = input.configHome ?? path.join(input.runDir, AGENT_HOME);
    return {
      command: s.agent.claudePath,
      args: [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--model',
        input.model,
        '--settings',
        CLAUDE_SETTINGS,
        // 利用者・ローカルの設定を読まず、プロジェクト(実行ディレクトリ)の `.claude/skills` だけを読む
        '--setting-sources',
        'project',
        '--permission-mode',
        'dontAsk',
        '--allowedTools',
        ...ALLOWED_TOOLS,
        ...(input.skills ?? []).map((name) => `Skill(${name})`),
        // サブエージェントを置いたときだけ、呼び出すツールも許可する(版によってツール名が違うため両方)
        ...(input.subagents?.length ? SUBAGENT_TOOLS : []),
        '--disallowedTools',
        'WebFetch',
        'WebSearch',
        // 作業ディレクトリの knowledge/<名前> はリンクのため、実体のディレクトリも読めるようにする
        ...[...workspace.knowledgeDirs(input.knowledge), ...(input.extraDirs ?? []), ...(input.readDirs ?? [])].flatMap((dir) => ['--add-dir', dir]),
        '--no-session-persistence',
      ],
      env: {
        ...commonEnv(workspace),
        CLAUDE_CONFIG_DIR: home,
        ANTHROPIC_BASE_URL: llm.root,
        ANTHROPIC_AUTH_TOKEN: llm.key,
        // 内部の補助の呼び出しも同じ接続先・モデルに向ける
        ANTHROPIC_DEFAULT_HAIKU_MODEL: input.model,
        ANTHROPIC_DEFAULT_SONNET_MODEL: input.model,
        ANTHROPIC_DEFAULT_OPUS_MODEL: input.model,
        CLAUDE_CODE_SUBAGENT_MODEL: input.model,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        DISABLE_AUTOUPDATER: '1',
      },
      stdin: input.prompt,
      cwd: input.runDir,
    };
  },
  parse(line, skills): CliEvent[] {
    let ev: ClaudeEvent;
    try {
      ev = JSON.parse(line) as ClaudeEvent;
    } catch {
      return [];
    }
    if (typeof ev !== 'object' || ev === null) return [];
    if (ev.type === 'result') {
      if (ev.is_error) return [{ kind: 'error', message: ev.result || ev.subtype || 'unknown error' }];
      return ev.result ? [{ kind: 'final', text: ev.result }] : [];
    }
    if (ev.type !== 'assistant' || !Array.isArray(ev.message?.content)) return [];
    const out: CliEvent[] = [];
    for (const b of ev.message.content as ClaudeBlock[]) {
      if (b.type === 'thinking' && b.thinking) {
        out.push({ kind: 'progress', text: '考えています…' }, { kind: 'thought', step: { kind: 'reasoning', text: b.thinking } });
      }
      if (b.type !== 'tool_use') continue;
      const input = b.input;
      if (SUBAGENT_TOOLS.includes(b.name ?? '')) {
        out.push({ kind: 'progress', text: 'サブエージェントを実行しています…' });
        out.push({ kind: 'subagent', id: b.id as string, name: input?.subagent_type || 'general-purpose' });
        continue;
      }
      if (b.name === 'Bash' && input?.command) {
        out.push({ kind: 'progress', text: 'スキルを実行しています…' }, { kind: 'thought', step: { kind: 'command', text: input.command } });
        const skill = skillFromCommand(input.command, skills);
        if (skill) out.push({ kind: 'skill', name: skill });
      } else if (b.name === 'Skill' && input?.skill) {
        out.push({ kind: 'progress', text: 'スキルを実行しています…' });
        if (skills.includes(input.skill)) out.push({ kind: 'skill', name: input.skill });
      } else if (b.name === 'Read' && input?.file_path) {
        const skill = skillFromCommand(input.file_path, skills);
        if (skill) out.push({ kind: 'skill', name: skill });
      } else if (b.name === 'Write' || b.name === 'Edit') {
        out.push({ kind: 'progress', text: 'ファイルを作成しています…' });
      } else {
        out.push({ kind: 'progress', text: 'ツールを実行しています…' });
      }
    }
    return out;
  },
};
