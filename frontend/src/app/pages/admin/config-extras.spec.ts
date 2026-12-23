import { describe, expect, it } from 'vitest';
import { checkMoveExtra, checkNewExtra } from './config-draft-rules';
import { agentTemplate, extraKindOf, hookTemplate, promptTemplate, ruleTemplate } from './config-extras';

describe('サブエージェント・フックの補助', () => {
  const t = { agentsDir: '.codex/agents', hooksDir: '.codex/hooks' };

  it('パスの種類を、ディレクトリで見分ける', () => {
    expect(extraKindOf(t, '.codex/agents/a.toml')).toBe('agent');
    expect(extraKindOf(t, '.codex/hooks/a.json')).toBe('hook');
    expect(extraKindOf(t, 'AGENTS.md')).toBeNull();
  });

  it('サブエージェントの雛形: toml は引用符を逃がし、md は front matter。説明が空なら既定の説明', () => {
    expect(agentTemplate('.toml', 'rv', 'a "b"\\c\nd')).toContain('description = "a \\"b\\"\\\\c d"');
    expect(agentTemplate('.toml', 'rv', '')).toContain('rv サブエージェント');
    expect(agentTemplate('.md', 'rv', '説明')).toBe('---\nname: rv\ndescription: 説明\n---\n\nサブエージェントへの指示を書いてください。\n');
  });

  it('フックの雛形: Copilot だけ形式が違う', () => {
    expect(JSON.parse(hookTemplate('copilot-cli'))).toHaveProperty('hooks.postToolUse');
    expect(JSON.parse(hookTemplate('codex'))).toHaveProperty('hooks.PostToolUse');
  });

  it('新しい名前の検査: 規則・重複', () => {
    expect(checkNewExtra('Bad Name', '.codex/hooks', '.json', [])).toContain('小文字');
    expect(checkNewExtra('a', '.codex/hooks', '.json', ['.codex/hooks/a.json'])).toBe('a.json は既にあります');
    expect(checkNewExtra('b', '.codex/hooks', '.json', ['.codex/hooks/a.json'])).toBeNull();
  });

  it('名前の変更の検査: 場所・拡張子・規則・重複', () => {
    const f = ['.codex/hooks/a.json', '.codex/hooks/b.json'];
    const m = (to: string) => checkMoveExtra('.codex/hooks/a.json', to, '.codex/hooks', ['.json'], f);
    expect(m('x/a.json')).toContain('.json');
    expect(m('.codex/hooks/a.txt')).toContain('.json');
    expect(m('.codex/hooks/A.json')).toContain('小文字');
    expect(m('.codex/hooks/b.json')).toBe('b.json は既にあります');
    expect(m('.codex/hooks/a.json')).toBeNull();
    expect(m('.codex/hooks/c.json')).toBeNull();
  });

  it('ナレッジの指示の雛形: Claude Code は paths、ほかは applyTo に適用条件を書く', () => {
    expect(ruleTemplate('.md', 'knowledge/a/.claude/rules')).toContain('paths: "**"');
    expect(ruleTemplate('.md', 'knowledge/a/.codex/instructions')).toContain('applyTo: "**"');
    expect(ruleTemplate('.instructions.md', 'knowledge/a/.github/instructions')).toContain('applyTo');
  });

  it('プロンプトの雛形: 説明(なければ名前)と引数の置き場所を書く', () => {
    expect(promptTemplate('ask', ' 聞く\n内容 ')).toContain('description: 聞く 内容');
    expect(promptTemplate('ask', '')).toContain('description: ask');
    expect(promptTemplate('ask', '')).toContain('$ARGUMENTS');
  });
});
