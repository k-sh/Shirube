import ExcelJS from 'exceljs';
import fs from 'node:fs';
import { AppError } from '../errors';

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
}

export const MAX_ROWS = 500;
export const MAX_COLS = 50;
export const MAX_IMAGES_PER_SHEET = 200;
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
 * @returns '#rrggbb'。色の指定がない・解釈できなければ undefined
 */
export function toHexColor(color: (Partial<ExcelJS.Color> & { indexed?: number; tint?: number }) | undefined): string | undefined {
  if (!color) return undefined;
  let hex: string | undefined;
  if (typeof color.argb === 'string' && /^[0-9a-f]{6,8}$/i.test(color.argb)) hex = color.argb.slice(-6);
  else if (typeof color.theme === 'number') hex = THEME_COLORS[color.theme];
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
 * セルの書式を表示用の CellStyle にする。
 *
 * @param style - exceljs が読んだセルの書式
 * @returns 表示用の書式。表示に使う書式がなければ undefined
 */
export function toCellStyle(style: Partial<ExcelJS.Style> | undefined): CellStyle | undefined {
  if (!style) return undefined;
  const out: CellStyle = {};
  const font = style.font;
  if (font) {
    if (font.bold) out.bold = true;
    if (font.italic) out.italic = true;
    if (font.underline && font.underline !== 'none') out.underline = true;
    if (font.strike) out.strike = true;
    const color = toHexColor(font.color);
    if (color) out.color = color;
  }
  const fill = style.fill;
  if (fill && fill.type === 'pattern' && fill.pattern === 'solid') {
    const bg = toHexColor(fill.fgColor);
    if (bg) out.background = bg;
  }
  const align = style.alignment;
  if (align) {
    const h = align.horizontal && H_ALIGN[align.horizontal];
    if (h) out.hAlign = h;
    if (align.vertical) out.vAlign = V_ALIGN[align.vertical] ?? 'middle';
    if (align.wrapText) out.wrap = true;
  }
  const border = style.border;
  if (border) {
    for (const side of SIDES) {
      const b = border[side];
      if (!b?.style) continue;
      const s = BORDER_STYLES.has(b.style as BorderStyle) ? (b.style as BorderStyle) : 'thin';
      const color = toHexColor(b.color);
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
 * @returns 表示範囲に収めた結合。範囲の外にある・収めると 1 セルになる・読めないものは undefined
 */
export function toMergeRange(ref: string, rowCount: number, colCount: number): MergeRange | undefined {
  const [a, b = a] = ref.split(':');
  const s = parseAddress(a);
  const e = parseAddress(b);
  if (!s || !e) return undefined;
  const top = Math.min(s.row, e.row);
  const left = Math.min(s.col, e.col);
  if (top >= rowCount || left >= colCount) return undefined;
  const bottom = Math.min(Math.max(s.row, e.row), rowCount - 1);
  const right = Math.min(Math.max(s.col, e.col), colCount - 1);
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

function parseWorkbook(wb: ExcelJS.Workbook): Parsed {
  const sheets: SheetView[] = [];
  const images: (ImageData | undefined)[][] = [];
  wb.eachSheet((ws) => {
    // exceljs は defaultRowHeight を常に設定する(既定 15pt)
    const props = ws.properties as { defaultColWidth?: number; defaultRowHeight: number };
    const defaultCol = props.defaultColWidth ?? DEFAULT_COL_WIDTH;
    const defaultRow = props.defaultRowHeight;
    const colPx = (c: number): number => {
      const col = ws.getColumn(c + 1);
      return col.hidden ? 0 : colWidthPx(col.width ?? defaultCol);
    };
    const rowPx = (r: number): number => {
      const row = ws.getRow(r + 1);
      return row.hidden ? 0 : rowHeightPx(row.height ?? defaultRow);
    };

    const placed = ws.getImages().map((im) => ({ id: Number(im.imageId), range: im.range as unknown as ImageRange }));
    // 画像だけのシートも表示できるよう、画像の右下までを表示範囲に含める
    let wantRows = ws.actualRowCount === 0 ? 0 : ws.rowCount;
    let wantCols = ws.actualColumnCount === 0 ? 0 : ws.columnCount;
    for (const { range } of placed) {
      const end = range.br ?? range.tl;
      wantRows = Math.max(wantRows, end.nativeRow + 1);
      wantCols = Math.max(wantCols, end.nativeCol + 1);
    }
    const rowCount = Math.min(wantRows, MAX_ROWS);
    const colCount = Math.min(wantCols, MAX_COLS);

    const styles: CellStyle[] = [];
    const styleKeys = new Map<string, number>();
    const rows: string[][] = [];
    const styleIds: number[][] = [];
    const noSpill: string[] = [];
    const blankValues: string[] = [];
    for (let r = 0; r < rowCount; r++) {
      const row = ws.getRow(r + 1);
      const cells: string[] = [];
      const ids: number[] = [];
      for (let c = 0; c < colCount; c++) {
        const cell = row.getCell(c + 1);
        cells.push(cellText(cell.value));
        if (cells[c] !== '') {
          if (!isTextValue(cell.value) || cell.style?.alignment?.horizontal === 'fill') noSpill.push(`${r}:${c}`);
        } else if (cell.value !== null && cell.value !== undefined && !cell.isMerged) blankValues.push(`${r}:${c}`);
        const style = toCellStyle(cell.style);
        if (!style) {
          ids.push(-1);
          continue;
        }
        const key = JSON.stringify(style);
        let id = styleKeys.get(key);
        if (id === undefined) {
          id = styles.push(style) - 1;
          styleKeys.set(key, id);
        }
        ids.push(id);
      }
      rows.push(cells);
      styleIds.push(ids);
    }

    const colWidths = Array.from({ length: colCount }, (_, c) => colPx(c));
    const rowHeights = Array.from({ length: rowCount }, (_, r) => rowPx(r));
    const merges = (ws.model as unknown as { merges: string[] }).merges.map((ref) => toMergeRange(ref, rowCount, colCount)).filter((m): m is MergeRange => !!m);

    // 範囲外の列・行の寸法も画像の大きさの計算に使う
    const x = (col: number, off: number): number => {
      let px = 0;
      for (let c = 0; c < col; c++) px += c < colCount ? colWidths[c] : colPx(c);
      return px + off / EMU_PER_PX;
    };
    const y = (row: number, off: number): number => {
      let px = 0;
      for (let r = 0; r < row; r++) px += r < rowCount ? rowHeights[r] : rowPx(r);
      return px + off / EMU_PER_PX;
    };

    const sheetImages: SheetImage[] = [];
    const sheetData: (ImageData | undefined)[] = [];
    for (const { id, range } of placed) {
      const { tl } = range;
      if (tl.nativeRow >= rowCount || tl.nativeCol >= colCount) continue; // 左上が表示範囲外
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
      const index = sheetImages.length;
      const media = wb.getImage(id) as unknown as { extension: string; buffer: Buffer };
      const mime = IMAGE_MIME[media.extension.toLowerCase()];
      const data = media.buffer;
      const supported = !!mime && data.length <= MAX_IMAGE_BYTES && index < MAX_IMAGES_PER_SHEET;
      sheetImages.push({
        index,
        left: Math.round(left),
        top: Math.round(top),
        width: Math.round(Math.max(width, 0)),
        height: Math.round(Math.max(height, 0)),
        supported,
      });
      sheetData.push(supported ? { mime, data } : undefined);
    }

    sheets.push({
      name: ws.name,
      rows,
      truncated: wantRows > MAX_ROWS || wantCols > MAX_COLS,
      colWidths,
      rowHeights,
      merges,
      styleIds,
      styles,
      images: sheetImages,
      noSpill,
      blankValues,
    });
    images.push(sheetData);
  });
  return { sheets, images };
}

/** 解析結果のキャッシュ(絶対パス + mtime + サイズ。古いものから捨てる) */
const cache = new Map<string, Parsed>();

async function load(file: string): Promise<Parsed> {
  const st = fs.statSync(file);
  const key = `${file}\0${st.mtimeMs}\0${st.size}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const parsed = parseWorkbook(wb);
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
