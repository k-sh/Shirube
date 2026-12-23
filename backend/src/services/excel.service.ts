import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import fs from 'node:fs';
import { AppError } from '../errors';
import { applyConditional, formulaValue, todaySerial, type CellMark, type ViewRange } from './excel/conditional';
import { MAX_POINTS, readChart, type ChartView, type RefReader } from './excel/chart';
import { readDrawing, type DrawingItem, type ShapeLook } from './excel/drawing';
import { drawingPaths, themeColors, printAreas } from './excel/ooxml';

/** 結合範囲(表示範囲内の 0 始まり) */
export interface MergeRange {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

export type BorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
export type BorderSide = 'top' | 'right' | 'bottom' | 'left';

/** セルの基本書式。色は '#rrggbb' */
export interface CellStyle {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  color?: string;
  background?: string;
  hAlign?: 'left' | 'center' | 'right' | 'justify';
  vAlign?: 'top' | 'middle' | 'bottom';
  wrap?: true;
  /** 文字の大きさ(pt)。既定の 11pt のときは持たない */
  size?: number;
  /** 横位置が「選択範囲内で中央」 */
  across?: true;
  border?: Partial<Record<BorderSide, { style: BorderStyle; color?: string }>>;
}

/** シートに埋め込まれた画像。位置は表の左上(見出しを除く)からのピクセル */
export interface SheetImage {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
  supported: boolean;
  url?: string;
}

/** セルの中の文字の 1 区切りと、その書式 */
export interface CellRun {
  text: string;
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  color?: string;
  size?: number;
}

/** シートの図形。位置は表の左上(見出しを除く)からのピクセル */
export interface SheetShape extends ShapeLook {
  /** kind が 'chart' のときのグラフ */
  chart?: ChartView;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 表示用のシートデータ。座標はすべて表示範囲内の 0 始まり、長さはピクセル */
export interface SheetView {
  name: string;
  rows: string[][];
  truncated: boolean;
  colWidths: number[];
  rowHeights: number[];
  merges: MergeRange[];
  styleIds: number[][];
  styles: CellStyle[];
  images: SheetImage[];
  /** 右の空のセルへはみ出させないセル("行:列")。文字でない値(数値・日付・真偽値・エラー)と、横位置が「繰り返し」のもの */
  noSpill: string[];
  /** 文字は空だが値や数式のあるセル("行:列")。画面は、左の文字をここへはみ出させない */
  blankValues: string[];
  /** 表示範囲の左上の行・列(0 始まり)。印刷範囲がなければ 0 */
  firstRow: number;
  firstCol: number;
  /** 印刷範囲で表示範囲を決めたか */
  printArea: boolean;
  /** 一部の文字の書式が違うセル("行:列") */
  runs: Record<string, CellRun[]>;
  /** 条件付き書式のデータバーとアイコン("行:列") */
  marks: Record<string, CellMark>;
  shapes: SheetShape[];
}

export const MAX_ROWS = 500;
export const MAX_COLS = 50;
/** 印刷範囲があるときの表示の上限 */
export const MAX_PRINT_ROWS = 2000;
export const MAX_PRINT_COLS = 200;
/** 既定の文字の大きさ(pt) */
const DEFAULT_FONT_SIZE = 11;
export const MAX_IMAGES_PER_SHEET = 200;
/** 1 シートで描くグラフの上限 */
export const MAX_CHARTS_PER_SHEET = 50;
/** Excel のシートの行数・列数 */
const SHEET_ROWS = 1_048_576;
const SHEET_COLS = 16_384;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const CACHE_SIZE = 5;
export const EMU_PER_PX = 9525;
/** 列幅の既定値(表示上の 8.43 文字に相当するファイル上の値) */
export const DEFAULT_COL_WIDTH = 9.140625;

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
};

/** Office 標準テーマの色(テーマ番号順: 背景 1、テキスト 1、背景 2、テキスト 2、アクセント 1〜6、ハイパーリンク、表示済みハイパーリンク) */
export const THEME_COLORS = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];

