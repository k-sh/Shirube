import type { SheetView } from '../core/models';
import type { Grid, GridCell } from './excel-grid';

/** 格子の中の位置(非表示を除いた行・列の番号) */
export interface Pos {
  r: number;
  c: number;
}

/** 選択。anchor が起点のセル、focus が反対の端 */
export interface Selection {
  anchor: Pos;
  focus: Pos;
}

/** 選択の長方形(両端を含む) */
export interface Rect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** 格子の位置からセルを引く表 */
export interface CellMap {
  at: GridCell[][];
  /** 起点のセル → 結合を含む範囲 */
  spans: Map<GridCell, Rect>;
}

/**
 * 格子の位置ごとの、その場所にあるセルを調べる。
 *
 * @param grid - 描画用の格子
 * @returns 位置からセルを引く表
 */
export function cellMap(grid: Grid): CellMap {
  const at: GridCell[][] = grid.rows.map(() => []);
  const spans = new Map<GridCell, Rect>();
  grid.rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row.cells) {
      while (at[r][c]) c++;
      for (let y = r; y < r + cell.rowSpan; y++) for (let x = c; x < c + cell.colSpan; x++) at[y][x] = cell;
      spans.set(cell, { top: r, left: c, bottom: r + cell.rowSpan - 1, right: c + cell.colSpan - 1 });
      c += cell.colSpan;
    }
  });
  return { at, spans };
}

/**
 * 選択を長方形にする。結合セルに掛かるときは、結合全体まで広げる。
 *
 * @param map - 位置からセルを引く表
 * @param sel - 選択
 * @returns 長方形
 */
export function selectionRect(map: CellMap, sel: Selection): Rect {
  const rect = {
    top: Math.min(sel.anchor.r, sel.focus.r),
    left: Math.min(sel.anchor.c, sel.focus.c),
    bottom: Math.max(sel.anchor.r, sel.focus.r),
    right: Math.max(sel.anchor.c, sel.focus.c),
  };
  for (let grew = true; grew;) {
    grew = false;
    for (let r = rect.top; r <= rect.bottom; r++) {
      for (let c = rect.left; c <= rect.right; c++) {
        const s = map.spans.get(map.at[r][c])!;
        if (s.top >= rect.top && s.left >= rect.left && s.bottom <= rect.bottom && s.right <= rect.right) continue;
        rect.top = Math.min(rect.top, s.top);
        rect.left = Math.min(rect.left, s.left);
        rect.bottom = Math.max(rect.bottom, s.bottom);
        rect.right = Math.max(rect.right, s.right);
        grew = true;
      }
    }
  }
  return rect;
}

/**
 * 位置を 1 つ動かす。結合セルは 1 つのセルとして越える。
 *
 * @param map - 位置からセルを引く表
 * @param from - 今の位置
 * @param dr - 行の向き(-1・0・1)
 * @param dc - 列の向き(-1・0・1)
 * @returns 移った位置(端では端にとどまる)
 */
export function move(map: CellMap, from: Pos, dr: number, dc: number): Pos {
  const span = map.spans.get(map.at[from.r][from.c])!;
  const r = dr > 0 ? span.bottom + 1 : dr < 0 ? span.top - 1 : from.r;
  const c = dc > 0 ? span.right + 1 : dc < 0 ? span.left - 1 : from.c;
  return r < 0 || c < 0 || r >= map.at.length || c >= map.at[0].length ? from : { r, c };
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 画面の文字の大きさ(既定の 11pt に対する em)は、Excel が読める pt に戻す
const css = (style: Record<string, string>): string =>
  Object.entries(style)
    .map(([k, v]) => `${k}:${k === 'font-size' && v.endsWith('em') ? `${Math.round(parseFloat(v) * 11 * 10) / 10}pt` : v}`)
    .join(';');

/**
 * 選択範囲を、タブ区切りのテキストと HTML の表にする。結合セルの文字は左上の位置に置く。
 * HTML には列幅も入れ、セル内の改行は Excel に貼っても同じセルに残るようにする。
 *
 * @param map - 位置からセルを引く表
 * @param rect - 範囲
 * @returns テキストと HTML
 */
export function copyData(map: CellMap, rect: Rect): { text: string; html: string } {
  const lines: string[] = [];
  let html = '';
  for (let r = rect.top; r <= rect.bottom; r++) {
    const fields: string[] = [];
    let row = '';
    for (let c = rect.left; c <= rect.right; c++) {
      const cell = map.at[r][c];
      const span = map.spans.get(cell)!;
      const origin = span.top === r && span.left === c;
      const value = origin ? cell.text : '';
      // Excel と同じく、改行・タブ・引用符のある値は引用符で囲む
      fields.push(/[\t\n\r"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
      if (!origin) continue;
      const attrs = `${cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ''}${cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ''}`;
      const body = cell.runs
        ? cell.runs.map((run) => `<span style="${escapeHtml(css(run.style))}">${escapeHtml(run.text)}</span>`).join('')
        : escapeHtml(cell.text);
      row += `<td${attrs} style="${escapeHtml(css(cell.style))}">${body.replace(/\r?\n/g, '<br style="mso-data-placement:same-cell">')}</td>`;
    }
    lines.push(fields.join('\t'));
    html += `<tr>${row}</tr>`;
  }
  // 列の幅は、その列から始まる結合のないセルの幅(なければ指定しない)
  let cols = '';
  for (let c = rect.left; c <= rect.right; c++) {
    let width = 0;
    for (let r = rect.top; r <= rect.bottom && !width; r++) if (map.at[r][c].colSpan === 1) width = map.at[r][c].width;
    cols += width ? `<col width="${width}">` : '<col>';
  }
  return { text: lines.join('\n'), html: `<table>${cols}${html}</table>` };
}

/** 検索に一致したセル(シートの番号と、表示範囲内の行・列) */
export interface Match {
  sheet: number;
  row: number;
  col: number;
}

/**
 * すべてのシートから、文字を含むセルを探す(大文字・小文字は区別しない)。非表示のセルと、結合で隠れたセルは除く。
 *
 * @param sheets - シート
 * @param query - 探す文字
 * @param start - 最初に探すシート
 * @returns 一致したセル(開始シートから順に、行・列の順)
 */
export function findCells(sheets: SheetView[], query: string, start: number): Match[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  return sheets.flatMap((_, i) => {
    const index = (start + i) % sheets.length;
    const sheet = sheets[index];
    const hidden = new Set<string>();
    for (const m of sheet.merges) {
      for (let r = m.row; r < m.row + m.rowSpan; r++) for (let c = m.col; c < m.col + m.colSpan; c++) if (r !== m.row || c !== m.col) hidden.add(`${r}:${c}`);
    }
    return sheet.rows.flatMap((cells, row) =>
      sheet.rowHeights[row] === 0
        ? []
        : cells.flatMap((text, col) =>
            sheet.colWidths[col] && !hidden.has(`${row}:${col}`) && text.toLowerCase().includes(needle) ? [{ sheet: index, row, col }] : [],
          ),
    );
  });
}
