import { lintConfigFile, type LintInput } from '../src/services/agent/agent-lint';

const base = (over: Partial<LintInput>): LintInput => ({
  kind: 'skill-md',
  skill: 'demo',
  rel: 'SKILL.md',
  content: '',
  knownIndex: (d) => d === '' || d === '1',
  skillFiles: ['SKILL.md'],
  otherDescriptions: [],
  ...over,
});
const rules = (over: Partial<LintInput>) => lintConfigFile(base(over)).map((f) => `${f.level}:${f.rule}:${f.line}`);
const md = (front: string, body = '手順\n') => `---\n${front}\n---\n${body}`;

describe('AGENT 設定の点検(lintConfigFile)', () => {
  it('問題のない SKILL.md は指摘なし', () => {
    expect(rules({ content: md('name: demo\ndescription: "デモの手順"') })).toEqual([]);
  });

  it('フロントマターがない・閉じていない', () => {
    expect(rules({ content: '# demo\n手順' })).toEqual(['error:frontmatter-missing:1']);
    expect(rules({ content: '---\nname: demo\n手順' })).toEqual(['error:frontmatter-missing:1']);
    expect(rules({ content: '' })).toEqual(['error:frontmatter-missing:1']);
  });

  it('name の抜け・食い違い、description の抜け', () => {
    expect(rules({ content: md('description: d') })).toEqual(['error:name-missing:1']);
    expect(rules({ content: md('name:\ndescription: d') })).toEqual(['error:name-missing:1']);
    expect(rules({ content: md('description: d\nname: other') })).toEqual(['error:name-mismatch:3']);
    expect(rules({ content: md('name: demo') })).toEqual(['error:description-missing:1']);
  });

  it('description が長い・既定のまま・ほかと同じ', () => {
    expect(rules({ content: md(`name: demo\ndescription: ${'あ'.repeat(1025)}`) })).toEqual(['warning:description-too-long:3']);
    expect(rules({ content: md(`name: demo\ndescription: ${'あ'.repeat(1024)}`) })).toEqual([]);
    expect(rules({ content: md('name: demo\ndescription: demo スキル') })).toEqual(['warning:description-default:3']);
    expect(rules({ content: md('name: demo\ndescription: 同じ'), otherDescriptions: [' 同じ ', '別'] })).toEqual(['warning:description-duplicate:3']);
  });

  it('本文が空・既定のまま・長い、参照されていないファイル', () => {
    expect(rules({ content: md('name: demo\ndescription: d', '\n  \n') })).toEqual(['warning:body-empty:null']);
    expect(rules({ content: md('name: demo\ndescription: d', '# demo\n\n手順を記述してください。\n') })).toEqual(['info:body-template:7']);
    const long = md('name: demo\ndescription: d', 'x\n'.repeat(497));
    expect(rules({ content: long })).toEqual(['info:too-long:null']);
    expect(rules({ content: long.slice(0, -2) })).toEqual([]);
    const files = ['SKILL.md', 'references/a.md', 'scripts/run.py'];
    expect(rules({ content: md('name: demo\ndescription: d', 'references/a.md を読む\n'), skillFiles: files })).toEqual(['info:unreferenced-file:null']);
  });

  it('設定されていない番号と知られていないプレースホルダ(指示ファイルの KNOWLEDGE_LIST は知られている)', () => {
    const text = '{{KNOWLEDGE_DIR}} {{KNOWLEDGE_DIR1}} {{OUTPUT_DIR}} {{SYSTEMS}}\n{{KNOWLEDGE_DIR3}} {{KNOWLEDGE_LIST}} {{system}}';
    const ins = lintConfigFile(base({ kind: 'instructions', skill: undefined, rel: undefined, content: text }));
    expect(ins.map((f) => `${f.rule}:${f.line}`)).toEqual(['missing-var:2']);
    expect(ins[0].message).toContain('KNOWLEDGE_DIR3 が設定されていないため、このままでは質問に回答できません');
    const file = lintConfigFile(base({ kind: 'skill-file', rel: 'scripts/a.py', content: text }));
    expect(file.map((f) => `${f.level}:${f.rule}:${f.line}`)).toEqual(['error:missing-var:2', 'warning:unknown-placeholder:2']);
    expect(file[0].message).toContain('この SKILL は AI に渡されません');
    // 廃止した {{KNOWLEDGE_ROOT}} は知られていないプレースホルダとして警告する
    const root = lintConfigFile(base({ kind: 'skill-file', rel: 'a.md', content: 'rg x {{KNOWLEDGE_ROOT}}' }));
    expect(root.map((f) => `${f.level}:${f.rule}:${f.line}`)).toEqual(['warning:unknown-placeholder:1']);
    const none = lintConfigFile(base({ kind: 'skill-file', rel: 'a.md', content: '{{KNOWLEDGE_DIR}}', knownIndex: () => false }));
    expect(none[0].message).toContain('KNOWLEDGE_DIR1 が設定されていない');
  });

  it('Markdown の相対リンクの先が SKILL の中にあるか(対象外のリンク・コードブロック・SKILL の外)', () => {
    const content = [
      '[ok](references/a.md#節) ![img](<references/a.md> "題")',
      '[ng](references/b.md) [web](https://example.com) [mail](mailto:a@b) [k](knowledge://x) [top](#節) [abs](/etc/x) [ph]({{KNOWLEDGE_DIR}}x.md) [empty]()',
      '```',
      '[code](none.md)',
      '```',
      '[out](../other/SKILL.md)',
      '`[例](none.md)` [根拠](knowledge/system1/a.md) [出力](outputs/r.csv) [n](none2.md)',
    ].join('\n');
    const out = lintConfigFile(base({ kind: 'skill-file', rel: 'guide.md', content, skillFiles: ['SKILL.md', 'guide.md', 'references/a.md'] }));
    expect(out.map((f) => `${f.rule}:${f.line}`)).toEqual(['broken-link:2', 'broken-link:6', 'broken-link:7']);
    expect(out[0].message).toBe('リンク先 references/b.md が SKILL の中にありません');
    const nested = lintConfigFile(
      base({ kind: 'skill-file', rel: 'references/a.md', content: '[s](../SKILL.md) [b](b.md)', skillFiles: ['SKILL.md', 'references/a.md'] }),
    );
    expect(nested.map((f) => f.message)).toEqual(['リンク先 b.md が SKILL の中にありません']);
    expect(lintConfigFile(base({ kind: 'skill-file', rel: 'a.py', content: '[b](b.md)' }))).toEqual([]);
  });

  it('重さ → 行の順に並べる(行のない指摘が先)', () => {
    const out = rules({ content: md('name: x\ndescription: demo スキル', '\n{{FOO}}\n'), skillFiles: ['SKILL.md', 'r.md'] });
    expect(out).toEqual(['error:name-mismatch:2', 'warning:description-default:3', 'warning:unknown-placeholder:6', 'info:unreferenced-file:null']);
    expect(rules({ content: md('name: demo\ndescription: demo スキル', '') })).toEqual(['warning:body-empty:null', 'warning:description-default:3']);
  });
});
