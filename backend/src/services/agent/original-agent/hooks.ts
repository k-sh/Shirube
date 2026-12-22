import fs from 'node:fs';
import path from 'node:path';
import { AGENT_HOME } from '../agent-workspace';
import { parseHooks } from '../agent-extras';
import { runScript } from './script-runner';
import { scriptEnv } from './script-tools';

/** original-agent が実行するフックのイベント */
export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStop', 'Stop'] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

/** フック 1 回の最大の時間(ミリ秒) */
export const MAX_HOOK_MS = 60_000;
/** 止めた理由として使う標準エラーの最大の長さ(文字数) */
const MAX_REASON = 2000;

/** 正規化したフック 1 件 */
export interface HookDef {
  event: HookEvent;
  /** ツール名の正規表現(省略・空・`*` はすべて) */
  matcher: string;
  command: string;
  timeoutMs: number;
}

/** 小文字にしたイベント名 → イベント(Copilot の名前を含む) */
const EVENT_NAMES = new Map<string, HookEvent>([
  ...HOOK_EVENTS.map((e) => [e.toLowerCase(), e] as const),
  ['userpromptsubmitted', 'UserPromptSubmit'],
  ['agentstop', 'Stop'],
]);

type Entry = Record<string, unknown>;

function isEntry(v: unknown): v is Entry {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hookDef(event: HookEvent, matcher: unknown, h: Entry): HookDef | null {
  const command = typeof h['command'] === 'string' ? h['command'] : h['bash'];
  if (typeof command !== 'string' || !command.trim() || (h['type'] !== undefined && h['type'] !== 'command')) return null;
  const sec = Number(h['timeout'] ?? h['timeoutSec']);
  return {
    event,
    matcher: typeof matcher === 'string' ? matcher : '',
    command,
    timeoutMs: sec > 0 ? Math.min(sec * 1000, MAX_HOOK_MS) : MAX_HOOK_MS,
  };
}

/**
 * 3 つのディレクトリ構成のフックの JSON を、同じ形にする。
 * Claude Code・Codex は `{ matcher, hooks: [{ type, command }] }` の並び、Copilot は `{ type, bash }` の並び。
 *
 * @param contents - フックのファイルの内容(名前順)
 * @returns 実行するフック(読めないファイル・対応しないイベントや種類は除く)
 */
export function normalizeHooks(contents: string[]): HookDef[] {
  const out: HookDef[] = [];
  for (const content of contents) {
    const parsed = parseHooks(content);
    if (!parsed) continue;
    for (const [name, list] of Object.entries(parsed['hooks'] as Entry)) {
      const event = EVENT_NAMES.get(name.toLowerCase());
      if (!event || !Array.isArray(list)) continue;
      for (const item of list.filter(isEntry)) {
        const inner = Array.isArray(item['hooks']) ? item['hooks'].filter(isEntry) : [item];
        for (const h of inner) {
          const def = hookDef(event, item['matcher'], h);
          if (def) out.push(def);
        }
      }
    }
  }
  return out;
}

/**
 * `matcher` がツール名に合うかを調べる(正規表現として読めなければ、同じ文字列のときだけ合う)。
 *
 * @param matcher - フックの `matcher`
 * @param tool - ツール名
 * @returns 合えば true
 */
function matches(matcher: string, tool: string): boolean {
  if (matcher === '' || matcher === '*') return true;
  try {
    return new RegExp(`^(?:${matcher})$`).test(tool);
  } catch {
    return matcher === tool;
  }
}

export interface HookRunOptions {
  runDir: string;
  outputDir: string;
  fileOutput: boolean;
  signal: AbortSignal;
  /** 回答全体の締め切り(エポックミリ秒) */
  deadline: number;
  audit?: (action: string, detail: Record<string, unknown>) => void;
}

export interface HookResult {
  /** 終了コード 2 で止めた理由(止めないときは undefined) */
  blocked?: string;
  /** 終了コード 0 のフックの標準出力 */
  output: string;
}

/**
 * イベントに合うフックを順に実行する。終了コード 2 が出たら、そこで止める。
 * ほかの失敗(起動できない・時間切れ・2 以外の終了コード)は、監査ログに残して続ける。
 *
 * @param hooks - 実行するフック
 * @param event - イベント
 * @param payload - 標準入力に JSON で渡す内容(`hook_event_name`・`cwd` は加える)
 * @param opts - 実行の場所と制限
 * @returns 止めた理由と、標準出力
 */
export async function fireHooks(hooks: HookDef[], event: HookEvent, payload: Record<string, unknown>, opts: HookRunOptions): Promise<HookResult> {
  const tool = typeof payload['tool_name'] === 'string' ? payload['tool_name'] : null;
  const output: string[] = [];
  for (const h of hooks) {
    if (h.event !== event || (tool !== null && !matches(h.matcher, tool))) continue;
    const remaining = opts.deadline - Date.now();
    if (remaining <= 0 || opts.signal.aborted) break;
    fs.mkdirSync(path.join(opts.runDir, AGENT_HOME, 'tmp'), { recursive: true });
    const r = await runScript({
      command: 'bash',
      args: ['-c', h.command],
      cwd: opts.runDir,
      env: scriptEnv(opts.runDir, opts.outputDir, opts.fileOutput),
      input: JSON.stringify({ hook_event_name: event, cwd: opts.runDir, ...payload }),
      timeoutMs: Math.min(h.timeoutMs, remaining),
      signal: opts.signal,
    });
    opts.audit?.('hook_run', { event, command: h.command, exitCode: r.exitCode, durationMs: r.durationMs, ...(r.stopped ? { stopped: r.stopped } : {}) });
    if (r.exitCode === 2 && !r.stopped) {
      // 理由は利用者に見えることがあるため、実行ディレクトリの場所を除く
      const reason = r.stderr.replaceAll(path.resolve(opts.runDir), '.').trim().slice(0, MAX_REASON);
      return { blocked: reason || '(理由の出力はありません)', output: output.join('\n') };
    }
    if (r.exitCode === 0 && r.stdout.trim()) output.push(r.stdout.trim());
  }
  return { output: output.join('\n') };
}
