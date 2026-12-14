import type { SheetView } from './core/models';

/**
 * テスト用: 寸法・書式を既定値(64px × 20px、書式なし)で補ったシートを作る。
 *
 * @param name - シート名
 * @param rows - セルの値
 * @param extra - 既定値の代わりに使う項目
 * @returns シートの表示用データ
 */
export function makeSheet(name: string, rows: string[][], extra: Partial<SheetView> = {}): SheetView {
  const cols = rows.reduce((n, r) => Math.max(n, r.length), 0);
  return {
    name,
    rows,
    truncated: false,
    colWidths: Array(cols).fill(64),
    rowHeights: rows.map(() => 20),
    merges: [],
    styleIds: rows.map((r) => r.map(() => -1)),
    styles: [],
    images: [],
    ...extra,
  };
}
