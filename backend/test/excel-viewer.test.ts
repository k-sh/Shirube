import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import path from 'node:path';
import fs from 'node:fs';
import { drawingColor, readDrawing, MAX_SHAPES } from '../src/services/excel/drawing';
import { applyConditional, formulaValue, todaySerial, MAX_REFERENCED_CELLS } from '../src/services/excel/conditional';
import { compareValues, evaluate, FormulaError, parseFormula, toSerial, type FormulaContext, type FormulaValue } from '../src/services/excel/formula';
import { drawingPaths, MAX_XML_BYTES, parseXml, printAreas, readPart, readRels, themeColors } from '../src/services/excel/ooxml';
import {
  clearExcelCache,
  MAX_IMAGES_PER_SHEET,
  MAX_PRINT_COLS,
  printBounds,
  readImage,
  readWorkbook,
  THEME_COLORS,
  toCellStyle,
  toHexColor,
  toMergeRange,
} from '../src/services/excel.service';
import { tmpDir } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function save(wb: ExcelJS.Workbook, patch?: (zip: JSZip) => Promise<void> | void): Promise<string> {
  const file = path.join(tmpDir(), 'b.xlsx');
  let data: Buffer = Buffer.from(await wb.xlsx.writeBuffer()) as Buffer;
  if (patch) {
    const zip = await JSZip.loadAsync(data);
    await patch(zip);
    data = await zip.generateAsync({ type: 'nodebuffer' });
  }
  fs.writeFileSync(file, data);
  clearExcelCache();
  return file;
}

const cellPos = (col: number, row: number): string => `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
const two = (body: string, from = [1, 1], to = [3, 3]): string =>
  `<xdr:twoCellAnchor><xdr:from>${cellPos(from[0], from[1])}</xdr:from><xdr:to>${cellPos(to[0], to[1])}</xdr:to>${body}<xdr:clientData/></xdr:twoCellAnchor>`;
const sp = (spPr: string, extra = ''): string => `<xdr:sp><xdr:nvSpPr/><xdr:spPr>${spPr}</xdr:spPr>${extra}</xdr:sp>`;
const geom = (name: string): string => `<a:prstGeom prst="${name}"/>`;
const srgb = (hex: string): string => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const xfrm = (x: number, y: number, cx: number, cy: number, extra = ''): string =>
  `<a:xfrm ${extra}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;

const SHAPES = [
  two(
    sp(
      `${xfrm(0, 0, 1, 1, 'flipH="1" flipV="1" rot="5400000"')}${geom('roundRect')}${srgb('ff0000')}<a:ln w="19050">${srgb('00ff00')}<a:prstDash val="dash"/><a:headEnd type="arrow"/><a:tailEnd type="triangle"/></a:ln>`,
      `<xdr:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="1400" b="1" i="1">${srgb('123456')}</a:rPr><a:t>受付</a:t></a:r></a:p><a:p><a:pPr algn="r"/><a:fld><a:t>2</a:t></a:fld><a:r/></a:p></xdr:txBody>`,
    ),
  ),
  // 色は style から取る。文字の色は fontRef
  two(
    sp(
      geom('unknownShape'),
      '<xdr:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></xdr:style><xdr:txBody><a:bodyPr anchor="b"/><a:p><a:r><a:t>x</a:t></a:r></a:p></xdr:txBody>',
    ),
  ),
  `<xdr:oneCellAnchor><xdr:from>${cellPos(0, 0)}</xdr:from><xdr:ext cx="952500" cy="190500"/><xdr:cxnSp><xdr:spPr>${geom('straightConnector1')}${srgb('ff0000')}</xdr:spPr></xdr:cxnSp><xdr:clientData/></xdr:oneCellAnchor>`,
  `<xdr:absoluteAnchor><xdr:pos x="95250" y="95250"/><xdr:ext cx="952500" cy="190500"/>${sp(`${geom('ellipse')}<a:noFill/><a:ln><a:noFill/></a:ln>`, '<xdr:txBody><a:bodyPr/><a:p/></xdr:txBody>')}<xdr:clientData/></xdr:absoluteAnchor>`,
  two('<xdr:graphicFrame><a:graphic><a:graphicData uri="http://x/chart"/></a:graphic></xdr:graphicFrame>'),
  two('<xdr:graphicFrame><a:graphic><a:graphicData uri="http://x/diagram"/></a:graphic></xdr:graphicFrame>'),
  two('<xdr:graphicFrame/>'),
  two(
    `<mc:AlternateContent><mc:Choice><xdr:graphicFrame><a:graphic><a:graphicData uri="x/chart"/></a:graphic></xdr:graphicFrame></mc:Choice><mc:Fallback>${sp(geom('rect'))}</mc:Fallback></mc:AlternateContent>`,
  ),
  two(`<mc:AlternateContent><mc:Choice/><mc:Fallback>${sp(geom('diamond'))}</mc:Fallback></mc:AlternateContent>`),
  two(`<mc:AlternateContent><mc:Choice>${sp(geom('triangle'))}</mc:Choice></mc:AlternateContent>`),
  two('<mc:AlternateContent/>'),
  // グループ: 左半分に図形、右半分に画像。中にさらにグループ
  two(
    `<xdr:grpSp><xdr:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="200" cy="100"/><a:chOff x="0" y="0"/><a:chExt cx="200" cy="100"/></a:xfrm></xdr:grpSpPr>${sp(`${xfrm(0, 0, 100, 100)}${geom('rect')}`)}<xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill><xdr:spPr>${xfrm(100, 0, 100, 50)}</xdr:spPr></xdr:pic><xdr:pic><xdr:blipFill/></xdr:pic><xdr:grpSp><xdr:grpSpPr>${xfrm(0, 50, 100, 50)}</xdr:grpSpPr>${sp(geom('rect'))}</xdr:grpSp><xdr:graphicFrame><xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></xfrm></xdr:graphicFrame></xdr:grpSp>`,
  ),
  // 表示範囲の外
  two(sp(geom('rect')), [60, 1], [61, 2]),
].join('');

