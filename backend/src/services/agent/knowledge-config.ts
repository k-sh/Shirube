import fs from 'node:fs';
import path from 'node:path';
import { isInside } from '../safe-path';
import { AGENT_FILE_RE } from './agent-extras';
import type { AgentConfigLayout } from './agent-layout';

/**
 * ナレッジごとの AGENT 設定。ナレッジのフォルダの中のもの(読むだけ)と、管理画面で登録したものを、
 * 構成の形式に依らない共通のパス(`instructions.md`・`rules/x.md`・`prompts/x.md`・`agents/x.md`・`skills/s/…`)にまとめる。
 */

/** 内部のパスでの、ナレッジの設定の前置き(`knowledge/<名前>/<共通のパス>`) */
export const KNOWLEDGE_PREFIX = 'knowledge/';
/** 1 ファイルの大きさの上限 */
export const MAX_CONFIG_BYTES = 1024 * 1024;
/** 1 つの SKILL のファイル数の上限 */
export const MAX_KNOWLEDGE_SKILL_FILES = 100;
/** 1 つのナレッジのフォルダから読む設定ファイル数の上限 */
const MAX_FOLDER_FILES = 500;

const SKILL_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** 指示・プロンプトのファイル名(空白・区切り・`:` を含まず、`.` で始まらない) */
const DOC_FILE_RE = /^[^\s./\\:][^\s/\\:]{0,62}\.md$/u;

export type ConfigOrigin = 'folder' | 'registered';

export interface KnowledgeFile {
  /** 共通のパス */
  rest: string;
  /** 読むファイルの実パス */
  full: string;
  origin: ConfigOrigin;
}

export interface KnowledgeProblem {
  /** ナレッジのフォルダ(か登録先)からの相対パス */
  path: string;
  reason: string;
}

export interface KnowledgeConfig {
  /** 共通のパス → ファイル(同じパスは登録したものを使う) */
  files: Map<string, KnowledgeFile>;
  problems: KnowledgeProblem[];
}

interface FormatPaths {
  instructions: string[];
  rules: { dir: string; ext: string };
  prompts: { dir: string; ext: string };
  agents: { dir: string; ext: RegExp };
  skills: string[];
}

/** 形式ごとのフォルダの中の場所 */
const FORMATS: Record<AgentConfigLayout, FormatPaths> = {
  copilot: {
    instructions: ['.github/copilot-instructions.md'],
    rules: { dir: '.github/instructions', ext: '.instructions.md' },
    prompts: { dir: '.github/prompts', ext: '.prompt.md' },
    agents: { dir: '.github/agents', ext: /(\.agent)?\.md$/ },
    skills: ['.github/skills'],
  },
  'claude-code': {
    instructions: ['CLAUDE.md', '.claude/CLAUDE.md'],
    rules: { dir: '.claude/rules', ext: '.md' },
    prompts: { dir: '.claude/commands', ext: '.md' },
    agents: { dir: '.claude/agents', ext: /\.md$/ },
    skills: ['.claude/skills'],
  },
  codex: {
    instructions: ['AGENTS.md'],
    rules: { dir: '.codex/instructions', ext: '.md' },
    prompts: { dir: '.codex/prompts', ext: '.md' },
    agents: { dir: '.codex/agents', ext: /\.toml$/ },
    skills: ['.agents/skills', '.codex/skills'],
  },
};

/**
 * 共通のパスが、ナレッジの設定のファイルの形かを調べる。
 *
 * @param rest - 共通のパス
 * @returns 形が正しければ true
 */
export function validKnowledgeRest(rest: string): boolean {
  if (rest === 'instructions.md' || rest === 'description.txt') return true;
  const [kind, ...tail] = rest.split('/');
  if (kind === 'rules' || kind === 'prompts') return tail.length === 1 && DOC_FILE_RE.test(tail[0]);
  if (kind === 'agents') return tail.length === 1 && AGENT_FILE_RE.test(tail[0]);
  if (kind !== 'skills' || tail.length < 2 || !SKILL_RE.test(tail[0])) return false;
  return tail.slice(1).every((s) => s !== '' && !s.startsWith('.') && !/[\\\0]/.test(s));
}

interface Found {
  /** 起点からの相対パス(`/` 区切り) */
  rel: string;
  full: string;
}

