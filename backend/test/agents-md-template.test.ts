import { buildAgentsMd } from '../src/services/agent/agents-md-template';

describe('buildAgentsMd', () => {
  it('ナレッジもスキルもシステムもないときは既定の例を使う', () => {
    const md = buildAgentsMd({ subagents: [], knowledge: [], skills: [], systems: [] });
    expect(md).toContain('- 使えるスキルがありません。SKILL タブで作成してください。');
    expect(md).toContain('[運用手順.md](knowledge/運用手順.md)');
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
      { name: 'all', description: '', knowledge, systems: [] },
      { name: 'two', description: ' 二つ目を\n  調べる {{KNOWLEDGE_DIR9}} ', knowledge: [knowledge[0], knowledge[1]], systems: [] },
      { name: 'none', description: 'x', knowledge: [], systems: [] },
      { name: 'single', description: 'y', knowledge: [{ index: 1, name: 'sys1' }], systems: [] },
    ];
    const md = buildAgentsMd({ subagents: [], knowledge, skills, systems: ['販売"系'] });
    expect(md).toContain('- `all`: (説明なし)(調べるナレッジ: `knowledge/sys2/`、`knowledge/sys5/`)');
    expect(md).toContain('- `two`: 二つ目を 調べる \uFF5B\uFF5BKNOWLEDGE_DIR9\uFF5D\uFF5D(調べるナレッジ: `knowledge/sys2/`、`knowledge/sys5/`)');
    expect(md).toContain('- `none`: x(調べるナレッジ: 指定なし(スキルのファイルにナレッジの場所 knowledge/<名前>/ がありません))');
    expect(md).toContain('- `single`: y(調べるナレッジ: `knowledge/sys1/`)');
    expect(md).not.toContain('使うシステム');
    expect(md).not.toContain('対象システムが指定されたとき');
    expect(md).toContain('[運用手順.md](knowledge/sys2/運用手順.md)');
    expect(md).toContain('{"system":"販売\\"系","environment":"本番","agent":"all"');
    // システムが 1 つなら環境を確かめる例にする
    expect(md).toContain(
      '{"clarify":{"question":"どの環境についての質問ですか?","reason":"『夜間バッチ』は 販売\\"系 の本番と開発の両方にあります","options":["本番","開発","どちらも調べる"]}}',
    );
    expect(md).not.toContain('system3');
    const two = buildAgentsMd({ subagents: [], knowledge, skills, systems: ['a', 'b', 'c'] });
    expect(two).toContain(
      '{"clarify":{"question":"どのシステムについての質問ですか?","reason":"『夜間バッチ』は a と b の両方にあります","options":["a","b","どちらも調べる"]}}',
    );
    // システムごとの対応づけがあるときは、スキルの行に使うシステムと、選び方の一文を加える
    const linked = buildAgentsMd({
      subagents: [],
      knowledge,
      skills: [
        { ...skills[0], systems: ['a', 'b{{X}}'] },
        { ...skills[1], systems: [] },
      ],
      systems: ['a', 'b{{X}}'],
    });
    expect(linked).toContain('(調べるナレッジ: `knowledge/sys2/`、`knowledge/sys5/`)(使うシステム: a、b\uFF5B\uFF5BX\uFF5D\uFF5D)');
    expect(linked).toContain('(使うシステム: 指定なし。対象システムを指定しない質問だけ)');
    expect(linked).toContain(
      '- 対象システムが指定されたときは、そのシステムを使うスキルの中から選んでください。指定がないときは、すべてのスキルから選んでください。',
    );
    // 経路のブロックは JSON として読める
    const block = /```knowledge-compass\n {2}(.*)\n/.exec(md) as RegExpExecArray;
    expect(JSON.parse(block[1]).routes[0].system).toBe('販売"系');
    // 波括弧はプレースホルダにならないよう JSON のエスケープで書き、読み込むと元の名前に戻る
    const brace = buildAgentsMd({ subagents: [], knowledge, skills, systems: ['a{{X}}', 'b'] });
    expect(brace).not.toContain('{{X}}');
    const routes = /```knowledge-compass\n {2}(.*)\n/.exec(brace) as RegExpExecArray;
    expect(JSON.parse(routes[1]).routes[0].system).toBe('a{{X}}');
    const clarify = [...brace.matchAll(/```knowledge-compass\n {2}(.*)\n/g)][1];
    expect(JSON.parse(clarify[1]).clarify.options).toEqual(['a{{X}}', 'b', 'どちらも調べる']);
  });
});