describe('図形と画像(要件 13.3)', () => {
  async function book(): Promise<string> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('図');
    ws.getCell('A1').value = 'a';
    ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    wb.addWorksheet('なし').getCell('A1').value = 1;
    return save(wb, async (zip) => {
      const file = 'xl/drawings/drawing1.xml';
      const xml = await zip.file(file)!.async('string');
      zip.file(
        file,
        xml
          .replace('</xdr:wsDr>', `${SHAPES}</xdr:wsDr>`)
          .replace('<xdr:wsDr', '<xdr:wsDr xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'),
      );
    });
  }

  it('図形の位置・形・色・文字と、グループの中の画像を返す', async () => {
    const file = await book();
    const [s, other] = await readWorkbook(file);
    expect(other.shapes).toEqual([]);
    const [first, second, line, ellipse, chart, smart, object, alt, diamond, triangle, left] = s.shapes;
    expect(first).toMatchObject({
      kind: 'roundRect',
      fill: '#ff0000',
      line: '#00ff00',
      lineWidth: 2,
      dashed: true,
      headArrow: true,
      tailArrow: true,
      flipH: true,
      flipV: true,
      rotation: 90,
      vAlign: 'middle',
      left: s.colWidths[0],
      top: s.rowHeights[0],
      width: s.colWidths[1] + s.colWidths[2],
    });
    expect(first.paragraphs).toEqual([
      { align: 'center', runs: [{ text: '受付', bold: true, italic: true, size: 14, color: '#123456' }] },
      { align: 'right', runs: [{ text: '2' }, { text: '' }] },
    ]);
    expect(second).toMatchObject({ kind: 'rect', fill: '#4f81bd', line: '#28415f', vAlign: 'bottom' });
    expect(second.paragraphs![0].runs[0].color).toBe('#ffffff');
    expect(line).toMatchObject({ kind: 'line', left: 0, top: 0, width: 100, height: 20 });
    expect(line.line).toBeUndefined();
    expect(line.fill).toBeUndefined();
    expect(ellipse).toMatchObject({ kind: 'ellipse', left: 10, top: 10, width: 100, height: 20 });
    expect(ellipse.fill).toBeUndefined();
    expect(ellipse.line).toBeUndefined();
    expect(ellipse.paragraphs).toBeUndefined();
    expect([chart.label, smart.label, object.label, alt.label]).toEqual(['グラフ', 'SmartArt', 'オブジェクト', 'グラフ']);
    expect([diamond.kind, triangle.kind]).toEqual(['diamond', 'triangle']);
    expect(left.width).toBe(Math.round(first.width / 2));
    // グループの中の画像は、画像として返す
    expect(s.images).toHaveLength(2);
    expect(s.images[1]).toMatchObject({ supported: true, left: first.left + Math.round(first.width / 2) });
    expect((await readImage(file, 0, 1)).mime).toBe('image/png');
    expect(s.shapes.every((x) => x.left < 60 * 64)).toBe(true);
  });

  it('図形が多すぎるときは上限まで。読めない部品があっても表は表示する', async () => {
    const zip = new JSZip();
    zip.file('xl/drawings/d.xml', `<wsDr>${two(sp(geom('rect'))).repeat(MAX_SHAPES + 5)}</wsDr>`);
    expect(await readDrawing(zip, 'xl/drawings/d.xml', THEME_COLORS)).toHaveLength(MAX_SHAPES);
    expect(await readDrawing(zip, 'xl/drawings/none.xml', THEME_COLORS)).toEqual([]);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('s').getCell('A1').value = 'ok';
    wb.getWorksheet('s')!.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    const file = await save(wb, (z) => {
      z.file('xl/theme/theme1.xml', '<a:theme><broken');
    });
    const [s] = await readWorkbook(file);
    expect(s.rows[0][0]).toBe('ok');
    expect(s.shapes).toEqual([]);
  });

  it('位置や大きさのない図形、ファイルのない画像、下や右に外れた図形', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('s');
    ws.getCell('A1').value = 'a';
    ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    ws.pageSetup.printArea = 'A1:B2';
    const custom = sp('<a:custGeom/>', '<xdr:txBody><a:p><a:r><a:t>t</a:t></a:r></a:p></xdr:txBody>');
    const extra = [
      `<xdr:absoluteAnchor>${custom}</xdr:absoluteAnchor>`,
      `<xdr:oneCellAnchor><xdr:from/>${sp(geom('rect'))}</xdr:oneCellAnchor>`,
      two(sp(geom('rect')), [0, 9], [1, 10]),
      two(`<xdr:grpSp><xdr:pic><xdr:blipFill><a:blip r:embed="rId9"/></xdr:blipFill></xdr:pic></xdr:grpSp>`, [0, 0], [1, 1]),
    ].join('');
    const file = await save(wb, async (zip) => {
      const d = 'xl/drawings/drawing1.xml';
      zip.file(d, (await zip.file(d)!.async('string')).replace('</xdr:wsDr>', `${extra}</xdr:wsDr>`));
      const rels = 'xl/drawings/_rels/drawing1.xml.rels';
      zip.file(
        rels,
        (await zip.file(rels)!.async('string')).replace('</Relationships>', '<Relationship Id="rId9" Type="x" Target="../media/none.png"/></Relationships>'),
      );
    });
    const [s] = await readWorkbook(file);
    expect(s.shapes.map((x) => [x.kind, x.width, x.vAlign])).toEqual([
      ['rect', 0, 'top'],
      ['rect', 0, undefined],
    ]);
    expect(s.images).toHaveLength(1);
  });

  it('XML の部品・関連・テーマの色を読む', async () => {
    const zip = new JSZip();
    zip.file('xl/a.xml', 'x'.repeat(MAX_XML_BYTES + 1), { compression: 'DEFLATE' });
    const big = await JSZip.loadAsync(await zip.generateAsync({ type: 'nodebuffer' }));
    expect(await readPart(big, 'xl/a.xml')).toBeUndefined();
    expect(await readPart(big, 'xl/none.xml')).toBeUndefined();
    zip.file(
      'xl/_rels/workbook.xml.rels',
      '<Relationships><Relationship Id="r1" Type="t/sheet" Target="/xl/worksheets/s.xml"/><Relationship Id="r2" Type="t" Target="./x/../y.xml"/></Relationships>',
    );
    const rels = await readRels(zip, 'xl/workbook.xml');
    expect(rels.get('r1')!.target).toBe('xl/worksheets/s.xml');
    expect(rels.get('r2')!.target).toBe('xl/y.xml');
    expect(await drawingPaths(zip)).toEqual(new Map());
    zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="a" r:id="r9"/></sheets></workbook>');
    expect(await drawingPaths(zip)).toEqual(new Map());
    expect(await themeColors(zip, THEME_COLORS)).toEqual(THEME_COLORS);
    zip.file(
      'xl/theme/theme1.xml',
      '<a:theme><a:themeElements><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="EEEEEE"/></a:lt1><a:dk2/></a:clrScheme></a:themeElements></a:theme>',
    );
    const theme = await themeColors(zip, THEME_COLORS);
    expect(theme.slice(0, 4)).toEqual(['EEEEEE', '111111', THEME_COLORS[2], THEME_COLORS[3]]);
    expect(toHexColor({ theme: 1 }, theme)).toBe('#111111');
    expect(parseXml('<a x="1">t</a>')).toEqual({ name: 'a', attrs: { x: '1' }, children: [], text: 't' });
  });

  it('図形の色の指定を読む', () => {
    const color = (xml: string): string | undefined => drawingColor(parseXml(`<f>${xml}</f>`), THEME_COLORS);
    expect(color('<a:schemeClr val="tx1"><a:lumMod val="50000"/><a:lumOff val="50000"/></a:schemeClr>')).toBe('#808080');
    expect(color('<a:srgbClr val="000000"><a:tint val="50000"/></a:srgbClr>')).toBe('#808080');
    expect(color('<a:sysClr val="window" lastClr="FFFFFF"/>')).toBe('#ffffff');
    expect(color('<a:schemeClr val="phClr"/>')).toBeUndefined();
    expect(color('<a:prstClr val="red"/>')).toBeUndefined();
    expect(color('')).toBeUndefined();
    expect(drawingColor(undefined, THEME_COLORS)).toBeUndefined();
  });
});

