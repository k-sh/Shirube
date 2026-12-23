/** グラフの軸・表示形式・近似曲線・誤差範囲の計算 */

/** 軸の目盛り */
export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** 目盛りの数の上限 */
const MAX_TICKS = 100;

const clean = (v: number): number => Number(v.toPrecision(12));

/**
 * 1・2・5 の倍数の、きりのよい目盛りの幅にする。
 *
 * @param rough - おおよその幅
 * @returns 目盛りの幅
 */
function niceStep(rough: number): number {
  const unit = 10 ** Math.floor(Math.log10(rough));
  const ratio = rough / unit;
  return unit * (ratio > 5 ? 10 : ratio > 2 ? 5 : ratio > 1 ? 2 : 1);
}

/**
 * 軸の範囲と目盛りを、Excel の自動の決め方に近い形で決める。
 *
 * @param low - データの最小値
 * @param high - データの最大値
 * @param fixed - ファイルで指定された最小値・最大値・目盛りの幅
 * @param fixed.min - 最小値
 * @param fixed.max - 最大値
 * @param fixed.step - 目盛りの幅
 * @param fromZero - 0 を含める(棒・面)
 * @returns 範囲と目盛り
 */
export function axisScale(low: number, high: number, fixed: { min?: number; max?: number; step?: number }, fromZero: boolean): Scale {
  let lo = Number.isFinite(low) ? low : 0;
  let hi = Number.isFinite(high) ? high : 1;
  // 値が 0 から離れているときは、Excel と同じく 0 から始めない
  if (lo > 0 && (fromZero || lo <= hi * (5 / 6))) lo = 0;
  if (hi < 0 && (fromZero || hi >= lo * (5 / 6))) hi = 0;
  lo = fixed.min ?? lo;
  hi = fixed.max ?? hi;
  if (hi <= lo) hi = lo + (Math.abs(lo) || 1);
  const step = fixed.step && fixed.step > 0 && (hi - lo) / fixed.step <= MAX_TICKS ? fixed.step : niceStep((hi - lo) / 5);
  const min = fixed.min ?? clean(Math.floor(lo / step) * step);
  let max = fixed.max ?? clean(Math.ceil(hi / step) * step);
  // データが上端に接するときは、1 目盛り分の余白を取る
  if (fixed.max === undefined && max === high && high > 0) max = clean(max + step);
  const ticks: number[] = [];
  for (let i = 0; i <= MAX_TICKS && min + i * step <= max + step / 1000; i++) ticks.push(clean(min + i * step));
  return { min, max, ticks };
}

/**
 * 対数の軸の範囲と目盛り(底の累乗)を決める。
 *
 * @param low - 正の値の最小値
 * @param high - 正の値の最大値
 * @param base - 底
 * @returns 範囲と目盛り
 */
export function logScale(low: number, high: number, base: number): Scale {
  const log = (v: number): number => Math.log(v) / Math.log(base);
  const from = Number.isFinite(low) ? Math.floor(clean(log(low))) : 0;
  const to = Math.max(from + 1, Number.isFinite(high) ? Math.ceil(clean(log(high))) : 1);
  const ticks: number[] = [];
  for (let e = from; e <= to && ticks.length <= MAX_TICKS; e++) ticks.push(clean(base ** e));
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}

/**
 * 数値を表示形式に沿った文字にする(桁区切り、小数の桁数、%、前後の固定の文字、日付)。
 *
 * @param value - 値
 * @param format - Excel の表示形式
 * @returns 文字
 */
