import type { AgentConfigTree } from '../../core/models';

/** サブエージェント・フックの種類 */
export type ExtraKind = 'agent' | 'hook';

/**
 * 構成のパスが、サブエージェント・フックのどちらのディレクトリの下か。
 *
 * @param t - ファイルツリー
 * @param path - 構成のパス
 * @returns 種類(どちらでもなければ null)
 */
export function extraKindOf(t: Pick<AgentConfigTree, 'agentsDir' | 'hooksDir'>, path: string): ExtraKind | null {
  if (path.startsWith(`${t.agentsDir}/`)) return 'agent';
  if (path.startsWith(`${t.hooksDir}/`)) return 'hook';
  return null;
}

/**
 * 1 行の文字列にする(改行・前後の空白を除く)。
 *
 * @param s - 文字列
 * @returns 1 行の文字列
 */
function oneLine(s: string): string {
  return s.replace(/\s*\r?\n\s*/g, ' ').trim();
}

/**
 * 新しいサブエージェントのひな形(選んだ構成の形式)を作る。
 *
 * @param ext - 形式(`.toml` は Codex、`.md` は Claude Code・Copilot)
 * @param name - 名前
 * @param description - 説明(いつ使うか)
 * @returns ファイルの内容
 */
export function agentTemplate(ext: '.toml' | '.md', name: string, description: string): string {
  const desc = oneLine(description) || `${name} サブエージェント`;
  if (ext === '.toml') {
    const quoted = desc.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `name = "${name}"\ndescription = "${quoted}"\ndeveloper_instructions = """\nサブエージェントへの指示を書いてください。\n"""\n`;
  }
  return `---\nname: ${name}\ndescription: ${desc}\n---\n\nサブエージェントへの指示を書いてください。\n`;
}

/**
 * 新しいフックのひな形(選んだ構成の形式の JSON)を作る。
 *
 * @param layoutRunner - この構成の CLI を使う実行方式(`copilot-cli` だけ形式が違う)
 * @returns ファイルの内容
 */
export function hookTemplate(layoutRunner: string): string {
  if (layoutRunner === 'copilot-cli') {
    return JSON.stringify({ version: 1, hooks: { postToolUse: [{ type: 'command', bash: 'echo "hook"' }] } }, null, 2) + '\n';
  }
  return JSON.stringify({ hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo "hook"' }] }] } }, null, 2) + '\n';
}

/**
 * 新しい指示(ナレッジ)のひな形を作る。
 *
 * @param ext - 拡張子(Claude Code の形は適用条件を `paths` に書く)
 * @param dir - 置き先のディレクトリ
 * @returns ファイルの内容
 */
export function ruleTemplate(ext: string, dir: string): string {
  const key = ext === '.md' && dir.endsWith('.claude/rules') ? 'paths' : 'applyTo';
  return `---\n${key}: "**"\n---\n\n指示を書いてください。\n`;
}

/**
 * 新しいプロンプトのひな形を作る。
 *
 * @param name - 名前
 * @param description - 説明
 * @returns ファイルの内容
 */
export function promptTemplate(name: string, description: string): string {
  return `---\ndescription: ${oneLine(description) || name}\n---\n\n依頼の内容を書いてください。\n$ARGUMENTS\n`;
}