/** 標準のインデックス色(0〜63)。64 はシステムの前景色、65 は背景色 */
export const INDEXED_COLORS = [
  '000000',
  'FFFFFF',
  'FF0000',
  '00FF00',
  '0000FF',
  'FFFF00',
  'FF00FF',
  '00FFFF',
  '000000',
  'FFFFFF',
  'FF0000',
  '00FF00',
  '0000FF',
  'FFFF00',
  'FF00FF',
  '00FFFF',
  '800000',
  '008000',
  '000080',
  '808000',
  '800080',
  '008080',
  'C0C0C0',
  '808080',
  '9999FF',
  '993366',
  'FFFFCC',
  'CCFFFF',
  '660066',
  'FF8080',
  '0066CC',
  'CCCCFF',
  '000080',
  'FF00FF',
  'FFFF00',
  '00FFFF',
  '800080',
  '800000',
  '008080',
  '0000FF',
  '00CCFF',
  'CCFFFF',
  'CCFFCC',
  'FFFF99',
  '99CCFF',
  'FF99CC',
  'CC99FF',
  'FFCC99',
  '3366FF',
  '33CCCC',
  '99CC00',
  'FFCC00',
  'FF9900',
  'FF6600',
  '666699',
  '969696',
  '003366',
  '339966',
  '003300',
  '333300',
  '993300',
  '993366',
  '333399',
  '333333',
  '000000',
  'FFFFFF',
];

/**
 * セルの値を表示用の文字列に変換する。
 *
 * @param value - exceljs が読んだセルの値(数式・リッチテキスト・ハイパーリンクなどを含む)
 * @returns 表示する文字列。値がなければ空文字
 */
export function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('');
    if ('formula' in value || 'sharedFormula' in value) {
      return cellText((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    }
    if ('hyperlink' in value) return String((value as ExcelJS.CellHyperlinkValue).text ?? value.hyperlink);
    if ('error' in value) return String(value.error);
    return '';
  }
  return String(value);
}

/**
 * セルの値が文字か(数値・日付・真偽値・エラーは文字でない。数式は計算結果で見る)。
 *
 * @param value - exceljs が読んだセルの値
 * @returns 文字なら true
 */
