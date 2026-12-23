import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from 'node:child_process';
import fs from 'node:fs';
import type { AppSettings } from '../settings.service';
import { AgentError, type AgentRunInput, type AgentRunner, type AgentRunResult, type ThoughtStep } from './agent-runner';
import type { AgentWorkspace } from './agent-workspace';
import type { LlmEndpoints, LlmProxy, ProxyLease } from './llm-proxy';
import { apiFormat, serverRoot, type AgentRunnerKind } from './runner-info';

export type SpawnFn = (cmd: string, args: string[], opts: SpawnOptionsWithoutStdio) => ChildProcessWithoutNullStreams;

/**
 * サーバに指定があれば CLI へそのまま渡す、プロキシ・証明書の環境変数(名前が決まっているものだけ)。
 * 閉域・社内プロキシ経由の接続先へ CLI が届くために必要。これ以外のサーバの環境変数は渡さない。
 */
export const PROXY_ENV_KEYS: readonly string[] = [
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'SSL_CERT_FILE',
  'NODE_EXTRA_CA_CERTS',
];

/**
 * すべての CLI に渡す環境変数(PATH・HOME・LANG・rg の設定と、サーバに指定があるプロキシ・証明書の変数)。
 *
 * @param workspace - HOME(`DATA_DIR/agent/home`)の元
 * @returns 環境変数
 */
export function commonEnv(workspace: AgentWorkspace): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: workspace.homeDir,
    LANG: process.env.LANG ?? 'C.UTF-8',
    RIPGREP_CONFIG_PATH: workspace.ripgrepConfig,
  };
  for (const key of PROXY_ENV_KEYS) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

/**
 * 中継(ループバック)への接続がプロキシを通らないよう、NO_PROXY にループバックを足す。
 *
 * @param env - CLI の環境変数
 * @param host - 中継のホスト(HOST に具体的なアドレスを指定した場合は、そのアドレスも通さない)
 * @returns NO_PROXY・no_proxy にループバックと中継のホストを加えた環境変数
 */
export function withLoopbackNoProxy(env: NodeJS.ProcessEnv, host: string): NodeJS.ProcessEnv {
  const add = (v: string | undefined): string => (v ? `${v},` : '') + `127.0.0.1,localhost,::1,${host}`;
  return { ...env, NO_PROXY: add(env.NO_PROXY), no_proxy: add(env.no_proxy) };
}

/** アダプタが CLI の起動を組み立てるための材料 */
export interface CliContext {
  s: AppSettings;
  input: AgentRunInput;
  workspace: AgentWorkspace;
  /** CLI に渡す接続先とキー(`viaProxy` のアダプタは Knowledge Compass の中継と使い捨てトークン。それ以外は設定のまま) */
  llm: LlmEndpoints;
}

export interface CliInvocation {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  /** 標準入力に渡す内容(null は渡さない) */
  stdin: string | null;
  cwd: string;
  /** CLI が最終の回答を書き出すファイル(あれば、終了後に本文として最優先で読む) */
  finalFile?: string;
}

/** CLI の出力 1 行から読み取った事象 */
export type CliEvent =
  | { kind: 'progress'; text: string }
  | { kind: 'thought'; step: ThoughtStep }
  | { kind: 'skill'; name: string }
  /** サブエージェントの呼び出し(同じ id は 1 回と数える) */
  | { kind: 'subagent'; id: string; name: string }
  | { kind: 'text'; text: string }
  | { kind: 'final'; text: string }
  | { kind: 'error'; message: string };

export interface CliAdapter {
  readonly id: AgentRunnerKind;
  /** エラーの文言に使う名前(例: Codex) */
  readonly label: string;
  /**
   * 本物の API キーを CLI に渡さず、Knowledge Compass の中継(使い捨てトークン)を経由させるか。
   * シェルを実行できる CLI(OpenCode・Claude Code・Gemini CLI)は、環境変数のキーを読み出されうるため true にする
   */
  readonly viaProxy?: boolean;
  invocation(ctx: CliContext): CliInvocation;
  /** 出力に現れない事象を、終了時に実行ディレクトリから読む(Codex のサブエージェントの呼び出し) */
  collect?(input: AgentRunInput): CliEvent[];
  /** 出力 1 行を事象にする。JSON でない行・知らない型は空にする */
  parse(line: string, skills: string[]): CliEvent[];
  /** 秘密を含まない設定のひな形(設定の場所からの相対パス → 内容)。`AgentWorkspace.sync` が書き、実行のたびに実行ディレクトリへ写す */
  configFiles?(s: AppSettings): Record<string, string>;
  /** この行を読む前に、それまでの `text` を捨てるか(OpenCode: 最後の step_start 以降だけを本文にするため)。省略時は捨てない */
  readonly resetTextOn?: (line: string) => boolean;
}

