import { AGENTS_PREFIX, HOOKS_PREFIX, LAYOUTS, type AgentConfigLayout } from './agent-layout';
import type { LintFinding } from './agent-lint';

/** サブエージェントのファイル名(`<名前>.md` か `<名前>.toml`) */
export const AGENT_FILE_RE = /^[a-z0-9][a-z0-9-]{0,63}\.(md|toml)$/;
/** フックのファイル名(`<名前>.json`) */
export const HOOK_FILE_RE = /^[a-z0-9][a-z0-9-]{0,63}\.json$/;
/** サブエージェント・フックの 1 種類あたりのファイル数の上限 */
export const MAX_EXTRA_FILES = 100;

/** サブエージェント・フックの種類 */
export type ExtraKind = 'agent' | 'hook';

/**
 * 内部のパスから、サブエージェント・フックの種類とファイル名を読む。
 *
 * @param internal - 内部のパス
 * @returns 種類とファイル名(どちらでもなければ null)
 */
export function extraOf(internal: string): { kind: ExtraKind; file: string } | null {
  if (internal.startsWith(AGENTS_PREFIX)) return { kind: 'agent', file: internal.slice(AGENTS_PREFIX.length) };
  if (internal.startsWith(HOOKS_PREFIX)) return { kind: 'hook', file: internal.slice(HOOKS_PREFIX.length) };
  return null;
}

/**
 * ファイル名が規則に合うか。
 *
 * @param kind - 種類
 * @param file - ファイル名(ディレクトリを含まない)
 * @returns 合えば true
 */
export function validExtraFile(kind: ExtraKind, file: string): boolean {
  return (kind === 'agent' ? AGENT_FILE_RE : HOOK_FILE_RE).test(file);
}

/**
 * 名前(拡張子を除いたファイル名)を返す。
 *
 * @param file - ファイル名
 * @returns 名前
 */
export function extraName(file: string): string {
  return file.replace(/\.(md|toml|json)$/, '');
}

/**
 * サブエージェントの説明を読む(Markdown は YAML フロントマターの `description:`、TOML は `description = "…"`)。
 *
 * @param file - ファイル名
 * @param content - 内容
 * @returns 説明(なければ空)
 */
