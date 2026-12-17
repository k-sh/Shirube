import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { cellText, MAX_COLS, MAX_ROWS, readWorkbook } from '../src/services/excel.service';
import { frontMatterOriginal, frontMatterSheet, KnowledgeService, kindOf } from '../src/services/knowledge.service';
import { makeKnowledge, single, tmpDir, write, writeXlsx } from './helpers';

describe('excel', () => {
  it('cellText は各種セル値を文字列化する', () => {
    expect(cellText(null)).toBe('');
    expect(cellText(undefined as never)).toBe('');
    expect(cellText(new Date('2026-01-02T00:00:00Z'))).toBe('2026-01-02');
    expect(cellText({ richText: [{ text: 'a' }, { text: 'b' }] })).toBe('ab');
    expect(cellText({ formula: '1+1', result: 2 } as never)).toBe('2');
    expect(cellText({ sharedFormula: 'A1', result: 'x' } as never)).toBe('x');
    expect(cellText({ hyperlink: 'http://x', text: 'link' } as never)).toBe('link');
    expect(cellText({ hyperlink: 'http://x' } as never)).toBe('http://x');
    expect(cellText({ error: '#N/A' } as never)).toBe('#N/A');
    expect(cellText({} as never)).toBe('');
    expect(cellText(12)).toBe('12');
    expect(cellText(true)).toBe('true');
  });

  it('readWorkbook はシート・結合セル・切り詰めを返す', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'a.xlsx');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S1');
    ws.addRow(['h1', 'h2']);
    ws.mergeCells('A2:B2');
    ws.getCell('A2').value = 'merged';
    wb.addWorksheet('Empty');
    const big = wb.addWorksheet('Big');
    big.getCell(MAX_ROWS + 1, 1).value = 'x';
    big.getCell(1, MAX_COLS + 1).value = 'y';
    await wb.xlsx.writeFile(file);
    const sheets = await readWorkbook(file);
    expect(sheets[0]).toMatchObject({
      name: 'S1',
      rows: [
        ['h1', 'h2'],
        ['merged', 'merged'],
      ],
      merges: [{ row: 1, col: 0, rowSpan: 1, colSpan: 2 }],
      truncated: false,
    });
    expect(sheets[1]).toMatchObject({ name: 'Empty', rows: [], truncated: false });
    expect(sheets[2].rows).toHaveLength(MAX_ROWS);
    expect(sheets[2].rows[0]).toHaveLength(MAX_COLS);
    expect(sheets[2].truncated).toBe(true);
  });
});

