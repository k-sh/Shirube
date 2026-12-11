import ExcelJS from 'exceljs';

export interface SheetView {
  name: string;
  rows: string[][];
  merges: string[];
  truncated: boolean;
}

export const MAX_ROWS = 500;
export const MAX_COLS = 50;

/** セル値を表示用文字列に変換する */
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

/** Excel(.xlsx/.xlsm)を読み込み、シートごとの表データ(参照専用)にする */
export async function readWorkbook(file: string): Promise<SheetView[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const sheets: SheetView[] = [];
  wb.eachSheet((ws) => {
    const rowCount = Math.min(ws.actualRowCount === 0 ? 0 : ws.rowCount, MAX_ROWS);
    const colCount = Math.min(ws.columnCount, MAX_COLS);
    const rows: string[][] = [];
    for (let r = 1; r <= rowCount; r++) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= colCount; c++) cells.push(cellText(row.getCell(c).value));
      rows.push(cells);
    }
    const merges = (ws.model as unknown as { merges: string[] }).merges;
    sheets.push({ name: ws.name, rows, merges, truncated: ws.rowCount > MAX_ROWS || ws.columnCount > MAX_COLS });
  });
  return sheets;
}
