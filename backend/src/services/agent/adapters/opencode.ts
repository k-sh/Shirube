import fs from 'node:fs';
import path from 'node:path';
import { skillFromCommand } from '../../route.service';
import { AGENT_HOME } from '../agent-workspace';
import { commonEnv, type CliAdapter, type CliContext, type CliEvent } from '../cli-runner';

/** プロンプトを書き出すファイル(実行ディレクトリの中。引数の長さの上限を避けるため、`-f` で添付する) */
export const OPENCODE_PROMPT_FILE = '.prompt.md';
/** `opencode run` に渡す固定の依頼文(本当の質問は添付のファイルにある) */
export const OPENCODE_MESSAGE = '添付のファイル(.prompt.md)の指示に従って、質問に回答してください。';

/**
 * OpenCode の設定(`OPENCODE_CONFIG_CONTENT`)。API キーは環境変数の参照にして、設定の文字列に入れない。
 *
 * @param baseUrl - CLI が使うベース URL(Knowledge Compass の中継)
 * @param model - モデル
 * @param dirs - 実行ディレクトリの外で、読み書きを許すディレクトリ
 * @returns 設定の JSON 文字列
 */
export function opencodeConfig(baseUrl: string, model: string, dirs: string[] = []): string {
  return JSON.stringify({
    autoupdate: false,
    share: 'disabled',
    provider: {
      qa: {
        npm: '@ai-sdk/openai-compatible',
        name: 'qa',
        options: { baseURL: baseUrl, apiKey: '{env:QA_LLM_API_KEY}' },
        models: { [model]: { name: model } },
      },
    },
    permission: {
      edit: 'allow',
      bash: 'allow',
      webfetch: 'deny',
      ...(dirs.length ? { external_directory: Object.fromEntries(dirs.map((d) => [`${d}/**`, 'allow'])) } : {}),
    },
    tools: { webfetch: false, websearch: false },
  });
}

interface OpenCodeEvent {
  type?: string;
  part?: { text?: string; tool?: string; state?: { input?: { command?: string; name?: string; filePath?: string } } };
  error?: { name?: string; message?: string; data?: { message?: string } };
}

export const opencodeAdapter: CliAdapter = {
  id: 'opencode',
  label: 'OpenCode',
  viaProxy: true,
  invocation({ s, input, workspace, llm }: CliContext) {
    // 実行ごとの設定の場所(状態・キャッシュ・認証の情報を実行ごとに分ける)
    const home = input.configHome ?? path.join(input.runDir, AGENT_HOME);
    fs.writeFileSync(path.join(input.runDir, OPENCODE_PROMPT_FILE), input.prompt);
    return {
      command: s.agent.opencodePath,
      // メッセージを先に置く(-f は配列の引数で、後ろの位置引数を飲み込むため)
      args: [
        'run',
        OPENCODE_MESSAGE,
        '--format',
        'json',
        '-m',
        `qa/${input.model}`,
        '--dir',
        input.runDir,
        '--title',
        'knowledge-compass',
        '-f',
        OPENCODE_PROMPT_FILE,
      ],
      env: {
        ...commonEnv(workspace),
        OPENCODE_CONFIG_DIR: home,
        XDG_CONFIG_HOME: path.join(home, 'config'),
        XDG_DATA_HOME: path.join(home, 'data'),
        XDG_CACHE_HOME: path.join(home, 'cache'),
        XDG_STATE_HOME: path.join(home, 'state'),
        OPENCODE_CONFIG_CONTENT: opencodeConfig(llm.base, input.model, [...(input.extraDirs ?? []), ...(input.readDirs ?? [])]),
        // 本物のキーではなく、実行ごとの使い捨てトークン(Knowledge Compass の中継が本物のキーに差し替える)
        QA_LLM_API_KEY: llm.key,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        OPENCODE_DISABLE_MODELS_FETCH: '1',
        OPENCODE_DISABLE_EXTERNAL_SKILLS: '1',
        OPENCODE_DISABLE_CLAUDE_CODE: '1',
      },
      stdin: null,
      cwd: input.runDir,
    };
  },
  // 最後の step_start 以降の text だけを回答の本文にする(途中の工程の独り言を含めない)
  resetTextOn: (line) => parse(line)?.type === 'step_start',
  parse(line, skills): CliEvent[] {
    const ev = parse(line);
    if (!ev) return [];
    const part = ev.part;
    const out: CliEvent[] = [];
    if (ev.type === 'step_start') out.push({ kind: 'progress', text: '考えています…' });
    if (ev.type === 'reasoning' && part?.text) out.push({ kind: 'thought', step: { kind: 'reasoning', text: part.text } });
    if (ev.type === 'text' && part?.text) out.push({ kind: 'text', text: part.text });
    if (ev.type === 'tool_use') {
      const input = part?.state?.input;
      const command = part?.tool === 'bash' ? input?.command : undefined;
      if (command) {
        out.push({ kind: 'progress', text: 'スキルを実行しています…' }, { kind: 'thought', step: { kind: 'command', text: command } });
        const skill = skillFromCommand(command, skills);
        if (skill) out.push({ kind: 'skill', name: skill });
      } else if (part?.tool === 'skill' && input?.name) {
        out.push({ kind: 'progress', text: 'スキルを実行しています…' });
        if (skills.includes(input.name)) out.push({ kind: 'skill', name: input.name });
      } else if (part?.tool === 'read' && input?.filePath) {
        const skill = skillFromCommand(input.filePath, skills);
        if (skill) out.push({ kind: 'skill', name: skill });
      } else if (part?.tool === 'write' || part?.tool === 'edit') {
        out.push({ kind: 'progress', text: 'ファイルを作成しています…' });
      } else {
        out.push({ kind: 'progress', text: 'ツールを実行しています…' });
      }
    }
    if (ev.type === 'error') out.push({ kind: 'error', message: ev.error?.data?.message ?? ev.error?.message ?? ev.error?.name ?? 'unknown error' });
    return out;
  },
};

function parse(line: string): OpenCodeEvent | undefined {
  try {
    const v = JSON.parse(line) as unknown;
    return typeof v === 'object' && v !== null ? (v as OpenCodeEvent) : undefined;
  } catch {
    return undefined;
  }
}
