import type JSZip from 'jszip';
import { axisScale, errorRanges, formatNumber, logScale, trend, type ErrorSpec, type Scale, type Trend, type TrendType } from './chart-math';
import { drawingColor } from './drawing';
import { child, readPart, type XmlNode } from './ooxml';

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'bubble' | 'radar';

export interface ChartTrend extends Trend {
  color: string;
  dashed?: true;
}

export interface ChartErrorBars {
  dir: 'x' | 'y';
  color: string;
  noCap?: true;
  ranges: Array<[number, number] | null>;
}

export interface ChartSeries {
  type: ChartType;
  name: string;
  color: string;
  /** 点ごとの色(円・ドーナツや、点の色の指定)。塗りなしは 'none' */
  colors?: string[];
  /** 点ごとに色を変える(凡例は項目ごと) */
  varied?: true;
  values: Array<number | null>;
  /** 散布図・バブルの x */
  x?: Array<number | null>;
  sizes?: Array<number | null>;
  /** 0: 主軸、1: 第 2 軸 */
  axis: 0 | 1;
  stack?: 'stacked' | 'percent';
  markers?: true;
  noLine?: true;
  smooth?: true;
  filled?: true;
  /** 点ごとのデータラベル */
  labels?: Array<string | null>;
  trends?: ChartTrend[];
  errorBars?: ChartErrorBars[];
}

export interface ChartAxis {
  min: number;
  max: number;
  ticks: Array<{ value: number; label: string }>;
  title?: string;
  hidden?: true;
  reverse?: true;
  grid?: true;
  /** 対数の軸 */
  log?: true;
}

export interface ChartView {
  title?: string;
  /** 横棒 */
  horizontal?: true;
  categories: string[];
  categoryTitle?: string;
  categoryReverse?: true;
  /** 値の軸(主軸、第 2 軸) */
  axes: ChartAxis[];
  /** 散布図・バブルの横軸 */
  xAxis?: ChartAxis;
  series: ChartSeries[];
  legend?: 'r' | 'l' | 't' | 'b';
  /** 棒の間隔と重なり(棒の太さに対する %) */
  gap: number;
  overlap: number;
  /** ドーナツの穴(%) */
  hole?: number;
  truncated?: true;
}

export const MAX_SERIES = 50;
export const MAX_POINTS = 2000;

/** 参照('Sheet1'!$A$1:$A$3)の値を読む。読めなければ undefined */
export type RefReader = (ref: string) => Array<number | string | null> | undefined;

const TYPES: Record<string, ChartType> = {
  barChart: 'bar',
  bar3DChart: 'bar',
  lineChart: 'line',
  line3DChart: 'line',
  areaChart: 'area',
  area3DChart: 'area',
  pieChart: 'pie',
  pie3DChart: 'pie',
  ofPieChart: 'pie',
  doughnutChart: 'doughnut',
  scatterChart: 'scatter',
  bubbleChart: 'bubble',
  radarChart: 'radar',
};
const UNSUPPORTED = ['stockChart', 'surfaceChart', 'surface3DChart'];

const val = (node: XmlNode | undefined, ...path: string[]): string | undefined => child(node, ...path)?.attrs.val;
const flag = (node: XmlNode | undefined, name: string): boolean => {
  const c = child(node, name);
  return !!c && c.attrs.val !== '0' && c.attrs.val !== 'false';
};
const number = (v: string | undefined): number | undefined => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
const all = (node: XmlNode | undefined, name: string): XmlNode[] => node?.children.filter((c) => c.name === name) ?? [];

/**
 * 文字(rich か、セルの参照の保存された値)を読む。
 *
 * @param tx - tx の要素
 * @param read - 参照を読む関数
 * @returns 文字。なければ undefined
 */
function text(tx: XmlNode | undefined, read: RefReader): string | undefined {
  if (!tx) return undefined;
  const rich = child(tx, 'rich');
  if (rich) {
    return all(rich, 'p')
      .map((p) =>
        p.children
          .filter((r) => r.name === 'r' || r.name === 'fld')
          .map((r) => child(r, 't')?.text ?? '')
          .join(''),
      )
      .join(' ');
  }
  const ref = child(tx, 'strRef');
  if (!ref) return child(tx, 'v')?.text;
  const cached = child(ref, 'strCache', 'pt', 'v')?.text;
  return cached ?? read(child(ref, 'f')?.text ?? '')?.join(' ');
}

