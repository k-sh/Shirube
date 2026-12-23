import { TestBed } from '@angular/core/testing';
import type { ChartAxis, ChartSeries, ChartView } from '../core/models';
import { layoutChart, ratio, stacked, type ChartItem } from './excel-chart-layout';
import { ExcelShapeComponent } from './excel-shape.component';

const axis = (min: number, max: number, extra: Partial<ChartAxis> = {}): ChartAxis => ({
  min,
  max,
  ticks: [min, max].map((value) => ({ value, label: String(value) })),
  ...extra,
});
const series = (type: ChartSeries['type'], values: Array<number | null>, extra: Partial<ChartSeries> = {}): ChartSeries => ({
  type,
  name: `${type}系列`,
  color: '#112233',
  values,
  axis: 0,
  ...extra,
});
const chart = (list: ChartSeries[], extra: Partial<ChartView> = {}): ChartView => ({
  categories: ['a', 'b', 'c'],
  axes: [axis(0, 10, { grid: true })],
  series: list,
  gap: 150,
  overlap: 0,
  ...extra,
});
const texts = (items: ChartItem[]): string[] => items.flatMap((i) => (i.t === 'text' ? [i.text] : []));
const rects = (items: ChartItem[]) => items.flatMap((i) => (i.t === 'rect' && i.title ? [i] : []));
const circles = (items: ChartItem[]) => items.flatMap((i) => (i.t === 'circle' ? [i] : []));
const paths = (items: ChartItem[]) => items.flatMap((i) => (i.t === 'path' ? [i] : []));
const finite = (items: ChartItem[]): boolean => !JSON.stringify(items).match(/NaN|null|Infinity/);

