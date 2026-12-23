import fs from 'node:fs';
import path from 'node:path';
import { agentFile, knowledgeDescription, knowledgeInstructions, placeNames } from '../src/services/agent/knowledge-assembly';
import { frontValue, readKnowledgeConfig, splitFrontMatter, validKnowledgeRest } from '../src/services/agent/knowledge-config';
import { tmpDir } from './helpers';

/** 起点の下にファイルを書く */
function put(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

describe('ナレッジの設定の読み取り', () => {
  it('3 つの形式を共通のパスにまとめ、同じ名前は選んでいる構成、登録したものを優先する', () => {
    const base = tmpDir();
    const kb = path.join(base, 'kb');
    const reg = path.join(base, 'reg');
    put(kb, {
      '.github/copilot-instructions.md': 'copilot の指示',
      'CLAUDE.md': 'claude の指示',
      '.github/instructions/sql/db.instructions.md': '---\napplyTo: "**/*.sql"\n---\nSQL の指示',
      '.claude/rules/style.md': '文体',
      '.codex/prompts/ask.md': '聞く',
      '.github/prompts/report.prompt.md': '---\ndescription: 報告\n---\n$ARGUMENTS を報告',
      '.claude/agents/checker.md': '---\nname: checker\ndescription: 確認\n---\n確認する',
      '.codex/agents/checker.toml': 'name = "checker"\ndeveloper_instructions = "codex"',
      '.codex/agents/other.toml': 'name = "other"\ndeveloper_instructions = "別"',
      '.agents/skills/deploy/SKILL.md': '---\nname: deploy\ndescription: 配置\n---\n手順',
      '.agents/skills/deploy/run.sh': 'echo',
      '.github/skills/deploy/SKILL.md': '---\nname: deploy\ndescription: GitHub の配置\n---\n手順',
    });
    const claude = readKnowledgeConfig(kb, reg, 'claude-code');
    const text = (rest: string, c = claude): string => fs.readFileSync(c.files.get(rest)!.full, 'utf8');
    expect(text('instructions.md')).toBe('claude の指示');
    expect([...claude.files.keys()].sort()).toEqual([
      'agents/checker.md',
      'agents/other.toml',
      'instructions.md',
      'prompts/ask.md',
      'prompts/report.md',
      'rules/sql-db.md',
      'rules/style.md',
      'skills/deploy/SKILL.md',
    ]);
    expect(text('skills/deploy/SKILL.md')).toContain('GitHub の配置');
    const codex = readKnowledgeConfig(kb, reg, 'codex');
    expect(codex.files.has('agents/checker.toml')).toBe(true);
    expect(codex.files.has('skills/deploy/run.sh')).toBe(true);
    expect(claude.problems).toEqual([]);

    put(reg, { 'instructions.md': '登録した指示', 'agents/checker.toml': 'name = "checker"\ndeveloper_instructions = "登録"', 'junk.bin': 'x' });
    const merged = readKnowledgeConfig(kb, reg, 'claude-code');
    expect(text('instructions.md', merged)).toBe('登録した指示');
    expect(merged.files.get('instructions.md')!.origin).toBe('registered');
    expect(merged.files.has('agents/checker.md')).toBe(false);
    expect(merged.files.has('junk.bin')).toBe(false);
  });

  it('ナレッジの外を指すリンク・大きすぎる・テキストでない・名前の合わないものは使わず、理由を残す', () => {
    const base = tmpDir();
    const kb = path.join(base, 'kb');
    put(base, { 'outside/secret.md': '秘密' });
    put(kb, {
      '.claude/rules/big.md': 'a'.repeat(1024 * 1024 + 1),
      '.claude/rules/bin.md': 'a\0b',
      '.claude/rules/bad name.md': 'x',
      '.claude/skills/Bad/SKILL.md': 'x',
      '.claude/skills/empty/note.md': 'x',
      '.claude/skills/loop/SKILL.md': 'x',
    });
    fs.symlinkSync(path.join(base, 'outside', 'secret.md'), path.join(kb, 'CLAUDE.md'));
    fs.symlinkSync(path.join(kb, '.claude/skills/loop'), path.join(kb, '.claude/skills/loop/self'));
    for (let i = 0; i <= 100; i++) put(kb, { [`.claude/skills/many/f${i}.md`]: 'x' });
    put(kb, { '.claude/skills/many/SKILL.md': 'x' });
    const c = readKnowledgeConfig(kb, path.join(base, 'reg'), 'claude-code');
    expect([...c.files.keys()]).toEqual(['skills/loop/SKILL.md']);
    expect(c.problems.map((p) => p.path).sort()).toEqual([
      '.claude/rules/bad name.md',
      '.claude/rules/big.md',
      '.claude/rules/bin.md',
      '.claude/skills/Bad',
      '.claude/skills/empty',
      '.claude/skills/many',
      'CLAUDE.md',
    ]);
    expect(readKnowledgeConfig(path.join(base, 'none'), path.join(base, 'reg'), 'codex').files.size).toBe(0);
  });

  it('共通のパスの形を確かめる', () => {
    for (const ok of ['instructions.md', 'description.txt', 'rules/a.md', 'prompts/日本語.md', 'agents/a.toml', 'skills/s/SKILL.md', 'skills/s/d/x.py'])
      expect(validKnowledgeRest(ok)).toBe(true);
    for (const ng of ['other.md', 'rules/a/b.md', 'rules/.a.md', 'agents/A.md', 'skills/s', 'skills/S/x', 'skills/s/.env', 'skills/s/../x', 'hooks/a.json'])
      expect(validKnowledgeRest(ng)).toBe(false);
  });

  it('組み立て: 重なる名前にはナレッジの名前を付け、指示の節と説明を作る', () => {
    const base = tmpDir();
    const make = (name: string, files: Record<string, string>) => {
      const reg = path.join(base, name);
      put(reg, files);
      return { name, config: readKnowledgeConfig(path.join(base, 'none'), reg, 'codex') };
    };
    const a = make('a', {
      'instructions.md': '---\nx: 1\n---\nA の指示 {{OUTPUT_DIR}}',
      'rules/db.md': '---\npaths: db/**\n---\nDB',
      'skills/search/SKILL.md': '---\nname: search\ndescription: A の検索\n---\n本文',
      'agents/checker.md': '---\nname: checker\n---\n確認する',
      'agents/empty.md': '---\nname: empty\n---\n',
    });
    const b = make('b', { 'description.txt': ' B の\n説明 ', 'skills/search/SKILL.md': '本文だけ', 'agents/checker.toml': 'developer_instructions = "b"' });
    const placed = placeNames([a, b], { skills: ['b-search'], agents: [] });
    expect(placed.skills.map((s) => [s.name, s.key])).toEqual([
      ['a-search', 'a/search'],
      ['b-search-2', 'b/search'],
    ]);
    expect(placed.agents.map((x) => x.name)).toEqual(['a-checker', 'b-checker']);
    const [first, second] = placed.agents;
    expect(agentFile(first, '.md')).toContain('name: a-checker');
    expect(agentFile(first, '.toml')).toContain('name = "a-checker"');
    expect(agentFile(second, '.md')).toContain('name: b-checker');
    const md = knowledgeInstructions([a, b], (t) => t.replaceAll('{{OUTPUT_DIR}}', 'outputs/'));
    expect(md).toContain('## ナレッジ a の指示');
    expect(md).toContain('A の指示 outputs/');
    expect(md).toContain('### 指示: db(適用条件: db/**)');
    expect(md).not.toContain('ナレッジ b');
    expect(knowledgeInstructions([b], (t) => t)).toBe('');
    expect(knowledgeDescription(a.config)).toBe('A の指示 {{OUTPUT_DIR}} / A の検索');
    expect(knowledgeDescription(b.config)).toBe('B の 説明');
    expect(splitFrontMatter('本文').front).toBe('');
    expect(frontValue("a: 'x'", 'a')).toBe('x');
    expect(frontValue('', 'a')).toBe('');
    expect(frontValue('d: >-\n  一行目\n\n  二行目\nx: 1', 'd')).toBe('一行目 二行目');
    expect(frontValue('paths:\n  - "a/**"\n  - b', 'paths')).toBe('a/**, b');
    expect(frontValue('d: はじめ\n  つづき', 'd')).toBe('はじめ つづき');
  });
});