/**
 * 系列の値・項目(保存された値。ないときは参照先のセル)を読む。
 *
 * @param node - cat・val・xVal などの要素
 * @param read - 参照を読む関数
 * @returns 値の並びと表示形式
 */
function points(node: XmlNode | undefined, read: RefReader): { values: Array<number | string | null>; format?: string } {
  const ref = child(node, 'numRef') ?? child(node, 'strRef') ?? child(node, 'multiLvlStrRef');
  const cache = child(ref, 'numCache') ?? child(ref, 'strCache') ?? child(ref, 'multiLvlStrCache', 'lvl') ?? child(node, 'numLit') ?? child(node, 'strLit');
  const list = all(cache, 'pt');
  const count = number(val(child(ref, 'multiLvlStrCache') ?? cache, 'ptCount')) ?? list.length;
  const format = child(cache, 'formatCode')?.text;
  if (!cache) return { values: (read(child(ref, 'f')?.text ?? '') ?? []).slice(0, MAX_POINTS + 1) };
  const values: Array<number | string | null> = Array.from({ length: Math.min(count, MAX_POINTS + 1) }, () => null);
  const numeric = !!child(ref, 'numCache') || !!child(node, 'numLit');
  for (const pt of list) {
    const i = Number(pt.attrs.idx);
    const v = child(pt, 'v')?.text;
    if (i >= 0 && i < values.length && v !== undefined) values[i] = numeric ? (number(v) ?? null) : v;
  }
  return { values, format };
}

const numbers = (list: Array<number | string | null>): Array<number | null> =>
  list.map((v) => (typeof v === 'number' ? v : v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)));

/** データラベルに出すもの */
interface LabelSpec {
  value: boolean;
  category: boolean;
  series: boolean;
  percent: boolean;
  format?: string;
}

function labelSpec(node: XmlNode | undefined): LabelSpec | undefined {
  if (!node || flag(node, 'delete')) return undefined;
  const spec = {
    value: flag(node, 'showVal'),
    category: flag(node, 'showCatName'),
    series: flag(node, 'showSerName'),
    percent: flag(node, 'showPercent'),
    format: child(node, 'numFmt')?.attrs.formatCode,
  };
  return spec.value || spec.category || spec.series || spec.percent ? spec : undefined;
}

/** 読んだ系列(軸の計算に使う情報を含む) */
interface Raw {
  series: ChartSeries;
  order: number;
  axisIds: string;
  format?: string;
}

/**
 * 値の軸を作る。
 *
 * @param node - 軸の要素
 * @param values - 軸に載る値
 * @param fromZero - 0 を含める
 * @param format - 系列の表示形式
 * @param percent - 100% 積み上げ
 * @returns 軸
 */
function valueAxis(node: XmlNode | undefined, values: number[], fromZero: boolean, format: string | undefined, percent: boolean): ChartAxis {
  const scaling = child(node, 'scaling');
  const fixed = { min: number(val(scaling, 'min')), max: number(val(scaling, 'max')), step: number(val(node, 'majorUnit')) };
  const base = number(val(scaling, 'logBase'));
  const positive = values.filter((v) => v > 0);
  const low = (list: number[]): number => list.reduce((a, b) => Math.min(a, b), Infinity);
  const high = (list: number[]): number => list.reduce((a, b) => Math.max(a, b), -Infinity);
  let scale: Scale;
  if (base && base >= 2) scale = logScale(fixed.min ?? low(positive), fixed.max ?? high(positive), base);
  else if (percent) scale = axisScale(low(values) < 0 ? -1 : 0, 1, { min: fixed.min, max: fixed.max ?? 1, step: fixed.step }, true);
  else scale = axisScale(low(values), high(values), fixed, fromZero);
  const fmt = child(node, 'numFmt');
  const code = fmt && fmt.attrs.sourceLinked !== '1' ? fmt.attrs.formatCode : percent ? '0%' : (format ?? fmt?.attrs.formatCode);
  return {
    min: scale.min,
    max: scale.max,
    ticks: scale.ticks.map((value) => ({ value, label: formatNumber(value, code) })),
    ...(flag(node, 'delete') ? { hidden: true as const } : {}),
    ...(val(scaling, 'orientation') === 'maxMin' ? { reverse: true as const } : {}),
    ...(child(node, 'majorGridlines') ? { grid: true as const } : {}),
    ...(base && base >= 2 ? { log: true as const } : {}),
  };
}

