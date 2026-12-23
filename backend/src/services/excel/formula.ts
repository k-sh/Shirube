/** 数式の値。空のセルは null */
export type FormulaValue = number | string | boolean | null | FormulaError;

/** 数式のエラー(#DIV/0! など) */
export class FormulaError {
  constructor(readonly code: string) {}
}

/** 数式が参照するシート */
export interface FormulaSheet {
  /**
   * @param row - 行(0 始まり)
   * @param col - 列(0 始まり)
   * @returns セルの値
   */
  value(row: number, col: number): FormulaValue;
}

/** 評価する場所 */
export interface FormulaContext {
  sheet: FormulaSheet;
  /** 評価するセル */
  row: number;
  col: number;
  /** 相対参照のずれ(条件付き書式の範囲の左上からの行・列の差) */
  rowOffset: number;
  colOffset: number;
  /** 今日(Excel の通し番号) */
  today: number;
  /** 参照できる残りのセル数(使い切ると評価をやめる) */
  budget: { cells: number };
  /** 読んだ範囲(同じ範囲は 1 回だけ読む) */
  cache?: Map<string, Range>;
}

/** 読んだ範囲の値と、COUNTIF の一致の件数 */
export interface Range {
  values: FormulaValue[];
  counts?: Map<string, number>;
}

interface Ref {
  row: number;
  col: number;
  absRow: boolean;
  absCol: boolean;
}

type Node =
  | { type: 'value'; value: FormulaValue }
  | { type: 'ref'; from: Ref; to?: Ref }
  | { type: 'call'; name: string; args: Node[] }
  | { type: 'binary'; op: string; left: Node; right: Node }
  | { type: 'negate'; arg: Node };

const TOKEN = /\s*("(?:[^"]|"")*"|\$?[A-Z]{1,3}\$?\d+|\d+(?:\.\d+)?(?:E[+-]?\d+)?|[A-Z_][A-Z0-9_.]*|#[A-Z0-9/]+[!?]?|<>|<=|>=|[=<>&+\-*/^%(),:])/giy;
const PRECEDENCE: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

/**
 * A1 形式の参照を読む。
 *
 * @param token - 参照
 * @returns 参照。参照でなければ undefined
 */
function toRef(token: string): Ref | undefined {
  const m = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i.exec(token);
  if (!m) return undefined;
  let col = 0;
  for (const ch of m[2].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[4]) - 1, col: col - 1, absCol: m[1] === '$', absRow: m[3] === '$' };
}

/**
 * 数式を構文の木にする。
 *
 * @param source - 数式(先頭の `=` はなくてよい)
 * @returns 構文の木
 * @throws Error 対応していない書き方のとき
 */
export function parseFormula(source: string): Node {
  const text = source.replace(/^=/, '').trim();
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const m = TOKEN.exec(text);
    if (!m) throw new Error(`読めない数式: ${source}`);
    tokens.push(m[1]);
  }
  let at = 0;
  const next = (): string => {
    const t = tokens[at++];
    if (t === undefined) throw new Error('数式が途中で終わっています');
    return t;
  };
  const expect = (t: string): void => {
    if (next() !== t) throw new Error(`${t} がありません`);
  };
  const primary = (): Node => {
    const t = next();
    if (t === '(') {
      const inner = expression(0);
      expect(')');
      return inner;
    }
    if (t === '-') return { type: 'negate', arg: primary() };
    if (t === '+') return primary();
    if (t.startsWith('"')) return { type: 'value', value: t.slice(1, -1).replaceAll('""', '"') };
    if (t.startsWith('#')) return { type: 'value', value: new FormulaError(t) };
    if (/^\d/.test(t)) return { type: 'value', value: Number(t) };
    const ref = toRef(t);
    if (ref) {
      if (tokens[at] !== ':') return { type: 'ref', from: ref };
      at++;
      const to = toRef(next());
      if (!to) throw new Error('範囲を読めません');
      return { type: 'ref', from: ref, to };
    }
    const name = t.toUpperCase();
    if (name === 'TRUE' || name === 'FALSE') return { type: 'value', value: name === 'TRUE' };
    if (!/^[A-Z_]/.test(name)) throw new Error(`読めない数式: ${source}`);
    expect('(');
    const args: Node[] = [];
    while (tokens[at] !== ')') {
      args.push(expression(0));
      if (tokens[at] !== ')') expect(',');
    }
    at++;
    return { type: 'call', name, args };
  };
  const expression = (min: number): Node => {
    let left = primary();
    for (;;) {
      if (tokens[at] === '%') {
        at++;
        left = { type: 'binary', op: '/', left, right: { type: 'value', value: 100 } };
        continue;
      }
      const precedence = PRECEDENCE[tokens[at]];
      if (precedence === undefined || precedence <= min) return left;
      const op = tokens[at++];
      left = { type: 'binary', op, left, right: expression(precedence) };
    }
  };
  const tree = expression(0);
  if (at !== tokens.length) throw new Error(`読めない数式: ${source}`);
  return tree;
}

