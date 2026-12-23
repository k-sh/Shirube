import type { ChartAxis, ChartSeries, ChartView } from '../core/models';

/** グラフの SVG に並べる要素 */
export type ChartItem =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill: string; title?: string }
  | { t: 'path'; d: string; fill: string; stroke: string; width?: number; dash?: string; opacity?: number; title?: string }
  | { t: 'circle'; x: number; y: number; r: number; fill: string; opacity?: number; title?: string }
  | { t: 'text'; x: number; y: number; text: string; anchor: 'start' | 'middle' | 'end'; fill?: string; bold?: true; size?: number; rotate?: boolean };

interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const COLOR = /^#[0-9a-f]{6}$/i;
const GRID = '#d9d9d9';
const AXIS = '#8c8c8c';
const INK = '#404040';
const LINE = 16;

const safe = (color: string | undefined): string => (color && (color === 'none' || COLOR.test(color)) ? color : '#808080');
const round = (v: number): number => Math.round(v * 10) / 10;
/**
 * 文字の幅を見積もる(全角は半角の約 2 倍)。
 *
 * @param s - 文字
 * @returns 幅(px)
 */
const textWidth = (s: string): number => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0xff ? 11 : 6.2), 0);
const longest = (list: string[]): number => list.reduce((w, s) => Math.max(w, textWidth(s)), 0);
const clip = (s: string, width: number): string => {
  if (textWidth(s) <= width) return s;
  let out = '';
  for (const c of s) {
    if (textWidth(`${out}${c}…`) > width) break;
    out += c;
  }
  return `${out}…`;
};

/**
 * 直線の要素を作る。
 *
 * @param x1 - 始点
 * @param y1 - 始点
 * @param x2 - 終点
 * @param y2 - 終点
 * @param stroke - 色
 * @param width - 太さ
 * @param dash - 破線の指定
 * @returns 要素
 */
const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1, dash?: string): ChartItem => ({
  t: 'path',
  d: `M${round(x1)} ${round(y1)}L${round(x2)} ${round(y2)}`,
  fill: 'none',
  stroke,
  width,
  ...(dash ? { dash } : {}),
});

/**
 * 値を軸の上の位置(0〜1)にする。
 *
 * @param axis - 軸
 * @param value - 値
 * @returns 位置。軸の外の値は端にそろえる
 */
export function ratio(axis: ChartAxis, value: number): number {
  const at = (v: number): number => (axis.log ? Math.log(Math.max(v, axis.min)) : v);
  const r = Math.max(0, Math.min(1, (at(value) - at(axis.min)) / (at(axis.max) - at(axis.min) || 1)));
  return axis.reverse ? 1 - r : r;
}

/**
 * 値の説明(マウスを重ねると出る)を作る。
 *
 * @param chart - グラフ
 * @param s - 系列
 * @param i - 点の番号
 * @returns 「系列名 / 項目名: 値」
 */
const tip = (chart: ChartView, s: ChartSeries, i: number): string => `${s.name} / ${chart.categories[i] ?? s.x?.[i] ?? i + 1}: ${s.values[i]}`;

/**
 * 凡例を置き、残りの範囲を返す。
 *
 * @param chart - グラフ
 * @param area - 使える範囲
 * @param items - 追加する先
 * @returns 凡例を除いた範囲
 */