export function formatNumber(value: number, format = 'General'): string {
  const section = format.split(';')[0].replace(/\[[^\]]*\]/g, '');
  const bare = section.replace(/"[^"]*"|\\./g, '');
  if (/[ymd]/i.test(bare) && !/[0#]/.test(bare)) return formatDate(value, section);
  const digits = /[0#][0#,]*(\.[0#]+)?/.exec(section);
  if (!digits) return String(clean(value));
  const percent = bare.includes('%');
  const decimals = digits[1] ? digits[1].length - 1 : 0;
  const number = (percent ? value * 100 : value).toLocaleString('en-US', {
    minimumFractionDigits: digits[1] ? [...digits[1]].filter((c) => c === '0').length : 0,
    maximumFractionDigits: decimals,
    useGrouping: digits[0].includes(','),
  });
  const literal = (s: string): string => s.replace(/"([^"]*)"|\\(.)|_.|\*./g, (_, quoted?: string, escaped?: string) => quoted ?? escaped ?? '');
  return literal(section.slice(0, digits.index)) + number + literal(section.slice(digits.index + digits[0].length));
}

/**
 * Excel の通し番号を日付の文字にする。
 *
 * @param serial - 通し番号
 * @param format - 表示形式
 * @returns 文字
 */
function formatDate(serial: number, format: string): string {
  const date = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
  if (Number.isNaN(date.getTime())) return String(serial);
  const parts: Record<string, string> = {
    yyyy: String(date.getUTCFullYear()),
    yy: String(date.getUTCFullYear()).slice(-2),
    mm: String(date.getUTCMonth() + 1).padStart(2, '0'),
    m: String(date.getUTCMonth() + 1),
    dd: String(date.getUTCDate()).padStart(2, '0'),
    d: String(date.getUTCDate()),
  };
  return format.replace(/"([^"]*)"|\\(.)|yyyy|yy|mm|m|dd|d/gi, (token, quoted?: string, escaped?: string) => quoted ?? escaped ?? parts[token.toLowerCase()]);
}

export type TrendType = 'linear' | 'exp' | 'log' | 'poly' | 'power' | 'movingAvg';

export interface TrendSpec {
  type: TrendType;
  order?: number;
  period?: number;
  forward?: number;
  backward?: number;
  intercept?: number;
  equation?: boolean;
  rSquared?: boolean;
}

/** 近似曲線の点と、数式・R² の表示 */
export interface Trend {
  points: Array<[number, number]>;
  label?: string;
}

/** 近似曲線の点の数 */
const CURVE_POINTS = 60;

/**
 * 連立 1 次方程式を解く(部分ピボット選択)。
 *
 * @param m - 係数と右辺を並べた行列
 * @returns 解。解けなければ undefined
 */
