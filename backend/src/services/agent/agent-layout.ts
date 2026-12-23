import { AppError } from '../../errors';

/** 内部のパスでの指示ファイル(agent-workspace の AGENTS_MD_PATH と同じ。循環を避けるため置く) */
const AGENTS_MD_PATH = 'AGENTS.md';
/** 内部のパスでの SKILL の前置き */
const SKILLS_PREFIX = 'skills/';
/** 内部のパスでのサブエージェント・フックの前置き */
export const AGENTS_PREFIX = 'agents/';
export const HOOKS_PREFIX = 'hooks/';

/** AGENT 設定のディレクトリ構成 */
export type AgentConfigLayout = 'codex' | 'claude-code' | 'copilot';

/** 選べる構成 */
export const AGENT_CONFIG_LAYOUTS: readonly AgentConfigLayout[] = ['codex', 'claude-code', 'copilot'];

/** 構成ごとの指示ファイル・SKILL・サブエージェント・フックの場所(作業ディレクトリからの相対パス) */
export interface LayoutPaths {
  instructions: string;
  skillsDir: string;
  /** サブエージェントのディレクトリ */
  agentsDir: string;
  /** サブエージェントの既定の拡張子(新しく作るときの形式) */
  agentExt: '.toml' | '.md';
  /** フックの 1 つずつのファイルを管理画面で置くディレクトリ(実行ディレクトリには置かない) */
  hooksDir: string;
  /** 実行のたびに、選んだフックをまとめて書くファイル */
  hooksTarget: string;
  /** このディレクトリ構成の CLI を使う実行方式 */
  runner: 'codex' | 'claude-code' | 'copilot-cli';
}

export const LAYOUTS: Record<AgentConfigLayout, LayoutPaths> = {
  codex: {
    instructions: 'AGENTS.md',
    skillsDir: '.agents/skills',
    agentsDir: '.codex/agents',
    agentExt: '.toml',
    hooksDir: '.codex/hooks',
    hooksTarget: '.codex/hooks.json',
    runner: 'codex',
  },
  'claude-code': {
    instructions: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    agentsDir: '.claude/agents',
    agentExt: '.md',
    hooksDir: '.claude/hooks',
    hooksTarget: '.claude/settings.json',
    runner: 'claude-code',
  },
  copilot: {
    instructions: '.github/copilot-instructions.md',
    skillsDir: '.github/skills',
    agentsDir: '.github/agents',
    agentExt: '.md',
    hooksDir: '.github/hooks',
    hooksTarget: '.github/hooks/knowledge-compass.json',
    runner: 'copilot-cli',
  },
};

/** ナレッジの設定の前置き(`knowledge/<名前>/…`) */
const KNOWLEDGE_PREFIX = 'knowledge/';

/** ナレッジの設定の、指示とプロンプトの置き場所と拡張子(構成ごと) */
export const KNOWLEDGE_DOC_PATHS: Record<AgentConfigLayout, { rulesDir: string; ruleExt: string; promptsDir: string; promptExt: string }> = {
  codex: { rulesDir: '.codex/instructions', ruleExt: '.md', promptsDir: '.codex/prompts', promptExt: '.md' },
  'claude-code': { rulesDir: '.claude/rules', ruleExt: '.md', promptsDir: '.claude/commands', promptExt: '.md' },
  copilot: { rulesDir: '.github/instructions', ruleExt: '.instructions.md', promptsDir: '.github/prompts', promptExt: '.prompt.md' },
};

/**
 * ナレッジの設定の共通のパス(`instructions.md`・`rules/x.md` など)と、構成のパスの対応。
 *
 * @param layout - 構成
 * @returns 共通の前置きと、構成の前置き・拡張子
 */
function knowledgeDirPairs(layout: AgentConfigLayout): Array<{ rest: string; dir: string; ext: string }> {
  const l = LAYOUTS[layout];
  const d = KNOWLEDGE_DOC_PATHS[layout];
  return [
    { rest: 'rules/', dir: `${d.rulesDir}/`, ext: d.ruleExt },
    { rest: 'prompts/', dir: `${d.promptsDir}/`, ext: d.promptExt },
    { rest: AGENTS_PREFIX, dir: `${l.agentsDir}/`, ext: '' },
    { rest: SKILLS_PREFIX, dir: `${l.skillsDir}/`, ext: '' },
  ];
}

