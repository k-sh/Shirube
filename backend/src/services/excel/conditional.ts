import type ExcelJS from 'exceljs';
import {
  compareValues,
  evaluate,
  FormulaError,
  parseFormula,
  toSerial,
  type FormulaContext,
  type FormulaSheet,
  type FormulaValue,
  type Range,
} from './formula';
import type { CellStyle } from '../excel.service';

/** データバーとアイコン */
export interface CellMark {
  bar?: { ratio: number; color: string };
  icon?: { char: string; color: string };
  hideValue?: true;
}

export interface Conditional {
  style?: CellStyle;
  mark?: CellMark;
}

/** 表示する範囲 */
export interface ViewRange {
  firstRow: number;
  firstCol: number;
  rowCount: number;
  colCount: number;
}

/** 条件付き書式の評価で参照できるセル数の上限(1 シート) */
export const MAX_REFERENCED_CELLS = 5_000_000;
/** 1 つの規則を適用する範囲のセル数の上限 */
const MAX_RULE_CELLS = 100_000;

interface Cfvo {
  type: string;
  value?: number | string;
}

interface Rule {
  type: string;
  priority?: number;
  operator?: string;
  formulae?: Array<string | number>;
  style?: Partial<ExcelJS.Style>;
  rank?: number;
  percent?: boolean;
  bottom?: boolean;
  aboveAverage?: boolean;
  cfvo?: Cfvo[];
  color?: unknown;
  iconSet?: string;
  reverse?: boolean;
  showValue?: boolean;
}