export function agentDescription(file: string, content: string): string {
  if (file.endsWith('.toml')) {
    const m = /^description\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/m.exec(content);
    return (m?.[1] ?? m?.[2] ?? '').replace(/\\"/g, '"').trim();
  }
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  const m = fm ? /^description:\s*(.*)$/m.exec(fm[1]) : null;
  return (m?.[1] ?? '').replace(/^["']|["']$/g, '').trim();
}

/**
 * サブエージェントのファイル内の名前を読む(CLI はこの名前で呼び出しを報告する)。
 *
 * @param file - ファイル名
 * @param content - 内容
 * @returns 名前(なければ空)
 */
export function agentDeclaredName(file: string, content: string): string {
  if (file.endsWith('.toml')) {
    const m = /^name\s*=\s*(?:"([^"]*)"|'([^']*)')/m.exec(content);
    return (m?.[1] ?? m?.[2] ?? '').trim();
  }
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  const m = fm ? /^name:[ \t]*(.*)$/m.exec(fm[1]) : null;
  return (m?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
}

/**
 * サブエージェントへの指示の本文を読む(Markdown はフロントマターより後、TOML は `developer_instructions`)。
 *
 * @param file - ファイル名
 * @param content - 内容
 * @returns 指示(読めなければ空)
 */
export function agentInstructions(file: string, content: string): string {
  if (!file.endsWith('.toml')) return content.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trim();
  const m = /^developer_instructions\s*=\s*(?:"""([\s\S]*?)"""|'''([\s\S]*?)'''|"((?:[^"\\\n]|\\.)*)"|'([^'\n]*)')/m.exec(content);
  if (!m) return '';
  const basic = m[1] ?? m[3];
  const text = basic === undefined ? ((m[2] ?? m[4]) as string) : basic.replace(/\\(["\\nt])/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
  return text.trim();
}

/** original-agent が実行するフックのイベント */
export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStop', 'Stop'] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

/** 小文字にしたイベント名 → イベント(Copilot の名前を含む) */
export const HOOK_EVENT_NAMES = new Map<string, HookEvent>([
  ...HOOK_EVENTS.map((e) => [e.toLowerCase(), e] as const),
  ['userpromptsubmitted', 'UserPromptSubmit'],
  ['agentstop', 'Stop'],
]);

/** original-agent のツール名(フックの `matcher` の点検に使う) */
export const ORIGINAL_AGENT_TOOLS = [
  'read_skill',
  'search_knowledge',
  'read_file',
  'list_files',
  'read_attachment',
  'write_file',
  'create_excel',
  'run_script',
  'call_subagent',
];

/**
 * フックの `matcher` が名前に合うかを調べる(正規表現として読めなければ、同じ文字列のときだけ合う)。
 *
 * @param matcher - フックの `matcher`(空・`*` はすべて)
 * @param name - ツール名かサブエージェントの名前
 * @returns 合えば true
 */
export function matchesHook(matcher: string, name: string): boolean {
  if (matcher === '' || matcher === '*') return true;
  try {
    return new RegExp(`^(?:${matcher})$`).test(name);
  } catch {
    return matcher === name;
  }
}

/**
 * original-agent では実行されないイベントと `matcher` を指摘する。
 *
 * @param hooks - フックの JSON の `hooks`
 * @returns 指摘
 */
function lintForOriginalAgent(hooks: Record<string, unknown>): LintFinding[] {
  const out: LintFinding[] = [];
  for (const [name, list] of Object.entries(hooks)) {
    const event = HOOK_EVENT_NAMES.get(name.toLowerCase());
    if (!event) {
      out.push(finding('warning', 'hook-unsupported', `original-agent は ${name} のフックを実行しません`));
      continue;
    }
    if ((event !== 'PreToolUse' && event !== 'PostToolUse') || !Array.isArray(list)) continue;
    for (const item of list) {
      const matcher = (item as { matcher?: unknown } | null)?.matcher;
      if (typeof matcher === 'string' && !ORIGINAL_AGENT_TOOLS.some((t) => matchesHook(matcher, t)))
        out.push(finding('warning', 'hook-matcher', `matcher「${matcher}」は original-agent のどのツール名にも合わないため、このフックは実行されません`));
    }
  }
  return out;
}

/**
 * フックの JSON を読む(ルートに `hooks` のオブジェクトがあるもの)。
 *
 * @param content - 内容
 * @returns ルートのオブジェクト(読めない・形が違うときは null)
 */
export function parseHooks(content: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(content) as unknown;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const hooks = (v as Record<string, unknown>).hooks;
    return typeof hooks === 'object' && hooks !== null && !Array.isArray(hooks) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * フックのファイルを、イベントごとの配列を連結して 1 つにまとめる。
 * ルートのキーは `version` だけ最初のファイルのものを使い、ほかは持ち込まない。読めないファイルは除く。
 *
 * @param contents - フックのファイルの内容(名前順)
 * @param base - 既にある設定(`hooks` だけを差し替え、ほかのキーは残す。なければ null)
 * @returns まとめた JSON(使えるフックがなければ null)
 */
export function mergeHooks(contents: string[], base: Record<string, unknown> | null = null): string | null {
  const parsed = contents.map(parseHooks).filter((p): p is Record<string, unknown> => p !== null);
  if (parsed.length === 0) return null;
  const hooks = new Map<string, unknown[]>();
  for (const p of parsed) {
    for (const [event, list] of Object.entries(p.hooks as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      hooks.set(event, [...(hooks.get(event) ?? []), ...list]);
    }
  }
  // 最初のファイルから取るのは version だけ(権限・環境変数などの設定は持ち込ませない)
  const rest = 'version' in parsed[0] ? { version: parsed[0].version } : {};
  return JSON.stringify({ ...(base ?? {}), ...rest, hooks: Object.fromEntries(hooks) }, null, 2);
}

/**
 * 点検の指摘を作る。
 *
 * @param level - 重さ
 * @param rule - 規則の名前
 * @param message - 画面に出す説明
 * @param line - 行(ファイル全体の指摘は null)
 * @returns 指摘
 */
function finding(level: LintFinding['level'], rule: string, message: string, line: number | null = null): LintFinding {
  return { level, rule, message, line };
}

/**
 * サブエージェント・フックのファイルを点検する。
 *
 * @param kind - 種類
 * @param file - ファイル名
 * @param content - 内容
 * @param layout - 今のディレクトリ構成
 * @param runner - 今の実行方式
 * @returns 指摘
 */
export function lintExtra(kind: ExtraKind, file: string, content: string, layout: AgentConfigLayout, runner: string): LintFinding[] {
  const out: LintFinding[] = [];
  const l = LAYOUTS[layout];
  if (kind === 'agent') {
    const toml = file.endsWith('.toml');
    if (toml !== (l.agentExt === '.toml'))
      out.push(
        finding('warning', 'agent-format', `この構成では、サブエージェントは ${l.agentExt} の形式で書きます(今のファイルは ${toml ? '.toml' : '.md'} です)`),
      );
    if (toml) {
      for (const key of ['name', 'description', 'developer_instructions']) {
        if (!new RegExp(`^${key}\\s*=`, 'm').test(content)) out.push(finding('error', 'agent-required', `TOML に ${key} がありません`));
      }
    } else {
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
      if (!fm) out.push(finding('error', 'agent-required', '先頭に YAML フロントマター(--- で囲んだ name と description)がありません', 1));
      else {
        for (const key of ['name', 'description']) {
          if (!new RegExp(`^${key}:\\s*\\S`, 'm').test(fm[1])) out.push(finding('error', 'agent-required', `フロントマターに ${key} がありません`, 1));
        }
        const name = /^name:\s*(.*)$/m.exec(fm[1])?.[1]?.trim();
        if (name && name !== extraName(file)) out.push(finding('warning', 'agent-name', `name(${name})がファイル名(${extraName(file)})と違います`, 1));
        if (!content.slice(fm[0].length).trim()) out.push(finding('warning', 'agent-body', '本文(サブエージェントへの指示)がありません'));
      }
    }
  } else {
    const parsed = parseHooks(content);
    if (parsed === null)
      out.push(finding('error', 'hook-format', 'JSON として読めないか、ルートに hooks のオブジェクトがありません。このファイルは実行のときにまとめられません'));
    else if (runner === 'original-agent') out.push(...lintForOriginalAgent(parsed['hooks'] as Record<string, unknown>));
  }
  if (runner !== l.runner && runner !== 'original-agent') {
    out.push(
      finding(
        'info',
        'runner-mismatch',
        `この実行方式(${runner})では、${kind === 'agent' ? 'サブエージェント' : 'フック'}は使われません(${layout} の構成のものです)`,
      ),
    );
  }
  return out;
}