describe('印刷範囲と文字の書式(要件 13.1・13.6〜13.8)', () => {
  it('印刷範囲の行と列だけを返し、掛かる結合と画像を切り出す', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('p');
    ws.getCell('A1').value = '外';
    ws.getCell('A2').value = '左から続く';
    ws.mergeCells('A2:C2');
    ws.getCell('AZ3').value = '右のほう';
    ws.mergeCells('A9:B9');
    const png = wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' });
    ws.addImage(png, 'A2:C4'); // 左の外から掛かる
    ws.addImage(png, 'A1:A1'); // 全体が外
    ws.pageSetup.printArea = 'B2:AZ4&&C5:D6';
    const [s] = await readWorkbook(await save(wb));
    expect(s).toMatchObject({ firstRow: 1, firstCol: 1, truncated: false });
    expect(s.rows).toHaveLength(5);
    expect(s.rows[0]).toHaveLength(51);
    expect(s.rows[0][0]).toBe('左から続く');
    expect(s.rows[1][50]).toBe('右のほう');
    expect(s.merges).toEqual([{ row: 0, col: 0, rowSpan: 1, colSpan: 2 }]);
    expect(s.images).toHaveLength(1);
    expect(s.images[0].left).toBeLessThan(0);
  });

  it('印刷範囲の上や左に外れた画像は表示しない', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('p');
    ws.getCell('C5').value = 1;
    const png = wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' });
    ws.addImage(png, 'C1:C2');
    ws.addImage(png, 'A5:A5');
    ws.addImage(png, 'H5:H6');
    ws.addImage(png, 'C9:C9');
    ws.pageSetup.printArea = 'C5:D6';
    const [s] = await readWorkbook(await save(wb));
    expect(s.images).toEqual([]);
  });

  it('印刷範囲が大きすぎるときは上限まで表示し、省略を知らせる', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('p');
    ws.getCell('A1').value = 1;
    ws.pageSetup.printArea = 'A1:IV3';
    const [s] = await readWorkbook(await save(wb));
    expect(s.rows[0]).toHaveLength(MAX_PRINT_COLS);
    expect(s.truncated).toBe(true);
  });

  it('印刷範囲の読み取りと、範囲外の結合', () => {
    expect(printBounds('A1:B2')).toEqual({ top: 0, left: 0, bottom: 1, right: 1 });
    expect(printBounds("'a b'!$C$3")).toEqual({ top: 2, left: 2, bottom: 2, right: 2 });
    expect(printBounds('A:C')).toBeUndefined();
    expect(printBounds(undefined)).toBeUndefined();
    expect(toMergeRange('A1:B2', 5, 5, 5, 5)).toBeUndefined();
  });

  it('文字の大きさ、一部の書式、選択範囲内で中央、行の高さ', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('f');
    ws.getCell('A1').value = { richText: [{ text: '赤', font: { color: { argb: 'FFFF0000' }, size: 20, underline: true } }, { text: '地' }] };
    ws.getCell('A1').font = { strike: true, italic: true, size: 11 };
    ws.getCell('A2').value = { richText: [{ text: 'a' }, { text: 'b' }] };
    ws.getCell('B1').value = '中央';
    ws.getCell('B1').alignment = { horizontal: 'centerContinuous' };
    ws.getCell('A3').value = { richText: [{ text: 'x', font: { bold: true } }, { text: 'y' }] };
    ws.getCell('A4').value = '大';
    ws.getCell('A4').font = { size: 24 };
    const [s] = await readWorkbook(await save(wb));
    expect(s.runs['0:0']).toEqual([
      { text: '赤', color: '#ff0000', size: 20, underline: true },
      { text: '地', italic: true, strike: true },
    ]);
    expect(s.runs['1:0']).toBeUndefined();
    expect(s.runs['2:0']).toEqual([{ text: 'x', bold: true }, { text: 'y' }]);
    expect(s.styles[s.styleIds[0][1]]).toEqual({ color: '#000000', hAlign: 'center', across: true });
    expect(s.styles[s.styleIds[3][0]]).toEqual({ size: 24 });
    expect(s.rowHeights[3]).toBeGreaterThan(s.rowHeights[1]);
    expect(toCellStyle({ font: { size: 11 } })).toBeUndefined();
  });
});

