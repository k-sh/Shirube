import { buildAgentsMd } from '../src/services/agent/agents-md-template';

describe('buildAgentsMd', () => {
  it('ナレッジもスキルもシステムもないときは既定の例を使う', () => {
    const md = buildAgentsMd({ knowledge: [], skills: [], systems: [] });
    expect(md).toContain('- 使えるスキルがありません。SKILL タブで作成してください。');
    expect(md).toContain('[運用手順.md]({{KNOWLEDGE_ROOT}}運用手順.md)');
    expect(md).toContain('{"system":"system1","environment":"本番","agent":"knowledge-search"');
    expect(md).toContain('"options":["system1","system3","どちらも調べる"]');
    for (const p of ['{{KNOWLEDGE_LIST}}', '{{SYSTEMS}}', '{{OUTPUT_DIR}}']) expect(md).toContain(p);
  });

  it('スキルごとの調べるナレッジ・説明の整形・システム 1 件と 2 件', () => {
    const knowledge = [
      { index: 2, name: 'sys2' },
      { index: 5, name: 'sys5' },
    ];
    const skills = [
      { name: 'all', description: '', knowledge, allKnowledge: true },
      { name: 'two', description: ' 二つ目を\n  調べる {{KNOWLEDGE_DIR9}} ', knowledge: [knowledge[0], knowledge[1]], allKnowledge: false },
      { name: 'none', description: 'x', knowledge: [], allKnowledge: false },
      { name: 'single', description: 'y', knowledge: [{ index: 1, name: null }], allKnowledge: false },
    ];
    const md = buildAgentsMd({ knowledge, skills, systems: ['販売"系'] });
    expect(md).toContain('- `all`: (説明なし)(調べるナレッジ: すべてのナレッジ(`{{KNOWLEDGE_ROOT}}`))');
    expect(md).toContain(
      '- `two`: 二つ目を 調べる \uFF5B\uFF5BKNOWLEDGE_DIR9\uFF5D\uFF5D(調べるナレッジ: `{{KNOWLEDGE_DIR2}}`(sys2)、`{{KNOWLEDGE_DIR5}}`(sys5))',
    );
    expect(md).toContain('- `none`: x(調べるナレッジ: すべてのナレッジ(`{{KNOWLEDGE_ROOT}}`))');
    expect(md).toContain('- `single`: y(調べるナレッジ: `{{KNOWLEDGE_DIR1}}`)');
    expect(md).toContain('[運用手順.md]({{KNOWLEDGE_DIR2}}運用手順.md)');
    expect(md).toContain('{"system":"販売\\"系","environment":"本番","agent":"all"');
    expect(md).toContain('"options":["system1","system3","どちらも調べる"]');
    const two = buildAgentsMd({ knowledge, skills, systems: ['a', 'b', 'c'] });
    expect(two).toContain(
      '{"clarify":{"question":"どのシステムについての質問ですか?","reason":"『夜間バッチ』は a と b の両方にあります","options":["a","b","どちらも調べる"]}}',
    );
    // 経路のブロックは JSON として読める
    const block = /```shirube\n {2}(.*)\n/.exec(md) as RegExpExecArray;
    expect(JSON.parse(block[1]).routes[0].system).toBe('販売"系');
  });
});