/**
 * エージェント CLI を非対話で起動する共通のランナー(時間切れ・中止・終了処理・環境変数の絞り込み)。
 * CLI ごとの違い(引数・環境変数・出力の読み方)はアダプタが持つ。
 */
export class CliRunner implements AgentRunner {
  constructor(
    private readonly adapter: CliAdapter,
    protected readonly getSettings: () => AppSettings,
    protected readonly workspace: AgentWorkspace,
    private readonly proxy: LlmProxy,
    private readonly spawnFn: SpawnFn = nodeSpawn as SpawnFn,
    private readonly killGraceMs = 3000,
  ) {}

  run(input: AgentRunInput): Promise<AgentRunResult> {
    const s = this.getSettings();
    const { adapter } = this;
    const format = apiFormat(adapter.id, s.llm.provider);
    if (format === null) {
      return Promise.reject(new AgentError(`この実行方式では使えない接続先です: ${adapter.id} / ${s.llm.provider}`));
    }
    // 始める前に中止されていた実行には、後から中止の合図が届かないため、起動しない
    if (input.signal.aborted) return Promise.reject(new AgentError('処理が中断されました'));
    return new Promise<AgentRunResult>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams;
      let inv: CliInvocation;
      let lease: ProxyLease | undefined;
      try {
        lease = adapter.viaProxy ? this.proxy.issue(format, s.llm, s.llm.timeoutSec * 1000) : undefined;
        const llm = lease?.endpoints ?? { base: s.llm.baseUrl, root: serverRoot(s.llm.baseUrl), key: s.llm.apiKey || 'not-required' };
        inv = adapter.invocation({ s, input, workspace: this.workspace, llm });
        if (lease) inv.env = withLoopbackNoProxy(inv.env, new URL(lease.endpoints.base).hostname);
        child = this.spawnFn(inv.command, inv.args, { cwd: inv.cwd, env: inv.env });
      } catch (e) {
        lease?.release();
        reject(new AgentError(`${adapter.label} を起動できません: ${(e as Error).message}`));
        return;
      }

      let buffer = '';
      let stderr = '';
      let finalText = '';
      let text = '';
      let eventError = '';
      let settled = false;
      let timedOut = false;
      const notified = new Set<string>();
      const called = new Set<string>();
      const countSubagent = (ev: CliEvent): void => {
        if (ev.kind !== 'subagent' || called.has(ev.id)) return;
        called.add(ev.id);
        input.onSubagent?.(ev.name);
      };

      const finish = (err: Error | undefined, result?: string): void => {
        if (settled) return;
        settled = true;
        // 失敗・時間切れでも、呼び出した分は数える
        adapter.collect?.(input).forEach(countSubagent);
        lease?.release();
        clearTimeout(timer);
        input.signal.removeEventListener('abort', onAbort);
        if (err) reject(err);
        else resolve({ text: result as string });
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
        if (adapter.resetTextOn?.(line)) text = '';
        for (const ev of adapter.parse(line, input.skills ?? [])) {
          if (ev.kind === 'progress') input.onProgress(ev.text);
          else if (ev.kind === 'thought') input.onThought?.(ev.step);
          else if (ev.kind === 'subagent') countSubagent(ev);
          else if (ev.kind === 'skill') {
            if (input.onRoute && !notified.has(ev.name)) {
              notified.add(ev.name);
              input.onRoute(ev.name);
            }
          } else if (ev.kind === 'text') text += ev.text;
          else if (ev.kind === 'final') finalText = ev.text;
          else eventError = ev.message;
        }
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
      child.on('error', (e) => finish(new AgentError(`${adapter.label} を起動できません: ${e.message}`)));
      child.on('close', (code) => {
        handleLine(buffer);
        if (timedOut) return;
        const fileText = inv.finalFile && fs.existsSync(inv.finalFile) ? fs.readFileSync(inv.finalFile, 'utf8').trim() : '';
        const answer = fileText || finalText || text.trim();
        if (code === 0 && answer) {
          finish(undefined, answer);
          return;
        }
        const reason = eventError || stderr.trim().split('\n').slice(-3).join(' ') || `exit code ${code}`;
        finish(new AgentError(`AI の実行に失敗しました: ${reason}`));
      });

      input.onProgress('AI を起動しています…');
      child.stdin.on('error', () => undefined);
      child.stdin.end(inv.stdin ?? undefined);
    });
  }
}
