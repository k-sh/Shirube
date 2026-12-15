import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings } from '../settings.service';
import { AgentError, type AgentRunInput, type AgentRunner, type AgentRunResult } from './agent-runner';
import type { AgentWorkspace } from './agent-workspace';
import { skillFromCommand } from '../route.service';

export type SpawnFn = (cmd: string, args: string[], opts: SpawnOptionsWithoutStdio) => ChildProcessWithoutNullStreams;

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
 * Codex CLI(`codex exec --json`)を非対話で起動するランナー。
 * サーバの秘密情報を渡さないよう、環境変数は最小限に絞る。
 */
export class CodexRunner implements AgentRunner {
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly workspace: AgentWorkspace,
    private readonly spawnFn: SpawnFn = nodeSpawn as SpawnFn,
    private readonly killGraceMs = 3000,
  ) {}

  buildArgs(s: AppSettings, runDir: string, lastFile: string, model: string): string[] {
    return ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', s.agent.sandbox, '-C', runDir, '-m', model, '-o', lastFile, '-'];
  }

  buildEnv(s: AppSettings, codexHome: string = this.workspace.codexHome): NodeJS.ProcessEnv {
    return {
      PATH: process.env.PATH,
      HOME: this.workspace.homeDir,
      CODEX_HOME: codexHome,
      LANG: process.env.LANG ?? 'C.UTF-8',
      // Ollama などキー不要の接続先でも env_key は必須のためダミー値を入れる
      QA_LLM_API_KEY: s.llm.apiKey || 'not-required',
    };
  }

  run(input: AgentRunInput): Promise<AgentRunResult> {
    const s = this.getSettings();
    const lastFile = path.join(input.runDir, '.last-message.txt');
    return new Promise<AgentRunResult>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams;
      try {
        child = this.spawnFn(s.agent.codexPath, this.buildArgs(s, input.runDir, lastFile, input.model), {
          cwd: input.runDir,
          env: this.buildEnv(s, input.codexHome),
        });
      } catch (e) {
        reject(new AgentError(`Codex を起動できません: ${(e as Error).message}`));
        return;
      }

      let buffer = '';
      let stderr = '';
      let lastAgentMessage = '';
      let eventError = '';
      let settled = false;
      let timedOut = false;
      const notified = new Set<string>();

      const finish = (err: Error | undefined, text?: string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        input.signal.removeEventListener('abort', onAbort);
        if (err) reject(err);
        else resolve({ text: text as string });
      };
      const kill = (): void => {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), this.killGraceMs).unref();
      };
      const onAbort = (): void => {
        kill();
        finish(new AgentError('処理が中断されました'));
      };
      const timer = setTimeout(() => {
        timedOut = true;
        kill();
        finish(new AgentError(`AI の応答がタイムアウトしました(${s.llm.timeoutSec} 秒)`));
      }, s.llm.timeoutSec * 1000);
      input.signal.addEventListener('abort', onAbort);

      const handleLine = (line: string): void => {
        // 終わった後(時間切れ・中止の後に残りが届いた場合)は、進捗・思考の過程を知らせない
        if (settled || !line.trim()) return;
        let ev: CodexEvent;
        try {
          ev = JSON.parse(line) as CodexEvent;
        } catch {
          return;
        }
        const itemType = ev.item?.type ?? '';
        if (ev.type === 'item.started' && PROGRESS[itemType]) input.onProgress(PROGRESS[itemType]);
        // 思考の過程: 思考の要約は完了時に本文がそろう。コマンドは実行の開始時に知らせる
        if (ev.type === 'item.completed' && itemType === 'reasoning' && ev.item?.text) input.onThought?.({ kind: 'reasoning', text: ev.item.text });
        if (ev.type === 'item.started' && itemType === 'command_execution' && ev.item?.command) input.onThought?.({ kind: 'command', text: ev.item.command });
        if (ev.type === 'item.started' && itemType === 'command_execution' && ev.item?.command && input.onRoute) {
          const skill = skillFromCommand(ev.item.command, input.skills ?? []);
          if (skill && !notified.has(skill)) {
            notified.add(skill);
            input.onRoute(skill);
          }
        }
        if (ev.type === 'item.completed' && itemType === 'agent_message' && ev.item?.text) lastAgentMessage = ev.item.text;
        if (ev.type === 'error' || ev.type === 'turn.failed') eventError = ev.message ?? ev.error?.message ?? 'unknown error';
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop() as string;
        lines.forEach(handleLine);
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-4000);
      });
      child.on('error', (e) => finish(new AgentError(`Codex を起動できません: ${e.message}`)));
      child.on('close', (code) => {
        handleLine(buffer);
        if (timedOut) return;
        const fileText = fs.existsSync(lastFile) ? fs.readFileSync(lastFile, 'utf8').trim() : '';
        const text = fileText || lastAgentMessage;
        if (code === 0 && text) {
          finish(undefined, text);
          return;
        }
        const reason = eventError || stderr.trim().split('\n').slice(-3).join(' ') || `exit code ${code}`;
        finish(new AgentError(`AI の実行に失敗しました: ${reason}`));
      });

      input.onProgress('AI を起動しています…');
      child.stdin.on('error', () => undefined);
      child.stdin.end(input.prompt);
    });
  }
}
