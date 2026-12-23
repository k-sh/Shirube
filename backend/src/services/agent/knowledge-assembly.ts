import fs from 'node:fs';
import path from 'node:path';
import { agentDeclaredName, agentDescription, agentInstructions } from './agent-extras';
import { frontValue, splitFrontMatter, type KnowledgeConfig, type KnowledgeFile } from './knowledge-config';

/** 実行に使うサブエージェント・SKILL の名前の上限 */
const NAME_MAX = 64;

/** 調べる対象のナレッジと、その設定 */
export interface SelectedKnowledge {
  name: string;
  config: KnowledgeConfig;
}

export interface PlacedSkill {
  /** 実行ディレクトリに置く名前 */
  name: string;
  /** システムごとの構成での名前(`<ナレッジ>/<名前>`) */
  key: string;
  knowledge: string;
  files: Array<KnowledgeFile & { path: string }>;
  /** ナレッジのフォルダから読んだか(スクリプトを実行させない) */
  fromFolder: boolean;
}

export interface PlacedAgent {
  name: string;
  key: string;
  description: string;
  instructions: string;
  /** 登録したもので、置く形式が同じなら内容をそのまま使う */
  raw?: { content: string; ext: '.md' | '.toml' };
}

/**
 * ほかと重なる名前には、ナレッジの名前を前に付ける。
 *
 * @param kb - ナレッジの名前
 * @param name - 元の名前
 * @param counts - すべての候補の名前の数(共通の設定を含む)
 * @param used - 決めた名前(足していく)
 * @returns 置く名前
 */
function placedName(kb: string, name: string, counts: Map<string, number>, used: Set<string>): string {
  const base = (counts.get(name) ?? 0) > 1 ? `${kb}-${name}` : name;
  let out = base.slice(0, NAME_MAX);
  for (let i = 2; used.has(out); i++) out = `${base.slice(0, NAME_MAX - 4)}-${i}`;
  used.add(out);
  return out;
}

/**
 * 名前の数を数える。
 *
 * @param names - 名前
 * @returns 名前 → 数
 */
function count(names: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of names) out.set(n, (out.get(n) ?? 0) + 1);
  return out;
}

/**
 * ナレッジの SKILL の名前(フォルダ名)を返す。
 *
 * @param config - ナレッジの設定
 * @returns 名前(順)
 */
export function skillNames(config: KnowledgeConfig): string[] {
  const names = [...config.files.keys()].filter((r) => r.startsWith('skills/')).map((r) => r.split('/')[1]);
  return [...new Set(names)].filter((n) => config.files.has(`skills/${n}/SKILL.md`));
}

/**
 * ナレッジのサブエージェントを読む(指示の本文がないものは除く)。
 *
 * @param config - ナレッジの設定
 * @returns 名前・説明・指示・元のファイル
 */
export function knowledgeAgents(
  config: KnowledgeConfig,
): Array<{ name: string; description: string; instructions: string; content: string; file: KnowledgeFile }> {
  return [...config.files.values()]
    .filter((f) => f.rest.startsWith('agents/'))
    .flatMap((f) => {
      const fileName = f.rest.slice('agents/'.length);
      const content = fs.readFileSync(f.full, 'utf8');
      const instructions = agentInstructions(fileName, content);
      if (!instructions) return [];
      const name = fileName.replace(/\.(md|toml)$/, '');
      return [{ name, description: agentDescription(fileName, content) || agentDeclaredName(fileName, content) || name, instructions, content, file: f }];
    });
}

/**
 * 選んだナレッジの SKILL とサブエージェントに、置く名前を決める。
 *
 * @param selected - 調べるナレッジ
 * @param common - 共通の設定の名前
 * @returns 置く SKILL とサブエージェント
 */
export function placeNames(selected: SelectedKnowledge[], common: { skills: string[]; agents: string[] }): { skills: PlacedSkill[]; agents: PlacedAgent[] } {
  const skillCounts = count([...common.skills, ...selected.flatMap((s) => skillNames(s.config))]);
  const agentCounts = count([...common.agents, ...selected.flatMap((s) => knowledgeAgents(s.config).map((a) => a.name))]);
  const usedSkills = new Set(common.skills);
  const usedAgents = new Set(common.agents);
  const skills: PlacedSkill[] = [];
  const agents: PlacedAgent[] = [];
  for (const { name: kb, config } of selected) {
    for (const skill of skillNames(config)) {
      const prefix = `skills/${skill}/`;
      const files = [...config.files.values()].filter((f) => f.rest.startsWith(prefix)).map((f) => ({ ...f, path: f.rest.slice(prefix.length) }));
      skills.push({
        name: placedName(kb, skill, skillCounts, usedSkills),
        key: `${kb}/${skill}`,
        knowledge: kb,
        files,
        fromFolder: files.some((f) => f.origin === 'folder'),
      });
    }
    for (const a of knowledgeAgents(config)) {
      agents.push({
        name: placedName(kb, a.name, agentCounts, usedAgents),
        key: `${kb}/${a.name}`,
        description: a.description,
        instructions: `${a.instructions}\n\nこのサブエージェントは \`knowledge/${kb}/\` のナレッジのものです。指示の中の相対パスはここからです。`,
        ...(a.file.origin === 'registered' ? { raw: { content: a.content, ext: a.file.rest.endsWith('.toml') ? '.toml' : '.md' } as const } : {}),
      });
    }
  }
  return { skills, agents };
}