const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

/**
 * 日時を Excel の通し番号にする。
 *
 * @param date - 日時
 * @returns 通し番号
 */
export function toSerial(date: Date): number {
  return (date.getTime() - EPOCH) / DAY_MS;
}

const fromSerial = (serial: number): Date => new Date(EPOCH + serial * DAY_MS);

function toNumber(v: FormulaValue): number {
  if (v instanceof FormulaError) throw v;
  if (v === null || v === '') return 0;
  const n = Number(v);
  if (Number.isNaN(n)) throw new FormulaError('#VALUE!');
  return n;
}

function toText(v: FormulaValue): string {
  if (v instanceof FormulaError) throw v;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return v === null ? '' : String(v);
}

/**
 * 2 つの値を比べる(Excel と同じく、文字は大文字・小文字を区別せず、数値は文字より小さい)。
 *
 * @param a - 左の値
 * @param b - 右の値
 * @returns 左が小さければ負、同じなら 0、大きければ正
 */
export function compareValues(a: FormulaValue, b: FormulaValue): number {
  if (a instanceof FormulaError) throw a;
  if (b instanceof FormulaError) throw b;
  const x = a ?? (typeof b === 'string' ? '' : 0);
  const y = b ?? (typeof a === 'string' ? '' : 0);
  if (typeof x === 'string' && typeof y === 'string') return x.toLowerCase().localeCompare(y.toLowerCase());
  const rank = (v: number | string | boolean): number => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  return rank(x) - rank(y) || Number(x) - Number(y);
}

/**
 * 文字の並びの指定の位置が、`?` を含む区切りに合うか。
 *
 * @param text - 文字(小文字)
 * @param part - 区切り(小文字)
 * @param at - 位置
 * @returns 合えば true
 */
function partAt(text: string, part: string, at: number): boolean {
  for (let i = 0; i < part.length; i++) if (part[i] !== '?' && part[i] !== text[at + i]) return false;
  return true;
}

/**
 * `*` で区切った並びを順に探す。正規表現は、戻りながらの照合で止まらなくなることがあるため使わない。
 *
 * @param text - 文字(小文字)
 * @param parts - 区切り(小文字)
 * @param from - 探し始める位置
 * @param end - ここより手前に収める
 * @returns 最初の区切りが見つかった位置(区切りがなければ from)。見つからなければ -1
 */
function findParts(text: string, parts: string[], from: number, end: number): number {
  let at = from;
  let first = -1;
  for (const part of parts) {
    if (!part) continue;
    while (at + part.length <= end && !partAt(text, part, at)) at++;
    if (at + part.length > end) return -1;
    if (first < 0) first = at;
    at += part.length;
  }
  return first < 0 ? from : first;
}

/**
 * 照合の手間を、参照できるセル数から引く。
 *
 * @param pattern - `*`・`?` を使った指定
 * @param text - 調べる文字
 * @param ctx - 評価する場所
 * @throws Error 参照できるセル数を超えたとき
 */
function charge(pattern: string, text: string, ctx: FormulaContext): void {
  ctx.budget.cells -= Math.floor((pattern.length * text.length) / 10);
  if (ctx.budget.cells < 0) throw new Error('数式の評価が大きすぎます');
}

/**
 * 文字の全体が、`*`・`?` を使った指定に合うか(大文字・小文字は区別しない)。
 *
 * @param pattern - 指定
 * @param text - 文字
 * @returns 合えば true
 */
function wholeMatch(pattern: string, text: string): boolean {
  const parts = pattern.toLowerCase().split('*');
  const value = text.toLowerCase();
  const first = parts[0];
  if (parts.length === 1) return value.length === first.length && partAt(value, first, 0);
  const last = parts[parts.length - 1];
  const end = value.length - last.length;
  return end >= first.length && partAt(value, first, 0) && partAt(value, last, end) && findParts(value, parts.slice(1, -1), first.length, end) >= 0;
}

/**
 * 検索の書き方(`*`・`?` と、COUNTIF の比較の記号)を読む。
 *
 * @param criteria - 条件
 * @returns 比較の記号と、比べる値
 */
