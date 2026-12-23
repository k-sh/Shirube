import path from 'node:path';
import fs from 'node:fs';
import { absoluteMounts, CitationService } from '../src/services/citation.service';
import { KnowledgeService } from '../src/services/knowledge.service';
import { makeKnowledge, single, tmpDir, write } from './helpers';

describe('CitationService', () => {
  let svc: CitationService;
  let kdir: string;
  beforeAll(async () => {
    const base = tmpDir();
    const d = await makeKnowledge(base);
    kdir = d.knowledgeDir;
    svc = new CitationService(new KnowledgeService(single(d.knowledgeDir, d.originalsDir)), absoluteMounts(single(d.knowledgeDir)));
  });

  it('knowledge://default/ 形式を検出し、原本付きの根拠一覧を作る', () => {
    const r = svc.linkify('根拠: knowledge://default/sys/手順.md。');
    expect(r.content).toBe(`根拠: [手順.md](knowledge://${encodeURI('default/sys/手順.md')})。`);
    expect(r.citations).toEqual([{ path: 'default/sys/手順.md', original: 'default/sys/手順書.xlsx', originalSheet: '2' }]);
  });

  it('リンクのファイルの根拠は、ツリー・検索と同じリンクのパスにする', () => {
    fs.symlinkSync(path.join(kdir, 'sys/手順.md'), path.join(kdir, 'sys/手順-link.md'));
    const r = svc.linkify('根拠: knowledge://default/sys/手順-link.md');
    expect(r.citations.map((c) => c.path)).toEqual(['default/sys/手順-link.md']);
  });

  it('章の指定(#章)を残し、存在確認は # より前で行う。根拠一覧のパスには章を含めない', () => {
    const r = svc.linkify(
      'knowledge://default/sys/手順.md#概要 と [障害](knowledge://default/sys/障害.md#%E5%AF%BE%E5%BF%9C) と knowledge://default/none.md#x と [空](knowledge://default/note.txt#) と [壊](knowledge://default/note.txt#%E0%A4%A)',
    );
    expect(r.content).toBe(
      `[手順.md](knowledge://${encodeURI('default/sys/手順.md')}#${encodeURIComponent('概要')}) と ` +
        `[障害](knowledge://${encodeURI('default/sys/障害.md')}#${encodeURIComponent('対応')}) と knowledge://default/none.md#x と ` +
        `[空](knowledge://default/note.txt) と [壊](knowledge://default/note.txt#${encodeURIComponent('%E0%A4%A')})`,
    );
    expect(r.citations.map((c) => c.path).sort()).toEqual(['default/note.txt', 'default/sys/手順.md', 'default/sys/障害.md'].sort());
  });

  it('絶対パス・knowledge/default/ 相対・バッククォート囲みも変換し、重複は 1 件', () => {
    const text = `参照: ${path.join(kdir, 'sys/障害.md')} と \`knowledge/default/sys/障害.md\` と ./knowledge/default/note.txt`;
    const r = svc.linkify(text);
    expect(r.content).toContain(`[障害.md](knowledge://${encodeURI('default/sys/障害.md')})`);
    expect(r.content).not.toContain('`');
    expect(r.content).toContain('[note.txt](knowledge://default/note.txt)');
    expect(r.citations).toEqual([{ path: 'default/sys/障害.md', original: 'default/deep/障害.xlsx' }, { path: 'default/note.txt' }]);
  });

  it('作業ディレクトリからの相対パスの Markdown リンクを根拠にする(./・..・<…>・%20・タイトル・画像・章)', () => {
    write(kdir, 'sys/空白 あり.md', '# x');
    const r = svc.linkify(
      [
        '[手順](knowledge/default/sys/手順.md#概要)',
        '[同](./knowledge/default/sys/手順.md)',
        '[戻り](tmp/../knowledge/default/sys/障害.md "タイトル")',
        '[空白](<knowledge/default/sys/空白 あり.md>)',
        '[エンコード](knowledge/default/sys/%E7%A9%BA%E7%99%BD%20%E3%81%82%E3%82%8A.md)',
        '![図](knowledge/default/sys/img.png)',
      ].join(' '),
    );
    expect(r.content).toBe(
      [
        `[手順](knowledge://${encodeURI('default/sys/手順.md')}#${encodeURIComponent('概要')})`,
        `[同](knowledge://${encodeURI('default/sys/手順.md')})`,
        `[戻り](knowledge://${encodeURI('default/sys/障害.md')})`,
        `[空白](knowledge://${encodeURI('default/sys/空白 あり.md')})`,
        `[エンコード](knowledge://${encodeURI('default/sys/空白 あり.md')})`,
        `![図](/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('default/sys/img.png')})`,
      ].join(' '),
    );
    expect(r.citations.map((c) => c.path)).toEqual(['default/sys/手順.md', 'default/sys/障害.md', 'default/sys/空白 あり.md', 'default/sys/img.png']);
  });

  it('ナレッジ外・存在しない相対リンクは表示名だけを残し、URL・絶対 URL パス・# だけのリンクはそのまま', () => {
    const r = svc.linkify(
      [
        '[設定](../AGENTS.md)',
        '[指示](AGENTS.md)',
        '[添付](attachments/a.txt)',
        '[脱出](knowledge/default/../../etc/passwd)',
        '[エンコード脱出](knowledge/default/%2e%2e/x.md)',
        '[シンボリック](knowledge/default/escape/leak.md)',
        '[無い](knowledge/default/none.md)',
        '![無い画像](knowledge/default/none.png)',
        '[外部](https://example.com/a.md)',
        '[API](/api/files/1/content)',
        '[章](#概要)',
        '[空]()',
      ].join(' '),
    );
    expect(r.content).toBe(
      '設定 指示 添付 脱出 エンコード脱出 シンボリック 無い ![無い画像](knowledge/default/none.png) [外部](https://example.com/a.md) [API](/api/files/1/content) [章](#概要) [空]()',
    );
    expect(r.citations).toEqual([]);
  });

  it('Markdown リンク/画像のターゲットを正規化、存在しない根拠はリンク解除', () => {
    const r = svc.linkify(
      '[手順](knowledge/default/sys/手順.md#sec) ![図](knowledge://default/sys/img.png) [無い](knowledge://default/none.md) ![無い画像](knowledge://default/none.png) [外部](https://example.com)',
    );
    expect(r.content).toBe(
      `[手順](knowledge://${encodeURI('default/sys/手順.md')}#sec) ![図](/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('default/sys/img.png')}) 無い ![無い画像](knowledge://default/none.png) [外部](https://example.com)`,
    );
  });

  it('ルート外・存在しないパスはリンク化しない / URL エンコード済みも解決', () => {
    expect(svc.linkify('knowledge://default/../outside/leak.md と knowledge://default/nope.md').content).toBe(
      'knowledge://default/../outside/leak.md と knowledge://default/nope.md',
    );
    expect(svc.linkify('knowledge://default/%E3%81%82%').citations).toEqual([]);
    expect(svc.linkify(`knowledge://${encodeURI('default/sys/手順.md')}`).citations).toHaveLength(1);
  });

  it('コードブロック内は変更しない', () => {
    const t = '```\nknowledge://default/sys/手順.md\n```';
    expect(svc.linkify(t)).toEqual({ content: t, citations: [] });
  });

  it('outputs/ 参照をダウンロードリンクに置換する', () => {
    const outputs = new Map([['result.csv', '/api/files/1/content']]);
    const r = svc.linkify('作成: outputs/result.csv と [DL](outputs/result.csv) と ![](./outputs/result.csv) と `/tmp/run/outputs/result.csv`', outputs);
    expect(r.content).toBe(
      '作成: [result.csv](/api/files/1/content) と [DL](/api/files/1/content) と ![](/api/files/1/content) と [result.csv](/api/files/1/content)',
    );
  });

  it("空白・かっこ・[]・#・%・' を含むファイル名は、どの書き方でも同じファイルのリンクにする", () => {
    const names = [
      '運用 手順.md',
      '運用(改).md',
      '運用(改.md',
      '改).md',
      '[重要]手順.md',
      '手順[1].md',
      'a#b.md',
      'a%20b.md',
      "it's.md",
      '全角　空白.md',
      'd 1/手順 (2).md',
      'q?.md',
    ];
    for (const name of names) write(kdir, `odd/${name}`, '# x');
    for (const name of names) {
      const rel = `default/odd/${name}`;
      const p = `knowledge/${rel}`;
      for (const text of [`[表示](${p})`, `[表示](<${p}>)`, `[表示](knowledge/default/odd/${encodeURIComponent(name)})`, `\`${p}\``, `根拠は ${p} です`]) {
        const r = svc.linkify(text);
        expect([text, r.citations.map((c) => c.path)]).toEqual([text, [rel]]);
        const href = /\]\(knowledge:\/\/([^)\s#?]*)\)/.exec(r.content)?.[1] as string;
        expect([text, decodeURIComponent(href)]).toEqual([text, rel]);
      }
    }
  });

  it('1 行の複数のリンク・章・タイトル・画像・対応しない [ の表示名を、取り違えずに変換する', () => {
    write(kdir, 'odd2/図 (1).png', 'x');
    write(kdir, 'odd2/a b.md', '# x');
    const md = encodeURI('default/odd2/a b.md');
    const r = svc.linkify(
      '[無し](knowledge/default/none (1).md) と [有り](knowledge/default/odd2/a b.md#章 "題") と ![図](knowledge/default/odd2/図 (1).png)。' +
        '[a]b](knowledge/default/odd2/a b.md) knowledge/default/odd2/a b.md#章 と knowledge/default/odd2/a b.md)',
    );
    expect(r.content).toBe(
      `無し と [有り](knowledge://${md}#${encodeURIComponent('章')}) と ![図](/api/knowledge/raw?root=knowledge&path=default%2Fodd2%2F%E5%9B%B3%20%281%29.png)。` +
        `[a\\]b](knowledge://${md}) [a b.md](knowledge://${md}#${encodeURIComponent('章')}) と [a b.md](knowledge://${md}))`,
    );
  });

  it('パスの途中に knowledge/ を含む名前は 1 つのリンクにし、置き場所だけの表記はそのまま', () => {
    write(kdir, 'odd3/a knowledge/b.md', '# x');
    const r = svc.linkify('knowledge/default/odd3/a knowledge/b.md と knowledge/ の下');
    expect(r.content).toBe(`[b.md](knowledge://${encodeURI('default/odd3/a knowledge/b.md')}) と knowledge/ の下`);
  });

  it('コード・かっこ書き・別の名前のファイルを書き換えず、`..`・タイトル・句点つきのコードも扱う', () => {
    write(kdir, 'odd4/a.md', '# x');
    const link = `[x](knowledge://default/odd4/a.md)`;
    const name = `[a.md](knowledge://default/odd4/a.md)`;
    for (const same of [
      '`handlers[name](req, res)` を呼ぶ',
      '注意[重要](必ず 確認する)です',
      'knowledge/default/odd4/a.md.bak と knowledge/default/odd4/a.md_old は無い',
      '`cat knowledge/default/odd4/a.md` と `knowledge/default/none.md`',
      '\uE0009\uE000',
      '`\uE0000\uE000`',
    ]) {
      expect(svc.linkify(same).content).toBe(same);
    }
    expect(svc.linkify('[x](knowledge/default/d/../odd4/a.md) [x](knowledge//default/odd4/a.md)').content).toBe(`${link} ${link}`);
    expect(svc.linkify("[x](knowledge/default/odd4/a.md 'タイトル') [x](<knowledge/default/odd4/a.md> 'タイトル')").content).toBe(`${link} ${link}`);
    expect(svc.linkify('`knowledge/default/odd4/a.md.` と `knowledge/default/odd4/a.md を開く`').content).toBe(`${name}. と ${name} を開く`);
    expect(svc.linkify('[`a.md`](knowledge/default/odd4/a.md) [無し](<none x.md>)').content).toBe('[`a.md`](knowledge://default/odd4/a.md) 無し');
  });

  it('リンクの形でない ]( と、長い行はそのまま', () => {
    for (const text of [
      'x](knowledge/default/note.txt)',
      '[a](',
      `knowledge/default/${'x'.repeat(2000)}`,
      '`knowledge/default/none.md` と `code` と knowledge/default/ の下',
    ]) {
      expect(svc.linkify(text).content).toBe(text);
    }
  });
});