export function isTextValue(value: ExcelJS.CellValue): boolean {
  if (typeof value === 'string') return true;
  if (typeof value !== 'object' || value === null || value instanceof Date) return false;
  if ('formula' in value || 'sharedFormula' in value) return isTextValue((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  return 'richText' in value || 'hyperlink' in value;
}

/**
 * 列幅をピクセルにする(標準フォントの最大文字幅を 7px として計算する)。
 *
 * @param chars - Excel の列幅(文字数)
 * @returns 列幅(px)
 */
export function colWidthPx(chars: number): number {
  return Math.trunc(((256 * chars + Math.trunc(128 / 7)) / 256) * 7);
}

/**
 * 行の高さをピクセルにする。
 *
 * @param pt - Excel の行の高さ(pt)
 * @returns 行の高さ(px)
 */
export function rowHeightPx(pt: number): number {
  return Math.round((pt * 96) / 72);
}

/**
 * 色に tint を適用する。
 *
 * @param hex - 元の色('#rrggbb')
 * @param tint - 明るさの補正(-1〜1)。負は暗く、正は明るくする
 * @returns 補正した色('#rrggbb')
 */
function applyTint(hex: string, tint: number): string {
  const ch = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = ch.map((c) => Math.round(tint < 0 ? c * (1 + tint) : c + (255 - c) * tint));
  return out.map((c) => c.toString(16).padStart(2, '0')).join('');
}

/**
 * exceljs の色指定(ARGB・テーマ色・インデックス色)を CSS の色にする。
 *
 * @param color - exceljs の色指定
 * @param theme - テーマ番号順の色(ファイルのテーマ)
 * @returns '#rrggbb'。色の指定がない・解釈できなければ undefined
 */
export function toHexColor(
  color: (Partial<ExcelJS.Color> & { indexed?: number; tint?: number }) | undefined,
  theme: string[] = THEME_COLORS,
): string | undefined {
  if (!color) return undefined;
  let hex: string | undefined;
  if (typeof color.argb === 'string' && /^[0-9a-f]{6,8}$/i.test(color.argb)) hex = color.argb.slice(-6);
  else if (typeof color.theme === 'number') hex = theme[color.theme];
  else if (typeof color.indexed === 'number') hex = INDEXED_COLORS[color.indexed];
  if (!hex) return undefined;
  if (typeof color.tint === 'number' && color.tint !== 0) hex = applyTint(hex, color.tint);
  return `#${hex.toLowerCase()}`;
}

const H_ALIGN: Record<string, CellStyle['hAlign']> = {
  left: 'left',
  fill: 'left',
  center: 'center',
  centerContinuous: 'center',
  right: 'right',
  justify: 'justify',
  distributed: 'justify',
};
const V_ALIGN: Record<string, CellStyle['vAlign']> = { top: 'top', middle: 'middle', bottom: 'bottom' };
const BORDER_STYLES = new Set<BorderStyle>(['thin', 'medium', 'thick', 'dashed', 'dotted', 'double']);
const SIDES: BorderSide[] = ['top', 'right', 'bottom', 'left'];

/**
 * 文字の書式を表示用にする。
 *
 * @param font - exceljs が読んだ文字の書式
 * @param theme - テーマ番号順の色
 * @returns 表示用の文字の書式
 */
function fontStyle(font: Partial<ExcelJS.Font>, theme: string[]): Omit<CellRun, 'text'> {
  const out: Omit<CellRun, 'text'> = {};
  if (font.bold) out.bold = true;
  if (font.italic) out.italic = true;
  if (font.underline && font.underline !== 'none') out.underline = true;
  if (font.strike) out.strike = true;
  const color = toHexColor(font.color, theme);
  if (color) out.color = color;
  if (font.size && font.size !== DEFAULT_FONT_SIZE) out.size = font.size;
  return out;
}

/**
 * セルの一部の文字の書式が違うとき、区切りごとの書式を返す。
 *
 * @param cell - セル
 * @param theme - テーマ番号順の色
 * @returns 区切りの並び。書式の違う部分がなければ undefined
 */
function cellRuns(cell: ExcelJS.Cell, theme: string[]): CellRun[] | undefined {
  const value = cell.value;
  if (typeof value !== 'object' || value === null || !('richText' in value) || !value.richText.some((r) => r.font)) return undefined;
  // 区切りに書式がなければ、セルの書式を使う
  return value.richText.map((r) => ({ text: r.text, ...fontStyle(r.font ?? cell.style?.font ?? {}, theme) }));
}

/**
 * 印刷範囲を、すべての範囲を含む 1 つの長方形にする。
 *
 * @param area - exceljs の印刷範囲('A1:B2'。複数は '&&' で区切る)
 * @returns 左上と右下(0 始まり)。指定がない・読めないときは undefined
 */
export function printBounds(area: string | undefined): { top: number; left: number; bottom: number; right: number } | undefined {
  const points = (area ?? '').split(/&&|,|:/).map((a) => parseAddress(a.slice(a.lastIndexOf('!') + 1)));
  if (!area || points.some((p) => !p)) return undefined;
  const rows = points.map((p) => p!.row);
  const cols = points.map((p) => p!.col);
  return { top: Math.min(...rows), left: Math.min(...cols), bottom: Math.max(...rows), right: Math.max(...cols) };
}

/**
 * セルの書式を表示用の CellStyle にする。
 *
 * @param style - exceljs が読んだセルの書式
 * @param theme - テーマ番号順の色
 * @returns 表示用の書式。表示に使う書式がなければ undefined
 */
export function toCellStyle(style: Partial<ExcelJS.Style> | undefined, theme: string[] = THEME_COLORS): CellStyle | undefined {
  if (!style) return undefined;
  const out: CellStyle = {};
  if (style.font) Object.assign(out, fontStyle(style.font, theme));
  const fill = style.fill;
  if (fill && fill.type === 'pattern' && fill.pattern === 'solid') {
    const bg = toHexColor(fill.fgColor, theme);
    if (bg) out.background = bg;
  }
  const align = style.alignment;
  if (align) {
    const h = align.horizontal && H_ALIGN[align.horizontal];
    if (h) out.hAlign = h;
    if (align.horizontal === 'centerContinuous') out.across = true;
    if (align.vertical) out.vAlign = V_ALIGN[align.vertical] ?? 'middle';
    if (align.wrapText) out.wrap = true;
  }
  const border = style.border;
  if (border) {
    for (const side of SIDES) {
      const b = border[side];
      if (!b?.style) continue;
      const s = BORDER_STYLES.has(b.style as BorderStyle) ? (b.style as BorderStyle) : 'thin';
      const color = toHexColor(b.color, theme);
      out.border ??= {};
      out.border[side] = color ? { style: s, color } : { style: s };
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * セル番地を行・列の番号にする(例: 'B3' → `{ row: 2, col: 1 }`)。
 *
 * @param addr - A1 形式のセル番地
 * @returns 0 始まりの行・列の番号。番地として読めなければ undefined
 */
function parseAddress(addr: string): { row: number; col: number } | undefined {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(addr.trim().toUpperCase());
  if (!m) return undefined;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]) - 1, col: col - 1 };
}

/**
 * 'A5:B6' 形式のセルの結合を、表示範囲に収めた MergeRange にする。
 *
 * @param ref - 結合の範囲(A1 形式)
 * @param rowCount - 表示する行数
 * @param colCount - 表示する列数
 * @param firstRow - 表示範囲の左上の行
 * @param firstCol - 表示範囲の左上の列
 * @returns 表示範囲に収めた結合(座標は表示範囲内)。範囲の外にある・収めると 1 セルになる・読めないものは undefined
 */
export function toMergeRange(ref: string, rowCount: number, colCount: number, firstRow = 0, firstCol = 0): MergeRange | undefined {
  const [a, b = a] = ref.split(':');
  const s = parseAddress(a);
  const e = parseAddress(b);
  if (!s || !e) return undefined;
  const top = Math.max(Math.min(s.row, e.row) - firstRow, 0);
  const left = Math.max(Math.min(s.col, e.col) - firstCol, 0);
  const bottom = Math.min(Math.max(s.row, e.row) - firstRow, rowCount - 1);
  const right = Math.min(Math.max(s.col, e.col) - firstCol, colCount - 1);
  if (top > bottom || left > right) return undefined;
  const range = { row: top, col: left, rowSpan: bottom - top + 1, colSpan: right - left + 1 };
  return range.rowSpan * range.colSpan > 1 ? range : undefined;
}

interface Anchor {
  nativeCol: number;
  nativeColOff: number;
  nativeRow: number;
  nativeRowOff: number;
}
interface ImageRange {
  tl: Anchor;
  br?: Anchor;
  ext?: { width: number; height: number };
}

interface ImageData {
  mime: string;
  data: Buffer;
}

interface Parsed {
  sheets: SheetView[];
  images: (ImageData | undefined)[][];
}

/**
 * グラフが参照するセルの値を読む関数を作る(値がファイルに保存されていないときに使う)。
 *
 * @param wb - ブック
 * @returns 参照('シート名'!$A$1:$A$3)の値を返す関数
 */
export function refReader(wb: ExcelJS.Workbook): RefReader {
  return (ref) => {
    const m = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(ref);
    const ws = m && wb.getWorksheet(m[1]?.replaceAll("''", "'") ?? m[2]);
    const [a, b = a] = (m?.[3] ?? '').split(':').map(parseAddress);
    if (!ws || !a || !b) return undefined;
    // 逆向きの参照はそろえ、シートの大きさを超える参照は読まない(長い繰り返しでサーバを止めない)
    const from = { row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) };
    const to = { row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) };
    if (from.row < 0 || to.row >= SHEET_ROWS || to.col >= SHEET_COLS) return undefined;
    const out: Array<number | string | null> = [];
    for (let r = from.row; r <= to.row && out.length <= MAX_POINTS; r++) {
      for (let c = from.col; c <= to.col && out.length <= MAX_POINTS; c++) {
        const v = formulaValue(ws.findRow(r + 1)?.findCell(c + 1)?.value ?? null);
        out.push(typeof v === 'number' || typeof v === 'string' ? v : null);
      }
    }
    return out;
  };
}

