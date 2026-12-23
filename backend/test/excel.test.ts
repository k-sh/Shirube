import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import {
  CACHE_SIZE,
  clearExcelCache,
  colWidthPx,
  DEFAULT_COL_WIDTH,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_SHEET,
  MAX_COLS,
  MAX_ROWS,
  readImage,
  readWorkbook,
  isTextValue,
  rowHeightPx,
  toCellStyle,
  toHexColor,
  toMergeRange,
} from '../src/services/excel.service';
import { login, setup, tmpDir, type TestCtx } from './helpers';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

/** 寸法・非表示・結合・書式・画像(PNG / EMF)を含むフィクスチャ */
async function fixture(file: string): Promise<void> {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('手順');
  ws.getColumn(1).width = 20;
  ws.getColumn(2).hidden = true;
  ws.getRow(2).height = 30;
  ws.getRow(3).hidden = true;
  ws.getCell('A1').value = '見出し';
  ws.getCell('B1').value = '隠し列';
  ws.getCell('A3').value = '隠し行';
  ws.getCell('A1').style = {
    font: { bold: true, italic: true, underline: true, strike: true, color: { argb: 'FFFF0000' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { theme: 4, tint: 0.4 } as unknown as ExcelJS.Color },
    alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    border: { top: { style: 'thin', color: { argb: 'FF000000' } }, bottom: { style: 'double' }, left: { style: 'hair' } },
  };
  ws.getCell('C1').style = {
    font: { bold: true, italic: true, underline: true, strike: true, color: { argb: 'FFFF0000' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { theme: 4, tint: 0.4 } as unknown as ExcelJS.Color },
    alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    border: { top: { style: 'thin', color: { argb: 'FF000000' } }, bottom: { style: 'double' }, left: { style: 'hair' } },
  };
  ws.getCell('C1').value = '同じ書式';
  ws.mergeCells('A5:B6');
  ws.getCell('A5').value = '結合';
  const png = wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' });
  const emf = wb.addImage({ buffer: Buffer.from('emf') as unknown as ExcelJS.Buffer, extension: 'emf' as 'png' });
  ws.addImage(png, { tl: { col: 2, row: 1 } as ExcelJS.Anchor, ext: { width: 50, height: 40 } });
  ws.addImage(emf, 'C4:D6');
  const only = wb.addWorksheet('画像だけ');
  only.addImage(png, 'B2:C3');
  await wb.xlsx.writeFile(file);
}

describe('ExcelService: 表示用データ', () => {
  let file: string;
  beforeAll(async () => {
    file = path.join(tmpDir(), 'a.xlsx');
    await fixture(file);
  });
  beforeEach(() => clearExcelCache());

  it('寸法の換算', () => {
    expect(colWidthPx(DEFAULT_COL_WIDTH)).toBe(64);
    expect(colWidthPx(20)).toBe(140);
    expect(rowHeightPx(15)).toBe(20);
    expect(rowHeightPx(30)).toBe(40);
  });

  it('列幅・行の高さ(非表示は 0)、結合、書式、画像の位置と表示可否', async () => {
    const [s, only] = await readWorkbook(file);
    expect(s.name).toBe('手順');
    expect(s.colWidths.slice(0, 3)).toEqual([140, 0, 64]);
    expect(s.rowHeights.slice(0, 3)).toEqual([20, 40, 0]);
    expect(s.rows[2][0]).toBe('隠し行'); // 非表示でも文字は保持
    expect(s.merges).toEqual([{ row: 4, col: 0, rowSpan: 2, colSpan: 2 }]);
    expect(s.styles).toHaveLength(1); // A1 と C1 は同じ書式
    expect(s.styleIds[0][0]).toBe(0);
    expect(s.styleIds[0][2]).toBe(0);
    expect(s.styleIds[1][0]).toBe(-1);
    expect(s.styles[0]).toEqual({
      bold: true,
      italic: true,
      underline: true,
      strike: true,
      color: '#ff0000',
      background: '#95b3d7',
      hAlign: 'center',
      vAlign: 'middle',
      wrap: true,
      border: { top: { style: 'thin', color: '#000000' }, bottom: { style: 'double' }, left: { style: 'thin' } },
    });
    // PNG: C2 の左上(A 140 + B 0 = 140, 行 1 = 20)から 50 × 40
    expect(s.images[0]).toEqual({ index: 0, left: 140, top: 20, width: 50, height: 40, supported: true });
    // EMF: C4:D6(左 140、上 20 + 40 + 0 = 60、幅 C+D = 128、高さ 4〜6 行 = 60)
    expect(s.images[1]).toEqual({ index: 1, left: 140, top: 60, width: 128, height: 60, supported: false });
    // 画像だけのシートも画像の範囲まで表示範囲になる
    expect(only.rows).toHaveLength(4);
    expect(only.images[0]).toMatchObject({ left: 64, top: 20, width: 128, height: 40, supported: true });
  });

  it('文字でない値(数値・日付・真偽値・エラー)のセルを nonText にする。数式は結果で見る', async () => {
    const f = path.join(tmpDir(), 'n.xlsx');
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('n').addRow([1, new Date('2026-01-01'), true, { error: '#N/A' }, { formula: 'A1', result: 1 }, { formula: 'F1', result: 'x' }, '1']);
    const ws = wb.getWorksheet('n')!;
    ws.getCell('H1').value = { formula: 'A2', result: '' };
    ws.getCell('I1').value = '-';
    ws.getCell('I1').alignment = { horizontal: 'fill' };
    await wb.xlsx.writeFile(f);
    const [sheet] = await readWorkbook(f);
    expect(sheet.noSpill).toEqual(['0:0', '0:1', '0:2', '0:3', '0:4', '0:8']);
    expect(sheet.blankValues).toEqual(['0:7']);
    expect(isTextValue({ richText: [{ text: 'a' }] })).toBe(true);
    expect(isTextValue({ text: 'a', hyperlink: 'https://example.com' })).toBe(true);
    expect(isTextValue(null)).toBe(false);
  });

  it('readImage は MIME とデータを返し、表示できない・存在しない画像は 404。解析はキャッシュされる', async () => {
    await expect(readImage(file, 0, 0)).resolves.toEqual({ mime: 'image/png', data: PNG });
    await expect(readImage(file, 0, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(readImage(file, 0, 9)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(readImage(file, 9, 0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // 戻り値を変更してもキャッシュは変わらない
    const a = await readWorkbook(file);
    a[0].rows[0][0] = '変更';
    expect((await readWorkbook(file))[0].rows[0][0]).toBe('見出し');
    expect(clearExcelCache()).toBe(1);
  });

  it(`キャッシュは最大 ${CACHE_SIZE} 件で、ファイルが変わると読み直す`, async () => {
    const dir = tmpDir();
    for (let i = 0; i < CACHE_SIZE + 2; i++) {
      const f = path.join(dir, `${i}.xlsx`);
      fs.copyFileSync(file, f);
      await readWorkbook(f);
    }
    await readWorkbook(path.join(dir, `${CACHE_SIZE + 1}.xlsx`)); // 最近使ったものはキャッシュから
    expect(clearExcelCache()).toBe(CACHE_SIZE);
    const f = path.join(dir, 'w.xlsx');
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('S').getCell('A1').value = '前';
    await wb.xlsx.writeFile(f);
    expect((await readWorkbook(f))[0].rows[0][0]).toBe('前');
    wb.getWorksheet('S')!.getCell('A1').value = '後の値';
    await wb.xlsx.writeFile(f);
    fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
    expect((await readWorkbook(f))[0].rows[0][0]).toBe('後の値');
  });

  it('上限: 画像数・画像サイズの超過は表示不可、表示範囲外の画像は除外、範囲外にはみ出す結合は収める', async () => {
    const f = path.join(tmpDir(), 'big.xlsx');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getCell('A1').value = 'x';
    ws.properties.defaultColWidth = 10;
    const small = wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' });
    const huge = wb.addImage({ buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) as unknown as ExcelJS.Buffer, extension: 'jpeg' });
    ws.addImage(huge, { tl: { col: 0, row: 0 } as ExcelJS.Anchor, ext: { width: 10, height: 10 } });
    for (let i = 0; i < MAX_IMAGES_PER_SHEET; i++) ws.addImage(small, { tl: { col: 0, row: 0 } as ExcelJS.Anchor, ext: { width: 1, height: 1 } });
    ws.addImage(small, { tl: { col: 0, row: MAX_ROWS + 5 } as ExcelJS.Anchor, ext: { width: 1, height: 1 } });
    ws.mergeCells(`A${MAX_ROWS}:A${MAX_ROWS + 3}`);
    // 左上は範囲内で右下が範囲外の画像(範囲外の行・列の寸法も大きさに含める)
    ws.addImage(small, {
      tl: { col: MAX_COLS - 1, row: MAX_ROWS - 1 } as ExcelJS.Anchor,
      br: { col: MAX_COLS + 1, row: MAX_ROWS + 1 } as ExcelJS.Anchor,
    } as never);
    await wb.xlsx.writeFile(f);
    const [s] = await readWorkbook(f);
    expect(s.truncated).toBe(true);
    expect(s.rows).toHaveLength(MAX_ROWS);
    expect(s.colWidths[0]).toBe(colWidthPx(10));
    expect(s.images).toHaveLength(MAX_IMAGES_PER_SHEET + 2);
    expect(s.images[MAX_IMAGES_PER_SHEET + 1]).toMatchObject({ width: colWidthPx(10) * 2, height: rowHeightPx(15) * 2, supported: false });
    expect(s.images[0].supported).toBe(false);
    expect(s.images[1].supported).toBe(true);
    expect(s.images[MAX_IMAGES_PER_SHEET].supported).toBe(false);
    expect(s.merges).toEqual([]); // 範囲内では 1 セルになるため除外
  });
});

describe('ExcelService: 変換関数', () => {
  it('toHexColor: ARGB・テーマ色(tint)・インデックス色・不正値', () => {
    expect(toHexColor(undefined)).toBeUndefined();
    expect(toHexColor({ argb: 'FF00AA11' })).toBe('#00aa11');
    expect(toHexColor({ argb: '00AA11' })).toBe('#00aa11');
    expect(toHexColor({ argb: 'zz' })).toBeUndefined();
    expect(toHexColor({ theme: 1 })).toBe('#000000');
    expect(toHexColor({ theme: 0, tint: -0.5 })).toBe('#808080');
    expect(toHexColor({ theme: 0, tint: 0 })).toBe('#ffffff');
    expect(toHexColor({ theme: 99 })).toBeUndefined();
    expect(toHexColor({ indexed: 10 })).toBe('#ff0000');
    expect(toHexColor({ indexed: 64 })).toBe('#000000');
    expect(toHexColor({})).toBeUndefined();
  });

  it('toCellStyle: 書式なし・各項目の対応づけ', () => {
    expect(toCellStyle(undefined)).toBeUndefined();
    expect(toCellStyle({})).toBeUndefined();
    expect(toCellStyle({ font: { underline: 'none', color: {} } as ExcelJS.Font })).toBeUndefined();
    expect(toCellStyle({ fill: { type: 'pattern', pattern: 'darkGray', fgColor: { argb: 'FF000000' } } })).toBeUndefined();
    expect(toCellStyle({ fill: { type: 'pattern', pattern: 'solid' } as ExcelJS.Fill })).toBeUndefined();
    expect(toCellStyle({ fill: { type: 'gradient' } as unknown as ExcelJS.Fill })).toBeUndefined();
    expect(toCellStyle({ alignment: { horizontal: 'distributed', vertical: 'justify' } })).toEqual({ hAlign: 'justify', vAlign: 'middle' });
    expect(toCellStyle({ alignment: { horizontal: 'general' as 'left', vertical: 'top' } })).toEqual({ vAlign: 'top' });
    expect(toCellStyle({ alignment: { horizontal: 'fill' } })).toEqual({ hAlign: 'left' });
    expect(toCellStyle({ border: { right: { style: 'mediumDashed' }, top: {} } as ExcelJS.Borders })).toEqual({ border: { right: { style: 'thin' } } });
    expect(toCellStyle({ border: { right: { style: 'dotted' }, left: { style: 'thick' } } as ExcelJS.Borders })).toEqual({
      border: { right: { style: 'dotted' }, left: { style: 'thick' } },
    });
  });

  it('toMergeRange: 範囲外・1 セル・不正な指定・逆順', () => {
    expect(toMergeRange('B2:C3', 10, 10)).toEqual({ row: 1, col: 1, rowSpan: 2, colSpan: 2 });
    expect(toMergeRange('$C$3:$B$2', 10, 10)).toEqual({ row: 1, col: 1, rowSpan: 2, colSpan: 2 });
    expect(toMergeRange('AA1:AB1', 10, 100)).toEqual({ row: 0, col: 26, rowSpan: 1, colSpan: 2 });
    expect(toMergeRange('B2:C3', 2, 10)).toEqual({ row: 1, col: 1, rowSpan: 1, colSpan: 2 });
    expect(toMergeRange('B2:C3', 1, 10)).toBeUndefined();
    expect(toMergeRange('B2:C3', 10, 1)).toBeUndefined();
    expect(toMergeRange('B2', 10, 10)).toBeUndefined();
    expect(toMergeRange('x:y', 10, 10)).toBeUndefined();
  });
});

describe('Excel 画像 API', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  const enc = encodeURIComponent;
  beforeAll(async () => {
    t = await setup();
    a = await login(t.app);
    await fixture(path.join(t.base, 'originals', 'img/図入り.xlsx'));
  });

  it('ファイルの表示用データに画像 API の URL が付く(表示できない画像には付かない)', async () => {
    const r = await a.agent.get(`/api/knowledge/file?root=originals&path=${enc('default/img/図入り.xlsx')}`);
    const [s, only] = r.body.file.sheets;
    expect(s.images[0].url).toBe(`/api/knowledge/excel-image?root=originals&path=${enc('default/img/図入り.xlsx')}&sheet=0&image=0`);
    expect(s.images[1].url).toBeUndefined();
    expect(only.images[0].url).toContain('&sheet=1&image=0');
  });

  it('ログイン済みにだけ画像を返し、nosniff・キャッシュ・sandbox のヘッダを付ける', async () => {
    const url = `/api/knowledge/excel-image?root=originals&path=${enc('default/img/図入り.xlsx')}&sheet=0&image=0`;
    expect((await request(t.app).get(url)).status).toBe(401);
    const r = await a.agent
      .get(url)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('private, max-age=300');
    expect(r.headers['content-security-policy']).toContain('sandbox');
    expect(Buffer.compare(r.body as Buffer, PNG)).toBe(0);
  });

  it.each([
    [`root=originals&path=${enc('default/img/図入り.xlsx')}&sheet=0&image=1`, 404], // 表示できない画像
    [`root=originals&path=${enc('default/img/図入り.xlsx')}&sheet=5&image=0`, 404],
    [`root=originals&path=${enc('default/img/無い.xlsx')}&sheet=0&image=0`, 404],
    [`root=knowledge&path=${enc('default/note.txt')}&sheet=0&image=0`, 404], // Excel 以外
    [`root=knowledge&path=${enc('default/../x.xlsx')}&sheet=0&image=0`, 400],
    [`root=originals&path=${enc('default/img/図入り.xlsx')}&sheet=-1&image=0`, 400],
    [`root=originals&path=${enc('default/img/図入り.xlsx')}&sheet=0`, 400],
  ])('%s → %d', async (q, status) => {
    expect((await a.agent.get(`/api/knowledge/excel-image?${q}`)).status).toBe(status);
  });
});
