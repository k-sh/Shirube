import fs from 'node:fs';
import path from 'node:path';
import { KnowledgeService } from '../src/services/knowledge.service';
import { formatByName, looksLikeText, sniffFile, SNIFF_BYTES, type FormatRule } from '../src/services/text-format';
import { single, tmpDir, write } from './helpers';

describe('formatByName(既定の表)', () => {
  it.each([
    ['a.c', 'c'],
    ['a.H', 'c'],
    ['rules.mk', 'makefile'],
    ['Makefile', 'makefile'],
    ['makefile', 'makefile'],
    ['GNUmakefile', 'makefile'],
    ['a.ts', 'typescript'],
    ['a.tsx', 'typescript'],
    ['a.mts', 'typescript'],
    ['a.cts', 'typescript'],
    ['a.yaml', 'yaml'],
    ['a.yml', 'yaml'],
    ['a.json', 'json'],
    ['a.sql', 'sql'],
    ['a.sh', 'shell'],
    ['A.SH', 'shell'],
    ['a.ps1', 'powershell'],
    ['a.bat', 'batch'],
    ['a.cmd', 'batch'],
    ['a.csv', 'csv'],
    ['a.tsv', 'tsv'],
    ['a.txt', 'plain'],
    ['a.log', 'plain'],
  ])('%s → %s', (name, format) => {
    expect(formatByName(name, name, [], true)).toEqual({ kind: 'text', format });
  });

  it('Markdown と未知の名前', () => {
    expect(formatByName('a.md', 'a.md', [], true)).toEqual({ kind: 'markdown' });
    expect(formatByName('a.ddl', 'a.ddl', [], true)).toBeUndefined();
    expect(formatByName('README', 'README', [], true)).toBeUndefined();
  });
});

describe('formatByName(規則)', () => {
  const rules: FormatRule[] = [
    { type: 'name', value: 'readme', format: 'markdown' },
    { type: 'dir', value: 'db/schema', format: 'json' },
    { type: 'ext', value: '.ddl', format: 'sql' },
    { type: 'ext', value: '.txt', format: 'csv' },
  ];

  it('上から評価して最初の一致を使い、既定より優先する', () => {
    expect(formatByName('x.ddl', 'a/x.ddl', rules, true)).toEqual({ kind: 'text', format: 'sql' });
    expect(formatByName('x.ddl', 'db/schema/x.ddl', rules, true)).toEqual({ kind: 'text', format: 'json' });
    expect(formatByName('README', 'db/schema/README', rules, true)).toEqual({ kind: 'markdown' });
    expect(formatByName('a.txt', 'a.txt', rules, true)).toEqual({ kind: 'text', format: 'csv' });
  });

  it('ディレクトリはパスの区切り単位で一致し、useDir が false なら使わない', () => {
    expect(formatByName('x.c', 'db/schemas/x.c', rules, true)).toEqual({ kind: 'text', format: 'c' });
    expect(formatByName('x.c', 'db/schema/x.c', rules, false)).toEqual({ kind: 'text', format: 'c' });
  });
});

describe('looksLikeText / sniffFile', () => {
  it('UTF-8 と NUL・不正なバイト列', () => {
    expect(looksLikeText(Buffer.from('日本語 text\n'))).toBe(true);
    expect(looksLikeText(Buffer.alloc(0))).toBe(true);
    expect(looksLikeText(Buffer.from([0x61, 0x00, 0x62]))).toBe(false);
    expect(looksLikeText(Buffer.from([0x82, 0xa0, 0x82, 0xa2, 0x61]))).toBe(false); // Shift_JIS
  });

  it('末尾で切れた多バイト文字は除いて判定する', () => {
    const jp = Buffer.from('あ');
    expect(looksLikeText(Buffer.concat([Buffer.from('ab'), jp.subarray(0, 2)]))).toBe(true);
    expect(looksLikeText(Buffer.concat([Buffer.from('ab'), jp.subarray(0, 1)]))).toBe(true);
  });

  it('先頭 SNIFF_BYTES だけを読む', () => {
    const dir = tmpDir();
    const big = path.join(dir, 'big');
    // 4096 バイト目の位置で「あ」(3 バイト)が切れる
    fs.writeFileSync(big, Buffer.concat([Buffer.from('a'.repeat(SNIFF_BYTES - 1)), Buffer.from('あいう')]));
    expect(sniffFile(big)).toBe(true);
    fs.writeFileSync(big, Buffer.concat([Buffer.from('a'.repeat(SNIFF_BYTES)), Buffer.from([0])]));
    expect(sniffFile(big)).toBe(true);
  });
});

describe('KnowledgeService の表示形式', () => {
  let kd: string;
  let od: string;
  let rules: FormatRule[];
  let k: KnowledgeService;
  beforeAll(() => {
    const base = tmpDir();
    kd = path.join(base, 'k');
    od = path.join(base, 'o');
    write(kd, 'src/main.c', 'int main(void) { return 0; }\n');
    write(kd, 'src/Makefile', 'all:\n\tcc main.c\n');
    write(kd, 'db/create.ddl', 'CREATE TABLE t (id INT);\n');
    write(kd, 'conf/app.cfg', '{"a": 1}\n');
    write(kd, 'notes/README', 'メモ\n');
    write(kd, 'notes/doc.page', '# 見出し\n');
    write(kd, 'notes/blob', Buffer.from([0x00, 0x01, 0x02]));
    write(kd, 'conf/pic.png', Buffer.from([0x89, 0x50]));
    write(od, 'conf/x.cfg', '{"b": 2}\n');
    rules = [];
    k = new KnowledgeService(single(kd, od), 0, () => rules);
  });

  it('一覧に表示形式が付き、内容による判定でプレーンテキスト・その他になる', () => {
    expect(k.list('default/src')).toEqual([
      expect.objectContaining({ name: 'main.c', kind: 'text', format: 'c' }),
      expect.objectContaining({ name: 'Makefile', kind: 'text', format: 'makefile' }),
    ]);
    expect(k.list('default/notes').map((e) => [e.name, e.kind, e.format])).toEqual([
      ['blob', 'other', undefined],
      ['doc.page', 'text', 'plain'],
      ['README', 'text', 'plain'],
    ]);
  });

  it('規則が一覧と表示に反映され、画像は規則の対象外、原本ではディレクトリの規則を使わない', async () => {
    rules = [
      { type: 'ext', value: '.ddl', format: 'sql' },
      { type: 'dir', value: 'default/conf', format: 'json' },
      { type: 'ext', value: '.page', format: 'markdown' },
      { type: 'ext', value: '.png', format: 'plain' },
    ];
    expect(k.list('default/db')[0]).toMatchObject({ kind: 'text', format: 'sql' });
    expect(await k.read('knowledge', 'default/db/create.ddl')).toMatchObject({ kind: 'text', format: 'sql', content: 'CREATE TABLE t (id INT);\n' });
    expect(await k.read('knowledge', 'default/conf/app.cfg')).toMatchObject({ kind: 'text', format: 'json' });
    expect(await k.read('knowledge', 'default/notes/doc.page')).toMatchObject({ kind: 'markdown', content: '# 見出し\n' });
    const png = await k.read('knowledge', 'default/conf/pic.png');
    expect(png.kind).toBe('image');
    expect(png.format).toBeUndefined();
    expect(await k.read('originals', 'default/conf/x.cfg')).toMatchObject({ kind: 'text', format: 'plain' });
    const blob = await k.read('knowledge', 'default/notes/blob');
    expect(blob.kind).toBe('other');
    expect(blob.content).toBeUndefined();
  });
});