describe('グラフの配置(要件 13.11)', () => {
  it('軸の上の位置: 逆順・対数・範囲の外・幅のない軸', () => {
    expect(ratio(axis(0, 10), 5)).toBe(0.5);
    expect(ratio(axis(0, 10, { reverse: true }), 2)).toBe(0.8);
    expect(ratio(axis(0, 10), 20)).toBe(1);
    expect(ratio(axis(1, 100, { log: true }), 10)).toBeCloseTo(0.5);
    expect(ratio(axis(5, 5), 5)).toBe(0);
  });

  it('積み上げは正と負を別に積み、100% は割合にする', () => {
    const [a, b] = stacked([series('bar', [1, -1, null], { stack: 'stacked' }), series('bar', [3, -3, 2], { stack: 'stacked' })]);
    expect([a.value, b.value, b.base]).toEqual([
      [1, -1, null],
      [4, -4, 2],
      [1, -1, 0],
    ]);
    const [c, d] = stacked([series('line', [1, 0], { stack: 'percent' }), series('line', [3, null], { stack: 'percent' })]);
    expect([c.value, d.value]).toEqual([
      [0.25, 0],
      [1, null],
    ]);
  });

  it('縦棒・折れ線・面・第 2 軸・凡例・題・ラベル', () => {
    const items = layoutChart(
      chart(
        [
          series('area', [1, null, 3]),
          series('bar', [2, 4, null], { labels: ['2', '4', null], colors: ['#ff0000', 'x', '#00ff00'] }),
          series('line', [5, null, 7], { axis: 1, markers: true, labels: ['五', null, '七'], name: '長い名前の系列'.repeat(8) }),
          series('line', [1, 2, 3], { noLine: true, smooth: true }),
        ],
        { title: '題'.repeat(60), legend: 'b', categoryTitle: '月', axes: [axis(0, 10, { title: '件', grid: true }), axis(0, 10, { title: '率' })] },
      ),
      400,
      260,
    );
    expect(finite(items)).toBe(true);
    expect(texts(items)).toEqual(expect.arrayContaining(['a', 'b', 'c', '月', '件', '率', '2', '4', '五', '七']));
    expect(texts(items).some((t) => t.endsWith('…'))).toBe(true);
    expect(rects(items)).toHaveLength(2);
    expect(rects(items)[0].title).toBe('bar系列 / a: 2');
    expect(rects(items)[1].fill).toBe('#808080');
    expect(circles(items)).toHaveLength(5);
  });

  it('横棒の積み上げは、最初の項目を下に置く。逆順の指定と、隠した軸', () => {
    const list = [series('bar', [1, 2, 3], { stack: 'stacked', labels: ['1', '2', '3'] }), series('bar', [1, 2, 3], { stack: 'stacked' })];
    const items = layoutChart(
      chart(list, { horizontal: true, overlap: 100, legend: 't', categoryTitle: '区分', axes: [axis(0, 10, { title: '件' })] }),
      300,
      200,
    );
    const [first, second] = rects(items);
    expect(first.y).toBeGreaterThan(second.y);
    const reversed = layoutChart(chart(list, { horizontal: true, categoryReverse: true, axes: [axis(0, 10, { hidden: true })] }), 300, 200);
    expect(rects(reversed)[0].y).toBeLessThan(rects(reversed)[1].y);
    expect(texts(reversed)).not.toContain('10');
    const clustered = layoutChart(chart([series('bar', [1, 2, 3], { labels: ['x', 'y', 'z'] }), series('bar', [1, 2, 3])], { horizontal: true }), 300, 200);
    expect(rects(clustered)[0].y).toBeGreaterThan(rects(clustered)[3].y);
    expect(texts(clustered)).toContain('x');
    expect(finite(items.concat(reversed, clustered))).toBe(true);
  });

  it('散布図・バブル、近似曲線と誤差範囲', () => {
    const scatter = layoutChart(
      chart(
        [
          series('scatter', [2, 4, null], {
            x: [1, 2, 3],
            markers: true,
            trends: [
              {
                points: [
                  [1, 2],
                  [3, 6],
                ],
                label: 'y = 2x\nR² = 1',
                color: '#000000',
                dashed: true,
              },
            ],
            errorBars: [
              { dir: 'x', color: '#000000', ranges: [[0.5, 1.5], null, null] },
              {
                dir: 'y',
                color: '#000000',
                noCap: true,
                ranges: [
                  [1, 3],
                  [3, 5],
                  [1, 2],
                ],
              },
            ],
          }),
          series('bubble', [1, 1, 1], { x: [1, null, 3], sizes: [4, 4, 0] }),
        ],
        { categories: [], xAxis: axis(0, 4, { grid: true, title: 'x 軸' }) },
      ),
      300,
      200,
    );
    expect(finite(scatter)).toBe(true);
    expect(texts(scatter)).toEqual(expect.arrayContaining(['y = 2x', 'R² = 1', 'x 軸']));
    expect(paths(scatter).some((p) => p.dash === '4 3')).toBe(true);
    // 散布図の 2 点と、大きさのあるバブル 1 つ
    expect(circles(scatter)).toHaveLength(3);
  });

  it('棒の誤差範囲と、縦・横の向き。空の点と軸の外は描かない', () => {
    const bars = [{ dir: 'y' as const, color: '#000000', ranges: [[1, 3], [2, 4], null] as Array<[number, number] | null> }];
    const list = [series('bar', [2, null, 3], { errorBars: bars, stack: 'stacked' }), series('line', [1, 2, 3], { errorBars: bars })];
    const vertical = layoutChart(chart(list, { overlap: 100 }), 300, 200);
    const sideways = layoutChart(
      chart(
        [
          series('bar', [2, 3, 4], {
            errorBars: bars,
            trends: [
              {
                points: [
                  [1, 2],
                  [3, 4],
                ],
                color: '#000000',
              },
            ],
          }),
        ],
        { horizontal: true },
      ),
      300,
      200,
    );
    const none = layoutChart(chart([series('line', [1, 2, 3], { x: [null, null, null], errorBars: bars })], { xAxis: axis(0, 3, { hidden: true }) }), 300, 200);
    expect(finite(vertical.concat(sideways, none))).toBe(true);
    expect(paths(vertical).length).toBeGreaterThan(paths(none).length);
  });

  it('予測の分の枠を足し、逆順は近似曲線も反転する。塗りなし、色分け、100% の誤差範囲', () => {
    const trend = (extra: Partial<ChartView> = {}) =>
      layoutChart(
        chart(
          [
            series('bar', [1, 2, 3], {
              trends: [
                {
                  points: [
                    [0, 0],
                    [5, 10],
                  ],
                  color: '#000000',
                },
              ],
            }),
          ],
          extra,
        ),
        300,
        200,
      );
    const curveOf = (items: ChartItem[]) => paths(items).find((p) => p.title?.startsWith('近似曲線'))!.d;
    const ends = (items: ChartItem[]) =>
      curveOf(items)
        .match(/[\d.]+/g)!
        .map(Number);
    const forward = trend();
    const [x1, , x2] = ends(forward);
    // 端の点は、最初の項目より前と最後の項目より後ろの枠の中央にある
    expect(x1).toBeLessThan(rects(forward)[0].x);
    expect(x2).toBeGreaterThan(rects(forward)[2].x + rects(forward)[2].w);
    const [r1, , r2] = ends(trend({ categoryReverse: true }));
    expect(r1).toBeGreaterThan(r2);
    const hidden = layoutChart(chart([series('bar', [1, 2, 3], { color: 'none' })]), 300, 200);
    expect(rects(hidden)[0].fill).toBe('none');
    const highlighted = layoutChart(chart([series('bar', [1, 2, 3], { colors: ['#112233', '#ff0000', '#112233'] })], { legend: 'b' }), 300, 200);
    expect(texts(highlighted)).toContain('bar系列');
    const bars = [{ dir: 'y' as const, color: '#000001', noCap: true as const, ranges: [[25, 35]] as Array<[number, number]> }];
    const percent = layoutChart(
      chart([series('bar', [30], { stack: 'percent', errorBars: bars }), series('bar', [70], { stack: 'percent' })], { categories: ['a'], axes: [axis(0, 1)] }),
      300,
      200,
    );
    const bar = rects(percent)[0];
    const [, top, , bottom] = paths(percent)
      .find((p) => p.stroke === '#000001')!
      .d.match(/[\d.]+/g)!
      .map(Number);
    // 値 30% の上下 5% に引く
    expect((top + bottom) / 2).toBeCloseTo(bar.y, 0);
    expect(Math.abs(top - bottom)).toBeCloseTo(bar.h / 3, 0);
  });

  it('円・ドーナツ・レーダー', () => {
    const pie = layoutChart(
      chart([series('pie', [1, 0, 3], { varied: true, colors: ['#000001', '#000002', '#000003'], labels: ['25%', null, '75%'] })], { axes: [], legend: 'r' }),
      300,
      200,
    );
    expect(paths(pie)).toHaveLength(2);
    expect(texts(pie)).toEqual(expect.arrayContaining(['25%', '75%', 'a', 'b', 'c']));
    const whole = layoutChart(chart([series('doughnut', [5]), series('doughnut', [null])], { axes: [], legend: 'l', hole: 60 }), 300, 200);
    expect(paths(whole)).toHaveLength(1);
    const plain = layoutChart(chart([series('doughnut', [1, 1, 1], { labels: ['1', '1', '1'] })], { axes: [] }), 300, 200);
    expect(paths(plain)).toHaveLength(3);
    const radar = layoutChart(chart([series('radar', [1, null, 3], { markers: true }), series('radar', [2, 2, 2], { filled: true })]), 300, 200);
    expect(circles(radar)).toHaveLength(5);
    const bare = layoutChart(chart([series('radar', [1, 2, 3])], { axes: [axis(0, 10, { hidden: true })] }), 300, 200);
    expect(texts(bare)).toEqual(['a', 'b', 'c']);
    expect(finite(pie.concat(whole, plain, radar, bare))).toBe(true);
  });

  it('項目が多いと名前を間引き、凡例は折り返す。省略を知らせる', () => {
    const many = Array.from({ length: 100 }, (_, i) => `項目${i}`);
    const list = Array.from({ length: 30 }, (_, i) =>
      series(
        'line',
        many.map(() => i),
        { name: `系列その${i}` },
      ),
    );
    const items = layoutChart(chart(list, { categories: many, legend: 't', truncated: true }), 200, 300);
    expect(texts(items).filter((t) => t.startsWith('項目')).length).toBeLessThan(50);
    expect(texts(items)).toContain('一部を省略');
    expect(finite(items)).toBe(true);
    const sideways = layoutChart(
      chart(
        [
          series(
            'bar',
            many.map(() => 1),
          ),
        ],
        { categories: many, horizontal: true },
      ),
      200,
      100,
    );
    expect(finite(sideways)).toBe(true);
  });

  it('部品は SVG を描き、値の説明を付ける。文字はそのまま文字になる', () => {
    const f = TestBed.createComponent(ExcelShapeComponent);
    const all: ChartSeries[] = [series('bar', [1, 2, 3], { name: '<b>' }), series('line', [1, 2, 3], { markers: true })];
    f.componentRef.setInput('shape', { kind: 'chart', left: 0, top: 0, width: 300, height: 200, chart: chart(all, { title: '<i>題' }) });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=sheet-chart]')!.getAttribute('aria-label')).toBe('グラフ <i>題');
    expect(el.querySelector('rect title')!.textContent).toBe('<b> / a: 1');
    expect(el.querySelector('circle title')).not.toBeNull();
    expect(el.querySelector('b, i')).toBeNull();
    f.componentRef.setInput('shape', {
      kind: 'chart',
      left: 0,
      top: 0,
      width: 300,
      height: 200,
      chart: chart([series('area', [1, 2, 3])]),
    });
    f.detectChanges();
    expect(el.querySelector('path title')!.textContent).toBe('area系列');
    f.componentRef.setInput('shape', { kind: 'chevron', left: 0, top: 0, width: 30, height: 20 });
    f.detectChanges();
    expect(el.querySelector('polygon')).not.toBeNull();
    f.componentRef.setInput('shape', { kind: 'homePlate', left: 0, top: 0, width: 30, height: 20 });
    f.detectChanges();
    expect(el.querySelector('polygon')).not.toBeNull();
  });
});