function criterion(criteria: FormulaValue): { op: string; wanted: FormulaValue } {
  const m = typeof criteria === 'string' ? /^(<>|<=|>=|=|<|>)(.*)$/s.exec(criteria) : null;
  const raw = m ? m[2] : criteria;
  return { op: m?.[1] ?? '=', wanted: typeof raw === 'string' && raw !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw };
}

/**
 * COUNTIF の件数を数える。一致の条件は、範囲の値ごとの件数を 1 回だけ作って引く。
 *
 * @param range - 読んだ範囲
 * @param criteria - 条件
 * @param ctx - 評価する場所
 * @returns 件数
 */
function countIf(range: Range, criteria: FormulaValue, ctx: FormulaContext): number {
  const { op, wanted } = criterion(criteria);
  const pattern = typeof wanted === 'string' && /[*?]/.test(wanted) ? wanted : null;
  if (op === '=' && !pattern && (typeof wanted === 'string' || typeof wanted === 'number')) {
    if (!range.counts) {
      range.counts = new Map();
      const add = (key: string): void => void range.counts!.set(key, (range.counts!.get(key) ?? 0) + 1);
      for (const v of range.values) {
        if (v instanceof FormulaError) continue;
        if (typeof v === 'number') add(`n:${v}`);
        add(`s:${toText(v).toLowerCase()}`);
      }
    }
    return range.counts.get(typeof wanted === 'number' ? `n:${wanted}` : `s:${wanted.toLowerCase()}`) ?? 0;
  }
  // 1 件ずつ比べる条件は、毎回の手間を数える
  ctx.budget.cells -= range.values.length;
  if (ctx.budget.cells < 0) throw new Error('数式の評価が大きすぎます');
  return range.values.filter((v) => {
    if (v instanceof FormulaError) return false;
    if (pattern) charge(pattern, toText(v), ctx);
    const same = typeof wanted === 'string' ? wholeMatch(wanted, toText(v)) : v !== null && compareValues(v, wanted) === 0;
    if (op === '=') return same;
    if (op === '<>') return !same;
    if (v === null || typeof v !== typeof wanted) return false;
    const c = compareValues(v, wanted);
    return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
  }).length;
}

/**
 * 参照する範囲を読む。同じ範囲は 1 回だけ読む。
 *
 * @param node - 参照
 * @param ctx - 評価する場所
 * @returns 範囲の値
 * @throws Error 参照できるセル数を超えたとき
 */
function readRange(node: Extract<Node, { type: 'ref' }>, ctx: FormulaContext): Range {
  const at = (r: Ref): [number, number] => [r.row + (r.absRow ? 0 : ctx.rowOffset), r.col + (r.absCol ? 0 : ctx.colOffset)];
  const [r1, c1] = at(node.from);
  const [r2, c2] = at(node.to ?? node.from);
  const key = node.to ? `${r1}:${c1}:${r2}:${c2}` : '';
  const hit = key ? ctx.cache?.get(key) : undefined;
  if (hit) return hit;
  ctx.budget.cells -= (Math.abs(r2 - r1) + 1) * (Math.abs(c2 - c1) + 1);
  if (ctx.budget.cells < 0) throw new Error('数式の評価が大きすぎます');
  const values: FormulaValue[] = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) values.push(ctx.sheet.value(r, c));
  const range = { values };
  if (key) ctx.cache?.set(key, range);
  return range;
}

/**
 * 関数を呼び出す。
 *
 * @param name - 関数名
 * @param args - 引数
 * @param ctx - 評価する場所
 * @returns 値
 * @throws Error 対応していない関数のとき
 */
