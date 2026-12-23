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
 * 数値を表示形式に沿った文字にする(桁区切り、千単位、小数の桁数、%、指数、前後の固定の文字、日付と時刻)。
 *
 * @param value - 値
 * @param format - Excel の表示形式
 * @returns 文字
 */
export function formatNumber(value: number, format = 'General'): string {
  const first = format.split(';')[0];
  // [h] などの経過時間は残し、色や条件の指定は除く
  const section = first.replace(/\[(?![hms]+\])[^\]]*\]/gi, '');
  const bare = section.replace(/"[^"]*"|\\./g, '');
  if (/[ymdhs]/i.test(bare) && !/[0#]/.test(bare.replace(/s\.0+/i, 's'))) return formatDate(value, section);
  const digits = /[0#][0#,]*(\.[0#]+)?(E[+-]0+)?,*/i.exec(section);
  if (!digits) return String(clean(value));
  const literal = (s: string): string => s.replace(/"([^"]*)"|\\(.)|_.|\*./g, (_, quoted?: string, escaped?: string) => quoted ?? escaped ?? '');
  const around = (number: string): string => literal(section.slice(0, digits.index)) + number + literal(section.slice(digits.index + digits[0].length));
  const decimals = digits[1] ? digits[1].length - 1 : 0;
  if (digits[2]) {
    const [mantissa, exponent] = value.toExponential(decimals).split('e');
    return around(`${mantissa}E${exponent[0]}${exponent.slice(1).padStart(digits[2].length - 2, '0')}`);
  }
  // 数字の後ろのカンマは、1 つごとに千単位にする
  const thousands = /,*$/.exec(digits[0])![0].length;
  const scaled = ((bare.includes('%') ? value * 100 : value) / 1000 ** thousands) as number;
  return around(
    scaled.toLocaleString('en-US', {
      minimumFractionDigits: digits[1] ? [...digits[1]].filter((c) => c === '0').length : 0,
      maximumFractionDigits: decimals,
      useGrouping: digits[0].slice(0, digits[0].length - thousands).includes(','),
    }),
  );
}

/**
 * Excel の通し番号を日付や時刻の文字にする。
 *
 * @param serial - 通し番号
 * @param format - 表示形式
 * @returns 文字
 */
function formatDate(serial: number, format: string): string {
  // 秒の端数で 59 秒などにならないよう、秒で丸める
  const seconds = Math.round(serial * 86_400);
  const date = new Date(Date.UTC(1899, 11, 30) + seconds * 1000);
  if (Number.isNaN(date.getTime())) return String(serial);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const half = /AM\/PM/i.test(format);
  const hour = half ? date.getUTCHours() % 12 || 12 : date.getUTCHours();
  const parts: Record<string, string> = {
    yyyy: String(date.getUTCFullYear()),
    yy: String(date.getUTCFullYear()).slice(-2),
    mm: pad(date.getUTCMonth() + 1),
    m: String(date.getUTCMonth() + 1),
    dd: pad(date.getUTCDate()),
    d: String(date.getUTCDate()),
    hh: pad(hour),
    h: String(hour),
    ss: pad(date.getUTCSeconds()),
    s: String(date.getUTCSeconds()),
    'am/pm': date.getUTCHours() < 12 ? 'AM' : 'PM',
    '[h]': String(Math.floor(seconds / 3600)),
    '[m]': String(Math.floor(seconds / 60)),
    '[s]': String(seconds),
  };
  const tokens = /"([^"]*)"|\\(.)|\[h+\]|\[m+\]|\[s+\]|AM\/PM|yyyy|yy|mm|m|dd|d|hh|h|ss|s/gi;
  let afterHour = false;
  return format.replace(tokens, (token, quoted: string | undefined, escaped: string | undefined, at: number) => {
    if (quoted !== undefined || escaped !== undefined) return quoted ?? escaped!;
    const key = token.toLowerCase().replace(/^\[([hms])+\]$/, '[$1]');
    // 時の後ろか、秒の前の m は分
    const minute = (key === 'm' || key === 'mm') && (afterHour || /^[^ymdh]*s/i.test(format.slice(at + token.length)));
    afterHour = key === 'h' || key === 'hh' || key === '[h]';
    if (minute) return key === 'mm' ? pad(date.getUTCMinutes()) : String(date.getUTCMinutes());
    return parts[key];
  });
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
  const fixedAt = spec.intercept !== undefined && !logX && (!logY || spec.intercept > 0) ? (logY ? Math.log(spec.intercept) : spec.intercept) : undefined;
  // 日付のような大きい x でも桁が落ちないよう、中心と幅をそろえてから解く(切片を指定したときは、幅だけ)
  const center = fixedAt === undefined ? fitted.reduce((s, p) => s + p[0], 0) / fitted.length : 0;
  const width = fitted.reduce((w, p) => Math.max(w, Math.abs(p[0] - center)), 0) || 1;
  const scaled = fitted.map(([x, y]): [number, number] => [(x - center) / width, y - (fixedAt ?? 0)]);
  const solved = leastSquares(scaled, fixedAt === undefined ? all : all.slice(1));
  if (!solved) return undefined;
  const c = fixedAt === undefined ? solved : [fixedAt, ...solved];
  const predict = (x: number): number => c.reduce((s, k, p) => s + k * ((x - center) / width) ** p, 0);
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
    const size = fitted.reduce((m, p) => Math.max(m, Math.abs(p[1])), 0);
    const reach = fitted.reduce((m, p) => Math.max(m, Math.abs(p[0])), 0);
    // 数式は、もとの x の係数に戻して書く(計算の誤差で残る小さい項は 0 にする)
    const raw = all.map((j) => {
      let sum = 0;
      let choose = 1;
      for (let k = j; k <= order; k++) {
        sum += (c[k] / width ** k) * choose * (-center) ** (k - j);
        choose = (choose * (k + 1)) / (k + 1 - j);
      }
      return Math.abs(sum) * reach ** j <= size * 1e-9 ? 0 : sum;
    });
    if (spec.type === 'exp') lines.push(`y = ${num(Math.exp(raw[0]))}e^${num(raw[1])}x`);
    else if (spec.type === 'power') lines.push(`y = ${num(Math.exp(raw[0]))}x^${num(raw[1])}`);
    else if (spec.type === 'log') lines.push(`y = ${num(raw[1])}ln(x) ${signed(raw[0])}`);
    else lines.push(polynomial(all.map((p): [number, number] => [p, raw[p]]).reverse()));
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