describe('条件付き書式(要件 13.9)', () => {
  const fill = (argb: string): Partial<ExcelJS.Style> => ({ fill: { type: 'pattern', pattern: 'solid', bgColor: { argb } } });
  const rule = (r: object): ExcelJS.ConditionalFormattingRule => r as ExcelJS.ConditionalFormattingRule;

  it('条件に合うセルの書式、カラースケール、データバー、アイコン', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('c');
    [10, 20, 30, 40, 50].forEach((v, i) => {
      for (const col of 'ABCDEFGH') ws.getCell(`${col}${i + 1}`).value = v;
      ws.getCell(`I${i + 1}`).value = i === 2 ? '完了' : '作業中';
    });
    ws.addConditionalFormatting({
      ref: 'A1:A5',
      rules: [
        rule({ type: 'cellIs', operator: 'greaterThan', formulae: ['25'], style: { ...fill('FFFF0000'), font: { bold: true } }, priority: 1 }),
        rule({
          type: 'cellIs',
          operator: 'between',
          formulae: ['10', '30'],
          style: { font: { italic: true }, border: { top: { style: 'thin' } } },
          priority: 2,
        }),
      ],
    });
    ws.addConditionalFormatting({
      ref: 'B1:B5',
      rules: [
        rule({
          type: 'colorScale',
          cfvo: [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }],
          color: [{ argb: 'FF000000' }, { argb: 'FF808080' }, { argb: 'FFFFFFFF' }],
          priority: 3,
        }),
      ],
    });
    ws.addConditionalFormatting({
      ref: 'C1:C5',
      rules: [rule({ type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF00FF00' }, priority: 4 })],
    });
    ws.addConditionalFormatting({
      ref: 'D1:D5',
      rules: [
        rule({
          type: 'iconSet',
          iconSet: '3Arrows',
          cfvo: [
            { type: 'percent', value: 0 },
            { type: 'percent', value: 33 },
            { type: 'percent', value: 67 },
          ],
          priority: 5,
        }),
      ],
    });
    ws.addConditionalFormatting({ ref: 'E1:E5', rules: [rule({ type: 'top10', rank: 2, style: fill('FF0000FF'), priority: 6 })] });
    ws.addConditionalFormatting({
      ref: 'F1:F5',
      rules: [rule({ type: 'top10', rank: 40, percent: true, bottom: true, style: fill('FF0000FF'), priority: 7 })],
    });
    ws.addConditionalFormatting({ ref: 'G1:G5', rules: [rule({ type: 'aboveAverage', style: fill('FF00FF00'), priority: 8 })] });
    ws.addConditionalFormatting({ ref: 'H1:H5', rules: [rule({ type: 'aboveAverage', aboveAverage: false, style: fill('FF00FF00'), priority: 9 })] });
    ws.addConditionalFormatting({
      ref: 'I1:I5',
      rules: [
        rule({ type: 'expression', formulae: ['$I1="完了"'], style: fill('FFFFFF00'), priority: 10 }),
        rule({ type: 'containsText', operator: 'containsText', text: '作業', style: { font: { color: { argb: 'FF112233' } } }, priority: 11 }),
        rule({ type: 'expression', formulae: ['UNKNOWN(1)'], style: fill('FF000000'), priority: 12 }),
      ],
    });
    const [s] = await readWorkbook(await save(wb));
    const style = (r: number, c: number): object | undefined => s.styles[s.styleIds[r][c]];
    expect(style(2, 0)).toEqual({ background: '#ff0000', bold: true, italic: true, border: { top: { style: 'thin' } } });
    expect(style(4, 0)).toEqual({ background: '#ff0000', bold: true });
    expect([0, 2, 4].map((r) => (style(r, 1) as { background: string }).background)).toEqual(['#000000', '#808080', '#ffffff']);
    expect(s.marks['0:2']).toEqual({ bar: { ratio: 0.2, color: '#00ff00' } });
    expect(s.marks['4:2'].bar!.ratio).toBe(1);
    expect([0, 2, 4].map((r) => s.marks[`${r}:3`].icon!.char)).toEqual(['↓', '→', '↑']);
    const painted = (c: number): number[] => [0, 1, 2, 3, 4].filter((r) => style(r, c));
    expect(painted(4)).toEqual([3, 4]);
    expect(painted(5)).toEqual([0, 1]);
    expect(painted(6)).toEqual([3, 4]);
    expect(painted(7)).toEqual([0, 1]);
    expect(style(2, 8)).toEqual({ background: '#ffff00' });
    expect(style(0, 8)).toEqual({ color: '#112233' });
  });

  /** exceljs が書けない指定も確かめるため、読み込んだ後の形で渡す */
  function apply(
    values: unknown[],
    rules: object[],
    ref = `A1:A${values.length}`,
    view = { firstRow: 0, firstCol: 0, rowCount: 10, colCount: 3 },
  ): ReturnType<typeof applyConditional> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('c');
    values.forEach((v, i) => {
      ws.getCell(`A${i + 1}`).value = v as ExcelJS.CellValue;
    });
    (ws as unknown as { conditionalFormattings: unknown[] }).conditionalFormattings = [{ ref, rules }];
    return applyConditional(
      ws,
      view,
      (x) => toCellStyle(x),
      (c) => toHexColor(c as ExcelJS.Color),
      new Date(Date.UTC(2026, 0, 2)),
    );
  }
  const red = { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } } };
  const hits = (values: unknown[], r: object): string[] => [...apply(values, [{ style: red, ...r }]).keys()];

  it('重複・一意、比較の演算子、日付の条件', () => {
    expect(hits(['a', 'A', 'b', null], { type: 'duplicateValues' })).toEqual(['0:0', '1:0']);
    expect(hits(['a', 'A', 'b', null], { type: 'uniqueValues' })).toEqual(['2:0']);
    const op = (operator: string, ...formulae: string[]): string[] => hits([1, 2, 3, null], { type: 'cellIs', operator, formulae });
    expect(op('equal', '2')).toEqual(['1:0']);
    expect(op('notEqual', '2')).toEqual(['0:0', '2:0']);
    expect(op('lessThan', '2')).toEqual(['0:0']);
    expect(op('greaterThanOrEqual', '2')).toEqual(['1:0', '2:0']);
    expect(op('lessThanOrEqual', '2')).toEqual(['0:0', '1:0']);
    expect(op('notBetween', '2', '3')).toEqual(['0:0']);
    expect(op('nothing', '2')).toEqual([]);
    expect(hits([new Date(Date.UTC(2026, 0, 2)), new Date(Date.UTC(2025, 0, 1))], { type: 'timePeriod', formulae: ['FLOOR(A1,1)=TODAY()'] })).toEqual(['0:0']);
    // 計算がエラーになるセルは合わない
    expect(hits([0, 2], { type: 'expression', formulae: ['1/A1'] })).toEqual(['1:0']);
  });

  it('数値のない範囲、しきい値の数式、逆順・値を隠す指定、知らないアイコン', () => {
    expect(apply(['x'], [{ type: 'colorScale', cfvo: [], color: [] }, { type: 'dataBar' }, { type: 'iconSet' }]).size).toBe(0);
    expect(apply([1, 2], [{ type: 'colorScale', cfvo: [{ type: 'min' }], color: [{}] }]).size).toBe(0);
    const bar = apply(
      [5, 5, 'x'],
      [
        {
          type: 'dataBar',
          showValue: false,
          cfvo: [
            { type: 'num', value: 5 },
            { type: 'formula', value: '2+3' },
          ],
        },
      ],
    );
    expect(bar.get('0:0')!.mark).toEqual({ bar: { ratio: 1, color: '#638ec6' }, hideValue: true });
    const zero = apply([0, 0], [{ type: 'dataBar' }]);
    expect(zero.get('0:0')!.mark!.bar!.ratio).toBe(1);
    const icon = apply(
      [1, 9],
      [
        {
          type: 'iconSet',
          reverse: true,
          showValue: false,
          cfvo: [
            { type: 'percent', value: 0 },
            { type: 'num', value: 5 },
          ],
        },
      ],
    );
    expect(icon.get('0:0')!.mark).toEqual({ icon: { char: '●', color: '#00a651' }, hideValue: true });
    expect(apply([1], [{ type: 'iconSet', iconSet: 'NoIcons' }]).size).toBe(0);
    for (const iconSet of ['4Arrows', '5Arrows', '3Flags', '3Symbols', '4Rating', '5Quarters'])
      expect(apply([1], [{ type: 'iconSet', iconSet, cfvo: [] }]).size).toBe(1);
    // 同じ色の指定と、値の同じ 2 点
    const scale = apply([3, 3], [{ type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], color: [undefined, undefined] }]);
    expect(scale.get('0:0')!.style).toEqual({ background: '#ffffff' });
  });

  it('省略した指定は既定の値にする', () => {
    expect(hits([1, 2], { type: 'top10' })).toEqual(['0:0', '1:0']);
    const bar = apply(
      [1, 2],
      [
        { type: 'dataBar', cfvo: [{ type: 'num' }, { type: 'max' }], priority: 2 },
        { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], color: [] },
      ],
    );
    expect(bar.get('1:0')!.mark!.bar!.ratio).toBe(1);
    expect(apply(['x', 1], [{ type: 'iconSet', cfvo: [] }]).size).toBe(1);
    expect(apply([1], [{ type: 'colorScale' }]).size).toBe(0);
    // 範囲の左上より前を指す相対参照は、空のセルとする
    expect([...apply([1, 2], [{ type: 'expression', formulae: ['A1=""'], style: red }], 'A2 A1', undefined).keys()]).toEqual(['0:0']);
    const wb = new ExcelJS.Workbook();
    const bare = wb.addWorksheet('b');
    delete (bare as unknown as { conditionalFormattings?: unknown }).conditionalFormattings;
    expect(
      applyConditional(
        bare,
        { firstRow: 0, firstCol: 0, rowCount: 1, colCount: 1 },
        () => undefined,
        () => undefined,
      ).size,
    ).toBe(0);
  });

  it('範囲の外・大きな範囲・読めない範囲・書式のない規則・評価の上限', () => {
    expect(hits([1], { type: 'expression', formulae: ['TRUE'], style: undefined })).toEqual([]);
    expect(apply([1], [{ type: 'expression', formulae: ['TRUE'], style: red }], 'A:A').size).toBe(0);
    expect(apply([1], [{ type: 'expression', formulae: ['TRUE'], style: red }], 'A1:A1048576').size).toBe(10);
    expect(
      apply([1, 2], [{ type: 'expression', formulae: ['TRUE'], style: red }], 'A1:A2 D1', { firstRow: 1, firstCol: 0, rowCount: 1, colCount: 1 }).size,
    ).toBe(1);
    expect(apply([1], [{ type: 'expression', formulae: ['B1=""'], style: { numFmt: '0' } }]).size).toBe(0);
    expect(apply([1], [{ type: 'expression', formulae: [`COUNTIF($A$1:$XFD$${Math.ceil(MAX_REFERENCED_CELLS / 1000)},1)>0`], style: red }]).size).toBe(0);
    expect(hits([1], { type: 'expression', formulae: ['TRUE'], style: { fill: { type: 'gradient' } } })).toEqual([]);
    expect(hits([1], { type: 'unknownType' })).toEqual([]);
    const marks = apply([1], [{ type: 'dataBar' }, { type: 'iconSet' }, { type: 'expression', formulae: ['TRUE'], style: red }]);
    expect(Object.keys(marks.get('0:0')!.mark!)).toEqual(['bar', 'icon']);
    expect(marks.get('0:0')!.style).toEqual({ background: '#ff0000' });
    const wb = new ExcelJS.Workbook();
    expect(
      applyConditional(
        wb.addWorksheet('none'),
        { firstRow: 0, firstCol: 0, rowCount: 1, colCount: 1 },
        () => undefined,
        () => undefined,
      ).size,
    ).toBe(0);
  });

  it('セルの値を数式の値にする', () => {
    expect(formulaValue(undefined as unknown as ExcelJS.CellValue)).toBeNull();
    expect(formulaValue({ richText: [{ text: 'a' }, { text: 'b' }] })).toBe('ab');
    expect(formulaValue({ formula: 'x', result: 3 })).toBe(3);
    expect(formulaValue({ text: 't', hyperlink: 'h' })).toBe('t');
    expect(formulaValue({ hyperlink: 'h' } as unknown as ExcelJS.CellValue)).toBe('h');
    expect(formulaValue({ error: '#N/A' })).toBeInstanceOf(FormulaError);
    expect(formulaValue({} as unknown as ExcelJS.CellValue)).toBeNull();
    expect(formulaValue(new Date(Date.UTC(1900, 2, 1)))).toBe(61);
  });
});