function call(name: string, args: Node[], ctx: FormulaContext): FormulaValue {
  const value = (i: number): FormulaValue => evaluate(args[i], ctx);
  const num = (i: number): number => toNumber(value(i));
  const text = (i: number): string => toText(value(i));
  const all = (): FormulaValue[] => args.flatMap((a) => (a.type === 'ref' ? readRange(a, ctx).values : [evaluate(a, ctx)]));
  const numbers = (): number[] => all().filter((v): v is number => typeof v === 'number');
  const isError = (): boolean => {
    try {
      return value(0) instanceof FormulaError;
    } catch (e) {
      if (e instanceof FormulaError) return true;
      throw e;
    }
  };
  switch (name) {
    case 'AND':
      return all().every((v) => toNumber(v) !== 0);
    case 'OR':
      return all().some((v) => toNumber(v) !== 0);
    case 'NOT':
      return num(0) === 0;
    case 'IF':
      return num(0) !== 0 ? value(1) : args.length > 2 ? value(2) : false;
    case 'ISBLANK':
      return value(0) === null;
    case 'ISNUMBER':
      return !isError() && typeof value(0) === 'number';
    case 'ISERROR':
      return isError();
    case 'SEARCH': {
      const pattern = text(0).toLowerCase();
      const target = text(1).toLowerCase();
      charge(pattern, target, ctx);
      const found = findParts(target, pattern.split('*'), 0, target.length);
      if (found < 0) throw new FormulaError('#VALUE!');
      // `*` で始まる指定は、先頭から一致する
      return pattern.startsWith('*') ? 1 : found + 1;
    }
    case 'LEN':
      return text(0).length;
    case 'TRIM':
      return text(0).replace(/ +/g, ' ').replace(/^ | $/g, '');
    case 'LEFT':
      return text(0).slice(0, args.length > 1 ? num(1) : 1);
    case 'RIGHT': {
      const n = args.length > 1 ? num(1) : 1;
      return n > 0 ? text(0).slice(-n) : '';
    }
    case 'MOD': {
      const d = num(1);
      if (d === 0) throw new FormulaError('#DIV/0!');
      return num(0) - d * Math.floor(num(0) / d);
    }
    case 'ROW':
      return ctx.row + 1;
    case 'COLUMN':
      return ctx.col + 1;
    case 'TODAY':
      return ctx.today;
    case 'DATE':
      return toSerial(new Date(Date.UTC(num(0), num(1) - 1, num(2))));
    case 'YEAR':
      return fromSerial(num(0)).getUTCFullYear();
    case 'MONTH':
      return fromSerial(num(0)).getUTCMonth() + 1;
    case 'DAY':
      return fromSerial(num(0)).getUTCDate();
    case 'WEEKDAY':
      return fromSerial(num(0)).getUTCDay() + 1;
    case 'EDATE': {
      const d = fromSerial(num(0));
      return toSerial(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + num(1), d.getUTCDate())));
    }
    case 'ROUNDDOWN':
    case 'FLOOR': {
      // FLOOR の 2 つ目は単位、ROUNDDOWN の 2 つ目は小数の桁数
      const unit = name === 'FLOOR' ? num(1) : 10 ** -num(1);
      return Math.trunc(num(0) / unit) * unit;
    }
    case 'COUNTIF': {
      const range = args[0];
      if (range.type !== 'ref') throw new Error('COUNTIF の範囲を読めません');
      return countIf(readRange(range, ctx), value(1), ctx);
    }
    case 'SUM':
      return numbers().reduce((s, v) => s + v, 0);
    case 'AVERAGE': {
      const list = numbers();
      if (!list.length) throw new FormulaError('#DIV/0!');
      return list.reduce((s, v) => s + v, 0) / list.length;
    }
    case 'MAX':
      return numbers().reduce((s, v) => Math.max(s, v), -Infinity);
    case 'MIN':
      return numbers().reduce((s, v) => Math.min(s, v), Infinity);
    default:
      throw new Error(`対応していない関数: ${name}`);
  }
}

/**
 * 数式を評価する。
 *
 * @param node - 構文の木
 * @param ctx - 評価する場所
 * @returns 値
 * @throws FormulaError 計算がエラーになるとき
 * @throws Error 対応していない式のとき
 */
export function evaluate(node: Node, ctx: FormulaContext): FormulaValue {
  switch (node.type) {
    case 'value':
      return node.value;
    case 'ref':
      return readRange(node, ctx).values[0];
    case 'negate':
      return -toNumber(evaluate(node.arg, ctx));
    case 'call':
      return call(node.name, node.args, ctx);
    case 'binary': {
      const a = evaluate(node.left, ctx);
      const b = evaluate(node.right, ctx);
      switch (node.op) {
        case '=':
          return compareValues(a, b) === 0;
        case '<>':
          return compareValues(a, b) !== 0;
        case '<':
          return compareValues(a, b) < 0;
        case '>':
          return compareValues(a, b) > 0;
        case '<=':
          return compareValues(a, b) <= 0;
        case '>=':
          return compareValues(a, b) >= 0;
        case '&':
          return toText(a) + toText(b);
        case '+':
          return toNumber(a) + toNumber(b);
        case '-':
          return toNumber(a) - toNumber(b);
        case '*':
          return toNumber(a) * toNumber(b);
        case '^':
          return toNumber(a) ** toNumber(b);
        default:
          if (toNumber(b) === 0) throw new FormulaError('#DIV/0!');
          return toNumber(a) / toNumber(b);
      }
    }
  }
}
