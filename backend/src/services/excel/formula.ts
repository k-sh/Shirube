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
 * 検索の書き方(`*`・`?` と、COUNTIF の比較の記号)に合うかを判定する関数を作る。
 *
 * @param criteria - 条件
 * @returns 判定する関数
 */
function matcher(criteria: FormulaValue): (v: FormulaValue) => boolean {
  const m = typeof criteria === 'string' ? /^(<>|<=|>=|=|<|>)(.*)$/s.exec(criteria) : null;
  const op = m?.[1] ?? '=';
  const raw = m ? m[2] : criteria;
  const wanted = typeof raw === 'string' && raw !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw;
  const pattern = typeof wanted === 'string' ? new RegExp(`^${wildcard(wanted)}$`, 'i') : null;
  return (v) => {
    if (v instanceof FormulaError) return false;
    const same = pattern ? pattern.test(toText(v)) : v !== null && compareValues(v, wanted) === 0;
    if (op === '=') return same;
    if (op === '<>') return !same;
    if (v === null || typeof v !== typeof wanted) return false;
    const c = compareValues(v, wanted);
    return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
  };
}

const wildcard = (s: string): string =>
  s
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.');

/**
 * 参照する範囲の値を返す。
 *
 * @param node - 参照
 * @param ctx - 評価する場所
 * @returns 値の並び
 * @throws Error 参照できるセル数を超えたとき
 */
function rangeValues(node: Extract<Node, { type: 'ref' }>, ctx: FormulaContext): FormulaValue[] {
  const at = (r: Ref): [number, number] => [r.row + (r.absRow ? 0 : ctx.rowOffset), r.col + (r.absCol ? 0 : ctx.colOffset)];
  const [r1, c1] = at(node.from);
  const [r2, c2] = at(node.to ?? node.from);
  ctx.budget.cells -= (Math.abs(r2 - r1) + 1) * (Math.abs(c2 - c1) + 1);
  if (ctx.budget.cells < 0) throw new Error('数式の評価が大きすぎます');
  const out: FormulaValue[] = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push(ctx.sheet.value(r, c));
  return out;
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
  const all = (): FormulaValue[] => args.flatMap((a) => (a.type === 'ref' ? rangeValues(a, ctx) : [evaluate(a, ctx)]));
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
      const found = new RegExp(wildcard(text(0)), 'i').exec(text(1));
      if (!found) throw new FormulaError('#VALUE!');
      return found.index + 1;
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
      return rangeValues(range, ctx).filter(matcher(value(1))).length;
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
      return rangeValues(node, ctx)[0];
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