describe('数式の評価', () => {
  const cells: FormulaValue[][] = [
    [1, 'abc', null, true],
    [2, 'ABD', 3, new FormulaError('#N/A')],
  ];
  const run = (formula: string, over: Partial<FormulaContext> = {}): FormulaValue =>
    evaluate(parseFormula(formula), {
      sheet: { value: (r, c) => cells[r]?.[c] ?? null },
      row: 1,
      col: 2,
      rowOffset: 0,
      colOffset: 0,
      today: toSerial(new Date(Date.UTC(2026, 0, 2))),
      budget: { cells: 1000 },
      ...over,
    });

  it('演算子と参照', () => {
    expect(run('=1+2*3^2')).toBe(19);
    expect(run('(1+2)*-3/+9')).toBe(-1);
    expect(run('50%+1')).toBe(1.5);
    expect(run('"a""b"&A1&TRUE&C1')).toBe('a"b1TRUE');
    expect(run('5-1')).toBe(4);
    expect([run('1=1'), run('1<>1'), run('1<2'), run('1>2'), run('2<=2'), run('1>=2')]).toEqual([true, false, true, false, true, false]);
    expect(run('B1="ABC"')).toBe(true);
    expect(run('$A1', { rowOffset: 1 })).toBe(2);
    expect(run('A$1', { rowOffset: 1, colOffset: 2 })).toBeNull();
    expect(() => run('1/0')).toThrow(FormulaError);
    expect(() => run('"x"+1')).toThrow(FormulaError);
    expect(() => run('D2+1')).toThrow(FormulaError);
    expect(() => run('D2&""')).toThrow(FormulaError);
    expect(run('(1=2)&""')).toBe('FALSE');
    expect([run('C1+1'), run('""+1'), run('D1&""'), run('C1&"a"'), run('1&""')]).toEqual([1, 1, 'TRUE', 'a', '1']);
  });

  it('関数', () => {
    expect([run('AND(1,A1:A2)'), run('AND(0,1)'), run('OR(0,0)'), run('NOT(0)'), run('IF(1,2,3)'), run('IF(0,2,3)'), run('IF(0,2)')]).toEqual([
      true,
      false,
      false,
      true,
      2,
      3,
      false,
    ]);
    expect([
      run('ISBLANK(C1)'),
      run('ISNUMBER(A1)'),
      run('ISNUMBER(1/0)'),
      run('ISERROR(D2)'),
      run('ISERROR(1/0)'),
      run('ISERROR(1)'),
      run('ISERROR(#N/A)'),
    ]).toEqual([true, true, false, true, true, false, true]);
    expect(run('NOT(ISERROR(SEARCH("b?",B1)))')).toBe(true);
    expect(() => run('SEARCH("z",B1)')).toThrow(FormulaError);
    expect([run('LEN(TRIM("  a  b "))'), run('LEFT(B1)'), run('LEFT(B1,2)'), run('RIGHT(B1)'), run('RIGHT(B1,2)'), run('RIGHT(B1,0)')]).toEqual([
      3,
      'a',
      'ab',
      'c',
      'bc',
      '',
    ]);
    expect([run('MOD(ROW(),2)'), run('COLUMN()'), run('MOD(-1,3)')]).toEqual([0, 3, 2]);
    expect(() => run('MOD(1,0)')).toThrow(FormulaError);
    expect([run('YEAR(TODAY())'), run('MONTH(TODAY())'), run('DAY(TODAY())'), run('WEEKDAY(DATE(2026,1,4))'), run('MONTH(EDATE(TODAY(),0-1))')]).toEqual([
      2026, 1, 2, 1, 12,
    ]);
    expect([run('ROUNDDOWN(2.57,1)'), run('FLOOR(7,3)')]).toEqual([2.5, 6]);
    expect([
      run('COUNTIF(B1:B2,"ab*")'),
      run('COUNTIF(A1:A2,">1")'),
      run('COUNTIF(A1:A2,">=1")'),
      run('COUNTIF(A1:A2,"<2")'),
      run('COUNTIF(A1:A2,"<=2")'),
      run('COUNTIF(A1:A2,"<>1")'),
      run('COUNTIF(A1:A2,2)'),
      run('COUNTIF(A1:D2,">0")'),
      run('COUNTIF(C1:C2,"")'),
    ]).toEqual([2, 1, 2, 1, 2, 1, 1, 3, 1]);
    expect([run('SUM(A1:A2,C2)'), run('AVERAGE(A1:A2)'), run('MAX(A1:A2,5)'), run('MIN(A1:A2)')]).toEqual([6, 1.5, 5, 1]);
    expect(() => run('AVERAGE(C1)')).toThrow(FormulaError);
    expect(() => run('COUNTIF(1,1)')).toThrow('範囲');
    expect(() => run('NOPE(1)')).toThrow('対応していない関数');
    expect(() => run('ISERROR(NOPE())')).toThrow('対応していない関数');
    expect(() => run('SUM(A1:B2)', { budget: { cells: 1 } })).toThrow('大きすぎます');
  });

  it('読めない数式', () => {
    for (const f of ['1+', '(1', 'SUM(1 2)', 'A1:x', 'name', '1 1', '?', ')', 'Sheet1!A1']) expect(() => parseFormula(f)).toThrow();
  });

  it('比べ方', () => {
    expect(compareValues(null, 'a')).toBeLessThan(0);
    expect(compareValues('a', null)).toBeGreaterThan(0);
    expect(compareValues(null, null)).toBe(0);
    expect(compareValues(1, 'a')).toBeLessThan(0);
    expect(compareValues('a', true)).toBeLessThan(0);
    expect(() => compareValues(new FormulaError('#N/A'), 1)).toThrow();
    expect(() => compareValues(1, new FormulaError('#N/A'))).toThrow();
  });
});

