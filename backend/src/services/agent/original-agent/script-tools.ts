import fs from 'node:fs';
import path from 'node:path';
import { resolveWithin } from '../../safe-path';
import { PROXY_ENV_KEYS } from '../cli-runner';
import { AGENT_HOME } from '../agent-workspace';
import { MAX_SCRIPT_OUTPUT_BYTES, runScript } from './script-runner';
import { ArgError, clip, ToolError, type OriginalAgentTool } from './tools';

/** 1 回の回答で実行できるスクリプトの回数 */
export const MAX_SCRIPT_RUNS = 20;
/** スクリプト 1 回の最大の時間(ミリ秒)。LLM のタイムアウトを超えない */
export const MAX_SCRIPT_MS = 60_000;
const MAX_ARGS = 20;
const MAX_ARG_CHARS = 1000;

/** 拡張子 → インタプリタ */
const INTERPRETERS: Record<string, () => string> = {
  '.py': () => 'python3',
  '.sh': () => 'bash',
  '.js': () => process.execPath,
  '.mjs': () => process.execPath,
};

export interface ScriptToolOptions {
  /** ファイル出力が有効か(有効なときだけ出力先を環境変数で知らせる) */
  fileOutput: boolean;
  /** LLM のタイムアウト(秒) */
  timeoutSec: number;
}

/**
 * スクリプトに渡す環境変数を作る(API キー・サーバの秘密は渡さない)。
 *
 * @param runDir - 実行ディレクトリ
 * @param outputDir - 出力先(ファイル出力が有効なときだけ知らせる)
 * @param fileOutput - ファイル出力が有効か
 * @returns 環境変数
 */
export function scriptEnv(runDir: string, outputDir: string, fileOutput: boolean): Record<string, string> {
  const home = path.join(runDir, AGENT_HOME);
  const env: Record<string, string> = { PATH: process.env['PATH'] ?? '', LANG: process.env['LANG'] ?? 'C.UTF-8', HOME: home, TMPDIR: path.join(home, 'tmp') };
  for (const key of PROXY_ENV_KEYS) if (process.env[key] !== undefined) env[key] = process.env[key] as string;
  if (fileOutput) env['ORIGINAL_AGENT_OUTPUT_DIR'] = outputDir;
  return env;
}

/**
 * `run_script` ツールを作る(1 回の回答ごとに作り、実行回数を数える)。
 *
 * @param opts - 設定から決まる条件
 * @returns ツールの一覧(1 つ)
 */
export function scriptTools(opts: ScriptToolOptions): OriginalAgentTool[] {
  let runs = 0;
  const tool: OriginalAgentTool = {
    def: {
      type: 'function',
      function: {
        name: 'run_script',
        description:
          '登録された SKILL のディレクトリの中にあるスクリプト(.py・.sh・.js・.mjs)を実行する。シェルは通さず、args は引数の配列。結果は終了コード・標準出力・標準エラー',
        parameters: {
          type: 'object',
          properties: {
            skill: { type: 'string', description: 'SKILL の名前' },
            script: { type: 'string', description: 'SKILL 内のスクリプトの相対パス' },
            args: { type: 'array', items: { type: 'string' }, description: `引数(最大 ${MAX_ARGS} 個)` },
          },
          required: ['skill', 'script'],
        },
      },
    },
    async run(args, ctx) {
      const skill = args['skill'];
      const script = args['script'];
      if (typeof skill !== 'string' || typeof script !== 'string' || !skill || !script) throw new ArgError('引数 skill と script が必要です');
      const list = args['args'] ?? [];
      if (!Array.isArray(list) || list.some((a) => typeof a !== 'string')) throw new ArgError('引数 args は文字列の配列で指定してください');
      if (list.length > MAX_ARGS) throw new ToolError(`args は ${MAX_ARGS} 個までです`);
      if ((list as string[]).some((a) => a.length > MAX_ARG_CHARS || a.includes('\0')))
        throw new ToolError(`args の各要素は ${MAX_ARG_CHARS} 文字まで・NUL は使えません`);
      if (!ctx.skills.includes(skill)) throw new ToolError(`SKILL「${skill}」はありません。使える SKILL: ${ctx.skills.join('、') || '(なし)'}`);
      if (ctx.noScripts?.includes(skill)) throw new ToolError(`SKILL「${skill}」はナレッジのフォルダのものなので、スクリプトは実行できません`);
      const interpreter = INTERPRETERS[path.extname(script).toLowerCase()];
      if (!interpreter) throw new ToolError('実行できるのは .py・.sh・.js・.mjs のスクリプトだけです');
      // 実行専用の SKILL の写しの中の、通常のファイルだけ(リンクで外を指すもの・隠しファイルは拒否)
      let file: string;
      try {
        file = resolveWithin(path.join(ctx.runDir, '.agents', 'skills', skill), script);
      } catch {
        // resolveWithin は、規則に違反するパス・存在しないパス・外を指すリンクを AppError にする
        throw new ToolError('スクリプトが見つからないか、指定できないパスです');
      }
      if (!fs.statSync(file).isFile()) throw new ToolError('スクリプトはファイルではありません');
      if (runs >= MAX_SCRIPT_RUNS) throw new ToolError(`1 回の回答で実行できるスクリプトは ${MAX_SCRIPT_RUNS} 回までです`);
      runs++;
      fs.mkdirSync(path.join(ctx.runDir, AGENT_HOME, 'tmp'), { recursive: true });
      const r = await runScript({
        command: interpreter(),
        args: [file, ...(list as string[])],
        cwd: ctx.runDir,
        env: scriptEnv(ctx.runDir, ctx.outputDir, opts.fileOutput),
        timeoutMs: Math.min(MAX_SCRIPT_MS, opts.timeoutSec * 1000),
        signal: ctx.signal,
      });
      ctx.audit?.('script_run', { skill, script, args: list, exitCode: r.exitCode, durationMs: r.durationMs, ...(r.stopped ? { stopped: r.stopped } : {}) });
      const note = {
        timeout: '(時間切れで止めました)',
        aborted: '(中止されました)',
        output: `(出力が ${MAX_SCRIPT_OUTPUT_BYTES / 1024}KB を超えたため止めました。以降は省略)`,
      };
      return clip(`exit code: ${r.exitCode ?? '(なし)'}${r.stopped ? ` ${note[r.stopped]}` : ''}\n--- stdout ---\n${r.stdout}\n--- stderr ---\n${r.stderr}`);
    },
  };
  return [tool];
}