/**
 * ディレクトリの下のファイルを集める。起点の外を指すリンク・大きすぎるファイルは除いて、理由を残す。
 * `.` で始まる名前は読まない(指定の起点を除く)。
 *
 * @param root - 起点(ナレッジのフォルダか登録先)の実パス
 * @param dir - 起点からの相対ディレクトリ
 * @param problems - 除いた理由を足す先
 * @param limit - 読むファイル数の上限
 * @returns ファイル(名前順)
 */
function walk(root: string, dir: string, problems: KnowledgeProblem[], limit = MAX_FOLDER_FILES): Found[] {
  const out: Found[] = [];
  const visit = (rel: string, seen: Set<string>): void => {
    const full = path.join(root, rel);
    let real: string;
    let stat: fs.Stats;
    try {
      real = fs.realpathSync(full);
      stat = fs.statSync(real);
    } catch {
      return;
    }
    if (!isInside(root, real)) {
      problems.push({ path: rel, reason: 'ナレッジの外を指すリンクのため使いません' });
      return;
    }
    if (stat.isDirectory()) {
      if (seen.has(real)) return;
      let names: string[];
      try {
        names = fs.readdirSync(real).sort();
      } catch {
        problems.push({ path: rel, reason: '読めないため使いません' });
        return;
      }
      for (const name of names) {
        if (!name.startsWith('.') && out.length < limit) visit(`${rel}/${name}`, new Set([...seen, real]));
      }
    } else {
      if (stat.size > MAX_CONFIG_BYTES) problems.push({ path: rel, reason: '1MB を超えるため使いません' });
      else if (!readable(real)) problems.push({ path: rel, reason: '読めないため使いません' });
      else out.push({ rel, full: real });
    }
  };
  visit(dir, new Set());
  return out;
}

/**
 * ファイルを読む権限があるか。
 *
 * @param full - ファイル
 * @returns 読めれば true
 */
