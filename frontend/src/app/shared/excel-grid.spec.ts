import { makeSheet } from '../testing-sheet';
import { buildGrid, cellCss, colLetter } from './excel-grid';

describe('excel-grid', () => {
  it('colLetter: A〜Z、AA 以降', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(colLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
  });

  it('非表示(寸法 0)の行・列を除き、格子の大きさを列幅・行の高さの合計にする', () => {
    const g = buildGrid(
      makeSheet(
        'S',
        [
          ['a', 'b', 'c'],
          ['d', 'e', 'f'],
          ['g', 'h', 'i'],
        ],
        { colWidths: [30, 0, 50], rowHeights: [20, 0, 25] },
      ),
    );
    expect(g.cols).toEqual([
      { index: 0, letter: 'A', width: 30 },
      { index: 2, letter: 'C', width: 50 },
    ]);
    expect(g.rows.map((r) => [r.index, r.height, r.cells.map((c) => c.text)])).toEqual([
      [0, 20, ['a', 'c']],
      [2, 25, ['g', 'i']],
    ]);
    expect([g.width, g.height]).toEqual([80, 45]);
  });

  it('結合: 可視の行・列だけで数え、起点が非表示なら最初の可視セルを起点にし、覆われたセルは含めない', () => {
    const rows = [
      ['左上', 'x', 'y', 'z'],
      ['p', 'q', 'r', 's'],
      ['t', 'u', 'v', 'w'],
    ];
    const g = buildGrid(
      makeSheet('S', rows, {
        colWidths: [0, 40, 40, 40],
        rowHeights: [20, 20, 0],
        merges: [
          { row: 0, col: 0, rowSpan: 3, colSpan: 3 }, // 列 A と行 3 が非表示
          { row: 2, col: 3, rowSpan: 1, colSpan: 1 }, // すべて非表示の行
        ],
        styleIds: [
          [0, -1, -1, -1],
          [-1, -1, -1, -1],
          [-1, -1, -1, -1],
        ],
        styles: [{ bold: true }],
      }),
    );
    const origin = g.rows[0].cells[0];
    expect(origin).toMatchObject({ row: 0, col: 1, text: '左上', rowSpan: 2, colSpan: 2, width: 80, height: 40, style: { 'font-weight': 'bold' } });
    expect(g.rows[0].cells.map((c) => c.col)).toEqual([1, 3]);
    expect(g.rows[1].cells.map((c) => c.col)).toEqual([3]);
  });

  it('結合範囲がすべて非表示なら描画しない', () => {
    const g = buildGrid(makeSheet('S', [['a', 'b']], { colWidths: [0, 0], merges: [{ row: 0, col: 0, rowSpan: 1, colSpan: 2 }] }));
    expect(g.rows[0].cells).toEqual([]);
    expect(g.width).toBe(0);
  });

  it('cellCss: 全項目の対応づけ、不正な色の無視、罫線の色の既定', () => {
    expect(cellCss(undefined)).toEqual({});
    expect(
      cellCss({
        bold: true,
        italic: true,
        underline: true,
        strike: true,
        color: '#112233',
        background: '#AABBCC',
        hAlign: 'right',
        vAlign: 'top',
        wrap: true,
        border: {
          top: { style: 'thin', color: '#ff0000' },
          right: { style: 'medium' },
          bottom: { style: 'thick' },
          left: { style: 'double', color: 'red;x' },
        },
      }),
    ).toEqual({
      'font-weight': 'bold',
      'font-style': 'italic',
      'text-decoration': 'underline line-through',
      color: '#112233',
      'background-color': '#AABBCC',
      'text-align': 'right',
      'vertical-align': 'top',
      'white-space': 'pre-wrap',
      'border-top': '1px solid #ff0000',
      'border-right': '2px solid #000000',
      'border-bottom': '3px solid #000000',
      'border-left': '3px double #000000',
    });
    expect(
      cellCss({
        strike: true,
        color: 'url(x)',
        background: 'red',
        border: { top: { style: 'dashed' }, left: { style: 'dotted' }, right: { style: 'bogus' as 'thin' } },
      }),
    ).toEqual({
      'text-decoration': 'line-through',
      'border-top': '1px dashed #000000',
      'border-left': '1px dotted #000000',
    });
  });
});