function legend(chart: ChartView, area: Area, items: ChartItem[]): Area {
  if (!chart.legend) return area;
  const first = chart.series[0];
  // 点ごとに色が違う系列が 1 つだけなら、項目を凡例にする
  const byPoint = chart.series.length === 1 && !!first.varied;
  const entries = byPoint
    ? chart.categories.map((name, i) => ({ name, color: safe(first.colors?.[i] ?? first.color) }))
    : chart.series.map((s) => ({ name: s.name, color: safe(s.color) }));
  const put = (x: number, y: number, e: { name: string; color: string }, width: number): void => {
    items.push({ t: 'rect', x: round(x), y: round(y - 8), w: 9, h: 9, fill: e.color });
    items.push({ t: 'text', x: round(x + 13), y: round(y), text: clip(e.name, width - 16), anchor: 'start' });
  };
  const widths = entries.map((e) => textWidth(e.name) + 24);
  if (chart.legend === 'r' || chart.legend === 'l') {
    const width = Math.min(
      (area.right - area.left) * 0.35,
      widths.reduce((a, b) => Math.max(a, b), 0),
    );
    const x = chart.legend === 'r' ? area.right - width : area.left;
    const shown = entries.slice(0, Math.max(1, Math.floor((area.bottom - area.top) / LINE)));
    const top = (area.top + area.bottom - shown.length * LINE) / 2 + 12;
    shown.forEach((e, i) => put(x, top + i * LINE, e, width));
    return chart.legend === 'r' ? { ...area, right: x - 6 } : { ...area, left: x + width + 6 };
  }
  const total = area.right - area.left;
  const rows: Array<Array<{ name: string; color: string; width: number }>> = [[]];
  let used = 0;
  entries.forEach((e, i) => {
    const width = Math.min(widths[i], total);
    if (used + width > total && rows[rows.length - 1].length) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push({ ...e, width });
    used += width;
  });
  const shown = rows.slice(0, 4);
  const top = chart.legend === 't' ? area.top + 12 : area.bottom - shown.length * LINE + 12;
  shown.forEach((row, i) => {
    let x = (area.left + area.right - row.reduce((s, e) => s + e.width, 0)) / 2;
    for (const e of row) {
      put(x, top + i * LINE, e, e.width);
      x += e.width;
    }
  });
  const height = shown.length * LINE + 4;
  return chart.legend === 't' ? { ...area, top: area.top + height } : { ...area, bottom: area.bottom - height };
}

/**
 * 扇形(ドーナツは輪の一部)の道筋を作る。
 *
 * @param cx - 中心
 * @param cy - 中心
 * @param r - 外側の半径
 * @param inner - 内側の半径
 * @param from - 始まりの角度(12 時から時計回り)
 * @param to - 終わりの角度
 * @returns 道筋
 */
function sector(cx: number, cy: number, r: number, inner: number, from: number, to: number): string {
  // 1 周ちょうどの円弧は描けないため、わずかに手前で閉じる
  const end = Math.min(to, from + Math.PI * 2 - 0.0001);
  const at = (radius: number, a: number): string => `${round(cx + radius * Math.sin(a))} ${round(cy - radius * Math.cos(a))}`;
  const large = end - from > Math.PI ? 1 : 0;
  const outer = `M${at(r, from)}A${round(r)} ${round(r)} 0 ${large} 1 ${at(r, end)}`;
  return inner > 0 ? `${outer}L${at(inner, end)}A${round(inner)} ${round(inner)} 0 ${large} 0 ${at(inner, from)}Z` : `${outer}L${at(0, 0)}Z`;
}

function radial(chart: ChartView, area: Area, items: ChartItem[]): void {
  const cx = (area.left + area.right) / 2;
  const cy = (area.top + area.bottom) / 2;
  const r = Math.max(0, Math.min(area.right - area.left, area.bottom - area.top) / 2 - 4);
  const doughnut = chart.series[0].type === 'doughnut';
  const rings = doughnut ? chart.series : chart.series.slice(0, 1);
  const hole = doughnut ? (r * (chart.hole ?? 50)) / 100 : 0;
  const thickness = (r - hole) / rings.length;
  rings.forEach((s, ring) => {
    const total = s.values.reduce<number>((sum, v) => sum + Math.abs(v ?? 0), 0);
    let angle = 0;
    s.values.forEach((v, i) => {
      if (!v || !total) return;
      const to = angle + (Math.abs(v) / total) * Math.PI * 2;
      const inner = hole + thickness * ring;
      const outer = doughnut ? inner + thickness : r;
      items.push({ t: 'path', d: sector(cx, cy, outer, inner, angle, to), fill: safe(s.colors?.[i] ?? s.color), stroke: '#ffffff', title: tip(chart, s, i) });
      const label = s.labels?.[i];
      if (label) {
        const mid = (angle + to) / 2;
        const at = doughnut ? (inner + outer) / 2 : r * 0.65;
        items.push({
          t: 'text',
          x: round(cx + at * Math.sin(mid)),
          y: round(cy - at * Math.cos(mid) + 4),
          text: label,
          anchor: 'middle',
          fill: '#ffffff',
          bold: true,
        });
      }
      angle = to;
    });
  });
}

