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
  /** 文字を右の空のセルへはみ出させるときの、表示に使える幅(px) */
  spill?: number;
  /** はみ出した文字の下の枠線を隠すときの、文字を入れる高さ(px)。右の空のセルの色が違う・罫線があるときは持たない */
  cover?: number;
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

/** はみ出した文字のために右端へ足す空の列の幅と、足す列の上限 */
const EXTRA_COL_WIDTH = 64;
const MAX_EXTRA_COLS = 30;
/** サーバが返す列数の上限(backend の MAX_COLS) */
const MAX_SHEET_COLS = 50;
/** 文字の幅の見積もりに使う文字の大きさ(px)と、セルの左右の余白の合計 */
const FONT_PX = 14;
const CELL_PADDING = 6;

/**
 * 文字の表示幅を見積もる(全角は文字の大きさ、半角はその 0.6 倍。太字は少し広い)。右端に足す列の数を決めるのに使う。
 *
 * @param text - セルの文字
 * @param bold - 太字か
 * @returns 幅(px。セルの余白を含む)
 */
export function textWidth(text: string, bold: boolean): number {
  let em = 0;
  for (const ch of text) em += ch.codePointAt(0)! > 0x2e7f || /[MW@%]/.test(ch) ? 1 : /[A-Z]/.test(ch) ? 0.75 : 0.6;
  return Math.ceil(em * FONT_PX * (bold ? 1.05 : 1)) + CELL_PADDING;
}

/**
 * Excel と同じように、収まらない文字を、同じ行の次の値のあるセル(または結合セル)の手前まで、右の空のセルへはみ出させるか。
 * 対象は、折り返し・結合のない、左寄せ(指定なしを含む)の文字のセル。
 *
 * @param sheet - シートの表示用データ
 * @param cell - セル
 * @returns はみ出させるか
 */
function canSpill(sheet: SheetView, cell: GridCell): boolean {
  if (!cell.text || cell.rowSpan > 1 || cell.colSpan > 1) return false;
  if (sheet.noSpill?.includes(`${cell.row}:${cell.col}`)) return false;
  const align = cell.style['text-align'];
  return cell.style['white-space'] === undefined && (align === undefined || align === 'left');
}

/**
 * 罫線の CSS('2px solid #000000' など)の太さ。
 *
 * @param css - 罫線の CSS。罫線なしは undefined
 * @returns 太さ(px)
 */
function borderPx(css: string | undefined): number {
  return css ? parseInt(css, 10) : 0;
}

/**
 * はみ出すセルに、使える幅を入れる。
 *
 * @param sheet - シートの表示用データ
 * @param rows - 描画する行
 */
function applySpill(sheet: SheetView, rows: GridRow[]): void {
  for (const row of rows) {
    row.cells.forEach((cell, i) => {
      if (!canSpill(sheet, cell)) return;
      let width = cell.width;
      let cover = !cell.style['border-right'];
      const blank = (c: GridCell): boolean => c.text === '' && !sheet.blankValues?.includes(`${c.row}:${c.col}`);
      for (let j = i + 1; j < row.cells.length; j++) {
        const next = row.cells[j];
        // 値のあるセル・結合セルの手前まで。間に別の行の結合が覆う列があれば、そこで止める
        // (非表示の列は飛ばして続ける)
        const hidden = sheet.colWidths.slice(row.cells[j - 1].col + 1, next.col).every((w) => w === 0);
        if (!blank(next) || next.rowSpan > 1 || next.colSpan > 1 || !hidden) break;
        width += next.width;
        // 背景の色が違う・罫線があるときは、塗りを重ねない(色と罫線を残す)
        cover &&= next.style['background-color'] === cell.style['background-color'] && !Object.keys(next.style).some((k) => k.startsWith('border-'));
      }
      if (width > cell.width) {
        cell.spill = width;
        // 下の 1px(枠線)と、セル自身の上下の罫線の分を除いた高さにする(行の高さを変えない)
        if (cover) cell.cover = cell.height - 1 - borderPx(cell.style['border-top']) - borderPx(cell.style['border-bottom']);
      }
    });
  }
}

/**
 * 右に値がなく、表の右端からもはみ出す文字があれば、空の列を足す。
 *
 * @param sheet - シートの表示用データ
 * @param cols - 描画する列(足した列を加える)
 * @param rows - 描画する行(足した列の空のセルを加える)
 */
function addSpillColumns(sheet: SheetView, cols: GridCol[], rows: GridRow[]): void {
  let lack = 0;
  for (const row of rows) {
    for (let i = row.cells.length - 1; i >= 0; i--) {
      const cell = row.cells[i];
      if (cell.text === '' && cell.colSpan === 1 && cell.rowSpan === 1) continue;
      // 行の最後の値のあるセルだけが、右端からはみ出しうる
      // 別の行の結合が右を塞いでいる行は、足してもはみ出さない
      const open =
        sheet.colWidths.filter((w, c) => c > cell.col && w > 0).length === row.cells.filter((c) => c.col > cell.col && c.col < sheet.colWidths.length).length;
      if (open && canSpill(sheet, cell)) {
        const rest = row.cells.slice(i).reduce((s, c) => s + c.width, 0);
        lack = Math.max(lack, textWidth(cell.text, cell.style['font-weight'] === 'bold') - rest);
      }
      break;
    }
  }
  // 列が表示の上限まであるシートには足さない(その右には、省略した列がありうる)
  if (sheet.colWidths.length >= MAX_SHEET_COLS) return;
  const extra = Math.min(Math.ceil(lack / EXTRA_COL_WIDTH), MAX_EXTRA_COLS);
  const start = sheet.colWidths.length;
  for (let n = 0; n < extra; n++) {
    const col = start + n;
    cols.push({ index: col, letter: colLetter(col), width: EXTRA_COL_WIDTH });
    for (const row of rows) {
      row.cells.push({ row: row.index, col, text: '', rowSpan: 1, colSpan: 1, width: EXTRA_COL_WIDTH, height: row.height, style: {} });
    }
  }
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

  const cols = visibleCols.map((c) => ({ index: c, letter: colLetter(c), width: colWidth(c) }));
  addSpillColumns(sheet, cols, rows);
  applySpill(sheet, rows);

  return {
    cols,
    rows,
    width: cols.reduce((s, c) => s + c.width, 0),
    height: visibleRows.reduce((s, r) => s + rowHeight(r), 0),
  };
}
