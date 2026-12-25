import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../../errors';
import type { ToolDef } from '../../llm-client';
import type { KnowledgeService } from '../../knowledge.service';
import { resolveWithin } from '../../safe-path';
import type { SearchService } from '../../search/search.service';
import type { SearchParams, SearchResult } from '../../search/search-core';

/** ツールの結果 1 件の最大の文字数(超えた分は切り詰める) */
export const MAX_TOOL_RESULT_CHARS = 20_000;
/** `read_file` が 1 回で返す最大の行数 */
export const MAX_READ_LINES = 400;
/** `list_files` が返す最大の件数 */
export const MAX_LIST_ENTRIES = 200;
/** `search_knowledge` の結果に載せる最大のファイル数 */
export const MAX_SEARCH_FILES = 50;
/** `search_knowledge` の結果で 1 ファイルに載せる最大の一致行数 */
export const MAX_SEARCH_LINES_PER_FILE = 10;
/** `read_skill` で見せる SKILL 内のファイルの最大の数 */
const MAX_SKILL_FILES = 50;
/** `read_skill`・`read_attachment` が読むファイルの最大のサイズ(バイト) */
const MAX_READ_BYTES = 1_000_000;
/** 添付ファイルを読める拡張子 */
const TEXT_EXT = new Set(['.txt', '.md', '.csv', '.json', '.log', '.yaml', '.yml', '.xml']);

/** ツールを実行する場所の情報 */
export interface ToolContext {
  /** 実行ディレクトリ(`.agents/skills`・`attachments/` を含む) */
  runDir: string;
  /** 添付ファイルを置いた場所(省略時は実行ディレクトリの `attachments/`) */
  attachmentsDir?: string;
  /** AI に渡した SKILL の名前 */
  skills: string[];
  /** 調べるナレッジ(省略時はすべて) */
  allowed?: string[];
  /** スクリプトを実行させない SKILL */
  noScripts?: string[];
  /** 添付ファイルの名前 */
  attachments: string[];
  /** 生成ファイルの出力先(ファイル出力のツールだけが書く) */
  outputDir: string;
  knowledge: KnowledgeService;
  search: SearchService;
  signal: AbortSignal;
  /** 監査ログに残す関数(スクリプトの実行) */
  audit?: (action: string, detail: Record<string, unknown>) => void;
}

/** モデルに返す形の失敗(結果の文として返す。実行は続く) */
export class ToolError extends Error {}

/** 引数の誤り(必須の欠け・型の違い)。ツールの呼び出しの形の誤りとして数える */
export class ArgError extends ToolError {}

export interface OriginalAgentTool {
  def: ToolDef;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
}

/**
 * 結果の長さを上限に収める。
 *
 * @param text - 結果
 * @param max - 最大の文字数
 * @returns 収まっていればそのまま、超えていれば先頭の `max` 文字と省略の注記
 */
