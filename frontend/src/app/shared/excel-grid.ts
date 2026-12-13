import type { BorderSide, CellStyle, SheetView } from '../core/models';

/** 行見出しの幅と列見出しの高さ(px)。画像の位置はこの分だけずらす */
export const ROW_HEAD_WIDTH = 40;
export const COL_HEAD_HEIGHT = 22;

export interface GridCell {
  row: number;
  col: number;
  text: string;
  rowSpan: number;
  colSpan: number;
  width: number;
  height: number;
  style: Record<string, string>;
}

export interface GridRow {
  index: number;
  height: number;
  cells: GridCell[];
}

export interface GridCol {
  index: number;
  letter: string;
  width: number;
}

/** 描画用の格子。非表示の行・列と、結合で覆われたセルは含めない */
export interface Grid {
  cols: GridCol[];
  rows: GridRow[];
  width: number;
  height: number;
}

/**
 * 列番号を Excel の列名にする。
 *
 * @param index - 列番号(0 始まり)
 * @returns 列名(A, B, …, Z, AA, …)
 */
export function colLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    out = String.fromCharCode(65 + m) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const COLOR = /^#[0-9a-f]{6}$/i;
const BORDER_CSS: Record<string, string> = {
  thin: '1px solid',
  medium: '2px solid',
  thick: '3px solid',
  dashed: '1px dashed',
  dotted: '1px dotted',
  double: '3px double',
};
const SIDES: BorderSide[] = ['top', 'right', 'bottom', 'left'];

/**
 * セルの書式を CSS にする。色は '#rrggbb' の形のものだけを使う。
 *
 * @param style - セルの書式。書式なしは undefined
 * @returns CSS のプロパティ名と値の組
 */
export function cellCss(style: CellStyle | undefined): Record<string, string> {
  const css: Record<string, string> = {};
  if (!style) return css;
  if (style.bold) css['font-weight'] = 'bold';
  if (style.italic) css['font-style'] = 'italic';
  const deco = [style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].filter(Boolean);
  if (deco.length) css['text-decoration'] = deco.join(' ');
  if (style.color && COLOR.test(style.color)) css['color'] = style.color;
  if (style.background && COLOR.test(style.background)) css['background-color'] = style.background;
  if (style.hAlign) css['text-align'] = style.hAlign;
  if (style.vAlign) css['vertical-align'] = style.vAlign;
  if (style.wrap) css['white-space'] = 'pre-wrap';
  for (const side of SIDES) {
    const b = style.border?.[side];
    const line = b && BORDER_CSS[b.style];
    if (!line) continue;
    css[`border-${side}`] = `${line} ${b.color && COLOR.test(b.color) ? b.color : '#000000'}`;
  }
  return css;
}

/**
 * シートの表示用データを描画用の格子にする。
 *
 * @param sheet - シートの表示用データ
 * @returns 描画用の格子
 */
export function buildGrid(sheet: SheetView): Grid {
  // rows・styleIds・colWidths・rowHeights は表示範囲の大きさで揃っている(サーバの SheetView の約束)
  const colWidth = (c: number): number => sheet.colWidths[c];
  const rowHeight = (r: number): number => sheet.rowHeights[r];
  const visibleCols = sheet.colWidths.map((_, c) => c).filter((c) => colWidth(c) > 0);
  const visibleRows = sheet.rowHeights.map((_, r) => r).filter((r) => rowHeight(r) > 0);

  const styleOf = (r: number, c: number): Record<string, string> => {
    const id = sheet.styleIds[r][c];
    return cellCss(id >= 0 ? sheet.styles[id] : undefined);
  };

  // 結合: 可視の行・列だけで数え、起点は最初の可視セル。文字と書式は結合範囲の左上のもの
  const covered = new Set<string>();
  const origins = new Map<string, GridCell>();
  for (const m of sheet.merges) {
    const rows = visibleRows.filter((r) => r >= m.row && r < m.row + m.rowSpan);
    const cols = visibleCols.filter((c) => c >= m.col && c < m.col + m.colSpan);
    for (let r = m.row; r < m.row + m.rowSpan; r++) for (let c = m.col; c < m.col + m.colSpan; c++) covered.add(`${r}:${c}`);
    if (!rows.length || !cols.length) continue;
    origins.set(`${rows[0]}:${cols[0]}`, {
      row: rows[0],
      col: cols[0],
      text: sheet.rows[m.row][m.col],
      rowSpan: rows.length,
      colSpan: cols.length,
      width: cols.reduce((s, c) => s + colWidth(c), 0),
      height: rows.reduce((s, r) => s + rowHeight(r), 0),
      style: styleOf(m.row, m.col),
    });
  }

  const rows: GridRow[] = visibleRows.map((r) => {
    const cells: GridCell[] = [];
    for (const c of visibleCols) {
      const key = `${r}:${c}`;
      const origin = origins.get(key);
      if (origin) cells.push(origin);
      else if (!covered.has(key)) {
        cells.push({
          row: r,
          col: c,
          text: sheet.rows[r][c],
          rowSpan: 1,
          colSpan: 1,
          width: colWidth(c),
          height: rowHeight(r),
          style: styleOf(r, c),
        });
      }
    }
    return { index: r, height: rowHeight(r), cells };
  });

  return {
    cols: visibleCols.map((c) => ({ index: c, letter: colLetter(c), width: colWidth(c) })),
    rows,
    width: visibleCols.reduce((s, c) => s + colWidth(c), 0),
    height: visibleRows.reduce((s, r) => s + rowHeight(r), 0),
  };
}