/**
 * グラフの部品を読み、表示用のデータにする。
 *
 * @param zip - ブックの zip
 * @param part - グラフの部品のパス
 * @param theme - テーマの色
 * @param read - 参照を読む関数
 * @returns 表示用のデータ。描けない種類・情報がないときは undefined
 */
export async function readChart(zip: JSZip, part: string, theme: string[], read: RefReader): Promise<ChartView | undefined> {
  const chart = child(await readPart(zip, part), 'chart');
  const plot = child(chart, 'plotArea');
  if (!plot || plot.children.some((c) => UNSUPPORTED.includes(c.name))) return undefined;
  const accent = (i: number): string => `#${theme[4 + (i % 6)].toLowerCase()}`;
  const colorOf = (spPr: XmlNode | undefined): string | undefined =>
    drawingColor(child(spPr, 'solidFill') ?? child(spPr, 'gradFill', 'gsLst', 'gs'), theme) ?? drawingColor(child(spPr, 'ln', 'solidFill'), theme);

  const raws: Raw[] = [];
  let categories: Array<number | string | null> = [];
  let categoryFormat: string | undefined;
  let truncated = false;
  let horizontal = false;
  let gap = 150;
  let overlap = 0;
  let hole: number | undefined;
  for (const group of plot.children) {
    const type = TYPES[group.name];
    if (!type) continue;
    const grouping = val(group, 'grouping');
    const stack = grouping === 'stacked' ? 'stacked' : grouping === 'percentStacked' ? 'percent' : undefined;
    if (type === 'bar') {
      horizontal = val(group, 'barDir') === 'bar';
      gap = number(val(group, 'gapWidth')) ?? 150;
      overlap = number(val(group, 'overlap')) ?? (stack ? 100 : 0);
    }
    if (type === 'doughnut') hole = number(val(group, 'holeSize')) ?? 50;
    const axisIds = all(group, 'axId')
      .map((a) => a.attrs.val)
      .join(' ');
    const byPoint = type === 'pie' || type === 'doughnut' || (flag(group, 'varyColors') && all(group, 'ser').length === 1);
    for (const ser of all(group, 'ser')) {
      if (raws.length >= MAX_SERIES) {
        truncated = true;
        break;
      }
      const index = number(val(ser, 'idx')) ?? raws.length;
      const xy = type === 'scatter' || type === 'bubble';
      const cat = points(child(ser, xy ? 'xVal' : 'cat'), read);
      const data = points(child(ser, xy ? 'yVal' : 'val'), read);
      if (data.values.length > MAX_POINTS) truncated = true;
      const values = numbers(data.values).slice(0, MAX_POINTS);
      if (!xy && cat.values.length > categories.length) {
        categories = cat.values.slice(0, MAX_POINTS);
        categoryFormat = cat.format;
      }
      const spPr = child(ser, 'spPr');
      const marker = val(ser, 'marker', 'symbol');
      // 塗りなし(滝グラフの土台など)は、塗る形の系列では描かない
      const painted = type === 'bar' || type === 'area' || type === 'pie' || type === 'doughnut';
      const fillOf = (node: XmlNode | undefined): string | undefined => (painted && child(node, 'noFill') ? 'none' : colorOf(node));
      const series: ChartSeries = {
        type,
        name: text(child(ser, 'tx'), read) ?? `系列${index + 1}`,
        color: fillOf(spPr) ?? colorOf(child(ser, 'marker', 'spPr')) ?? accent(index),
        values,
        axis: 0,
        ...(stack ? { stack } : {}),
      };
      if (byPoint || all(ser, 'dPt').length) {
        const own = new Map(all(ser, 'dPt').map((p) => [Number(val(p, 'idx')), fillOf(child(p, 'spPr'))]));
        series.colors = values.map((_, i) => own.get(i) ?? (byPoint ? accent(i) : series.color));
        if (byPoint) series.varied = true;
      }
      if (xy) {
        // x が文字のときは、順番を x にする
        const x = numbers(cat.values).slice(0, values.length);
        series.x = x.some((v) => v !== null) ? x : values.map((_, i) => i + 1);
      }
      if (type === 'bubble') series.sizes = numbers(points(child(ser, 'bubbleSize'), read).values).slice(0, values.length);
      const lineHidden = !!child(spPr, 'ln', 'noFill');
      if (type === 'scatter') {
        const style = val(group, 'scatterStyle') ?? 'marker';
        if (lineHidden || style === 'none') series.noLine = true;
        if (marker !== 'none') series.markers = true;
        if (flag(ser, 'smooth')) series.smooth = true;
      }
      if (type === 'line' || type === 'radar') {
        if (lineHidden) series.noLine = true;
        const shown = type === 'line' ? flag(group, 'marker') : val(group, 'radarStyle') === 'marker';
        if (marker ? marker !== 'none' : shown) series.markers = true;
        if (type === 'line' && flag(ser, 'smooth')) series.smooth = true;
        if (val(group, 'radarStyle') === 'filled') series.filled = true;
      }
      const spec = labelSpec(child(ser, 'dLbls') ?? child(group, 'dLbls'));
      if (spec) {
        const total = values.reduce<number>((s, v) => s + Math.abs(v ?? 0), 0);
        series.labels = values.map((v, i) => {
          if (v === null) return null;
          const parts = [
            spec.series ? series.name : '',
            spec.category ? String(cat.values[i] ?? i + 1) : '',
            spec.value ? formatNumber(v, spec.format ?? data.format) : '',
            spec.percent && total ? formatNumber(Math.abs(v) / total, '0%') : '',
          ];
          return parts.filter(Boolean).join(', ');
        });
      }
      const xs = series.x ?? values.map((_, i) => i + 1);
      const pairs = values.flatMap((v, i): Array<[number, number]> => (v === null || xs[i] === null ? [] : [[xs[i]!, v]]));
      const trends = all(ser, 'trendline').flatMap((line): ChartTrend[] => {
        const result = trend(pairs, {
          type: (val(line, 'trendlineType') ?? 'linear') as TrendType,
          order: number(val(line, 'order')),
          period: number(val(line, 'period')),
          forward: number(val(line, 'forward')),
          backward: number(val(line, 'backward')),
          intercept: number(val(line, 'intercept')),
          equation: flag(line, 'dispEq'),
          rSquared: flag(line, 'dispRSqr'),
        });
        if (!result) return [];
        const dash = val(child(line, 'spPr', 'ln'), 'prstDash');
        return [{ ...result, color: colorOf(child(line, 'spPr')) ?? series.color, ...(dash !== 'solid' ? { dashed: true as const } : {}) }];
      });
      if (trends.length) series.trends = trends;
      const bars = all(ser, 'errBars').flatMap((bar): ChartErrorBars[] => {
        const dir = val(bar, 'errDir') === 'x' && xy ? 'x' : 'y';
        const kind = (val(bar, 'errValType') ?? 'fixedVal') as ErrorSpec['type'];
        const target = dir === 'x' ? xs : values;
        const ranges = errorRanges(target, {
          side: (val(bar, 'errBarType') ?? 'both') as ErrorSpec['side'],
          type: kind,
          value: number(val(bar, 'val')),
          ...(kind === 'cust' ? { plus: numbers(points(child(bar, 'plus'), read).values), minus: numbers(points(child(bar, 'minus'), read).values) } : {}),
        });
        return [
          {
            dir,
            color: colorOf(child(bar, 'spPr')) ?? '#404040',
            ...(flag(bar, 'noEndCap') ? { noCap: true as const } : {}),
            ranges,
          },
        ];
      });
      if (bars.length) series.errorBars = bars;
      raws.push({ series, order: number(val(ser, 'order')) ?? raws.length, axisIds, format: data.format });
    }
  }
  if (!raws.length || !raws.some((r) => r.series.values.some((v) => v !== null))) return undefined;
  raws.sort((a, b) => a.order - b.order);

  const axisNodes = plot.children.filter((c) => /^(valAx|catAx|dateAx|serAx)$/.test(c.name));
  const axisById = new Map(axisNodes.map((a) => [val(a, 'axId') ?? '', a]));
  const groups = [
    ...new Set(
      plot.children
        .filter((c) => TYPES[c.name])
        .map((c) =>
          all(c, 'axId')
            .map((a) => a.attrs.val)
            .join(' '),
        ),
    ),
  ].filter((ids) => raws.some((r) => r.axisIds === ids));
  for (const r of raws) r.series.axis = groups.indexOf(r.axisIds) > 0 ? 1 : 0;
  const xy = raws.every((r) => r.series.x);
  const [firstId, secondId = ''] = groups[0].split(' ');
  const first = axisById.get(firstId);
  const categoryNode = first?.name === 'valAx' && !xy ? axisById.get(secondId) : first;

  const length = Math.max(categories.length, ...raws.map((r) => r.series.values.length));
  const labels = Array.from({ length }, (_, i) => {
    const c = categories[i];
    return typeof c === 'number' ? formatNumber(c, categoryFormat) : (c ?? String(i + 1));
  });

  const view: ChartView = { categories: xy ? [] : labels, axes: [], series: raws.map((r) => r.series), gap, overlap };
  const radial = raws.every((r) => r.series.type === 'pie' || r.series.type === 'doughnut');
  if (!radial) {
    for (const side of [0, 1] as const) {
      const members = raws.filter((r) => r.series.axis === side);
      if (!members.length) continue;
      const ids = members[0].axisIds.split(' ');
      // 値の軸は、散布図では 2 つ目の軸、ほかでは値の軸(valAx)
      const node = xy ? axisById.get(ids[1] ?? '') : ids.map((id) => axisById.get(id)).find((a) => a?.name === 'valAx');
      const percent = members.every((r) => r.series.stack === 'percent');
      const values: number[] = [];
      // 積み上げは、項目ごとの正・負の合計を軸の範囲にする
      const sums = new Map<string, number>();
      for (const { series } of members) {
        series.values.forEach((v, i) => {
          if (v === null) return;
          let base = 0;
          if (series.stack) {
            const key = `${series.type}:${i}:${v < 0}`;
            base = sums.get(key) ?? 0;
            sums.set(key, base + v);
          }
          values.push(base + v);
          for (const bar of series.errorBars ?? []) {
            const range = bar.dir === 'y' ? bar.ranges[i] : null;
            if (range) values.push(base + range[0], base + range[1]);
          }
        });
        for (const line of series.trends ?? []) values.push(...line.points.map((p) => p[1]));
      }
      const fromZero = members.some((r) => r.series.type === 'bar' || r.series.type === 'area');
      const axis = valueAxis(node, values, fromZero, members[0].format, percent);
      const title = text(child(node, 'title', 'tx'), read);
      view.axes[side] = title ? { ...axis, title } : axis;
    }
  }
  if (xy) {
    const xs = raws.flatMap(({ series }) => [
      ...series.x!.filter((v): v is number => v !== null),
      ...(series.trends ?? []).flatMap((t) => t.points.map((p) => p[0])),
      ...(series.errorBars ?? []).filter((b) => b.dir === 'x').flatMap((b) => b.ranges.flatMap((r) => r ?? [])),
    ]);
    const axis = valueAxis(first, xs, false, categoryFormat, false);
    const title = text(child(first, 'title', 'tx'), read);
    view.xAxis = title ? { ...axis, title } : axis;
  } else {
    const title = text(child(categoryNode, 'title', 'tx'), read);
    if (title) view.categoryTitle = title;
    if (val(categoryNode, 'scaling', 'orientation') === 'maxMin') view.categoryReverse = true;
  }
  const heading = child(chart, 'title');
  if (heading) {
    // 文字の指定がないタイトルは、系列が 1 つならその名前
    const title = text(child(heading, 'tx'), read) ?? (raws.length === 1 ? raws[0].series.name : undefined);
    if (title) view.title = title;
  } else if (!flag(chart, 'autoTitleDeleted') && raws.length === 1 && child(chart, 'autoTitleDeleted')) view.title = raws[0].series.name;
  const legend = child(chart, 'legend');
  if (legend) {
    const at = val(legend, 'legendPos') ?? 'r';
    view.legend = at === 'l' || at === 't' || at === 'b' ? at : 'r';
  }
  if (horizontal) view.horizontal = true;
  if (hole !== undefined) view.hole = Math.min(90, Math.max(10, hole));
  if (truncated) view.truncated = true;
  return view;
}