export function clip(text: string, max = MAX_TOOL_RESULT_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…(長いため以降を省略しました)`;
}

function str(args: Record<string, unknown>, key: string, required: true): string;
function str(args: Record<string, unknown>, key: string, required: false): string | undefined;
function str(args: Record<string, unknown>, key: string, required: boolean): string | undefined {
  const v = args[key];
  if (v === undefined || v === null || v === '') {
    if (required) throw new ArgError(`引数 ${key} が必要です`);
    return undefined;
  }
  if (typeof v !== 'string') throw new ArgError(`引数 ${key} は文字列で指定してください`);
  return v;
}

function int(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new ArgError(`引数 ${key} は 1 以上の整数で指定してください`);
  return v;
}

function bool(args: Record<string, unknown>, key: string): boolean {
  const v = args[key];
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') throw new ArgError(`引数 ${key} は true か false で指定してください`);
  return v;
}

function fn(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDef {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}

/**
 * 利用者向けの一覧(パスをナレッジパスで返す)を 1 行にする。
 *
 * @param kb - ナレッジの名前
 * @param rel - ナレッジ内の相対パス(空ならナレッジの直下)
 * @returns ナレッジパス
 */
function kpath(kb: string, rel: string): string {
  const r = rel.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return r ? `${kb}/${r}` : kb;
}

const readSkill: OriginalAgentTool = {
  def: fn(
    'read_skill',
    '登録された SKILL の SKILL.md や、その中のファイルを読む。path を省略すると SKILL.md を読む',
    {
      name: { type: 'string', description: 'SKILL の名前' },
      path: { type: 'string', description: 'SKILL 内の相対パス(省略すると SKILL.md)' },
    },
    ['name'],
  ),
  async run(args, ctx) {
    const name = str(args, 'name', true);
    // AI に渡していない SKILL(設定が足りないもの・存在しないもの)は読ませない
    if (!ctx.skills.includes(name)) throw new ToolError(`SKILL「${name}」はありません。使える SKILL: ${ctx.skills.join('、') || '(なし)'}`);
    const rel = str(args, 'path', false);
    const root = path.join(ctx.runDir, '.agents', 'skills', name);
    const file = resolveInside(root, rel ?? 'SKILL.md');
    let text = readText(file);
    if (rel === undefined) text += `\n\n(この SKILL のファイル: ${listSkillFiles(root).join('、')})`;
    return clip(text);
  },
};

/**
 * 調べる対象のナレッジかを確かめる。
 *
 * @param ctx - 実行の情報
 * @param kb - ナレッジの名前(名前の後ろに区切りが付いていてもよい)
 * @returns そのままの名前
 * @throws ToolError 対象外のとき
 */
function allowed(ctx: ToolContext, kb: string): string {
  if (ctx.allowed && !ctx.allowed.includes(kb)) throw new ToolError(`ナレッジ「${kb}」は今回の調べる対象ではありません。対象: ${ctx.allowed.join('、')}`);
  return kb;
}

const searchKnowledge: OriginalAgentTool = {
  def: fn(
    'search_knowledge',
    'ナレッジを検索する。mode が content ならファイルの中身(一致した行)、name ならファイル名を探す。結果のパスは read_file にそのまま渡せる',
    {
      q: { type: 'string', description: '検索語' },
      kb: { type: 'string', description: 'ナレッジの名前' },
      mode: { type: 'string', enum: ['content', 'name'], description: '既定は content' },
      regex: { type: 'boolean', description: '検索語を正規表現として扱う(既定は部分一致)' },
      dir: { type: 'string', description: 'ディレクトリ名の絞り込み(部分一致)' },
      caseSensitive: { type: 'boolean', description: '英字の大文字・小文字を区別する' },
    },
    ['q', 'kb'],
  ),
  async run(args, ctx) {
    const mode = str(args, 'mode', false) ?? 'content';
    if (mode !== 'content' && mode !== 'name') throw new ArgError('引数 mode は content か name で指定してください');
    const params: SearchParams = {
      q: str(args, 'q', true),
      kb: allowed(ctx, str(args, 'kb', true)),
      mode,
      regex: bool(args, 'regex'),
      caseSensitive: bool(args, 'caseSensitive'),
      dir: str(args, 'dir', false),
      dirRegex: false,
    };
    return clip(formatSearch(await ctx.search.search(params, undefined, ctx.signal)));
  },
};

const readFile: OriginalAgentTool = {
  def: fn(
    'read_file',
    `ナレッジのテキストファイル(Markdown・テキスト)を行番号つきで読む。1 回に最大 ${MAX_READ_LINES} 行。続きは startLine を指定する`,
    {
      kb: { type: 'string', description: 'ナレッジの名前' },
      path: { type: 'string', description: 'ナレッジ内の相対パス(search_knowledge の結果のパスから kb を除いたもの)' },
      startLine: { type: 'integer', description: '読み始める行(1 始まり。既定 1)' },
      endLine: { type: 'integer', description: '読み終わる行(含む)' },
    },
    ['kb', 'path'],
  ),
  async run(args, ctx) {
    const kb = allowed(ctx, str(args, 'kb', true));
    const rel = str(args, 'path', true);
    const view = await ctx.knowledge.read('knowledge', kpath(kb, stripKb(kb, rel)));
    if ((view.kind !== 'markdown' && view.kind !== 'text') || view.content === undefined) {
      throw new ToolError(`このファイルは読めません(${view.kind})。読めるのは Markdown とテキストだけです`);
    }
    const lines = view.content.split('\n');
    const start = int(args, 'startLine') ?? 1;
    const requested = int(args, 'endLine') ?? start + MAX_READ_LINES - 1;
    if (start > lines.length) throw new ToolError(`startLine が範囲外です(全 ${lines.length} 行)`);
    const end = Math.min(requested, start + MAX_READ_LINES - 1, lines.length);
    const body = lines
      .slice(start - 1, end)
      .map((l, i) => `${start + i}: ${l}`)
      .join('\n');
    const note = end < lines.length ? `\n(続きは startLine=${end + 1} で読めます)` : '';
    return clip(`${view.path}(${start}〜${end} 行目 / 全 ${lines.length} 行)\n${body}${note}`);
  },
};

const listFiles: OriginalAgentTool = {
  def: fn(
    'list_files',
    'ナレッジのディレクトリの中身を一覧する。kb を省略すると、ナレッジの名前の一覧を返す',
    {
      kb: { type: 'string', description: 'ナレッジの名前(省略するとナレッジの一覧)' },
      path: { type: 'string', description: 'ナレッジ内のディレクトリ(省略すると直下)' },
    },
    [],
  ),
  async run(args, ctx) {
    const kb = str(args, 'kb', false);
    const listed = ctx.knowledge.list(kb ? kpath(allowed(ctx, kb), stripKb(kb, str(args, 'path', false) ?? '')) : '');
    const entries = kb || !ctx.allowed ? listed : listed.filter((e) => ctx.allowed?.includes(e.path));
    const shown = entries
      .slice(0, MAX_LIST_ENTRIES)
      .map((e) => (e.type === 'dir' ? `${e.path}/` : `${e.path}${e.size === undefined ? '' : `(${e.size} バイト)`}`));
    const more = entries.length > shown.length ? `\n…ほか ${entries.length - shown.length} 件` : '';
    return clip(shown.length ? shown.join('\n') + more : '(空です)');
  },
};

const readAttachment: OriginalAgentTool = {
  def: fn('read_attachment', '利用者が添付したテキストファイルの中身を読む', { name: { type: 'string', description: '添付ファイルの名前' } }, ['name']),
  async run(args, ctx) {
    const name = str(args, 'name', true);
    if (!ctx.attachments.includes(name)) throw new ToolError(`添付ファイル「${name}」はありません。添付: ${ctx.attachments.join('、') || '(なし)'}`);
    if (!TEXT_EXT.has(path.extname(name).toLowerCase())) throw new ToolError('この形式の添付ファイルは読めません(テキスト・CSV・JSON などだけ読めます)');
    return clip(readText(resolveInside(ctx.attachmentsDir ?? path.join(ctx.runDir, 'attachments'), name)));
  },
};

/**
 * ナレッジ名が付いたままのパスから、ナレッジ名を取り除く(`kb` に続けて `<kb>/…` を渡されても読めるようにする)。
 *
 * @param kb - ナレッジの名前
 * @param rel - 渡されたパス
 * @returns ナレッジ内の相対パス
 */
function stripKb(kb: string, rel: string): string {
  return rel.startsWith(`${kb}/`) ? rel.slice(kb.length + 1) : rel;
}

/**
 * ルートの中のファイルの実パスを返す(絶対パス・`..`・隠しファイル・外を指すリンクは拒否)。
 *
 * @param root - 読んでよいディレクトリ
 * @param rel - ルートからの相対パス
 * @returns 実パス
 * @throws ToolError 読めないとき
 */
function resolveInside(root: string, rel: string): string {
  try {
    const full = resolveWithin(root, rel);
    if (!fs.statSync(full).isFile()) throw new ToolError('ファイルではありません');
    return full;
  } catch (e) {
    if (e instanceof AppError) throw new ToolError(e.code === 'NOT_FOUND' ? 'ファイルが見つかりません' : '指定できないパスです');
    throw e;
  }
}

/**
 * テキストとして読む。大きすぎるもの・テキストでないものは拒否する。
 *
 * @param file - 実パス
 * @returns 内容
 * @throws ToolError 大きすぎる・テキストでないとき
 */
function readText(file: string): string {
  if (fs.statSync(file).size > MAX_READ_BYTES) throw new ToolError('ファイルが大きすぎて読めません');
  const buf = fs.readFileSync(file);
  if (buf.includes(0)) throw new ToolError('テキストファイルではないため読めません');
  return buf.toString('utf8');
}

/**
 * SKILL のディレクトリの中の通常のファイルを、相対パスで列挙する(隠しファイルを除く)。
 *
 * @param root - SKILL のディレクトリ
 * @returns 相対パス(上限まで)
 */
function listSkillFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= MAX_SKILL_FILES || e.name.startsWith('.')) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), `${prefix}${e.name}/`);
      else if (e.isFile()) out.push(`${prefix}${e.name}`);
    }
  };
  walk(root, '');
  return out;
}

/**
 * 検索の結果を、モデルが読む文にする。
 *
 * @param r - 検索の結果
 * @returns 文
 */
function formatSearch(r: SearchResult): string {
  const head =
    r.files.length === 0
      ? '一致するファイルはありません。'
      : `${r.files.length} ファイル${r.mode === 'content' ? `・${r.totalMatches} 行` : ''}が一致しました。`;
  const lines: string[] = [head];
  if (r.expanded) lines.push(`用語辞書の同じ意味の言葉でも検索しました: ${r.expanded.join('、')}`);
  for (const f of r.files.slice(0, MAX_SEARCH_FILES)) {
    if (r.mode === 'name') {
      lines.push(f.path);
      continue;
    }
    lines.push(`${f.path}(${f.matchCount} 行)`);
    for (const m of (f.matches ?? []).slice(0, MAX_SEARCH_LINES_PER_FILE)) lines.push(`  ${m.line}: ${m.text}`);
  }
  if (r.files.length > MAX_SEARCH_FILES) lines.push(`…ほか ${r.files.length - MAX_SEARCH_FILES} ファイル`);
  if (r.truncated) lines.push(`(打ち切り: ${r.truncated}。検索語やディレクトリを絞ってください)`);
  return lines.join('\n');
}

/**
 * 第 1 段階の読み取り専用のツール。
 *
 * @returns ツールの一覧
 */
export function readOnlyTools(): OriginalAgentTool[] {
  return [readSkill, searchKnowledge, readFile, listFiles, readAttachment];
}

/** ツールの実行の結果 */
export interface ToolOutcome {
  ok: boolean;
  text: string;
  /** 呼び出しの形の誤り(未知のツール・JSON でない引数・引数の誤り) */
  malformed?: boolean;
}

/**
 * ツールを実行し、結果をモデルに返す文にする。失敗は文にして返し、例外にしない(キャンセルだけは投げ直す)。
 *
 * @param tools - 使えるツール
 * @param name - モデルが呼んだツールの名前
 * @param rawArgs - 引数の JSON の文字列
 * @param ctx - 実行の場所
 * @returns 結果の文・成功したか・呼び出しの形の誤り(未知のツール・JSON でない引数・引数の誤り)だったか
 */
export async function runTool(tools: OriginalAgentTool[], name: string, rawArgs: string, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = tools.find((t) => t.def.function.name === name);
  if (!tool)
    return { ok: false, malformed: true, text: `エラー: ツール「${name}」はありません。使えるツール: ${tools.map((t) => t.def.function.name).join('、')}` };
  let args: unknown;
  try {
    args = rawArgs.trim() === '' ? {} : JSON.parse(rawArgs);
  } catch {
    return { ok: false, malformed: true, text: 'エラー: 引数が JSON として読めません' };
  }
  if (typeof args !== 'object' || args === null || Array.isArray(args))
    return { ok: false, malformed: true, text: 'エラー: 引数は JSON のオブジェクトで指定してください' };
  try {
    return { ok: true, text: await tool.run(args as Record<string, unknown>, ctx) };
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    if (e instanceof ToolError || e instanceof AppError)
      return { ok: false, ...(e instanceof ArgError ? { malformed: true } : {}), text: `エラー: ${e.message}` };
    console.error('[knowledge-compass] tool failed', name, e);
    return { ok: false, text: 'エラー: ツールの実行に失敗しました' };
  }
}