function radar(chart: ChartView, area: Area, items: ChartItem[]): void {
  const axis = chart.axes[0];
  const cx = (area.left + area.right) / 2;
  const cy = (area.top + area.bottom) / 2;
  const r = Math.max(0, Math.min(area.right - area.left, area.bottom - area.top) / 2 - LINE);
  const n = chart.categories.length;
  const at = (i: number, radius: number): [number, number] => [cx + radius * Math.sin((i / n) * Math.PI * 2), cy - radius * Math.cos((i / n) * Math.PI * 2)];
  const polygon = (list: Array<[number, number]>): string => `M${list.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;
  for (const tick of axis.ticks) {
    const radius = r * ratio(axis, tick.value);
    items.push({ t: 'path', d: polygon(chart.categories.map((_, i) => at(i, radius))), fill: 'none', stroke: GRID });
    if (!axis.hidden) items.push({ t: 'text', x: round(cx - 4), y: round(cy - radius + 4), text: tick.label, anchor: 'end' });
  }
  chart.categories.forEach((name, i) => {
    const [x, y] = at(i, r + 10);
    items.push(line(cx, cy, ...at(i, r), GRID));
    items.push({ t: 'text', x: round(x), y: round(y + 4), text: name, anchor: Math.abs(x - cx) < 2 ? 'middle' : x > cx ? 'start' : 'end' });
  });
  for (const s of chart.series) {
    const list = s.values.map((v, i) => at(i, r * ratio(axis, v ?? axis.min)));
    items.push({
      t: 'path',
      d: polygon(list),
      fill: s.filled ? safe(s.color) : 'none',
      stroke: safe(s.color),
      width: 2,
      ...(s.filled ? { opacity: 0.5 } : {}),
    });
    list.forEach(([x, y], i) => {
      if (s.values[i] !== null)
        items.push({
          t: 'circle',
          x: round(x),
          y: round(y),
          r: s.markers ? 3.5 : 6,
          fill: safe(s.color),
          ...(s.markers ? {} : { opacity: 0 }),
          title: tip(chart, s, i),
        });
    });
  }
}

/** 点ごとの位置と、積み上げの下の値 */
interface Plotted {
  series: ChartSeries;
  base: number[];
  value: Array<number | null>;
  /** 100% 積み上げで値に掛けた割合(誤差範囲にも掛ける) */
  scale: number[];
}

/**
 * 積み上げを反映して、点ごとの値と下の値を決める。
 *
 * @param series - 系列
 * @returns 系列ごとの値と下の値
 */
export function stacked(series: ChartSeries[]): Plotted[] {
  const key = (s: ChartSeries): string => `${s.axis}:${s.type}`;
  const totals = new Map<string, number>();
  for (const s of series) {
    if (s.stack !== 'percent') continue;
    s.values.forEach((v, i) => totals.set(`${key(s)}:${i}`, (totals.get(`${key(s)}:${i}`) ?? 0) + Math.abs(v ?? 0)));
  }
  const sums = new Map<string, number>();
  return series.map((s) => {
    const base: number[] = [];
    const scale = s.values.map((_, i) => (s.stack === 'percent' ? 1 / (totals.get(`${key(s)}:${i}`) || 1) : 1));
    const value = s.values.map((raw, i) => {
      const v = raw === null ? raw : raw * scale[i];
      if (!s.stack) return v;
      // 棒は正と負を別々に積み、折れ線と面はそのまま足し上げる
      const at = `${key(s)}:${i}:${s.type === 'bar' && (v ?? 0) < 0}`;
      const before = sums.get(at) ?? 0;
      base[i] = before;
      sums.set(at, before + (v ?? 0));
      return v === null ? null : before + v;
    });
    return { series: s, base, value, scale };
  });
}

/**
 * 曲線の道筋を作る。
 *
 * @param list - 点
 * @param smooth - なめらかにする
 * @returns 道筋(先頭の M を含む)
 */
function curve(list: Array<[number, number]>, smooth?: boolean): string {
  const p = (xy: [number, number]): string => `${round(xy[0])} ${round(xy[1])}`;
  return list
    .map((point, i) => {
      if (!i) return `M${p(point)}`;
      if (!smooth) return `L${p(point)}`;
      const before = list[i - 2] ?? list[i - 1];
      const from = list[i - 1];
      const after = list[i + 1] ?? point;
      const c1: [number, number] = [from[0] + (point[0] - before[0]) / 6, from[1] + (point[1] - before[1]) / 6];
      const c2: [number, number] = [point[0] - (after[0] - from[0]) / 6, point[1] - (after[1] - from[1]) / 6];
      return `C${p(c1)} ${p(c2)} ${p(point)}`;
    })
    .join('');
}

function cartesian(chart: ChartView, area: Area, items: ChartItem[]): void {
  const horizontal = !!chart.horizontal;
  const [primary, secondary] = [chart.axes[0] ?? chart.axes[1], chart.axes[0] ? chart.axes[1] : undefined];
  const xAxis = chart.xAxis;
  const categories = Math.max(1, chart.categories.length);
  // 近似曲線が項目の前後に伸びる分は、Excel と同じく枠を足す
  const trendXs = xAxis ? [] : chart.series.flatMap((s) => s.trends ?? []).flatMap((t) => t.points.map((p) => p[0]));
  const before = Math.ceil(trendXs.reduce((m, x) => Math.max(m, 1 - x), 0));
  const count = categories + before + Math.ceil(trendXs.reduce((m, x) => Math.max(m, x - categories), 0));
  const shown = (axis: ChartAxis | undefined): string[] => (axis && !axis.hidden ? axis.ticks.map((t) => t.label) : []);
  const categoryWidth = Math.min((area.right - area.left) * 0.3, longest(chart.categories));
  // 軸の目盛りと題の分を空ける
  const plot: Area = {
    left: area.left + (horizontal ? categoryWidth + 8 : longest(shown(primary)) + 8) + ((horizontal ? chart.categoryTitle : primary.title) ? LINE : 0),
    right: area.right - (secondary && !horizontal ? longest(shown(secondary)) + 8 + (secondary.title ? LINE : 0) : 10),
    top: area.top + 6,
    bottom: area.bottom - LINE - ((horizontal ? primary.title : (chart.categoryTitle ?? xAxis?.title)) ? LINE : 0),
  };
  const width = Math.max(1, plot.right - plot.left);
  const height = Math.max(1, plot.bottom - plot.top);
  const band = (horizontal ? height : width) / count;
  // 横棒は、Excel と同じく最初の項目を下に置く
  const flip = horizontal !== !!chart.categoryReverse;
  /**
   * 項目の番号から位置を決める。
   *
   * @param x - 項目の番号(1 始まり。小数は間)
   * @returns 位置(px)
   */
  const position = (x: number): number => {
    const from = (x - 1 + before) * band + band / 2;
    const at = flip ? count * band - from : from;
    return horizontal ? plot.top + at : plot.left + at;
  };
  const slot = (i: number): number => position(i + 1);
  const valueAt = (axis: ChartAxis, v: number): number => (horizontal ? plot.left + ratio(axis, v) * width : plot.bottom - ratio(axis, v) * height);
  const xAt = (x: number): number => (xAxis ? plot.left + ratio(xAxis, x) * width : position(x));

  for (const tick of primary.ticks) {
    const at = valueAt(primary, tick.value);
    if (primary.grid) items.push(horizontal ? line(at, plot.top, at, plot.bottom, GRID) : line(plot.left, at, plot.right, at, GRID));
    if (primary.hidden) continue;
    items.push(
      horizontal
        ? { t: 'text', x: round(at), y: round(plot.bottom + 13), text: tick.label, anchor: 'middle' }
        : { t: 'text', x: round(plot.left - 5), y: round(at + 4), text: tick.label, anchor: 'end' },
    );
  }
  if (secondary && !secondary.hidden && !horizontal) {
    for (const tick of secondary.ticks)
      items.push({ t: 'text', x: round(plot.right + 5), y: round(valueAt(secondary, tick.value) + 4), text: tick.label, anchor: 'start' });
  }
  if (xAxis) {
    for (const tick of xAxis.ticks) {
      const at = xAt(tick.value);
      if (xAxis.grid) items.push(line(at, plot.top, at, plot.bottom, GRID));
      if (!xAxis.hidden) items.push({ t: 'text', x: round(at), y: round(plot.bottom + 13), text: tick.label, anchor: 'middle' });
    }
  } else {
    // 項目の名前が重ならないように、間引いて出す
    const room = horizontal ? LINE : Math.min(longest(chart.categories), 80) + 6;
    const every = Math.max(1, Math.ceil(room / band));
    chart.categories.forEach((name, i) => {
      if (i % every) return;
      items.push(
        horizontal
          ? { t: 'text', x: round(plot.left - 5), y: round(slot(i) + 4), text: clip(name, categoryWidth), anchor: 'end' }
          : { t: 'text', x: round(slot(i)), y: round(plot.bottom + 13), text: clip(name, band * every - 4), anchor: 'middle' },
      );
    });
  }

  const plotted = stacked(chart.series);
  const axisOf = (s: ChartSeries): ChartAxis => chart.axes[s.axis]!;
  const zero = (axis: ChartAxis): number => Math.max(axis.min, Math.min(axis.max, 0));
  // 面 → 棒 → 線と点の順に重ねる
  for (const { series: s, base, value } of plotted) {
    if (s.type !== 'area') continue;
    const axis = axisOf(s);
    const upper = value.map((v, i): [number, number] => [slot(i), valueAt(axis, v ?? base[i] ?? zero(axis))]);
    const lower = value.map((_, i): [number, number] => [slot(i), valueAt(axis, s.stack ? base[i] : zero(axis))]).reverse();
    items.push({ t: 'path', d: `${curve(upper)}${curve(lower).replace('M', 'L')}Z`, fill: safe(s.color), stroke: 'none', title: s.name });
  }
  const bars = plotted.filter((p) => p.series.type === 'bar');
  const slots = [...new Set(bars.map(({ series: s }, i) => (s.stack ? `stack${s.axis}` : `bar${i}`)))];
  const overlap = chart.overlap / 100;
  const thickness = band / Math.max(0.1, slots.length - (slots.length - 1) * overlap + chart.gap / 100);
  const span = thickness * (slots.length - (slots.length - 1) * overlap);
  bars.forEach(({ series: s, base, value }, n) => {
    const axis = axisOf(s);
    const at = slots.indexOf(s.stack ? `stack${s.axis}` : `bar${n}`);
    value.forEach((v, i) => {
      if (v === null) return;
      // 横棒は系列も下から並べる
      const order = horizontal && !chart.categoryReverse ? slots.length - 1 - at : at;
      const start = slot(i) - span / 2 + order * thickness * (1 - overlap);
      const from = valueAt(axis, s.stack ? base[i] : zero(axis));
      const to = valueAt(axis, v);
      const [low, size] = [Math.min(from, to), Math.abs(to - from)];
      items.push({
        t: 'rect',
        ...(horizontal
          ? { x: round(low), y: round(start), w: round(size), h: round(thickness) }
          : { x: round(start), y: round(low), w: round(thickness), h: round(size) }),
        fill: safe(s.colors?.[i] ?? s.color),
        title: tip(chart, s, i),
      });
      const label = s.labels?.[i];
      if (!label) return;
      const middle = start + thickness / 2;
      items.push(
        s.stack
          ? {
              t: 'text',
              x: round(horizontal ? (from + to) / 2 : middle),
              y: round((horizontal ? middle : (from + to) / 2) + 4),
              text: label,
              anchor: 'middle',
              fill: '#ffffff',
            }
          : horizontal
            ? { t: 'text', x: round(to + 3), y: round(middle + 4), text: label, anchor: 'start' }
            : { t: 'text', x: round(middle), y: round(Math.min(from, to) - 3), text: label, anchor: 'middle' },
      );
    });
  });

  const sizes = chart.series.flatMap((s) => s.sizes ?? []).reduce<number>((m, v) => Math.max(m, v ?? 0), 0);
  for (const { series: s, base, value, scale } of plotted) {
    const axis = axisOf(s);
    // 点の位置(横棒の上の線は扱わない)
    const xs = value.map((_, i) => (s.x ? (s.x[i] === null ? null : xAt(s.x[i]!)) : slot(i)));
    const at = value.map((v, i): [number, number] | null => (v === null || xs[i] === null ? null : [xs[i]!, valueAt(axis, v)]));
    if (s.type === 'line' || s.type === 'scatter') {
      if (!s.noLine) {
        const runs: Array<Array<[number, number]>> = [[]];
        for (const p of at)
          if (p) runs[runs.length - 1].push(p);
          else runs.push([]);
        for (const run of runs) if (run.length > 1) items.push({ t: 'path', d: curve(run, s.smooth), fill: 'none', stroke: safe(s.color), width: 2 });
      }
      at.forEach((p, i) => {
        if (!p) return;
        items.push({
          t: 'circle',
          x: round(p[0]),
          y: round(p[1]),
          r: s.markers ? 3.5 : 6,
          fill: safe(s.colors?.[i] ?? s.color),
          ...(s.markers ? {} : { opacity: 0 }),
          title: tip(chart, s, i),
        });
      });
    }
    if (s.type === 'bubble') {
      at.forEach((p, i) => {
        const size = s.sizes?.[i] ?? 0;
        if (p && size > 0)
          items.push({
            t: 'circle',
            x: round(p[0]),
            y: round(p[1]),
            r: round(Math.sqrt(size / sizes) * Math.min(width, height) * 0.12),
            fill: safe(s.colors?.[i] ?? s.color),
            opacity: 0.7,
            title: `${tip(chart, s, i)} (${size})`,
          });
      });
    }
    if (s.type !== 'bar' && s.type !== 'area') {
      at.forEach((p, i) => {
        const label = s.labels?.[i];
        if (p && label) items.push({ t: 'text', x: round(p[0]), y: round(p[1] - 7), text: label, anchor: 'middle' });
      });
    }
    for (const bar of s.errorBars ?? []) {
      // 棒の上の誤差範囲は、その系列の棒の中央に置く
      const barIndex = bars.findIndex((b) => b.series === s);
      bar.ranges.forEach((range, i) => {
        if (!range || value[i] === null) return;
        const cap = (x: number, y: number, vertical: boolean): void => {
          if (!bar.noCap) items.push(vertical ? line(x, y - 4, x, y + 4, safe(bar.color)) : line(x - 4, y, x + 4, y, safe(bar.color)));
        };
        if (bar.dir === 'x') {
          const y = valueAt(axis, value[i]!);
          const [a, b] = [xAt(range[0]), xAt(range[1])];
          items.push(line(a, y, b, y, safe(bar.color)));
          cap(a, y, true);
          cap(b, y, true);
          return;
        }
        let center = xs[i];
        if (barIndex >= 0) {
          const slotAt = slots.indexOf(s.stack ? `stack${s.axis}` : `bar${barIndex}`);
          const order = horizontal && !chart.categoryReverse ? slots.length - 1 - slotAt : slotAt;
          center = slot(i) - span / 2 + order * thickness * (1 - overlap) + thickness / 2;
        }
        if (center === null) return;
        const offset = s.stack ? (base[i] ?? 0) : 0;
        const [a, b] = [valueAt(axis, offset + range[0] * scale[i]), valueAt(axis, offset + range[1] * scale[i])];
        if (horizontal) {
          items.push(line(a, center, b, center, safe(bar.color)));
          cap(a, center, true);
          cap(b, center, true);
        } else {
          items.push(line(center, a, center, b, safe(bar.color)));
          cap(center, a, false);
          cap(center, b, false);
        }
      });
    }
    for (const trend of s.trends ?? []) {
      const list = trend.points.map(([x, y]): [number, number] => (horizontal ? [valueAt(axis, y), position(x)] : [xAt(x), valueAt(axis, y)]));
      items.push({
        t: 'path',
        d: curve(list),
        fill: 'none',
        stroke: safe(trend.color),
        width: 1.5,
        ...(trend.dashed ? { dash: '4 3' } : {}),
        title: `近似曲線 (${s.name})`,
      });
      const end = list[list.length - 1];
      // 数式と R² は、点と重なりにくいように曲線の終わりの上に置く
      const texts = trend.label?.split('\n') ?? [];
      const labelTop = Math.max(plot.top + 10, end[1] - 10 - (texts.length - 1) * 13);
      texts.forEach((text, i) => items.push({ t: 'text', x: round(Math.min(end[0], plot.right)), y: round(labelTop + i * 13), text, anchor: 'end' }));
    }
  }

  items.push(line(plot.left, plot.bottom, plot.right, plot.bottom, AXIS));
  if (horizontal) items.push(line(plot.left, plot.top, plot.left, plot.bottom, AXIS));
  const bottomTitle = horizontal ? primary.title : (chart.categoryTitle ?? xAxis?.title);
  const leftTitle = horizontal ? chart.categoryTitle : primary.title;
  if (bottomTitle) items.push({ t: 'text', x: round((plot.left + plot.right) / 2), y: round(area.bottom - 3), text: bottomTitle, anchor: 'middle' });
  const side = (x: number, text: string): void =>
    void items.push({ t: 'text', x: round(x), y: round((plot.top + plot.bottom) / 2), text, anchor: 'middle', rotate: true });
  if (leftTitle) side(area.left + 11, leftTitle);
  if (secondary?.title) side(area.right - 4, secondary.title);
}

/**
 * グラフを SVG の要素の並びにする。
 *
 * @param chart - グラフ
 * @param width - 幅(px)
 * @param height - 高さ(px)
 * @returns 要素
 */
export function layoutChart(chart: ChartView, width: number, height: number): ChartItem[] {
  const items: ChartItem[] = [];
  let area: Area = { left: 8, top: 6, right: width - 8, bottom: height - 6 };
  if (chart.title) {
    items.push({ t: 'text', x: round(width / 2), y: round(area.top + 14), text: clip(chart.title, width - 16), anchor: 'middle', bold: true, size: 14 });
    area = { ...area, top: area.top + 22 };
  }
  area = legend(chart, area, items);
  const type = chart.series[0].type;
  if (type === 'pie' || type === 'doughnut') radial(chart, area, items);
  else if (type === 'radar') radar(chart, area, items);
  else cartesian(chart, area, items);
  if (chart.truncated) items.push({ t: 'text', x: round(width - 4), y: round(height - 3), text: '一部を省略', anchor: 'end', fill: INK });
  return items;
}