function readable(full: string): boolean {
  try {
    fs.accessSync(full, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * テキストとして読めるか(NUL を含まない)。
 *
 * @param full - ファイル
 * @returns 読めれば true
 */
function isText(full: string): boolean {
  return !fs.readFileSync(full).includes(0);
}

/**
 * ナレッジのフォルダの 3 つの形式を読む。同じ名前は、先に読む形式(選んでいる構成)を使う。
 *
 * @param dir - ナレッジのディレクトリ
 * @param layout - 選んでいる構成
 * @returns 設定
 */
function readFolder(dir: string, layout: AgentConfigLayout): KnowledgeConfig {
  const files = new Map<string, KnowledgeFile>();
  const problems: KnowledgeProblem[] = [];
  if (!fs.existsSync(dir)) return { files, problems };
  const root = fs.realpathSync(dir);
  const order: AgentConfigLayout[] = [layout, ...(['copilot', 'claude-code', 'codex'] as const).filter((l) => l !== layout)];
  const agentNames = new Set<string>();
  const add = (rest: string, f: Found): void => {
    if (!files.has(rest)) files.set(rest, { rest, full: f.full, origin: 'folder' });
  };
  const addText = (rest: string, f: Found): void => {
    if (!validKnowledgeRest(rest)) problems.push({ path: f.rel, reason: 'ファイル名が規則に合わないため使いません' });
    else if (!isText(f.full)) problems.push({ path: f.rel, reason: 'テキストではないため使いません' });
    else add(rest, f);
  };
  for (const format of order.map((l) => FORMATS[l])) {
    for (const p of format.instructions) for (const f of walk(root, p, problems)) addText('instructions.md', f);
    for (const kind of ['rules', 'prompts'] as const) {
      const { dir: base, ext } = format[kind];
      for (const f of walk(root, base, problems)) {
        if (!f.rel.endsWith(ext)) continue;
        // 下のフォルダのものは、名前を `-` でつなぐ
        const name = f.rel.slice(base.length + 1, -ext.length).replaceAll('/', '-');
        addText(`${kind}/${name}.md`, f);
      }
    }
    for (const f of walk(root, format.agents.dir, problems)) {
      const file = f.rel.slice(format.agents.dir.length + 1);
      const m = format.agents.ext.exec(file);
      if (!m || file.includes('/')) continue;
      const name = file.slice(0, -m[0].length).toLowerCase();
      if (agentNames.has(name)) continue;
      const rest = `agents/${name}${file.endsWith('.toml') ? '.toml' : '.md'}`;
      addText(rest, f);
      if (files.has(rest)) agentNames.add(name);
    }
    for (const base of format.skills) {
      const found = walk(root, base, problems);
      const skills = new Map<string, Found[]>();
      for (const f of found) {
        const [name, ...tail] = f.rel.slice(base.length + 1).split('/');
        if (tail.length) skills.set(name, [...(skills.get(name) ?? []), f]);
      }
      for (const [name, list] of skills) {
        const at = `${base}/${name}`;
        if ([...files.keys()].some((k) => k.startsWith(`skills/${name}/`))) continue;
        if (!SKILL_RE.test(name)) problems.push({ path: at, reason: 'SKILL の名前は小文字の英数字とハイフンにしてください' });
        else if (!list.some((f) => f.rel === `${at}/SKILL.md`)) problems.push({ path: at, reason: 'SKILL.md がないため使いません' });
        else if (list.length > MAX_KNOWLEDGE_SKILL_FILES) problems.push({ path: at, reason: `ファイルが ${MAX_KNOWLEDGE_SKILL_FILES} を超えるため使いません` });
        else for (const f of list) add(`skills/${f.rel.slice(base.length + 1)}`, f);
      }
    }
  }
  return { files, problems };
}

/**
 * 管理画面で登録したナレッジの設定のファイルを集める。
 *
 * @param dir - 登録先(`DATA_DIR/agent/knowledge/<名前>`)
 * @returns ファイル(共通のパス順)
 */
export function readRegistered(dir: string): KnowledgeFile[] {
  if (!fs.existsSync(dir)) return [];
  const root = fs.realpathSync(dir);
  // 登録したものは、保存のときに大きさを確かめているため、数では打ち切らない
  return walk(root, '.', [], Infinity)
    .map((f) => ({ rest: f.rel.replace(/^\.\//, ''), full: f.full, origin: 'registered' as const }))
    .filter((f) => validKnowledgeRest(f.rest));
}

/**
 * 1 つのナレッジの設定を、フォルダと登録先から集める。
 *
 * @param folder - ナレッジのディレクトリ
 * @param registered - 登録先
 * @param layout - 選んでいる構成
 * @returns 設定(同じパスは登録したもの)
 */
export function readKnowledgeConfig(folder: string, registered: string, layout: AgentConfigLayout): KnowledgeConfig {
  const config = readFolder(folder, layout);
  const own = readRegistered(registered);
  // 登録したサブエージェントは、拡張子が違っても同じ名前のフォルダのものに代わる
  const stem = (rest: string): string => rest.replace(/\.(md|toml)$/, '');
  const agents = new Set(own.filter((f) => f.rest.startsWith('agents/')).map((f) => stem(f.rest)));
  for (const rest of [...config.files.keys()]) if (rest.startsWith('agents/') && agents.has(stem(rest))) config.files.delete(rest);
  for (const f of own) config.files.set(f.rest, f);
  config.files = new Map([...config.files].sort(([a], [b]) => (a < b ? -1 : 1)));
  return config;
}

/**
 * 先頭の YAML フロントマターと本文に分ける。
 *
 * @param md - 内容
 * @returns フロントマターの中身(なければ空)と本文
 */
export function splitFrontMatter(md: string): { front: string; body: string } {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(md);
  return m ? { front: m[1], body: md.slice(m[0].length) } : { front: '', body: md };
}

/**
 * フロントマターの 1 行の値を読む(引用符は外す)。
 *
 * @param front - フロントマターの中身
 * @param key - 名前
 * @returns 値(なければ空)
 */
export function frontValue(front: string, key: string): string {
  const lines = front.split(/\r?\n/);
  const head = new RegExp(`^${key}[ \\t]*:[ \\t]*(.*)$`);
  const i = lines.findIndex((l) => head.test(l));
  if (i < 0) return '';
  let value = head.exec(lines[i])![1].trim();
  // 続きの行(字下げ)は、複数行の書き方(`>`・`|`)・箇条書き・折り返しの値
  const rest: string[] = [];
  for (let j = i + 1; j < lines.length && /^([ \t]+|$)/.test(lines[j]); j++) if (lines[j].trim()) rest.push(lines[j].trim());
  if (rest.length) {
    if (value === '' && rest.every((l) => l.startsWith('- '))) value = rest.map((l) => l.slice(2).replace(/^["']|["']$/g, '')).join(', ');
    else value = [/^[|>][-+0-9]*$/.test(value) ? '' : value, ...rest].filter(Boolean).join(' ');
  }
  return value.replace(/^["']|["']$/g, '');
}