describe('KnowledgeService', () => {
  let base: string;
  let kdir: string;
  let k: KnowledgeService;
  beforeAll(async () => {
    base = tmpDir();
    const d = await makeKnowledge(base);
    kdir = d.knowledgeDir;
    k = new KnowledgeService(single(d.knowledgeDir, d.originalsDir));
  });

  it('kindOf / frontMatterOriginal', () => {
    expect(kindOf('a.MD')).toBe('markdown');
    expect(kindOf('a.csv')).toBe('text');
    expect(kindOf('a.svg')).toBe('image');
    expect(kindOf('a.xlsm')).toBe('excel');
    expect(kindOf('a.exe')).toBe('other');
    expect(frontMatterOriginal('# no')).toBeUndefined();
    // Windows のエディタが付ける BOM があってもフロントマターを読む
    expect(frontMatterOriginal('\uFEFF---\noriginal: x.xlsx\n---\n# 本文')).toBe('x.xlsx');
    expect(frontMatterOriginal('---\ntitle: x\n---\n')).toBeUndefined();
    expect(frontMatterOriginal('---\nsource_excel: "a/b.xlsx"\n---\n')).toBe('a/b.xlsx');
  });

  it('frontMatterSheet: シート番号・シート名(引用符可)、空は無視', () => {
    expect(frontMatterSheet('---\noriginal: a.xlsx\nsheet: 3\n---\n')).toBe('3');
    expect(frontMatterSheet("---\nsheet: '集計 表'\n---\n")).toBe('集計 表');
    expect(frontMatterSheet('---\nsheet: ""\n---\n')).toBeUndefined();
    expect(frontMatterSheet('---\ntitle: x\n---\n')).toBeUndefined();
    expect(frontMatterSheet('sheet: 1')).toBeUndefined();
  });

  it('list: 隠し・ルート外リンク・壊れたリンクを除外し、ディレクトリ優先で並べる', () => {
    const root = k.list('default');
    expect(root.map((e) => e.name)).toEqual(['sys', 'book.xlsx', 'data.bin', 'note.txt', 'old.xls']);
    expect(root.find((e) => e.name === 'note.txt')).toMatchObject({ type: 'file', kind: 'text', path: 'default/note.txt' });
    expect(k.list('default/sys').map((e) => e.path)).toEqual(['default/sys/img.png', 'default/sys/手順.md', 'default/sys/障害.md']);
    expect(() => k.list('default/note.txt')).toThrow('ディレクトリではありません');
    expect(() => k.list('default/../')).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    expect(() => k.list('default/escape')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('read: markdown は内容と原本(フロントマター)', async () => {
    const v = await k.read('knowledge', 'default/sys/手順.md');
    expect(v).toMatchObject({ kind: 'markdown', name: '手順.md', original: 'default/sys/手順書.xlsx', originalSheet: '2' });
    expect(v.content).toContain('# 手順');
    expect(v.rawUrl).toBe(`/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('default/sys/手順.md')}`);
  });

  it('read: excel / xls / image / other / originals', async () => {
    expect((await k.read('knowledge', 'default/book.xlsx')).sheets?.[0].rows).toEqual([['a', '1']]);
    expect((await k.read('knowledge', 'default/old.xls')).sheets).toBeUndefined();
    expect((await k.read('knowledge', 'default/sys/img.png')).content).toBeUndefined();
    expect((await k.read('knowledge', 'default/data.bin')).kind).toBe('other');
    const o = await k.read('originals', 'default/sys/手順書.xlsx');
    expect(o).toMatchObject({ root: 'originals', kind: 'excel' });
    expect(o.original).toBeUndefined();
  });

  it('read: ディレクトリ・ルート外・巨大テキストは拒否', async () => {
    await expect(k.read('knowledge', 'default/sys')).rejects.toThrow('ファイルではありません');
    await expect(k.read('knowledge', 'default/leak-link.md')).rejects.toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    const big = write(kdir, 'big.txt', 'x'.repeat(2 * 1024 * 1024 + 1));
    await expect(k.read('knowledge', 'default/big.txt')).rejects.toThrow(expect.objectContaining({ code: 'TOO_LARGE' }));
    fs.rmSync(big);
  });

  it('exists: 実在ファイルのみ正規化パスを返す', () => {
    expect(k.exists('default/sys/手順.md')).toBe('default/sys/手順.md');
    expect(k.exists('default/nope.md')).toBeUndefined();
    expect(k.exists('default/../outside/leak.md')).toBeUndefined();
    expect(k.exists('default/sys')).toBeUndefined();
  });

  it('findOriginal: 同一相対パス / 同名索引 / 該当なし', async () => {
    const d2 = tmpDir();
    const kd = path.join(d2, 'k');
    const od = path.join(d2, 'o');
    write(kd, 'a/同じ.md', '# x');
    write(kd, 'b/名前だけ.txt', 'x');
    write(kd, 'c/無し.md', '---\noriginal: ./missing.xlsx\n---\n');
    write(kd, 'd/リンク.md', '---\noriginal: ../escape.xlsx\n---\n');
    await writeXlsx(path.join(od, 'a/同じ.xlsx'), [['x']]);
    await writeXlsx(path.join(od, 'z/y/名前だけ.xlsm'), [['x']]);
    await writeXlsx(path.join(od, 'z/名前だけ.xlsx'), [['x']]);
    write(od, '.hidden/無し.xlsx', 'x');
    write(od, 'z/other.txt', 'x');
    fs.mkdirSync(path.join(od, 'a', '同じ.xlsm'));
    const ks = new KnowledgeService(single(kd, od), 0);
    expect(ks.findOriginal('default/a/同じ.md')).toBe('default/a/同じ.xlsx');
    // sheet 指定が無ければ originalSheet は付けない
    const view = await ks.read('knowledge', 'default/a/同じ.md');
    expect(view.original).toBe('default/a/同じ.xlsx');
    expect(view).not.toHaveProperty('originalSheet');
    expect(ks.findOriginal('default/b/名前だけ.txt')).toMatch(/^default\/z\/(y\/)?名前だけ\.xls[xm]$/);
    expect(ks.findOriginal('default/c/無し.md')).toBeUndefined();
    expect(ks.findOriginal('default/d/リンク.md')).toBeUndefined();
    // 索引のキャッシュ
    const cached = new KnowledgeService(single(kd, od), 60_000);
    expect(cached.findOriginal('default/b/名前だけ.txt')).toBeDefined();
    expect(cached.findOriginal('default/b/名前だけ.txt')).toBeDefined();
  });

  it('findOriginalRef: フロントマターの原本は種類を問わず、sheet は Excel のときだけ返す', async () => {
    const d = tmpDir();
    const kd = path.join(d, 'k');
    const od = path.join(d, 'o');
    write(kd, 'pdf.md', '---\nsource: docs/手順.pdf\nsheet: 2\n---\n# x');
    write(kd, 'word.md', '---\noriginal: docs/構成.DOCX\n---\n# x');
    write(kd, 'xls.md', '---\nsource_excel: docs/表.XLSX\nsheet: 集計\n---\n# x');
    write(kd, 'docs/手順.md', '# 同じ相対パスの PDF は推定しない');
    write(od, 'docs/手順.pdf', '%PDF-1.4');
    write(od, 'docs/構成.DOCX', 'x');
    write(od, 'docs/表.XLSX', 'x');
    const ks = new KnowledgeService(single(kd, od), 0);
    expect(ks.findOriginalRef('default/pdf.md')).toEqual({ path: 'default/docs/手順.pdf' });
    expect(ks.findOriginalRef('default/word.md')).toEqual({ path: 'default/docs/構成.DOCX' });
    expect(ks.findOriginalRef('default/xls.md')).toEqual({ path: 'default/docs/表.XLSX', sheet: '集計' });
    expect(ks.findOriginalRef('default/docs/手順.md')).toBeUndefined();
    const view = await ks.read('knowledge', 'default/pdf.md');
    expect(view.original).toBe('default/docs/手順.pdf');
    expect(view).not.toHaveProperty('originalSheet');
  });

  it('findOriginal: 深すぎる階層は索引しない', () => {
    const d = tmpDir();
    write(d, 'k/x.md', '# x');
    let deep = path.join(d, 'o');
    for (let i = 0; i < 12; i++) deep = path.join(deep, `l${i}`);
    write(deep, 'x.xlsx', 'x');
    expect(new KnowledgeService(single(path.join(d, 'k'), path.join(d, 'o'))).findOriginal('default/x.md')).toBeUndefined();
  });

  it('list: 走査中に消えたファイル(stat の失敗)は飛ばし、一覧全体はエラーにしない', () => {
    const real = fs.realpathSync(path.join(kdir, 'note.txt'));
    const orig = fs.statSync;
    const spy = jest.spyOn(fs, 'statSync').mockImplementation(((p: fs.PathLike, o?: fs.StatSyncOptions) => {
      if (p === real) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return orig(p, o);
    }) as typeof fs.statSync);
    try {
      expect(k.list('default').map((e) => e.name)).toEqual(['sys', 'book.xlsx', 'data.bin', 'old.xls']);
    } finally {
      spy.mockRestore();
    }
  });

  it('原本がリンクのときは、リンク先の実パスではなく原本ディレクトリ上の論理パスを返す', () => {
    const d = tmpDir();
    write(path.join(d, 'k', 'sys'), 'a.md', '---\noriginal: link/a.xlsx\n---\n# a');
    write(path.join(d, 'k', 'sys'), 'b.md', '# b');
    write(path.join(d, 'o', 'real'), 'a.xlsx', 'x');
    write(path.join(d, 'o', 'real'), 'b.data', 'x');
    fs.symlinkSync(path.join(d, 'o', 'real'), path.join(d, 'o', 'link'));
    fs.mkdirSync(path.join(d, 'o', 'sys'));
    fs.symlinkSync(path.join(d, 'o', 'real', 'b.data'), path.join(d, 'o', 'sys', 'b.xlsx'));
    const ks = new KnowledgeService(single(path.join(d, 'k'), path.join(d, 'o')));
    expect(ks.findOriginal('default/sys/a.md')).toBe('default/link/a.xlsx');
    expect(ks.findOriginal('default/sys/b.md')).toBe('default/sys/b.xlsx');
  });

  it('原本ディレクトリ未設定・不在', async () => {
    const ks = new KnowledgeService(single(kdir));
    expect(ks.findOriginal('default/sys/手順.md')).toBeUndefined();
    expect(() => ks.resolveFile('originals', 'default/a.xlsx')).toThrow('原本ディレクトリが設定されていません');
    expect(new KnowledgeService(single(kdir, path.join(base, 'none'))).findOriginal('default/sys/手順.md')).toBeUndefined();
    expect((await ks.read('knowledge', 'default/sys/手順.md')).original).toBeUndefined();
  });
});