/** ブックの zip から読む、exceljs が扱わないもの */
interface Extras {
  theme: string[];
  /** シート名 → 図形 */
  drawings: Map<string, DrawingItem[]>;
  /** シート名 → 印刷範囲 */
  areas: Map<string, string>;
  zip?: JSZip;
}

/**
 * テーマの色と図形を読む。読めないときは、標準の色で、図形なしにする。
 *
 * @param data - ブックの内容
 * @returns テーマの色と図形
 */
async function readExtras(data: Buffer): Promise<Extras> {
  try {
    const zip = await JSZip.loadAsync(data);
    const theme = await themeColors(zip, THEME_COLORS);
    const drawings = new Map<string, DrawingItem[]>();
    for (const [name, part] of await drawingPaths(zip)) drawings.set(name, await readDrawing(zip, part, theme));
    return { theme, drawings, areas: await printAreas(zip), zip };
  } catch {
    return { theme: THEME_COLORS, drawings: new Map(), areas: new Map() };
  }
}

async function parseSheet(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, extras: Extras): Promise<{ view: SheetView; data: (ImageData | undefined)[] }> {
  const { theme } = extras;
  // exceljs は defaultRowHeight を常に設定する(既定 15pt)
  const props = ws.properties as { defaultColWidth?: number; defaultRowHeight: number };
  const defaultCol = props.defaultColWidth ?? DEFAULT_COL_WIDTH;
  const defaultRow = props.defaultRowHeight;
  const colPx = (c: number): number => {
    const col = ws.getColumn(c + 1);
    return col.hidden ? 0 : colWidthPx(col.width ?? defaultCol);
  };
  const rowPx = (r: number): number => {
    // getRow は行を作るため、離れた位置の図の計算には findRow を使う
    const row = ws.findRow(r + 1);
    if (!row) return rowHeightPx(defaultRow);
    if (row.hidden) return 0;
    if (row.height) return rowHeightPx(row.height);
    // 高さの指定がない行は、大きな文字に合わせる
    let size = 0;
    row.eachCell((cell) => {
      size = Math.max(size, cell.style?.font?.size ?? 0);
    });
    return rowHeightPx(Math.max(defaultRow, size > DEFAULT_FONT_SIZE ? size * 1.36 : 0));
  };

  const placed = ws.getImages().map((im) => ({ id: Number(im.imageId), range: im.range as unknown as ImageRange }));
  const drawn = extras.drawings.get(ws.name) ?? [];
  const print = printBounds(extras.areas.get(ws.name) ?? ws.pageSetup?.printArea);
  // 画像や図形だけのシートも表示できるよう、その右下までを表示範囲に含める
  let wantRows = ws.actualRowCount === 0 ? 0 : ws.rowCount;
  let wantCols = ws.actualColumnCount === 0 ? 0 : ws.columnCount;
  for (const end of [...placed.map(({ range }) => range.br ?? range.tl), ...drawn.flatMap((d) => d.to ?? d.from ?? [])]) {
    wantRows = Math.max(wantRows, 'nativeRow' in end ? end.nativeRow + 1 : end.row + 1);
    wantCols = Math.max(wantCols, 'nativeCol' in end ? end.nativeCol + 1 : end.col + 1);
  }
  const firstRow = print?.top ?? 0;
  const firstCol = print?.left ?? 0;
  if (print) {
    wantRows = print.bottom - print.top + 1;
    wantCols = print.right - print.left + 1;
  }
  const maxRows = print ? MAX_PRINT_ROWS : MAX_ROWS;
  const maxCols = print ? MAX_PRINT_COLS : MAX_COLS;
  const view: ViewRange = { firstRow, firstCol, rowCount: Math.min(wantRows, maxRows), colCount: Math.min(wantCols, maxCols) };
  const { rowCount, colCount } = view;

  const conditional = applyConditional(
    ws,
    view,
    (s) => toCellStyle(s, theme),
    (c) => toHexColor(c as ExcelJS.Color, theme),
  );
  const styles: CellStyle[] = [];
  const styleKeys = new Map<string, number>();
  const rows: string[][] = [];
  const styleIds: number[][] = [];
  const noSpill: string[] = [];
  const blankValues: string[] = [];
  const runs: Record<string, CellRun[]> = {};
  const marks: Record<string, CellMark> = {};
  for (let r = 0; r < rowCount; r++) {
    const row = ws.getRow(firstRow + r + 1);
    const cells: string[] = [];
    const ids: number[] = [];
    for (let c = 0; c < colCount; c++) {
      const cell = row.getCell(firstCol + c + 1);
      const key = `${r}:${c}`;
      cells.push(cellText(cell.value));
      if (cells[c] !== '') {
        if (!isTextValue(cell.value) || cell.style?.alignment?.horizontal === 'fill') noSpill.push(key);
      } else if (cell.value !== null && cell.value !== undefined && !cell.isMerged) blankValues.push(key);
      const rich = cellRuns(cell, theme);
      if (rich) runs[key] = rich;
      const extra = conditional.get(key);
      if (extra?.mark) marks[key] = extra.mark;
      const base = toCellStyle(cell.style, theme);
      const style = extra?.style ? { ...base, ...extra.style } : base;
      if (!style) {
        ids.push(-1);
        continue;
      }
      const styleKey = JSON.stringify(style);
      let id = styleKeys.get(styleKey);
      if (id === undefined) {
        id = styles.push(style) - 1;
        styleKeys.set(styleKey, id);
      }
      ids.push(id);
    }
    rows.push(cells);
    styleIds.push(ids);
  }

  const colWidths = Array.from({ length: colCount }, (_, c) => colPx(firstCol + c));
  const rowHeights = Array.from({ length: rowCount }, (_, r) => rowPx(firstRow + r));
  const merges: MergeRange[] = [];
  for (const ref of (ws.model as unknown as { merges: string[] }).merges) {
    const range = toMergeRange(ref, rowCount, colCount, firstRow, firstCol);
    if (!range) continue;
    merges.push(range);
    // 印刷範囲の外から始まる結合も、左上の文字を表示する
    rows[range.row][range.col] = cellText(ws.getCell(ref.split(':')[0]).value);
  }

  // 列・行の先頭からの位置。1 度だけ積み上げ、表示範囲から遠い所は既定の寸法で見積もる
  const offsets = (size: (i: number) => number, limit: number, rest: number): ((index: number) => number) => {
    const list = [0];
    return (index) => {
      const last = Math.min(index, limit);
      while (list.length <= last) list.push(list[list.length - 1] + size(list.length - 1));
      return list[last] + (index - last) * rest;
    };
  };
  const left0 = offsets(colPx, firstCol + colCount + MAX_PRINT_COLS, colWidthPx(defaultCol));
  const top0 = offsets(rowPx, firstRow + rowCount + MAX_PRINT_ROWS, rowHeightPx(defaultRow));
  // 表示範囲の左上を原点にしたピクセル位置(範囲外の列・行の寸法も使う)
  const x = (col: number, off: number): number => left0(col) - left0(firstCol) + off / EMU_PER_PX;
  const y = (row: number, off: number): number => top0(row) - top0(firstRow) + off / EMU_PER_PX;
  const totalWidth = x(firstCol + colCount, 0);
  const totalHeight = y(firstRow + rowCount, 0);
  /**
   * 表示範囲に掛からないもの(左上が右下より外か、全体が左上より外)か。
   *
   * @param left - 左端(px)
   * @param top - 上端(px)
   * @param width - 幅(px)
   * @param height - 高さ(px)
   * @param col - 左上の列
   * @param row - 左上の行
   * @returns 掛からなければ true
   */
  const outside = (left: number, top: number, width: number, height: number, col: number, row: number): boolean =>
    col >= firstCol + colCount ||
    row >= firstRow + rowCount ||
    (left < 0 && left + width <= 0) ||
    (top < 0 && top + height <= 0) ||
    left > totalWidth ||
    top > totalHeight;

  const images: SheetImage[] = [];
  const data: (ImageData | undefined)[] = [];
  const addImage = (rect: { left: number; top: number; width: number; height: number }, extension: string, buffer: Buffer | undefined): void => {
    const index = images.length;
    const mime = IMAGE_MIME[extension.toLowerCase()];
    const supported = !!mime && !!buffer && buffer.length <= MAX_IMAGE_BYTES && index < MAX_IMAGES_PER_SHEET;
    images.push({
      index,
      left: Math.round(rect.left),
      top: Math.round(rect.top),
      width: Math.round(Math.max(rect.width, 0)),
      height: Math.round(Math.max(rect.height, 0)),
      supported,
    });
    data.push(supported ? { mime, data: buffer! } : undefined);
  };
  for (const { id, range } of placed) {
    const { tl } = range;
    const left = x(tl.nativeCol, tl.nativeColOff);
    const top = y(tl.nativeRow, tl.nativeRowOff);
    let width: number;
    let height: number;
    if (range.br) {
      width = x(range.br.nativeCol, range.br.nativeColOff) - left;
      height = y(range.br.nativeRow, range.br.nativeRowOff) - top;
    } else {
      // 1 セル固定のアンカーは大きさ(ext)を持つ
      const ext = range.ext as { width: number; height: number };
      width = ext.width;
      height = ext.height;
    }
    if (outside(left, top, width, height, tl.nativeCol, tl.nativeRow)) continue;
    const image = wb.getImage(id) as unknown as { extension: string; buffer: Buffer };
    addImage({ left, top, width, height }, image.extension, image.buffer);
  }

  const shapes: SheetShape[] = [];
  let charts = 0;
  const read = refReader(wb);
  const media = new Map<string, Buffer>();
  for (const item of drawn) {
    const left = item.from ? x(item.from.col, item.from.colOff) : (item.pos?.x ?? 0) / EMU_PER_PX - left0(firstCol);
    const top = item.from ? y(item.from.row, item.from.rowOff) : (item.pos?.y ?? 0) / EMU_PER_PX - top0(firstRow);
    const width = item.to ? x(item.to.col, item.to.colOff) - left : (item.ext?.cx ?? 0) / EMU_PER_PX;
    const height = item.to ? y(item.to.row, item.to.rowOff) - top : (item.ext?.cy ?? 0) / EMU_PER_PX;
    if (outside(left, top, width, height, item.from?.col ?? 0, item.from?.row ?? 0)) continue;
    const rect = { left: left + width * item.box.x, top: top + height * item.box.y, width: width * item.box.w, height: height * item.box.h };
    if (item.shape) {
      let look: ShapeLook & { chart?: ChartView } = item.shape;
      if (item.chart && charts++ < MAX_CHARTS_PER_SHEET) {
        // 読めないグラフがあっても、シートの表示は続ける
        const chart = await readChart(extras.zip!, item.chart, extras.theme, read).catch(() => undefined);
        if (chart) look = { kind: 'chart', chart };
      }
      // 固定位置は回転した後の枠を表すため、回転する前の縦横に戻す(中心は変えない)
      if (item.swap) {
        const { left, top, width, height } = rect;
        Object.assign(rect, { left: left + (width - height) / 2, top: top + (height - width) / 2, width: height, height: width });
      }
      const { offset, frame } = item;
      if (offset) {
        const sx = frame?.cx ? rect.width / (frame.cx / EMU_PER_PX) : 1;
        const sy = frame?.cy ? rect.height / (frame.cy / EMU_PER_PX) : 1;
        rect.left += (offset.x / EMU_PER_PX) * sx;
        rect.top += (offset.y / EMU_PER_PX) * sy;
        rect.width = (offset.cx / EMU_PER_PX) * sx;
        rect.height = (offset.cy / EMU_PER_PX) * sy;
      }
      shapes.push({
        ...look,
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        width: Math.round(Math.max(rect.width, 0)),
        height: Math.round(Math.max(rect.height, 0)),
      });
    } else {
      // グループの中の画像
      const file = extras.zip!.file(item.media!);
      if (!file) continue;
      // 上限を超える画像は展開しない。同じ画像は 1 回だけ展開して使い回す
      const size = (file as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize;
      let buffer = media.get(item.media!);
      if (!buffer && images.length < MAX_IMAGES_PER_SHEET && size <= MAX_IMAGE_BYTES) {
        buffer = await file.async('nodebuffer');
        media.set(item.media!, buffer);
      }
      addImage(rect, item.media!.slice(item.media!.lastIndexOf('.') + 1), buffer);
    }
  }

  return {
    view: {
      name: ws.name,
      rows,
      truncated: wantRows > maxRows || wantCols > maxCols,
      colWidths,
      rowHeights,
      merges,
      styleIds,
      styles,
      images,
      noSpill,
      blankValues,
      firstRow,
      firstCol,
      printArea: !!print,
      runs,
      marks,
      shapes,
    },
    data,
  };
}

async function parseWorkbook(wb: ExcelJS.Workbook, extras: Extras): Promise<Parsed> {
  const sheets: SheetView[] = [];
  const images: (ImageData | undefined)[][] = [];
  for (const ws of wb.worksheets) {
    const { view, data } = await parseSheet(wb, ws, extras);
    sheets.push(view);
    images.push(data);
  }
  return { sheets, images };
}

/** 解析結果のキャッシュ(絶対パス + mtime + サイズ。古いものから捨てる) */
const cache = new Map<string, Parsed>();

async function load(file: string): Promise<Parsed> {
  const st = fs.statSync(file);
  // 条件付き書式は今日の日付で変わるため、日付が変わったら読み直す
  const key = `${file}\0${st.mtimeMs}\0${st.size}\0${todaySerial(new Date())}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const data = fs.readFileSync(file);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  const parsed = await parseWorkbook(wb, await readExtras(data));
  cache.set(key, parsed);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return parsed;
}

/**
 * キャッシュを空にする(テスト用)。
 *
 * @returns 空にする前のキャッシュの件数
 */
export function clearExcelCache(): number {
  const n = cache.size;
  cache.clear();
  return n;
}

/**
 * Excel(.xlsx / .xlsm)を読み込み、シートごとの表示用データ(参照専用)にする。
 *
 * @param file - Excel ファイルの絶対パス
 * @returns シートごとの表示用データ。キャッシュの複製なので、呼び出し側で変更してよい
 */
export async function readWorkbook(file: string): Promise<SheetView[]> {
  return structuredClone((await load(file)).sheets);
}

/**
 * シート内の画像を返す。
 *
 * @param file - Excel ファイルの絶対パス
 * @param sheetIndex - シートの番号(0 始まり)
 * @param imageIndex - シート内の画像の番号(0 始まり)
 * @returns 画像の MIME タイプとデータ
 * @throws AppError(NOT_FOUND) 画像が存在しない・表示できない形式のとき
 */
export async function readImage(file: string, sheetIndex: number, imageIndex: number): Promise<{ mime: string; data: Buffer }> {
  const img = (await load(file)).images[sheetIndex]?.[imageIndex];
  if (!img) throw new AppError('NOT_FOUND', '画像が見つかりません');
  return { mime: img.mime, data: img.data };
}