describe('レビュー指摘の回帰(要件 13)', () => {
  const view = { firstRow: 0, firstCol: 0, rowCount: 3000, colCount: 1 };
  const red = { fill: { type: 'pattern' as const, pattern: 'solid' as const, bgColor: { argb: 'FFFF0000' } } };
  const apply = (values: Array<number | string | boolean | null>, rules: object[]) => {
    const ws = new ExcelJS.Workbook().addWorksheet('r');
    values.forEach((v, i) => (ws.getCell(i + 1, 1).value = v));
    (ws as unknown as { conditionalFormattings: unknown }).conditionalFormattings = [{ ref: `A1:A${values.length}`, rules }];
    return applyConditional(
      ws,
      view,
      (s) => toCellStyle(s),
      (c) => toHexColor(c as ExcelJS.Color, THEME_COLORS),
    );
  };

  it('列の中の重複を数える数式は、列の全体に適用する', () => {
    const values = Array.from({ length: 3000 }, (_, i) => i % 1500);
    expect(apply(values, [{ type: 'expression', formulae: ['COUNTIF($A$1:$A$3000,A1)>1'], style: red }]).size).toBe(3000);
  });

  it('評価が大きすぎる規則は、途中まで適用しない', () => {
    const values = Array.from({ length: 3000 }, (_, i) => i);
    expect(apply(values, [{ type: 'expression', formulae: ['SUM($A$1:A1)>=0'], style: red }]).size).toBe(3000);
    expect(apply(values, [{ type: 'expression', formulae: ['COUNTIF($A$1:$A$3000,">"&A1)>=0'], style: red }]).size).toBe(0);
  });

  it('戻りながらの照合になる指定でも止まらない', () => {
    const long = 'a'.repeat(30000);
    const started = Date.now();
    expect(apply([long], [{ type: 'expression', formulae: ['ISNUMBER(SEARCH("*a*a*a*a*a*a*a*a*b",A1))'], style: red }]).size).toBe(0);
    expect(apply([long], [{ type: 'expression', formulae: ['COUNTIF(A1:A1,"*a*a*a*a*a*a*a*a*b")>0'], style: red }]).size).toBe(0);
    const huge = `*${'a?'.repeat(2000)}b*`;
    expect(apply([long], [{ type: 'expression', formulae: [`ISNUMBER(SEARCH("${huge}",A1))`], style: red }]).size).toBe(0);
    expect(apply([long], [{ type: 'expression', formulae: [`COUNTIF(A1:A1,"${huge}")>0`], style: red }]).size).toBe(0);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('ワイルドカードと件数の数え方', () => {
    const run = (formula: string) =>
      evaluate(parseFormula(formula), {
        sheet: { value: (r) => ['apple', 'Banana', 5, '5', true, new FormulaError('#N/A'), null][r] ?? null },
        row: 0,
        col: 0,
        rowOffset: 0,
        colOffset: 0,
        today: 0,
        budget: { cells: 10000 },
        cache: new Map(),
      });
    const count = (c: string) => run(`COUNTIF(A1:A7,${c})`);
    expect([count('"a*"'), count('"*an*"'), count('"?pple"'), count('"b*na"'), count('"a*z"'), count('"apple*apple"')]).toEqual([1, 1, 1, 1, 0, 0]);
    expect([count('"banana"'), count('5'), count('"5"'), count('TRUE'), count('"<>apple"'), count('">4"')]).toEqual([1, 1, 1, 1, 5, 1]);
    expect([run('SEARCH("p?e","apple")'), run('SEARCH("*e","apple")'), run('SEARCH("","a")')]).toEqual([3, 1, 1]);
    expect(() => run('SEARCH("z","apple")')).toThrow(FormulaError);
    expect(count('"zzz"')).toBe(0);
  });

  it('セル参照のしきい値は適用せず、数値の下限はそのまま使う', () => {
    expect(apply([1, 2], [{ type: 'dataBar', cfvo: [{ type: 'num', value: Number.NaN }, { type: 'max' }] }]).size).toBe(0);
    const bar = apply([50, 100], [{ type: 'dataBar', cfvo: [{ type: 'num', value: 50 }, { type: 'max' }] }]);
    expect([bar.get('0:0')!.mark!.bar!.ratio, bar.get('1:0')!.mark!.bar!.ratio]).toEqual([0, 1]);
  });

  it('今日は、サーバの時刻帯の日付にする', () => {
    const now = new Date(2026, 0, 2, 3, 0);
    expect(todaySerial(now)).toBe(toSerial(new Date(Date.UTC(2026, 0, 2))));
  });

  it('複数の印刷範囲を含む長方形を表示し、非表示の図形は描かず、図形の改行を残す', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('a,b');
    ws.getCell('A1').value = 'a';
    ws.getCell('J10').value = 'j';
    ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    ws.pageSetup.printArea = 'A1:C10';
    const file = await save(wb, async (zip) => {
      const book = await zip.file('xl/workbook.xml')!.async('string');
      zip.file(
        'xl/workbook.xml',
        book.replace(/(<definedName name="_xlnm.Print_Area"[^>]*>)[^<]*/, (_, tag: string) => `${tag}'a,b'!$A$1:$C$10,'a,b'!$H$1:$J$10`),
      );
      const drawing = 'xl/drawings/drawing1.xml';
      const hidden = `<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="7" name="h" hidden="1"/></xdr:nvSpPr><xdr:spPr/></xdr:sp>`;
      const broken = sp('', '<xdr:txBody><a:p><a:r><a:t>手順1</a:t></a:r><a:br/><a:r><a:t>手順2</a:t></a:r></a:p></xdr:txBody>');
      zip.file(drawing, (await zip.file(drawing)!.async('string')).replace('</xdr:wsDr>', `${two(hidden)}${two(broken)}</xdr:wsDr>`));
    });
    const [s] = await readWorkbook(file);
    expect(s.colWidths).toHaveLength(10);
    expect(s.rows[9][9]).toBe('j');
    expect(s.shapes).toHaveLength(1);
    expect(s.shapes[0].paragraphs![0].runs.map((r) => r.text).join('')).toBe('手順1\n手順2');
  });

  it('グループの同じ画像は 1 回だけ展開し、枚数の上限を超える分は表示しない。離れた行の図は位置を見積もる', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('g');
    ws.getCell('A1').value = 'a';
    ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    const file = await save(wb, async (zip) => {
      const drawing = 'xl/drawings/drawing1.xml';
      const xml = await zip.file(drawing)!.async('string');
      const id = /r:embed="([^"]+)"/.exec(xml)![1];
      const pic = `<xdr:pic><xdr:blipFill><a:blip r:embed="${id}"/></xdr:blipFill></xdr:pic>`;
      const group = `<xdr:grpSp><xdr:grpSpPr/>${pic.repeat(MAX_IMAGES_PER_SHEET + 1)}</xdr:grpSp>`;
      zip.file(drawing, xml.replace('</xdr:wsDr>', `${two(group)}${two(sp(''), [1, 900000], [2, 900001])}</xdr:wsDr>`));
    });
    const started = Date.now();
    const [s] = await readWorkbook(file);
    expect(s.images.filter((i) => i.supported)).toHaveLength(MAX_IMAGES_PER_SHEET);
    expect(s.images.length).toBeGreaterThan(MAX_IMAGES_PER_SHEET);
    expect(Date.now() - started).toBeLessThan(10000);
  });

  it('印刷範囲の指定がないブック', async () => {
    expect((await printAreas(new JSZip())).size).toBe(0);
    const zip = new JSZip();
    zip.file(
      'xl/workbook.xml',
      '<workbook><sheets><sheet name="a"/></sheets><definedNames><definedName name="_xlnm.Print_Area">A1</definedName></definedNames></workbook>',
    );
    expect((await printAreas(zip)).size).toBe(0);
  });
});
