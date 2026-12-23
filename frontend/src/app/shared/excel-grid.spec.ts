import { makeSheet } from '../testing-sheet';
import { buildGrid, cellCss, colLetter, textWidth } from './excel-grid';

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

  it('収まらない文字は、右の次の値・結合のあるセルの手前まではみ出す。数値・折り返し・右寄せ・中央・結合は対象外', () => {
    const g = buildGrid(
      makeSheet(
        'S',
        [
          ['a', '', '', 'b', ''],
          ['1', '', '', '', ''],
          ['w', '', 'r', '', 'c'],
          ['m', '', '', '', ''],
          ['x', '', '', '', ''],
        ],
        {
          noSpill: ['1:0'],
          styles: [{ wrap: true }, { hAlign: 'right' }, { hAlign: 'center' }, { background: '#ff0000' }],
          styleIds: [
            [-1, -1, -1, -1, -1],
            [-1, -1, -1, -1, -1],
            [0, -1, 1, -1, 2],
            [-1, -1, -1, -1, -1],
            [-1, 3, -1, -1, -1],
          ],
          merges: [{ row: 3, col: 2, rowSpan: 1, colSpan: 2 }],
        },
      ),
    );
    const w = g.cols[0].width;
    const spill = (r: number, c = 0) => g.rows[r].cells.find((x) => x.col === c)!.spill;
    expect(spill(0)).toBe(w * 3);
    expect(spill(0, 3)).toBe(w * 2);
    expect(spill(1)).toBeUndefined();
    expect([spill(2), spill(2, 2), spill(2, 4)]).toEqual([undefined, undefined, undefined]);
    expect(spill(3)).toBe(w * 2);
    // 右の空のセルの背景が違うときは、枠線を隠すための塗りを重ねない
    expect([g.rows[4].cells[0].spill, g.rows[4].cells[0].cover]).toEqual([w * 5, undefined]);
    expect(g.rows[0].cells[0].cover).toBe(19);
  });

  it('右端より右に列がない長い文字には、空の列を足す(上限あり)', () => {
    const g = buildGrid(makeSheet('S', [['あ'.repeat(20)], ['']], { colWidths: [64], rowHeights: [20, 20] }));
    expect(textWidth('あ'.repeat(20), false)).toBe(286);
    expect(textWidth('ab', true)).toBe(24);
    expect(g.cols.map((c) => c.letter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(g.width).toBe(320);
    expect(g.rows.map((r) => r.cells.length)).toEqual([5, 5]);
    expect(g.rows[0].cells[0].spill).toBe(320);
    expect(buildGrid(makeSheet('S', [['あ'.repeat(1000)]])).cols).toHaveLength(31);
  });

  it('非表示の列は飛ばしてはみ出し、別の行の結合が覆う列では止める。罫線があるときは塗りを重ねない', () => {
    const g = buildGrid(
      makeSheet(
        'S',
        [
          ['a', '', ''],
          ['', '', ''],
          ['b', '', ''],
        ],
        {
          colWidths: [64, 0, 64],
          merges: [{ row: 1, col: 2, rowSpan: 2, colSpan: 1 }],
          styles: [{ border: { left: { style: 'thin' } } }],
          styleIds: [
            [-1, -1, 0],
            [-1, -1, -1],
            [-1, -1, -1],
          ],
        },
      ),
    );
    expect([g.rows[0].cells[0].spill, g.rows[0].cells[0].cover]).toEqual([128, undefined]);
    expect(g.rows[2].cells[0].spill).toBeUndefined();
    const full = buildGrid(makeSheet('S', [['あ'.repeat(100), ...Array(49).fill('x')]]));
    expect(full.cols).toHaveLength(50);
    expect(buildGrid(makeSheet('S', [['x'.repeat(500), ...Array(49).fill('')]], { colWidths: Array(50).fill(1) })).cols).toHaveLength(50);
  });

  it('値だけあるセルの手前で止める。自分の上下の罫線の分だけ、文字を入れる高さを減らす。塞がれた行は列を足さない', () => {
    const g = buildGrid(
      makeSheet(
        'S',
        [
          ['a', '', ''],
          ['b', '', ''],
        ],
        {
          blankValues: ['0:2'],
          styles: [{ border: { top: { style: 'thin' }, bottom: { style: 'medium' } } }],
          styleIds: [
            [-1, -1, -1],
            [0, -1, -1],
          ],
        },
      ),
    );
    expect(g.rows[0].cells[0]).toMatchObject({ spill: 128, cover: 19 });
    expect(g.rows[1].cells[0]).toMatchObject({ spill: 192, cover: 16 });
    const blocked = buildGrid(
      makeSheet(
        'S',
        [
          ['x', ''],
          ['y'.repeat(200), ''],
        ],
        { merges: [{ row: 0, col: 1, rowSpan: 2, colSpan: 1 }] },
      ),
    );
    expect(blocked.cols).toHaveLength(2);
    expect(textWidth('W', false)).toBe(20);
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
