import type { AgentConfigLayout, AgentFileChange, AgentRunnerKind, AgentVersionSummary } from '../../core/models';

/** 履歴の 1 回に読み込む版の数 */
export const HISTORY_PAGE = 50;

/** 変更の種類の表示 */
export const CHANGE_KIND_LABEL: Record<AgentFileChange['kind'], string> = { added: '追加', modified: '変更', deleted: '削除' };

/** ディレクトリ構成ごとの名前と置き場所(バックエンドの LAYOUTS と一致させる)。`runner` はこの構成を使う CLI */
export const LAYOUT_INFO: Record<
  AgentConfigLayout,
  { label: string; instructions: string; skillsDir: string; agentsDir: string; hooksDir: string; runner: AgentRunnerKind }
> = {
  codex: { label: 'Codex', instructions: 'AGENTS.md', skillsDir: '.agents/skills', agentsDir: '.codex/agents', hooksDir: '.codex/hooks', runner: 'codex' },
  'claude-code': {
    label: 'Claude Code',
    instructions: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    agentsDir: '.claude/agents',
    hooksDir: '.claude/hooks',
    runner: 'claude-code',
  },
  copilot: {
    label: 'GitHub Copilot',
    instructions: '.github/copilot-instructions.md',
    skillsDir: '.github/skills',
    agentsDir: '.github/agents',
    hooksDir: '.github/hooks',
    runner: 'copilot-cli',
  },
};

/** 設定の選択肢の順 */
export const LAYOUT_ORDER: AgentConfigLayout[] = ['codex', 'claude-code', 'copilot'];

/**
 * 保存の場所のパス(`AGENTS.md`・`skills/<名前>/<パス>`)を構成のパスにする。どちらでもなければそのまま返す。
 *
 * @param layout - 構成
 * @param internal - 保存の場所のパス
 * @returns 構成のパス
 */
export function toLayoutPath(layout: AgentConfigLayout, internal: string): string {
  const l = LAYOUT_INFO[layout];
  if (internal === 'AGENTS.md') return l.instructions;
  return internal.startsWith('skills/') ? `${l.skillsDir}/${internal.slice('skills/'.length)}` : internal;
}

/**
 * 版を作った操作の表示。パスは構成のパス(API が変換したもの)。
 *
 * @param v - 版
 * @param instructions - 指示ファイルのパス
 * @returns 表示
 */
export function actionLabel(v: Pick<AgentVersionSummary, 'action' | 'detail'>, instructions: string): string {
  const d = v.detail ?? {};
  switch (v.action) {
    case 'initial':
      return '最初の版';
    case 'external':
      return '画面の外での変更';
    case 'agents_md_saved':
      return `${instructions} を保存`;
    case 'skill_created':
      return `SKILL「${d.name}」を作成`;
    case 'skill_deleted':
      return `SKILL「${d.name}」を削除`;
    case 'skill_file_saved':
      return `SKILL「${d.name}」の ${d.path} を保存`;
    case 'skill_file_deleted':
      return `SKILL「${d.name}」の ${d.path} を削除`;
    case 'renamed':
      return `${d.from} を ${d.to} に名前を変更`;
    case 'restored':
      return `版 ${d.from} に戻す`;
    case 'file_restored':
      return `版 ${d.from} の ${d.path} に戻す`;
    case 'skill_restored':
      return `版 ${d.from} の SKILL「${d.name}」に戻す`;
    case 'files_changed':
      return `${d.count} 個のファイルを変更`;
  }
}

/**
 * 操作した管理者の表示。
 *
 * @param v - 版
 * @returns 表示
 */
export function userLabel(v: Pick<AgentVersionSummary, 'userName' | 'userDeleted'>): string {
  return v.userDeleted ? '削除されたアカウント' : (v.userName ?? '—');
}