/**
 * サブエージェントのファイルの内容を作る。登録したもので形式が同じならそのまま(名前だけ直す)、
 * ほかは名前・説明・指示だけを引き継ぐ(権限・フックなどの指定は持ち込まない)。
 *
 * @param a - サブエージェント
 * @param ext - 置く形式
 * @returns 内容
 */
export function agentFile(a: PlacedAgent, ext: '.md' | '.toml'): string {
  if (a.raw?.ext === ext)
    return a.raw.content.replace(ext === '.toml' ? /^name\s*=.*$/m : /^name:.*$/m, ext === '.toml' ? `name = ${JSON.stringify(a.name)}` : `name: ${a.name}`);
  if (ext === '.toml')
    return `name = ${JSON.stringify(a.name)}\ndescription = ${JSON.stringify(a.description)}\ndeveloper_instructions = ${JSON.stringify(a.instructions)}\n`;
  return `---\nname: ${a.name}\ndescription: ${JSON.stringify(a.description)}\n---\n\n${a.instructions}\n`;
}

/**
 * SKILL.md を、置く名前に合わせて作り直す。ナレッジのフォルダのものは、名前と説明だけを引き継ぐ。
 *
 * @param md - 元の内容
 * @param skill - 置く SKILL
 * @returns 内容
 */
function skillMd(md: string, skill: PlacedSkill): string {
  const { front, body } = splitFrontMatter(md);
  const note = `このスキルは \`knowledge/${skill.knowledge}/\` のナレッジのものです。手順の中の相対パスはここからです。`;
  const own = skill.files.find((f) => f.path === 'SKILL.md')?.origin === 'registered';
  const head =
    own && front
      ? front.replace(/^name[ \t]*:.*$/m, `name: ${skill.name}`)
      : `name: ${skill.name}\ndescription: ${JSON.stringify(frontValue(front, 'description') || skill.key)}`;
  return `---\n${head}\n---\n\n${note}\n\n${body}`;
}

/**
 * ナレッジの SKILL を置く。
 *
 * @param dest - SKILL のディレクトリ
 * @param skills - 置く SKILL
 * @param render - テキストのプレースホルダを置き換える関数
 */
export function copyKnowledgeSkills(dest: string, skills: PlacedSkill[], render: (text: string) => string): void {
  for (const skill of skills) {
    for (const f of skill.files) {
      const target = path.join(dest, skill.name, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const buf = fs.readFileSync(f.full);
      if (buf.includes(0)) fs.writeFileSync(target, buf);
      else {
        const text = render(buf.toString('utf8'));
        fs.writeFileSync(target, f.path === 'SKILL.md' ? skillMd(text, skill) : text);
      }
    }
  }
}

/**
 * 指示ファイルに足す、ナレッジごとの指示の節を作る。
 *
 * @param selected - 調べるナレッジ
 * @param render - プレースホルダを置き換える関数
 * @returns Markdown(指示のあるナレッジがなければ空)
 */
export function knowledgeInstructions(selected: SelectedKnowledge[], render: (text: string) => string): string {
  const sections: string[] = [];
  for (const { name, config } of selected) {
    const parts: string[] = [];
    const main = config.files.get('instructions.md');
    if (main) parts.push(splitFrontMatter(fs.readFileSync(main.full, 'utf8')).body.trim());
    for (const f of config.files.values()) {
      if (!f.rest.startsWith('rules/')) continue;
      const { front, body } = splitFrontMatter(fs.readFileSync(f.full, 'utf8'));
      const applies = frontValue(front, 'applyTo') || frontValue(front, 'paths');
      const title = f.rest.slice('rules/'.length, -'.md'.length);
      parts.push(`### 指示: ${title}${applies ? `(適用条件: ${applies})` : ''}\n${body.trim()}`);
    }
    const text = parts.filter(Boolean).join('\n\n');
    if (text)
      sections.push(
        `## ナレッジ ${name} の指示\n対象は \`knowledge/${name}/\` です。この節の中の相対パスと適用条件は、ここからのものです。\n\n${render(text)}`,
      );
  }
  return sections.length ? `\n\n${sections.join('\n\n')}\n` : '';
}

/**
 * ナレッジの説明(調べるナレッジを選ぶときに使う)。登録した説明がなければ、指示の冒頭と SKILL の説明から作る。
 *
 * @param config - ナレッジの設定
 * @returns 説明(1 行。なければ空)
 */
export function knowledgeDescription(config: KnowledgeConfig): string {
  const read = (rest: string): string => {
    const f = config.files.get(rest);
    return f ? fs.readFileSync(f.full, 'utf8') : '';
  };
  const oneLine = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max);
  const own = oneLine(read('description.txt'), 500);
  if (own) return own;
  const head = oneLine(splitFrontMatter(read('instructions.md')).body, 200);
  const skills = skillNames(config).map((n) => frontValue(splitFrontMatter(read(`skills/${n}/SKILL.md`)).front, 'description'));
  return oneLine([head, ...skills].filter(Boolean).join(' / '), 500);
}
