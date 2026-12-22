import { spawn } from 'node:child_process';

/** 標準出力・標準エラーの合計の上限(バイト) */
export const MAX_SCRIPT_OUTPUT_BYTES = 100 * 1024;

export interface ScriptRunOptions {
  /** 実行するインタプリタ */
  command: string;
  /** インタプリタの引数(スクリプトの実パスと、モデルが指定した引数) */
  args: string[];
  cwd: string;
  env: Record<string, string>;
  /** 標準入力に渡す文字列(省略時は標準入力なし) */
  input?: string;
  timeoutMs: number;
  signal: AbortSignal;
}

export interface ScriptRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** 止めた理由(正常に終わったときは undefined) */
  stopped?: 'timeout' | 'aborted' | 'output';
  durationMs: number;
}

/**
 * スクリプトを実行する(シェルを通さない)。時間切れ・中止・出力の上限では、子のプロセスも含めたプロセスグループを止める。
 *
 * @param o - 実行の条件
 * @returns 終了コード・出力・止めた理由
 */
export function runScript(o: ScriptRunOptions): Promise<ScriptRunResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let stopped: ScriptRunResult['stopped'];
    let done = false;
    const child = spawn(o.command, o.args, {
      cwd: o.cwd,
      env: o.env,
      shell: false,
      detached: true,
      stdio: [o.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    // 標準入力を読まずに終わるコマンドでは、書き込みが失敗する(EPIPE)。結果には影響しないので無視する
    child.stdin?.on('error', () => {});
    child.stdin?.end(o.input);
    const killGroup = (): void => {
      try {
        process.kill(-(child.pid as number), 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };
    const stop = (why: NonNullable<ScriptRunResult['stopped']>): void => {
      stopped ??= why;
      killGroup();
    };
    const timer = setTimeout(() => stop('timeout'), o.timeoutMs);
    const onAbort = (): void => stop('aborted');
    o.signal.addEventListener('abort', onAbort, { once: true });
    if (o.signal.aborted) onAbort();
    const collect = (into: Buffer[]) => (chunk: Buffer) => {
      const room = MAX_SCRIPT_OUTPUT_BYTES - size;
      into.push(chunk.subarray(0, Math.max(room, 0)));
      size += Math.min(chunk.length, Math.max(room, 0));
      if (chunk.length > room) stop('output');
    };
    child.stdout!.on('data', collect(out));
    child.stderr!.on('data', collect(err));
    const finish = (exitCode: number | null, extra = ''): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      o.signal.removeEventListener('abort', onAbort);
      // 子が出力を握ったまま残らないよう、終わったあともグループを片付ける
      killGroup();
      resolve({
        exitCode,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8') + extra,
        ...(stopped ? { stopped } : {}),
        durationMs: Date.now() - started,
      });
    };
    child.on('error', (e) => finish(null, `起動できません: ${e.message}`));
    child.on('close', (code) => finish(code));
  });
}