function solve(m: number[][]): number[] | undefined {
  const n = m.length;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    [m[c], m[best]] = [m[best], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) return undefined;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/**
 * 最小二乗法で、指定の次数の項の係数を求める。
 *
 * @param points - 点
 * @param powers - 使う次数
 * @returns 係数(powers の順)。解けなければ undefined
 */
function leastSquares(points: Array<[number, number]>, powers: number[]): number[] | undefined {
  return solve(powers.map((p) => [...powers.map((q) => points.reduce((s, [x]) => s + x ** (p + q), 0)), points.reduce((s, [x, y]) => s + y * x ** p, 0)]));
}

const num = (v: number): string => String(Number(v.toPrecision(4)));
const signed = (v: number): string => `${v < 0 ? '-' : '+'} ${num(Math.abs(v))}`;

/**
 * 多項式の数式を書く。
 *
 * @param terms - 次数と係数の組(次数の高い順)
 * @param variable - 変数の書き方
 * @returns 数式
 */
function polynomial(terms: Array<[number, number]>, variable = 'x'): string {
  return `y = ${terms.map(([p, c], i) => `${i ? signed(c) : num(c)}${p ? variable + (p > 1 ? `^${p}` : '') : ''}`).join(' ')}`;
}

/**
 * 近似曲線を計算する。
 *
 * @param data - 系列の点(x, y)
 * @param spec - 近似曲線の指定
 * @returns 曲線の点と表示する文字。計算できなければ undefined
 */
export function trend(data: Array<[number, number]>, spec: TrendSpec): Trend | undefined {
  if (spec.type === 'movingAvg') {
    const period = Math.max(2, spec.period ?? 2);
    const points = data.slice(period - 1).map((p, i): [number, number] => [p[0], data.slice(i, i + period).reduce((s, q) => s + q[1], 0) / period]);
    return points.length ? { points } : undefined;
  }
  // 対数をとれない値の点は、式を求める対象から除く
  const logX = spec.type === 'log' || spec.type === 'power';
  const logY = spec.type === 'exp' || spec.type === 'power';
  const used = data.filter(([x, y]) => (!logX || x > 0) && (!logY || y > 0));
  const fitted = used.map(([x, y]): [number, number] => [logX ? Math.log(x) : x, logY ? Math.log(y) : y]);
  const order = spec.type === 'poly' ? Math.min(6, Math.max(2, spec.order ?? 2)) : 1;
  if (fitted.length < (spec.intercept === undefined ? order + 1 : order)) return undefined;
  const all = Array.from({ length: order + 1 }, (_, i) => i);
  let coef: number[] | undefined;
  if (spec.intercept !== undefined && !logX && (!logY || spec.intercept > 0)) {
    const fixed = logY ? Math.log(spec.intercept) : spec.intercept;
    const rest = leastSquares(
      fitted.map(([x, y]) => [x, y - fixed]),
      all.slice(1),
    );
    coef = rest && [fixed, ...rest];
  } else coef = leastSquares(fitted, all);
  if (!coef) return undefined;
  const c = coef;
  const predict = (x: number): number => c.reduce((s, k, p) => s + k * x ** p, 0);
  const value = (x: number): number => {
    const y = predict(logX ? Math.log(x) : x);
    return logY ? Math.exp(y) : y;
  };
  const xs = used.map((p) => p[0]);
  let from = Math.min(...xs) - (spec.backward ?? 0);
  if (logX && from <= 0) from = Math.min(...xs);
  const to = Math.max(...xs) + (spec.forward ?? 0);
  const count = spec.type === 'linear' ? 1 : CURVE_POINTS;
  const points = Array.from({ length: count + 1 }, (_, i): [number, number] => {
    const x = from + ((to - from) * i) / count;
    return [clean(x), value(x)];
  }).filter((p) => Number.isFinite(p[1]));
  const lines: string[] = [];
  if (spec.equation) {
    if (spec.type === 'exp') lines.push(`y = ${num(Math.exp(c[0]))}e^${num(c[1])}x`);
    else if (spec.type === 'power') lines.push(`y = ${num(Math.exp(c[0]))}x^${num(c[1])}`);
    else if (spec.type === 'log') lines.push(`y = ${num(c[1])}ln(x) ${signed(c[0])}`);
    else lines.push(polynomial(all.map((p): [number, number] => [p, c[p]]).reverse()));
  }
  if (spec.rSquared) {
    const mean = fitted.reduce((s, p) => s + p[1], 0) / fitted.length;
    const total = fitted.reduce((s, p) => s + (p[1] - mean) ** 2, 0);
    const residual = fitted.reduce((s, [x, y]) => s + (y - predict(x)) ** 2, 0);
    lines.push(`R² = ${num(total ? 1 - residual / total : 1)}`);
  }
  return { points, ...(lines.length ? { label: lines.join('\n') } : {}) };
}

export interface ErrorSpec {
  /** 正・負・両方 */
  side: 'plus' | 'minus' | 'both';
  type: 'cust' | 'fixedVal' | 'percentage' | 'stdDev' | 'stdErr';
  value?: number;
  plus?: Array<number | null>;
  minus?: Array<number | null>;
}

/**
 * 誤差範囲の、点ごとの下端と上端を計算する。
 *
 * @param values - 系列の値(空は null)
 * @param spec - 誤差範囲の指定
 * @returns 点ごとの [下端, 上端](値のない点は null)
 */
export function errorRanges(values: Array<number | null>, spec: ErrorSpec): Array<[number, number] | null> {
  const list = values.filter((v): v is number => v !== null);
  const mean = list.reduce((s, v) => s + v, 0) / (list.length || 1);
  const sd = Math.sqrt(list.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, list.length - 1));
  const k = spec.value ?? 1;
  return values.map((v, i) => {
    if (v === null) return null;
    let minus: number;
    let plus: number;
    // Excel の標準偏差の誤差範囲は、各点ではなく系列の平均を中心にする
    const center = spec.type === 'stdDev' ? mean : v;
    if (spec.type === 'cust') {
      minus = Math.abs(spec.minus?.[i] ?? spec.minus?.[0] ?? 0);
      plus = Math.abs(spec.plus?.[i] ?? spec.plus?.[0] ?? 0);
    } else {
      const size =
        spec.type === 'fixedVal' ? k : spec.type === 'percentage' ? (Math.abs(v) * k) / 100 : spec.type === 'stdDev' ? sd * k : sd / Math.sqrt(list.length);
      minus = plus = size;
    }
    return [spec.side === 'plus' ? center : center - minus, spec.side === 'minus' ? center : center + plus];
  });
}
