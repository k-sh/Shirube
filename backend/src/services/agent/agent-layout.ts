import { AppError } from '../../errors';

/** 内部のパスでの指示ファイル(agent-workspace の AGENTS_MD_PATH と同じ。循環を避けるため置く) */
const AGENTS_MD_PATH = 'AGENTS.md';
/** 内部のパスでの SKILL の前置き */
const SKILLS_PREFIX = 'skills/';

/** AGENT 設定のディレクトリ構成 */
export type AgentConfigLayout = 'codex' | 'claude-code' | 'copilot';

/** 選べる構成 */
export const AGENT_CONFIG_LAYOUTS: readonly AgentConfigLayout[] = ['codex', 'claude-code', 'copilot'];

/** 構成ごとの指示ファイルと SKILL のディレクトリ(作業ディレクトリからの相対パス) */
export const LAYOUTS: Record<AgentConfigLayout, { instructions: string; skillsDir: string }> = {
  codex: { instructions: 'AGENTS.md', skillsDir: '.agents/skills' },
  'claude-code': { instructions: 'CLAUDE.md', skillsDir: '.claude/skills' },
  copilot: { instructions: '.github/copilot-instructions.md', skillsDir: '.github/skills' },
};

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
  if (internal.startsWith(SKILLS_PREFIX)) return `${l.skillsDir}/${internal.slice(SKILLS_PREFIX.length)}`;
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
  const prefix = `${l.skillsDir}/`;
  if (shown.startsWith(prefix) && shown.length > prefix.length) return `${SKILLS_PREFIX}${shown.slice(prefix.length)}`;
  throw new AppError('BAD_PATH', `AGENT 設定のファイルではありません: ${shown}`);
}