/**
 * ナレッジの設定のパス(`knowledge/<名前>/…`)の、ナレッジより後ろを置き換える。
 *
 * @param path - パス
 * @param map - ナレッジより後ろを置き換える関数
 * @returns 置き換えたパス
 */
function mapKnowledge(path: string, map: (rest: string) => string): string {
  const i = path.indexOf('/', KNOWLEDGE_PREFIX.length);
  return i < 0 ? path : `${path.slice(0, i + 1)}${map(path.slice(i + 1))}`;
}

/**
 * 内部のパス(`AGENTS.md`・`skills/<名前>/<相対パス>`)を構成のパスにする。
 *
 * @param layout - 構成
 * @param internal - 内部のパス
 * @returns 構成のパス(どちらでもないパスはそのまま)
 */
export function toLayoutPath(layout: AgentConfigLayout, internal: string): string {
  const l = LAYOUTS[layout];
  if (internal === AGENTS_MD_PATH) return l.instructions;
  if (internal.startsWith(KNOWLEDGE_PREFIX)) {
    return mapKnowledge(internal, (rest) => {
      if (rest === 'instructions.md') return l.instructions;
      const pair = knowledgeDirPairs(layout).find((p) => rest.startsWith(p.rest));
      if (!pair) return rest;
      const tail = rest.slice(pair.rest.length);
      return `${pair.dir}${pair.ext ? `${tail.slice(0, -'.md'.length)}${pair.ext}` : tail}`;
    });
  }
  if (internal.startsWith(SKILLS_PREFIX)) return `${l.skillsDir}/${internal.slice(SKILLS_PREFIX.length)}`;
  if (internal.startsWith(AGENTS_PREFIX)) return `${l.agentsDir}/${internal.slice(AGENTS_PREFIX.length)}`;
  if (internal.startsWith(HOOKS_PREFIX)) return `${l.hooksDir}/${internal.slice(HOOKS_PREFIX.length)}`;
  return internal;
}

/**
 * 構成のパスを内部のパスにする。
 *
 * @param layout - 構成
 * @param shown - 構成のパス
 * @returns 内部のパス
 * @throws AppError(BAD_PATH) 指示ファイルでも SKILL のディレクトリの下でもないとき
 */
export function fromLayoutPath(layout: AgentConfigLayout, shown: string): string {
  const l = LAYOUTS[layout];
  if (shown === l.instructions) return AGENTS_MD_PATH;
  if (shown.startsWith(KNOWLEDGE_PREFIX)) {
    return mapKnowledge(shown, (rest) => {
      if (rest === l.instructions) return 'instructions.md';
      if (rest === 'description.txt') return rest;
      const pair = knowledgeDirPairs(layout).find((p) => rest.startsWith(p.dir) && rest.endsWith(p.ext));
      if (!pair) throw new AppError('BAD_PATH', `AGENT 設定のファイルではありません: ${shown}`);
      const tail = rest.slice(pair.dir.length);
      return `${pair.rest}${pair.ext ? `${tail.slice(0, -pair.ext.length)}.md` : tail}`;
    });
  }
  const prefix = `${l.skillsDir}/`;
  if (shown.startsWith(prefix) && shown.length > prefix.length) return `${SKILLS_PREFIX}${shown.slice(prefix.length)}`;
  for (const [dir, prefix] of [
    [l.agentsDir, AGENTS_PREFIX],
    [l.hooksDir, HOOKS_PREFIX],
  ] as const) {
    if (shown.startsWith(`${dir}/`) && shown.length > dir.length + 1) return `${prefix}${shown.slice(dir.length + 1)}`;
  }
  throw new AppError('BAD_PATH', `AGENT 設定のファイルではありません: ${shown}`);
}
