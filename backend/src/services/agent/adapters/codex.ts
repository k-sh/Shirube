import path from 'node:path';
import { skillFromCommand } from '../../route.service';
import type { AppSettings } from '../../settings.service';
import { commonEnv, type CliAdapter, type CliContext, type CliEvent } from '../cli-runner';
import type { AgentWorkspace } from '../agent-workspace';

interface CodexEvent {
  type?: string;
  item?: { type?: string; text?: string; command?: string };
  message?: string;
  error?: { message?: string };
}

const PROGRESS: Record<string, string> = {
  reasoning: '考えています…',
  command_execution: 'スキルを実行しています…',
  file_change: 'ファイルを作成しています…',
  mcp_tool_call: 'ツールを実行しています…',
  todo_list: '手順を計画しています…',
};

/**
 * `codex exec` の引数。
 *
 * @param s - 設定
 * @param runDir - 実行ディレクトリ
 * @param lastFile - 最終の回答を書き出すファイル
 * @param model - モデル
 * @returns 引数(プロンプトは標準入力)
 */
export function codexArgs(s: AppSettings, runDir: string, lastFile: string, model: string): string[] {
  return ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', s.agent.sandbox, '-C', runDir, '-m', model, '-o', lastFile, '-'];
}

/**
 * Codex に渡す環境変数。
 *
 * @param s - 設定
 * @param workspace - 作業場所
 * @param codexHome - CODEX_HOME(試し実行で差し替える)
 * @returns 環境変数
 */
export function codexEnv(s: AppSettings, workspace: AgentWorkspace, codexHome: string = workspace.codexHome): NodeJS.ProcessEnv {
  const env = { ...commonEnv(workspace), CODEX_HOME: codexHome };
  // OpenAI の API(組み込みの接続先)は CODEX_API_KEY だけを読む(OPENAI_API_KEY は読まれない)
  if (s.llm.provider === 'openai') return { ...env, CODEX_API_KEY: s.llm.apiKey };
  // Ollama などキー不要の接続先でも env_key は必須のためダミー値を入れる
  return { ...env, QA_LLM_API_KEY: s.llm.apiKey || 'not-required' };
}

export const codexAdapter: CliAdapter = {
  id: 'codex',
  label: 'Codex',
  invocation({ s, input, workspace }: CliContext) {
    const lastFile = path.join(input.runDir, '.last-message.txt');
    return {
      command: s.agent.codexPath,
      args: codexArgs(s, input.runDir, lastFile, input.model),
      env: codexEnv(s, workspace, input.configHome),
      stdin: input.prompt,
      cwd: input.runDir,
      finalFile: lastFile,
    };
  },
  parse(line, skills): CliEvent[] {
    let ev: CodexEvent;
    try {
      ev = JSON.parse(line) as CodexEvent;
    } catch {
      return [];
    }
    const out: CliEvent[] = [];
    const itemType = ev.item?.type ?? '';
    const text = ev.item?.text;
    const command = ev.item?.command;
    if (ev.type === 'item.started' && PROGRESS[itemType]) out.push({ kind: 'progress', text: PROGRESS[itemType] });
    // 思考の過程: 思考の要約は完了時に本文がそろう。コマンドは実行の開始時に知らせる
    if (ev.type === 'item.completed' && itemType === 'reasoning' && text) out.push({ kind: 'thought', step: { kind: 'reasoning', text } });
    if (ev.type === 'item.started' && itemType === 'command_execution' && command) {
      out.push({ kind: 'thought', step: { kind: 'command', text: command } });
      const skill = skillFromCommand(command, skills);
      if (skill) out.push({ kind: 'skill', name: skill });
    }
    if (ev.type === 'item.completed' && itemType === 'agent_message' && text) out.push({ kind: 'final', text });
    if (ev.type === 'error' || ev.type === 'turn.failed') out.push({ kind: 'error', message: ev.message ?? ev.error?.message ?? 'unknown error' });
    return out;
  },
};
