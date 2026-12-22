import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { MAX_CELL_CHARS, MAX_OUTPUT_BYTES, MAX_OUTPUT_FILES, MAX_ROWS, MAX_SHEETS, outputTools } from '../src/services/agent/original-agent/output-tools';
import { runTool, type ToolContext } from '../src/services/agent/original-agent/tools';
import { tmpDir } from './helpers';

describe('Knowledge Compass のファイル出力のツール', () => {
  let out: string;
  let ctx: ToolContext;
  const tools = outputTools();
  const call = (name: string, args: unknown) => runTool(tools, name, JSON.stringify(args), ctx);

  beforeEach(() => {
    out = path.join(tmpDir(), 'outputs');
    ctx = { outputDir: out, signal: new AbortController().signal } as unknown as ToolContext;
  });

  it('write_file: 作成し、同じ名前は上書きせず連番にする(出力先がなくても作る)', async () => {
    const r = await call('write_file', { name: '結果.md', content: '# 結果' });
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining('作成しました: 結果.md') });
    expect((await call('write_file', { name: '結果.md', content: '2' })).text).toContain('結果_2.md');
    expect((await call('write_file', { name: '結果.md', content: '3' })).text).toContain('結果_3.md');
    expect(fs.readFileSync(path.join(out, '結果.md'), 'utf8')).toBe('# 結果');
    for (const ext of ['csv', 'json', 'txt']) expect((await call('write_file', { name: `a.${ext}`, content: 'x' })).ok).toBe(true);
  });

  it('write_file: ディレクトリ・隠しファイル・拡張子・引数の誤りを拒否する', async () => {
    for (const name of ['a/b.md', '../a.md', 'a\\b.md', '.hidden.md', 'a..md', '/etc/x.md']) {
      expect((await call('write_file', { name, content: 'x' })).ok).toBe(false);
    }
    expect((await call('write_file', { name: 'a.exe', content: 'x' })).text).toContain('拡張子は');
    expect((await call('write_file', { name: 'a', content: 'x' })).ok).toBe(false);
    expect(await call('write_file', { content: 'x' })).toMatchObject({ ok: false, malformed: true });
    expect(await call('write_file', { name: 'a.md', content: 1 })).toMatchObject({ ok: false, malformed: true });
    expect(fs.existsSync(out) ? fs.readdirSync(out) : []).toEqual([]);
  });

  it('write_file: 大きすぎる内容と、個数の上限を拒否する', async () => {
    expect((await call('write_file', { name: 'big.txt', content: 'x'.repeat(MAX_OUTPUT_BYTES + 1) })).text).toContain('大きすぎます');
    for (let i = 0; i < MAX_OUTPUT_FILES; i++) expect((await call('write_file', { name: `f${i}.txt`, content: 'x' })).ok).toBe(true);
    expect((await call('write_file', { name: 'over.txt', content: 'x' })).text).toContain('作れるファイルは 10 個まで');
  });

  it('create_excel: シートと行を書き、拡張子は省略できる。= で始まるセルは数式にしない', async () => {
    const r = await call('create_excel', {
      name: '表',
      sheets: [
        {
          name: '一覧[1]',
          rows: [
            ['項目', '値'],
            ['式', '=1+1'],
            ['数', 5 as unknown as string],
          ],
        },
        { name: '一覧[1]', rows: [] },
        { name: '', rows: [['x', null as unknown as string]] },
        { name: 'あ'.repeat(40), rows: [] },
        { rows: [] },
      ],
    });
    expect(r.ok).toBe(true);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(out, '表.xlsx'));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['一覧_1_', '一覧_1__2', 'Sheet3', 'あ'.repeat(31), 'Sheet5']);
    const ws = wb.worksheets[0];
    expect(ws.getCell('A2').value).toBe('式');
    expect(ws.getCell('B2').value).toBe('=1+1');
    expect(ws.getCell('B3').value).toBe('5');
    expect(wb.worksheets[2].getCell('B1').value).toBe('');
    expect((await call('create_excel', { name: '表.xlsx', sheets: [{ name: 's', rows: [] }] })).text).toContain('表_2.xlsx');
  });

  it('create_excel: 誤った引数・上限を拒否する', async () => {
    const sheet = { name: 's', rows: [['a']] };
    expect((await call('create_excel', { name: 'a.csv', sheets: [sheet] })).text).toContain('拡張子は');
    expect(await call('create_excel', { name: 'a', sheets: [] })).toMatchObject({ malformed: true });
    expect(await call('create_excel', { name: 'a', sheets: 'x' })).toMatchObject({ malformed: true });
    expect(await call('create_excel', { sheets: [sheet] })).toMatchObject({ malformed: true });
    expect(await call('create_excel', { name: 'a', sheets: [{ name: 's' }] })).toMatchObject({ malformed: true });
    expect(await call('create_excel', { name: 'a', sheets: [null] })).toMatchObject({ malformed: true });
    expect(await call('create_excel', { name: 'a', sheets: [{ name: 's', rows: ['x'] }] })).toMatchObject({ malformed: true });
    expect((await call('create_excel', { name: 'a', sheets: Array.from({ length: MAX_SHEETS + 1 }, () => sheet) })).text).toContain('シートは 10 個まで');
    expect((await call('create_excel', { name: 'a', sheets: [{ name: 's', rows: Array.from({ length: MAX_ROWS + 1 }, () => []) }] })).text).toContain('行は');
    expect((await call('create_excel', { name: 'a', sheets: [{ name: 's', rows: [['x'.repeat(MAX_CELL_CHARS + 1)]] }] })).text).toContain('セルは');
    expect(fs.existsSync(out) ? fs.readdirSync(out) : []).toEqual([]);
  });

  it('create_excel: 5MB を超える結果は拒否する', async () => {
    // 圧縮しにくい内容(乱数)で、zip にしても 5MB を超える大きさにする
    const rows = Array.from({ length: 700 }, () => Array.from({ length: 5 }, () => crypto.randomBytes(MAX_CELL_CHARS / 2).toString('hex')));
    const r = await call('create_excel', { name: 'big', sheets: [{ name: 's', rows }] });
    expect(r.text).toContain('大きすぎます');
  });
});
