import { TestBed } from '@angular/core/testing';
import type { ChartAxis, ChartSeries, ChartView, SheetShape } from '../core/models';
import { geometry } from './excel-geometry';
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

describe('図形の道筋(要件 13.3)', () => {
  const shape = (extra: Partial<SheetShape>): SheetShape => ({ kind: 'preset', left: 0, top: 0, width: 100, height: 40, ...extra });
  const d = (extra: Partial<SheetShape>): string =>
    geometry(shape(extra))!
      .paths.map((p) => p.d)
      .join('|');

  it('星は角の数の頂点で、枠いっぱいに描く', () => {
    for (const n of [4, 5, 6, 7, 8, 10, 12, 16, 24, 32]) {
      const numbers = d({ preset: `star${n}` })
        .match(/-?[\d.]+/g)!
        .map(Number);
      const xs = numbers.filter((_, i) => !(i % 2));
      const ys = numbers.filter((_, i) => i % 2);
      expect([xs.length, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([n * 2, 0, 100, 0, 40]);
    }
    expect(d({ preset: 'star5', adj: { adj: 90000 } })).not.toBe(d({ preset: 'star5' }));
  });

  it('フローチャートは種類ごとに違う形になる', () => {
    const names = [
      'InputOutput',
      'PredefinedProcess',
      'InternalStorage',
      'Document',
      'Multidocument',
      'Terminator',
      'Preparation',
      'ManualInput',
      'ManualOperation',
      'OffpageConnector',
      'PunchedCard',
      'PunchedTape',
      'SummingJunction',
      'Or',
      'Collate',
      'Sort',
      'Extract',
      'Merge',
      'OfflineStorage',
      'OnlineStorage',
      'Delay',
      'MagneticTape',
      'MagneticDisk',
      'MagneticDrum',
      'Display',
    ];
    const shapes = names.map((n) => d({ preset: `flowChart${n}` }));
    expect(new Set(shapes).size).toBe(names.length);
    expect(shapes.join('')).not.toContain('NaN');
    expect(d({ preset: 'flowChartUnknown' })).toBe('M0 0L100 0L100 40L0 40Z');
  });

  it('直線とコネクタは、調整値と反転を反映し、端の向きに矢じりを付ける', () => {
    expect(d({ preset: 'bentConnector2' })).toBe('M0 0L100 0L100 40');
    expect(d({ preset: 'bentConnector3', adj: { adj1: 25000 } })).toBe('M0 0L25 0L25 40L100 40');
    expect(d({ preset: 'bentConnector4' })).toBe('M0 0L50 0L50 20L100 20L100 40');
    expect(d({ preset: 'bentConnector5', adj: { adj3: 75000 } })).toBe('M0 0L50 0L50 20L75 20L75 40L100 40');
    expect(d({ preset: 'bentConnector3', flipH: true, flipV: true })).toBe('M100 40L50 40L50 0L0 0');
    expect(d({ preset: 'curvedConnector2' })).toBe('M0 0C50 0 100 20 100 40');
    expect(d({ preset: 'curvedConnector3' })).toBe('M0 0C25 0 50 10 50 20C50 30 75 40 100 40');
    expect(d({ preset: 'curvedConnector4' })).toBe('M0 0Q50 0 50 10Q50 20 75 20Q100 20 100 40');
    expect(d({ preset: 'curvedConnector5' })).toContain('Q');
    const arrows = geometry(shape({ preset: 'bentConnector3', headArrow: true, tailArrow: true }))!;
    // 終点は右向き、始点は左向き
    expect(arrows.end!.startsWith('100,40 92.8,')).toBe(true);
    expect(arrows.start!.startsWith('0,0 7.2,')).toBe(true);
    expect(geometry(shape({ kind: 'line', width: 0, height: 0, tailArrow: true }))!.end).toBeNull();
  });

  it('フリーフォームは比率の座標を大きさに合わせ、開いた道筋に矢じりを付ける', () => {
    const paths: SheetShape['paths'] = [
      { segments: [['M', 0, 0], ['L', 1, 1], ['Z']], noStroke: true },
      {
        segments: [
          ['M', 0, 0],
          ['Q', 0.5, 0, 0.5, 0.5],
          ['C', 0.5, 1, 1, 1, 1, 1],
        ],
        noFill: true,
      },
    ];
    const g = geometry(shape({ kind: 'freeform', paths, tailArrow: true }))!;
    expect(g.paths).toEqual([
      { d: 'M0 0L100 40Z', fill: true, stroke: false },
      { d: 'M0 0Q50 0 50 20C50 40 100 40 100 40', fill: false, stroke: true },
    ]);
    expect(g.end).not.toBeNull();
    expect(geometry(shape({ kind: 'freeform', paths: [paths![0]], tailArrow: true }))!.end).toBeNull();
    expect(geometry(shape({ kind: 'freeform' }))!.paths).toEqual([]);
    expect(geometry(shape({ kind: 'rect' }))).toBeNull();
  });

  it('部品は道筋を描き、反転した図形は裏返す', () => {
    const f = TestBed.createComponent(ExcelShapeComponent);
    const el = f.nativeElement as HTMLElement;
    f.componentRef.setInput('shape', shape({ preset: 'flowChartMagneticDisk', flipH: true, fill: '#ff0000', line: '#000000' }));
    f.detectChanges();
    expect(el.querySelector('g')!.getAttribute('transform')).toBe('translate(100 0) scale(-1 1)');
    expect([...el.querySelectorAll('path')].map((p) => p.getAttribute('fill'))).toEqual(['#ff0000', 'none']);
    f.componentRef.setInput('shape', shape({ preset: 'flowChartDelay', flipV: true }));
    f.detectChanges();
    expect(el.querySelector('g')!.getAttribute('transform')).toBe('translate(0 40) scale(1 -1)');
    f.componentRef.setInput('shape', shape({ kind: 'triangle', flipV: true }));
    f.detectChanges();
    expect(el.querySelector('g')!.getAttribute('transform')).toBe('translate(0 40) scale(1 -1)');
    f.componentRef.setInput('shape', shape({ kind: 'freeform', flipH: true, paths: [] }));
    f.detectChanges();
    expect(el.querySelector('g')!.getAttribute('transform')).toBeNull();
    f.componentRef.setInput('shape', shape({ preset: 'bentConnector2', flipH: true, line: '#000000', headArrow: true, tailArrow: true }));
    f.detectChanges();
    expect(el.querySelector('g')!.getAttribute('transform')).toBeNull();
    expect(el.querySelectorAll('polygon')).toHaveLength(2);
  });
});

describe('太矢印の形(knowledge-view 要件 13.3)', () => {
  const points = (over: Partial<SheetShape>): string => {
    const f = TestBed.createComponent(ExcelShapeComponent);
    f.componentRef.setInput('shape', { kind: 'rect', left: 0, top: 0, width: 0, height: 0, ...over });
    return f.componentInstance.points()!;
  };

  it('幅が広く背の低い矢印でも、矢じりは図形の高さを超えない', () => {
    expect(points({ kind: 'downArrow', width: 200, height: 40 })).toBe('50,0 50,20 0,20 100,40 200,20 150,20 150,0');
    expect(points({ kind: 'upArrow', width: 200, height: 40 })).toBe('50,40 50,20 0,20 100,0 200,20 150,20 150,40');
  });

  it('向きごとの形と、調整値(軸の太さ・矢じりの長さ)', () => {
    expect(points({ kind: 'downArrow', width: 40, height: 100 })).toBe('10,0 10,80 0,80 20,100 40,80 30,80 30,0');
    expect(points({ kind: 'rightArrow', width: 100, height: 40 })).toBe('0,10 80,10 80,0 100,20 80,40 80,30 0,30');
    expect(points({ kind: 'leftArrow', width: 100, height: 40 })).toBe('100,10 20,10 20,0 0,20 20,40 20,30 100,30');
    expect(points({ kind: 'downArrow', width: 40, height: 100, adj: { adj1: 80000, adj2: 100000 } })).toBe('4,0 4,60 0,60 20,100 40,60 36,60 36,0');
  });
});