interface Area {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

const GREEN = '#00a651';
const YELLOW = '#e3a21a';
const RED = '#d92d20';
const GRAY = '#6b7280';

/** アイコンセットの名前(先頭の一致)→ 低い順の文字と色 */
const ICONS: Array<[RegExp, Array<[string, string]>]> = [
  [
    /^3Arrows/,
    [
      ['↓', RED],
      ['→', YELLOW],
      ['↑', GREEN],
    ],
  ],
  [
    /^4Arrows/,
    [
      ['↓', RED],
      ['↘', YELLOW],
      ['↗', YELLOW],
      ['↑', GREEN],
    ],
  ],
  [
    /^5Arrows/,
    [
      ['↓', RED],
      ['↘', YELLOW],
      ['→', YELLOW],
      ['↗', YELLOW],
      ['↑', GREEN],
    ],
  ],
  [
    /^3Flags/,
    [
      ['⚑', RED],
      ['⚑', YELLOW],
      ['⚑', GREEN],
    ],
  ],
  [
    /^3Symbols/,
    [
      ['✘', RED],
      ['!', YELLOW],
      ['✔', GREEN],
    ],
  ],
  [
    /^3/,
    [
      ['●', RED],
      ['●', YELLOW],
      ['●', GREEN],
    ],
  ],
  [
    /^4/,
    [
      ['●', GRAY],
      ['●', RED],
      ['●', YELLOW],
      ['●', GREEN],
    ],
  ],
  [
    /^5/,
    [
      ['○', GRAY],
      ['◔', GRAY],
      ['◑', GRAY],
      ['◕', GRAY],
      ['●', GRAY],
    ],
  ],
];

/**
 * セルの値を数式の値にする。
 *
 * @param value - exceljs が読んだセルの値
 * @returns 数式の値
 */
export function formulaValue(value: ExcelJS.CellValue): FormulaValue {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return toSerial(value);
  if (typeof value !== 'object') return value;
  if ('richText' in value) return value.richText.map((r) => r.text).join('');
  if ('formula' in value || 'sharedFormula' in value) return formulaValue((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  if ('hyperlink' in value) return String((value as ExcelJS.CellHyperlinkValue).text ?? value.hyperlink);
  if ('error' in value) return new FormulaError(String(value.error));
  return null;
}

function toArea(ref: string): Area | undefined {
  const cells = ref.split(':').map((a) => /^\$?([A-Z]+)\$?(\d+)$/.exec(a.trim().toUpperCase()));
  if (cells.some((c) => !c)) return undefined;
  const points = (cells as RegExpExecArray[]).map((m) => ({
    row: Number(m[2]) - 1,
    col: [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1,
  }));
  const rows = points.map((p) => p.row);
  const cols = points.map((p) => p.col);
  return { top: Math.min(...rows), bottom: Math.max(...rows), left: Math.min(...cols), right: Math.max(...cols) };
}

/**
 * しきい値(cfvo)を数値にする。
 *
 * @param cfvo - しきい値の指定
 * @param sorted - 範囲の数値(小さい順。1 つ以上)
 * @param read - 数式を評価する関数
 * @returns しきい値
 */
function threshold(cfvo: Cfvo | undefined, sorted: number[], read: (formula: string) => number): number {
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (!cfvo || cfvo.type === 'min') return min;
  if (cfvo.type === 'max') return max;
  const value = typeof cfvo.value === 'number' ? cfvo.value : read(String(cfvo.value ?? 0));
  // exceljs はセル参照や数式のしきい値を NaN にする。誤った色にしないよう、規則を適用しない
  if (!Number.isFinite(value)) throw new Error('しきい値を読めません');
  if (cfvo.type === 'percent') return min + ((max - min) * value) / 100;
  if (cfvo.type === 'percentile') {
    const at = ((sorted.length - 1) * value) / 100;
    const low = Math.floor(at);
    return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
  }
  return value;
}

function mix(a: string, b: string, t: number): string {
  const ch = [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * 条件付き書式の書式を表示用にする(条件付き書式の塗りは、単色でも背景色の側に色がある)。
 *
 * @param style - 規則の書式
 * @param toStyle - exceljs の書式を表示用の書式にする関数
 * @returns 表示用の書式
 */
function ruleStyle(style: Partial<ExcelJS.Style>, toStyle: (s: Partial<ExcelJS.Style>) => CellStyle | undefined): CellStyle | undefined {
  const fill = style.fill;
  const normalized =
    fill && fill.type === 'pattern' && (fill.bgColor || fill.fgColor)
      ? { ...style, fill: { type: 'pattern' as const, pattern: 'solid' as const, fgColor: fill.bgColor ?? fill.fgColor } }
      : style;
  return toStyle(normalized);
}

/**
 * 条件付き書式の「今日」(サーバの時刻帯の日付)を Excel の通し番号にする。
 *
 * @param now - 今の日時
 * @returns 通し番号
 */
export function todaySerial(now: Date): number {
  return Math.floor(toSerial(now) - now.getTimezoneOffset() / 1440);
}

/**
 * シートの条件付き書式を評価する。解釈できない規則は適用しない。
 *
 * @param ws - シート
 * @param view - 表示する範囲
 * @param toStyle - exceljs の書式を表示用の書式にする関数
 * @param toColor - exceljs の色指定を '#rrggbb' にする関数
 * @param now - 今の日時
 * @returns 表示範囲内の "行:列" → 条件に合った書式と印
 */
export function applyConditional(
  ws: ExcelJS.Worksheet,
  view: ViewRange,
  toStyle: (s: Partial<ExcelJS.Style>) => CellStyle | undefined,
  toColor: (c: unknown) => string | undefined,
  now = new Date(),
): Map<string, Conditional> {
  const out = new Map<string, Conditional>();
  const formats = (ws as unknown as { conditionalFormattings?: Array<{ ref: string; rules: Rule[] }> }).conditionalFormattings ?? [];
  const sheet: FormulaSheet = { value: (r, c) => (r < 0 || c < 0 ? null : formulaValue(ws.findRow(r + 1)?.findCell(c + 1)?.value ?? null)) };
  const budget = { cells: MAX_REFERENCED_CELLS };
  const today = todaySerial(now);
  const cache = new Map<string, Range>();
  // 優先度の高い(数の小さい)規則を後に当てて、上書きする
  const rules = formats
    .flatMap((f) => f.rules.map((rule) => ({ rule, areas: f.ref.split(/\s+/).flatMap((r) => toArea(r) ?? []) })))
    .filter((x) => x.areas.length)
    .sort((a, b) => (b.rule.priority ?? 0) - (a.rule.priority ?? 0));

  for (const { rule, areas } of rules) {
    const origin = areas[0];
    const cells: Array<{ row: number; col: number; value: FormulaValue }> = [];
    const size = areas.reduce((n, a) => n + (a.bottom - a.top + 1) * (a.right - a.left + 1), 0);
    // 列全体などの大きな範囲は、表示する部分だけを数える
    const clip = size > MAX_RULE_CELLS;
    for (const a of areas) {
      const top = clip ? Math.max(a.top, view.firstRow) : a.top;
      const bottom = clip ? Math.min(a.bottom, view.firstRow + view.rowCount - 1) : a.bottom;
      const left = clip ? Math.max(a.left, view.firstCol) : a.left;
      const right = clip ? Math.min(a.right, view.firstCol + view.colCount - 1) : a.right;
      for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) cells.push({ row, col, value: sheet.value(row, col) });
    }
    const sorted = cells.flatMap((c) => (typeof c.value === 'number' ? [c.value] : [])).sort((a, b) => a - b);
    const context = (row: number, col: number): FormulaContext => ({
      sheet,
      row,
      col,
      rowOffset: row - origin.top,
      colOffset: col - origin.left,
      today,
      budget,
      cache,
    });
    // 最後まで評価できた規則だけを反映する(途中までの色付けをしない)
    const pending: Array<[number, number, Conditional]> = [];
    const put = (row: number, col: number, add: Conditional): void => void pending.push([row, col, add]);
    const commit = ([row, col, add]: [number, number, Conditional]): void => {
      const r = row - view.firstRow;
      const c = col - view.firstCol;
      if (r < 0 || c < 0 || r >= view.rowCount || c >= view.colCount) return;
      const key = `${r}:${c}`;
      const before = out.get(key);
      out.set(key, {
        style: add.style ? { ...before?.style, ...add.style } : before?.style,
        mark: add.mark ? { ...before?.mark, ...add.mark } : before?.mark,
      });
    };
    try {
      const formulae = (rule.formulae ?? []).map((f) => parseFormula(String(f)));
      const read = (row: number, col: number, i: number): FormulaValue => evaluate(formulae[i], context(row, col));
      const constant = (formula: string): number => Number(evaluate(parseFormula(formula), context(origin.top, origin.left)));
      const style = rule.style && ruleStyle(rule.style, toStyle);
      const when = (test: (cell: (typeof cells)[number]) => boolean): void => {
        if (!style) return;
        for (const cell of cells) {
          try {
            if (test(cell)) put(cell.row, cell.col, { style });
          } catch (e) {
            // 計算がエラーになるセルは、条件に合わないものとする
            if (!(e instanceof FormulaError)) throw e;
          }
        }
      };
      switch (rule.type) {
        case 'expression':
        case 'containsText':
        case 'timePeriod':
          when(({ row, col }) => {
            const v = read(row, col, 0);
            return typeof v === 'boolean' ? v : typeof v === 'number' && v !== 0;
          });
          break;
        case 'cellIs':
          when(({ row, col, value }) => {
            if (value === null) return false;
            const a = compareValues(value, read(row, col, 0));
            if (rule.operator === 'between' || rule.operator === 'notBetween') {
              const inside = a >= 0 && compareValues(value, read(row, col, 1)) <= 0;
              return rule.operator === 'between' ? inside : !inside;
            }
            const tests: Record<string, boolean> = {
              equal: a === 0,
              notEqual: a !== 0,
              greaterThan: a > 0,
              lessThan: a < 0,
              greaterThanOrEqual: a >= 0,
              lessThanOrEqual: a <= 0,
            };
            return tests[rule.operator as string] ?? false;
          });
          break;
        case 'top10': {
          const rank = rule.rank ?? 10;
          const count = rule.percent ? Math.max(1, Math.floor((sorted.length * rank) / 100)) : rank;
          const limit = rule.bottom ? sorted[Math.min(count, sorted.length) - 1] : sorted[Math.max(sorted.length - count, 0)];
          when(({ value }) => typeof value === 'number' && (rule.bottom ? value <= limit : value >= limit));
          break;
        }
        case 'aboveAverage': {
          const average = sorted.reduce((s, v) => s + v, 0) / sorted.length;
          when(({ value }) => typeof value === 'number' && (rule.aboveAverage === false ? value < average : value > average));
          break;
        }
        case 'duplicateValues':
        case 'uniqueValues': {
          const seen = new Map<string, number>();
          const keyOf = (v: FormulaValue): string => String(v).toLowerCase();
          for (const c of cells) if (c.value !== null) seen.set(keyOf(c.value), (seen.get(keyOf(c.value)) ?? 0) + 1);
          when(({ value }) => value !== null && (rule.type === 'duplicateValues') === (seen.get(keyOf(value)) as number) > 1);
          break;
        }
        case 'colorScale': {
          if (!sorted.length) break;
          const stops = (rule.cfvo ?? []).map((v, i) => ({ at: threshold(v, sorted, constant), color: toColor((rule.color as unknown[])[i]) ?? '#ffffff' }));
          for (const { row, col, value } of cells) {
            if (typeof value !== 'number' || stops.length < 2) continue;
            let i = 1;
            while (i < stops.length - 1 && value > stops[i].at) i++;
            const low = stops[i - 1];
            const high = stops[i];
            const t = high.at === low.at ? 0 : Math.max(0, Math.min(1, (value - low.at) / (high.at - low.at)));
            put(row, col, { style: { background: mix(low.color, high.color, t) } });
          }
          break;
        }
        case 'dataBar': {
          if (!sorted.length) break;
          const floor = threshold(rule.cfvo?.[0], sorted, constant);
          // 下限が自動(最小値)のときは、0 から描く
          const low = (rule.cfvo?.[0]?.type ?? 'min') === 'min' ? Math.min(floor, 0) : floor;
          const high = threshold(rule.cfvo?.[1] ?? { type: 'max' }, sorted, constant);
          const color = toColor(rule.color) ?? '#638ec6';
          for (const { row, col, value } of cells) {
            if (typeof value !== 'number') continue;
            const ratio = high > low ? Math.max(0, Math.min(1, (value - low) / (high - low))) : 1;
            put(row, col, { mark: { bar: { ratio, color }, ...(rule.showValue === false ? { hideValue: true as const } : {}) } });
          }
          break;
        }
        case 'iconSet': {
          const name = rule.iconSet ?? '3TrafficLights';
          const set = ICONS.find(([re]) => re.test(name))?.[1];
          if (!set || !sorted.length) break;
          const icons = rule.reverse ? [...set].reverse() : set;
          const limits = (rule.cfvo ?? []).map((v) => threshold(v, sorted, constant));
          for (const { row, col, value } of cells) {
            if (typeof value !== 'number') continue;
            let i = 0;
            while (i + 1 < icons.length && i + 1 < limits.length && value >= limits[i + 1]) i++;
            const [char, color] = icons[i];
            put(row, col, { mark: { icon: { char, color }, ...(rule.showValue === false ? { hideValue: true as const } : {}) } });
          }
          break;
        }
      }
      pending.forEach(commit);
    } catch {
      // 解釈できない数式の規則と、評価が大きすぎる規則は適用しない
    }
  }
  return out;
}
