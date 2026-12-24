import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import path from 'node:path';
import fs from 'node:fs';
import { readChart, MAX_POINTS, MAX_SERIES, type ChartView } from '../src/services/excel/chart';
import { MAX_SEGMENTS } from '../src/services/excel/custom-geometry';
import { readDrawing, type DrawingItem } from '../src/services/excel/drawing';
import { axisScale, errorRanges, formatNumber, logScale, trend } from '../src/services/excel/chart-math';
import { clearExcelCache, MAX_CHARTS_PER_SHEET, readWorkbook, refReader, THEME_COLORS } from '../src/services/excel.service';
import { tmpDir } from './helpers';

const v = (name: string, value: string | number): string => `<c:${name} val="${value}"/>`;
const strRef = (list: string[], f = "'S'!$A$1") =>
  `<c:strRef><c:f>${f}</c:f><c:strCache>${v('ptCount', list.length)}${list.map((s, i) => `<c:pt idx="${i}"><c:v>${s}</c:v></c:pt>`).join('')}</c:strCache></c:strRef>`;
const numRef = (list: Array<number | null>, format = 'General') =>
  `<c:numRef><c:f>S!$B$1</c:f><c:numCache><c:formatCode>${format}</c:formatCode>${v('ptCount', list.length)}${list
    .map((n, i) => (n === null ? '' : `<c:pt idx="${i}"><c:v>${n}</c:v></c:pt>`))
    .join('')}</c:numCache></c:numRef>`;
const solid = (hex: string): string => `<c:spPr><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill></c:spPr>`;
const ser = (i: number, values: Array<number | null>, extra = '', cat = ['a', 'b', 'c']): string =>
  `<c:ser>${v('idx', i)}${v('order', i)}<c:tx>${strRef([`系列${i}`])}</c:tx>${extra}<c:cat>${strRef(cat)}</c:cat><c:val>${numRef(values)}</c:val></c:ser>`;
const group = (name: string, body: string, ids = [1, 2]): string => `<c:${name}>${body}${ids.map((i) => v('axId', i)).join('')}</c:${name}>`;
const axis = (name: string, id: number, extra = '', scaling = ''): string => `<c:${name}>${v('axId', id)}<c:scaling>${scaling}</c:scaling>${extra}</c:${name}>`;
const title = (text: string): string => `<c:title><c:tx><c:rich><a:p><a:r><a:t>${text}</a:t></a:r></a:p></c:rich></c:tx></c:title>`;
const AXES = axis('catAx', 1) + axis('valAx', 2);
const space = (plot: string, extra = ''): string =>
  `<c:chartSpace xmlns:c="c" xmlns:a="a" xmlns:r="r"><c:chart>${extra}<c:plotArea>${plot}</c:plotArea></c:chart></c:chartSpace>`;

async function read(xml: string, reader: Parameters<typeof readChart>[3] = () => undefined): Promise<ChartView | undefined> {
  const zip = new JSZip();
  zip.file('c.xml', xml);
  return readChart(zip, 'c.xml', THEME_COLORS, reader);
}

describe('グラフの読み取り(要件 13.11)', () => {
  it('集合縦棒と第 2 軸の折れ線、タイトル・軸・凡例・ラベル・色', async () => {
    const bar = group(
      'barChart',
      v('barDir', 'col') +
        v('grouping', 'clustered') +
        ser(0, [10, 20, 30], `${solid('FF0000')}<c:dLbls>${v('showVal', 1)}</c:dLbls>`) +
        ser(1, [5, null, 15], `<c:dPt>${v('idx', 2)}${solid('00FF00')}</c:dPt>`) +
        v('gapWidth', 50),
    );
    const line = group('lineChart', ser(2, [0.5, 0.75, 1], `<c:marker>${v('symbol', 'circle')}</c:marker>${v('smooth', 1)}`) + v('marker', 1), [3, 4]);
    const chart = (await read(
      space(
        bar +
          line +
          axis('catAx', 1, title('月') + `<c:scaling/>`) +
          axis('valAx', 2, `<c:majorGridlines/>${title('件')}<c:numFmt formatCode="#,##0&quot;件&quot;" sourceLinked="0"/>${v('majorUnit', 10)}`) +
          axis('catAx', 3, v('delete', 1)) +
          axis('valAx', 4, `<c:numFmt formatCode="0%" sourceLinked="0"/>`, v('max', 1) + v('min', 0)),
        `${title('対応')}<c:legend>${v('legendPos', 'b')}</c:legend>`,
      ),
    ))!;
    expect(chart).toMatchObject({ title: '対応', categoryTitle: '月', categories: ['a', 'b', 'c'], legend: 'b', gap: 50, overlap: 0 });
    expect(chart.axes[0]).toMatchObject({ title: '件', grid: true, min: 0, max: 40 });
    expect(chart.axes[0].ticks[1]).toEqual({ value: 10, label: '10件' });
    expect(chart.axes[1].ticks.at(-1)).toEqual({ value: 1, label: '100%' });
    expect(chart.series.map((s) => [s.type, s.axis, s.color])).toEqual([
      ['bar', 0, '#ff0000'],
      ['bar', 0, '#ed7d31'],
      ['line', 1, '#a5a5a5'],
    ]);
    expect(chart.series[0].labels).toEqual(['10', '20', '30']);
    expect(chart.series[1].colors).toEqual(['#ed7d31', '#ed7d31', '#00ff00']);
    expect(chart.series[2]).toMatchObject({ markers: true, smooth: true, name: '系列2' });
  });

  it('積み上げ・100% 積み上げ・横棒・逆順', async () => {
    const stacked = (grouping: string, dir = 'col') =>
      space(
        group('barChart', v('barDir', dir) + v('grouping', grouping) + ser(0, [10, -5, 0]) + ser(1, [20, -5, 0])) +
          axis('catAx', 1, '', v('orientation', 'maxMin')) +
          axis('valAx', 2, '', v('orientation', 'maxMin')),
      );
    const chart = (await read(stacked('stacked', 'bar')))!;
    expect(chart).toMatchObject({ horizontal: true, categoryReverse: true, overlap: 100 });
    expect(chart.axes[0]).toMatchObject({ reverse: true, min: -10, max: 40 });
    expect(chart.series[0].stack).toBe('stacked');
    const percent = (await read(stacked('percentStacked')))!;
    expect([percent.axes[0].min, percent.axes[0].max, percent.axes[0].ticks.at(-1)!.label]).toEqual([-1, 1, '100%']);
  });

  it('円・ドーナツ・レーダー・面', async () => {
    const pie = (await read(
      space(
        group('pie3DChart', ser(0, [45, 35, 20], `<c:dLbls>${v('showPercent', 1)}${v('showCatName', 1)}${v('showSerName', 1)}</c:dLbls>`), []),
        '<c:legend/>',
      ),
    ))!;
    expect(pie.legend).toBe('r');
    expect(pie.axes).toEqual([]);
    expect(pie.series[0].colors).toEqual(['#4472c4', '#ed7d31', '#a5a5a5']);
    expect(pie.series[0].labels![0]).toBe('系列0, a, 45%');
    const doughnut = (await read(space(group('doughnutChart', ser(0, [1, 2, 3]) + v('holeSize', 95), []))))!;
    expect(doughnut.hole).toBe(90);
    expect((await read(space(group('doughnutChart', ser(0, [1]), []))))!.hole).toBe(50);
    const radar = (await read(space(group('radarChart', v('radarStyle', 'filled') + ser(0, [1, 2, 3])) + AXES)))!;
    expect(radar.series[0].filled).toBe(true);
    const marked = (await read(space(group('radarChart', v('radarStyle', 'marker') + ser(0, [1], '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>')) + AXES)))!;
    expect(marked.series[0]).toMatchObject({ markers: true, noLine: true });
    const area = (await read(space(group('areaChart', v('grouping', 'standard') + ser(0, [100, 101, 102])) + AXES)))!;
    expect(area.axes[0].min).toBe(0);
    const lines = (await read(space(group('lineChart', ser(0, [100, 101, 102], `<c:marker>${v('symbol', 'none')}</c:marker>`)) + AXES)))!;
    expect(lines.axes[0].min).toBe(100);
    expect(lines.series[0].markers).toBeUndefined();
  });

  it('塗りなしの系列と点、点ごとの色分けの指定', async () => {
    const none = '<c:spPr><a:noFill/></c:spPr>';
    const chart = (await read(space(group('barChart', ser(0, [1, 2, 3], none) + ser(1, [1, 2, 3], `<c:dPt>${v('idx', 1)}${none}</c:dPt>`)) + AXES)))!;
    expect(chart.series[0].color).toBe('none');
    expect([chart.series[1].colors![1], chart.series[1].varied]).toEqual(['none', undefined]);
    expect((await read(space(group('pieChart', ser(0, [1, 2]), []))))!.series[0].varied).toBe(true);
    expect((await read(space(group('lineChart', ser(0, [1], none)) + AXES)))!.series[0].color).not.toBe('none');
  });

  it('散布図とバブル、軸の指定、近似曲線と誤差範囲', async () => {
    const xy = (i: number, x: string, y: number[], extra = '') =>
      `<c:ser>${v('idx', i)}<c:tx><c:v>s${i}</c:v></c:tx>${extra}<c:xVal>${x}</c:xVal><c:yVal>${numRef(y)}</c:yVal><c:bubbleSize>${numRef([1, 2, 3, 4])}</c:bubbleSize></c:ser>`;
    const trendline = (body: string) => `<c:trendline>${body}</c:trendline>`;
    const err = (body: string) => `<c:errBars>${body}</c:errBars>`;
    const extra =
      trendline(
        v('trendlineType', 'linear') + v('dispEq', 1) + v('dispRSqr', 1) + v('forward', 1) + '<c:spPr><a:ln><a:prstDash val="solid"/></a:ln></c:spPr>',
      ) +
      trendline(v('trendlineType', 'poly') + v('order', 6)) +
      err(v('errDir', 'x') + v('errValType', 'fixedVal') + v('val', 0.5) + v('noEndCap', 1) + solid('112233')) +
      err(
        v('errBarType', 'plus') +
          v('errValType', 'cust') +
          `<c:plus>${numRef([1, 2, 3, 4])}</c:plus><c:minus><c:numLit><c:pt idx="0"><c:v>9</c:v></c:pt></c:numLit></c:minus>`,
      ) +
      '<c:errBars/>';
    const scatter = (await read(
      space(
        group('scatterChart', v('scatterStyle', 'lineMarker') + xy(0, numRef([1, 2, 3, 4]), [2, 4, 6, 8], extra)) +
          axis('valAx', 1, title('x') + v('delete', 1)) +
          axis('valAx', 2, title('y')),
      ),
    ))!;
    expect(scatter.categories).toEqual([]);
    expect(scatter.xAxis).toMatchObject({ title: 'x', hidden: true });
    expect(scatter.axes[0].title).toBe('y');
    const s = scatter.series[0];
    expect(s.x).toEqual([1, 2, 3, 4]);
    expect(s.markers).toBe(true);
    expect(s.trends).toHaveLength(1);
    expect(s.trends![0].label).toBe('y = 2x + 0\nR² = 1');
    expect(s.trends![0].dashed).toBeUndefined();
    expect(s.errorBars!.map((b) => [b.dir, b.color, b.noCap, b.ranges[0]])).toEqual([
      ['x', '#112233', true, [0.5, 1.5]],
      ['y', '#404040', undefined, [2, 3]],
      ['y', '#404040', undefined, [1, 3]],
    ]);
    const bubble = (await read(
      space(
        group('bubbleChart', xy(0, strRef(['p', 'q']), [1, 2, 3, 4], '<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>')) +
          axis('valAx', 1, '', v('logBase', 10)) +
          axis('valAx', 2, '', v('logBase', 10)),
      ),
    ))!;
    expect(bubble.series[0].x).toEqual([1, 2, 3, 4]);
    expect(bubble.series[0].sizes).toEqual([1, 2, 3, 4]);
    expect(bubble.xAxis).toMatchObject({ log: true, min: 1, max: 10 });
    const plain = (await read(
      space(group('scatterChart', v('scatterStyle', 'none') + xy(0, '', [1], `<c:marker>${v('symbol', 'none')}</c:marker>${v('smooth', 1)}`)) + AXES),
    ))!;
    expect(plain.series[0]).toMatchObject({ noLine: true, smooth: true, x: [1] });
  });

  it('タイトルと凡例の省略、保存された値がないときの参照、描けないもの', async () => {
    const bare = (body: string, head = '') => space(group('barChart', body) + AXES, head);
    const auto = (await read(bare(ser(0, [1]), '<c:title/><c:legend><c:legendPos val="t"/></c:legend>')))!;
    expect([auto.title, auto.legend]).toEqual(['系列0', 't']);
    expect((await read(bare(ser(0, [1]), v('autoTitleDeleted', 0))))!.title).toBe('系列0');
    expect((await read(bare(ser(0, [1]), v('autoTitleDeleted', 1))))!.title).toBeUndefined();
    expect((await read(bare(ser(0, [1]) + ser(1, [1]), '<c:title/>')))!.title).toBeUndefined();
    expect((await read(bare(ser(0, [1]), `<c:legend>${v('legendPos', 'l')}</c:legend>`)))!.legend).toBe('l');
    const refs = `<c:ser><c:tx><c:strRef><c:f>名前</c:f></c:strRef></c:tx><c:cat><c:strRef><c:f>項目</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>値</c:f></c:numRef></c:val></c:ser>`;
    const cells: Record<string, Array<number | string | null>> = { 名前: ['売上'], 項目: ['x', 'y'], 値: [3, '4'] };
    const fromCells = (await read(bare(refs), (ref) => cells[ref]))!;
    expect(fromCells.series[0]).toMatchObject({ name: '売上', values: [3, 4] });
    expect(fromCells.categories).toEqual(['x', 'y']);
    expect(await read(bare(refs))).toBeUndefined();
    const dates = `<c:ser><c:cat>${numRef([45292, null], 'm/d')}</c:cat><c:val>${numRef([1, 2])}</c:val></c:ser>`;
    const dated = (await read(bare(dates)))!;
    expect(dated.categories).toEqual(['1/1', '2']);
    expect(dated.series[0].name).toBe('系列1');
    const multi = `<c:ser><c:cat><c:multiLvlStrRef><c:multiLvlStrCache>${v('ptCount', 2)}<c:lvl><c:pt idx="0"><c:v>内</c:v></c:pt><c:pt idx="9"><c:v>外</c:v></c:pt></c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat><c:val><c:numLit><c:pt idx="0"><c:v>x</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numLit></c:val></c:ser>`;
    const levels = (await read(bare(multi)))!;
    expect([levels.categories, levels.series[0].values]).toEqual([
      ['内', '2'],
      [null, 2],
    ]);
    const none = `<c:dLbls>${v('showVal', 0)}</c:dLbls>`;
    expect((await read(bare(ser(0, [1, null], none))))!.series[0].labels).toBeUndefined();
    expect((await read(bare(ser(0, [1], `<c:dLbls>${v('delete', 1)}</c:dLbls>`))))!.series[0].labels).toBeUndefined();
    expect((await read(bare(ser(0, [0, null], `<c:dLbls>${v('showPercent', 1)}</c:dLbls>`))))!.series[0].labels).toEqual(['', null]);
    for (const unsupported of ['stockChart', 'surfaceChart']) expect(await read(space(group(unsupported, ser(0, [1]))))).toBeUndefined();
    expect(await read(space('<c:layout/>'))).toBeUndefined();
    expect(await read(bare(ser(0, [null])))).toBeUndefined();
    expect(await read('<c:chartSpace/>')).toBeUndefined();
  });

  it('指定を省いた形と、参照からの読み取り', async () => {
    const loose =
      `<c:ser><c:tx><c:rich><a:p><a:fld><a:t>欄</a:t></a:fld><a:br/></a:p></c:rich></c:tx><c:dLbls>${v('showCatName', 1)}</c:dLbls>` +
      `<c:cat/><c:val>${numRef([1, null])}</c:val><c:trendline/><c:errBars><c:errDir val="x"/></c:errBars></c:ser>`;
    const chart = (await read(space(`<c:lineChart>${loose}</c:lineChart><c:valAx/>`)))!;
    expect(chart.series[0]).toMatchObject({ name: '欄', labels: ['1', null] });
    expect(chart.series[0].errorBars![0].dir).toBe('y');
    const scatter = `<c:ser><c:tx><c:strRef><c:f>n</c:f></c:strRef></c:tx><c:yVal>${numRef([1, 2])}</c:yVal></c:ser>`;
    const xy = (await read(space(`<c:scatterChart>${scatter}</c:scatterChart>`), () => undefined))!;
    expect(xy.series[0]).toMatchObject({ name: '系列1', x: [1, 2], markers: true });
    const bars = (await read(
      space(
        group('barChart', v('grouping', 'percentStacked') + ser(0, [-1, null])) +
          group('radarChart', v('radarStyle', 'standard') + ser(1, [null, 2]), [3, 4]) +
          axis('valAx', 2, '<c:numFmt formatCode="0.0" sourceLinked="1"/>') +
          axis('valAx', 4, `<c:numFmt formatCode="0.0" sourceLinked="1"/>`),
      ),
    ))!;
    expect([bars.axes[0].min, bars.axes[1].ticks[0].label]).toEqual([-1, '2']);
    const positive = (await read(space(group('barChart', v('grouping', 'percentStacked') + v('varyColors', 1) + ser(0, [1, 3])) + AXES)))!;
    expect([positive.axes[0].min, positive.series[0].colors!.length]).toEqual([0, 2]);
    const empty = `<c:ser><c:tx><c:strRef><c:f>n</c:f></c:strRef></c:tx><c:val>${numRef([1, 2, 3])}</c:val><c:trendline><c:trendlineType val="poly"/></c:trendline></c:ser>`;
    const unnamed = (await read(space(`<c:scatterChart>${empty.replace('c:val>', 'c:yVal>').replace('</c:val>', '</c:yVal>')}</c:scatterChart>`)))!;
    expect(unnamed.series[0]).toMatchObject({ name: '系列1' });
    expect(unnamed.series[0].trends).toHaveLength(1);
    const rich = `<c:ser><c:tx><c:rich><a:p><a:r/></a:p></c:rich></c:tx><c:val>${numRef([1])}</c:val></c:ser>`;
    expect((await read(space(group('barChart', rich) + AXES)))!.series[0].name).toBe('');
    const unreferenced = `<c:ser><c:tx><c:strRef/></c:tx><c:val>${numRef([1])}</c:val></c:ser>`;
    expect((await read(space(group('barChart', unreferenced) + AXES)))!.series[0].name).toBe('系列1');
    const gaps = `<c:ser><c:xVal>${numRef([1, null])}</c:xVal><c:yVal>${numRef([1, 2])}</c:yVal><c:errBars><c:errDir val="x"/></c:errBars></c:ser>`;
    expect((await read(space(group('scatterChart', gaps) + AXES)))!.series[0].errorBars![0].ranges[1]).toBeNull();
    const same = (await read(space(group('barChart', ser(0, [1])) + group('lineChart', ser(1, [2])) + AXES)))!;
    expect(same.series.map((s) => s.axis)).toEqual([0, 0]);
    const sparse = (await read(space(group('doughnutChart', ser(0, [1], v('varyColors', 0)), []) + group('pieChart', '', []))))!;
    expect(sparse.series).toHaveLength(1);
  });

  it('系列と点の数の上限', async () => {
    const many = Array.from({ length: MAX_SERIES + 1 }, (_, i) => ser(i, [1])).join('');
    const chart = (await read(space(group('barChart', many) + AXES)))!;
    expect([chart.series.length, chart.truncated]).toEqual([MAX_SERIES, true]);
    const long = (await read(
      space(
        group(
          'lineChart',
          ser(
            0,
            Array.from({ length: MAX_POINTS + 5 }, () => 1),
          ),
        ) + AXES,
      ),
    ))!;
    expect([long.series[0].values.length, long.truncated]).toEqual([MAX_POINTS, true]);
  });
});

describe('グラフの計算', () => {
  it('軸の範囲と目盛り', () => {
    expect(axisScale(3, 97, {}, true)).toMatchObject({ min: 0, max: 100 });
    expect(axisScale(0, 100, {}, true).max).toBe(120);
    expect(axisScale(-97, -3, {}, true)).toMatchObject({ min: -100, max: 0 });
    expect(axisScale(-100, -90, {}, false).max).toBe(-90);
    expect(axisScale(Infinity, -Infinity, {}, false).ticks[0]).toBe(0);
    expect(axisScale(5, 5, {}, false).max).toBe(10);
    expect(axisScale(0, 0, {}, false)).toMatchObject({ min: 0, max: 1 });
    expect(axisScale(0, 10, { min: 2, max: 8, step: 3 }, false).ticks).toEqual([2, 5, 8]);
    expect(axisScale(0, 1e9, { step: 1 }, false).ticks.length).toBeLessThan(20);
    expect(logScale(3, 500, 10)).toEqual({ min: 1, max: 1000, ticks: [1, 10, 100, 1000] });
    expect(logScale(Infinity, -Infinity, 10).ticks).toEqual([1, 10]);
  });

  it('表示形式', () => {
    expect(formatNumber(1234.5)).toBe('1234.5');
    expect(formatNumber(1234.5, '#,##0.00')).toBe('1,234.50');
    expect(formatNumber(1.5, '0.##')).toBe('1.5');
    expect(formatNumber(0.256, '0.0%')).toBe('25.6%');
    expect(formatNumber(5, '"約"0\\個_);(0)')).toBe('約5個');
    expect(formatNumber(5, '[Red]@')).toBe('5');
    expect(formatNumber(45292, 'yyyy/mm/dd')).toBe('2024/01/01');
    expect(formatNumber(45292, 'yy"年"m\\月d')).toBe('24年1月1');
    expect(formatNumber(1e20, 'm/d')).toBe('100000000000000000000');
  });

  it('千単位・時刻・指数の表示形式', () => {
    expect(formatNumber(1234000, '#,##0,"千円"')).toBe('1,234千円');
    expect(formatNumber(1234567, '0.0,,"百万"')).toBe('1.2百万');
    expect(formatNumber(12345, '0.00E+00')).toBe('1.23E+04');
    expect(formatNumber(0.00012, '0.0E-00')).toBe('1.2E-04');
    expect(formatNumber(0.5, 'h:mm')).toBe('12:00');
    expect(formatNumber(45292 + 13.0875 / 24, 'yyyy/m/d h:mm:ss')).toBe('2024/1/1 13:05:15');
    expect(formatNumber(0.75, 'hh:mm AM/PM')).toBe('06:00 PM');
    expect(formatNumber(0.25, 'h AM/PM')).toBe('6 AM');
    expect(formatNumber(1, 'h AM/PM')).toBe('12 AM');
    expect(formatNumber(1.5, '[h]:mm')).toBe('36:00');
    expect(formatNumber(1 / 1440, 'm:s')).toBe('1:0');
    expect(formatNumber(1 / 1440, '[mm]:ss')).toBe('1:00');
    expect(formatNumber(1 / 1440, '[ss]')).toBe('60');
    expect(formatNumber(45292, '[$-411]m"月"d\\日')).toBe('1月1日');
  });

  it('大きい x の多項式も、点の上を通る', () => {
    const data = Array.from({ length: 13 }, (_, i): [number, number] => [45658 + i, (i - 6) ** 2]);
    for (const order of [2, 3, 6]) {
      const line = trend(data, { type: 'poly', order, rSquared: true })!;
      expect(line.label).toBe('R² = 1');
      expect(line.points[0][1]).toBeCloseTo(36, 3);
      expect(line.points.at(-1)![1]).toBeCloseTo(36, 3);
    }
  });

  it('近似曲線の種類', () => {
    const at = (spec: Parameters<typeof trend>[1], data: Array<[number, number]>) => trend(data, { equation: true, ...spec });
    const exp = at({ type: 'exp' }, [
      [1, 2],
      [2, 4],
      [3, 8],
      [4, 0],
    ])!;
    expect(exp.label).toBe('y = 1e^0.6931x');
    expect(exp.points[0]).toEqual([1, expect.closeTo(2)]);
    expect(
      at({ type: 'power' }, [
        [1, 3],
        [2, 12],
        [3, 27],
        [-1, 1],
      ])!.label,
    ).toBe('y = 3x^2');
    expect(
      at({ type: 'log', backward: 5 }, [
        [1, 1],
        [Math.E, 3],
      ])!.label,
    ).toBe('y = 2ln(x) + 1');
    expect(
      at({ type: 'poly', order: 2 }, [
        [0, 1],
        [1, 0],
        [2, 1],
        [3, 4],
      ])!.label,
    ).toBe('y = 1x^2 - 2x + 1');
    expect(
      at({ type: 'linear', intercept: 0 }, [
        [1, 2],
        [2, 4],
      ])!.label,
    ).toBe('y = 2x + 0');
    expect(
      at({ type: 'exp', intercept: 1 }, [
        [1, 2],
        [2, 4],
      ])!.label,
    ).toBe('y = 1e^0.6931x');
    expect(
      at({ type: 'exp', intercept: -1 }, [
        [1, 2],
        [2, 4],
      ])!.label,
    ).toBe('y = 1e^0.6931x');
    expect(
      trend(
        [
          [1, 1],
          [2, 1],
        ],
        { type: 'linear', rSquared: true },
      )!.label,
    ).toBe('R² = 1');
    expect(
      trend(
        [
          [1, 1],
          [2, 2],
        ],
        { type: 'linear' },
      )!.label,
    ).toBeUndefined();
    expect(
      trend(
        [
          [1, 1],
          [2, 3],
          [3, 5],
        ],
        { type: 'movingAvg' },
      )!.points,
    ).toEqual([
      [2, 2],
      [3, 4],
    ]);
    expect(trend([[1, 1]], { type: 'movingAvg', period: 3 })).toBeUndefined();
    expect(trend([[1, 1]], { type: 'linear' })).toBeUndefined();
    expect(
      trend(
        [
          [1, 1],
          [1, 2],
        ],
        { type: 'linear' },
      ),
    ).toBeUndefined();
    expect(
      trend(
        [
          [1, 1],
          [1, 2],
        ],
        { type: 'linear', intercept: 0 },
      ),
    ).toBeDefined();
    expect(
      trend(
        [
          [0, 1],
          [0, 2],
        ],
        { type: 'linear', intercept: 0 },
      ),
    ).toBeUndefined();
  });

  it('誤差範囲の種類', () => {
    const values = [2, null, 4];
    expect(errorRanges(values, { side: 'both', type: 'fixedVal' })).toEqual([[1, 3], null, [3, 5]]);
    expect(errorRanges(values, { side: 'minus', type: 'percentage', value: 50 })).toEqual([[1, 2], null, [2, 4]]);
    const sd = errorRanges(values, { side: 'both', type: 'stdDev' });
    expect(sd[0]).toEqual([expect.closeTo(3 - Math.SQRT2), expect.closeTo(3 + Math.SQRT2)]);
    expect(errorRanges(values, { side: 'plus', type: 'stdErr' })[0]).toEqual([2, expect.closeTo(3)]);
    expect(errorRanges(values, { side: 'both', type: 'cust' })[0]).toEqual([2, 2]);
    expect(errorRanges([null], { side: 'both', type: 'stdDev' })).toEqual([null]);
  });
});

describe('ブックの中のグラフと SmartArt(要件 13.11〜13.13)', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const pos = (col: number, row: number): string => `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
  const frame = (data: string): string =>
    `<xdr:twoCellAnchor><xdr:from>${pos(1, 1)}</xdr:from><xdr:to>${pos(5, 10)}</xdr:to><xdr:graphicFrame><a:graphic>${data}</a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
  const chartFrame = (id: string): string =>
    frame(`<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="c" r:id="${id}"/></a:graphicData>`);
  const diagram = (id: string): string =>
    frame(`<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="d" r:dm="${id}"/></a:graphicData>`);

  it('グラフと SmartArt を図形として返し、読めないものは位置だけを返す', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getCell('A1').value = 'a';
    ws.getCell('B1').value = 7;
    ws.getCell('B2').value = { formula: '1/0', result: { error: '#DIV/0!' } };
    ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    const data: Buffer = Buffer.from(await wb.xlsx.writeBuffer()) as Buffer;
    const zip = await JSZip.loadAsync(data);
    const drawing = 'xl/drawings/drawing1.xml';
    const rels = 'xl/drawings/_rels/drawing1.xml.rels';
    const rel = (id: string, target: string): string => `<Relationship Id="${id}" Type="t" Target="${target}"/>`;
    zip.file(
      rels,
      (await zip.file(rels)!.async('string')).replace(
        '</Relationships>',
        `${rel('c1', '../charts/chart1.xml')}${rel('c2', '../charts/broken.xml')}${rel('d1', '../diagrams/data1.xml')}${rel('d2', '../diagrams/data2.xml')}${rel('dr', '../diagrams/drawing1.xml')}${rel('d3', '../diagrams/data3.xml')}${rel('d4', '../diagrams/data4.xml')}</Relationships>`,
      ),
    );
    const refs = `<c:ser><c:val><c:numRef><c:f>'S'!$B$1:$B$2</c:f></c:numRef></c:val></c:ser>`;
    zip.file('xl/charts/chart1.xml', space(group('barChart', refs) + AXES));
    zip.file('xl/charts/broken.xml', '<c:chartSpace>');
    zip.file(
      'xl/diagrams/data1.xml',
      '<dgm:dataModel xmlns:dgm="d" xmlns:a="a" xmlns:dsp="s"><dgm:extLst><a:ext><dsp:dataModelExt relId="dr"/></a:ext></dgm:extLst></dgm:dataModel>',
    );
    zip.file('xl/diagrams/data2.xml', '<dgm:dataModel xmlns:dgm="d" xmlns:a="a" xmlns:dsp="s"><a:ext><dsp:dataModelExt/></a:ext></dgm:dataModel>');
    zip.file(
      'xl/diagrams/data3.xml',
      '<dgm:dataModel xmlns:dgm="d" xmlns:a="a" xmlns:dsp="s"><dgm:extLst><a:ext><dsp:dataModelExt relId="c2"/></a:ext></dgm:extLst></dgm:dataModel>',
    );
    zip.file(
      'xl/diagrams/drawing1.xml',
      '<dsp:drawing xmlns:dsp="s" xmlns:a="a"><dsp:spTree><dsp:nvGrpSpPr/><dsp:sp><dsp:spPr><a:xfrm><a:off x="9525" y="19050"/><a:ext cx="952500" cy="476250"/></a:xfrm><a:prstGeom prst="chevron"/></dsp:spPr><dsp:txBody><a:p><a:r><a:t>受付</a:t></a:r></a:p></dsp:txBody></dsp:sp><dsp:sp><dsp:spPr/></dsp:sp></dsp:spTree></dsp:drawing>',
    );
    zip.file(
      'xl/diagrams/data4.xml',
      '<dgm:dataModel xmlns:dgm="d" xmlns:a="a" xmlns:dsp="s"><dgm:extLst><a:ext><dsp:dataModelExt relId="d2"/></a:ext></dgm:extLst></dgm:dataModel>',
    );
    const many = Array.from({ length: MAX_CHARTS_PER_SHEET }, () => chartFrame('c1')).join('');
    zip.file(
      drawing,
      (await zip.file(drawing)!.async('string')).replace(
        '</xdr:wsDr>',
        `${diagram('d1')}${diagram('d2')}${diagram('d3')}${diagram('d4')}${diagram('nothing')}${chartFrame('c2')}${chartFrame('none')}${many}</xdr:wsDr>`,
      ),
    );
    const file = path.join(tmpDir(), 'c.xlsx');
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
    clearExcelCache();
    const [sheet] = await readWorkbook(file);
    const [first, second] = sheet.shapes;
    expect(first).toMatchObject({ kind: 'chevron', width: 100, height: 50 });
    expect(first.paragraphs![0].runs[0].text).toBe('受付');
    expect(first.left - sheet.colWidths[0]).toBe(1);
    expect(second).toMatchObject({ kind: 'rect', width: 0 });
    expect(sheet.shapes.slice(2, 8).map((s) => [s.kind, s.label])).toEqual([
      ['unsupported', 'SmartArt'],
      ['unsupported', 'SmartArt'],
      ['unsupported', 'SmartArt'],
      ['unsupported', 'SmartArt'],
      ['unsupported', 'グラフ'],
      ['unsupported', 'グラフ'],
    ]);
    const charts = sheet.shapes.filter((s) => s.kind === 'chart');
    // 読めなかったグラフも上限の数に入る
    expect(charts).toHaveLength(MAX_CHARTS_PER_SHEET - 1);
    expect(charts[0].chart!.series[0].values).toEqual([7, null]);
  });

  it('グループの中の SmartArt は、グループの拡大・縮小に合わせる', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getCell('A1').value = 'a';
    ws.addImage(wb.addImage({ buffer: PNG as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    const data: Buffer = Buffer.from(await wb.xlsx.writeBuffer()) as Buffer;
    const zip = await JSZip.loadAsync(data);
    const rels = 'xl/drawings/_rels/drawing1.xml.rels';
    const rel = (id: string, target: string): string => `<Relationship Id="${id}" Type="t" Target="${target}"/>`;
    zip.file(
      rels,
      (await zip.file(rels)!.async('string')).replace(
        '</Relationships>',
        `${rel('d1', '../diagrams/data1.xml')}${rel('dr', '../diagrams/drawing1.xml')}</Relationships>`,
      ),
    );
    zip.file(
      'xl/diagrams/data1.xml',
      '<d:dataModel xmlns:d="d" xmlns:a="a" xmlns:s="s"><d:extLst><a:ext><s:dataModelExt relId="dr"/></a:ext></d:extLst></d:dataModel>',
    );
    zip.file(
      'xl/diagrams/drawing1.xml',
      '<d:drawing xmlns:d="s" xmlns:a="a"><d:spTree><d:sp><d:spPr><a:xfrm><a:off x="952500" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></d:spPr></d:sp></d:spTree></d:drawing>',
    );
    // 中の座標で幅 200px の枠を、1 セル固定の幅 100px のグループに入れる
    const xfrm = '<a:off x="0" y="0"/><a:ext cx="1905000" cy="1905000"/>';
    const inner = `<xdr:graphicFrame><xdr:xfrm>${xfrm}</xdr:xfrm><a:graphic><a:graphicData uri="x/diagram"><d:relIds xmlns:d="d" r:dm="d1"/></a:graphicData></a:graphic></xdr:graphicFrame>`;
    const anchor = `<xdr:oneCellAnchor><xdr:from>${pos(1, 1)}</xdr:from><xdr:ext cx="952500" cy="952500"/><xdr:grpSp><xdr:grpSpPr><a:xfrm>${xfrm}<a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="1905000"/></a:xfrm></xdr:grpSpPr>${inner}</xdr:grpSp><xdr:clientData/></xdr:oneCellAnchor>`;
    const drawing = 'xl/drawings/drawing1.xml';
    zip.file(drawing, (await zip.file(drawing)!.async('string')).replace('</xdr:wsDr>', `${anchor}</xdr:wsDr>`));
    const file = path.join(tmpDir(), 'g.xlsx');
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
    clearExcelCache();
    const [sheet] = await readWorkbook(file);
    expect(sheet.shapes[0]).toMatchObject({ width: 50, height: 50 });
    expect(sheet.shapes[0].left - sheet.colWidths[0]).toBe(50);
  });

  it('参照の読み取り', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("a'b");
    ws.getCell('A1').value = 1;
    ws.getCell('B1').value = 'x';
    ws.getCell('C1').value = true;
    const read = refReader(wb);
    expect(read("'a''b'!$A$1:$D$1")).toEqual([1, 'x', null, null]);
    expect(read("'a''b'!A1")).toEqual([1]);
    expect(read('無い!A1')).toBeUndefined();
    expect(read('A1')).toBeUndefined();
    expect(read("'a''b'!x")).toBeUndefined();
    expect(read("'a''b'!A1:A99999")!.length).toBe(MAX_POINTS + 1);
    // 逆向きはそろえて読み、シートを超える参照は読まない
    expect(read("'a''b'!B1:A1")).toEqual([1, 'x']);
    expect(read("'a''b'!B1:A999999999999")).toBeUndefined();
    expect(read("'a''b'!A1:ZZZZ1")).toBeUndefined();
    expect(read("'a''b'!A0")).toBeUndefined();
  });
});

describe('星・フローチャート・コネクタ・フリーフォーム(要件 13.3)', () => {
  const shape = (geom: string, extra = '', size = '<a:ext cx="200" cy="100"/>'): string =>
    `<xdr:sp><xdr:nvSpPr/><xdr:spPr><a:xfrm ${extra}>${size}</a:xfrm>${geom}<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></xdr:spPr></xdr:sp>`;
  const prst = (name: string, av = ''): string => `<a:prstGeom prst="${name}"><a:avLst>${av}</a:avLst></a:prstGeom>`;
  const cust = (paths: string): string => `<a:custGeom><a:pathLst>${paths}</a:pathLst></a:custGeom>`;
  const pt = (x: number | string, y: number): string => `<a:pt x="${x}" y="${y}"/>`;
  const items = async (bodies: string[]): Promise<DrawingItem[]> => {
    const zip = new JSZip();
    const anchors = bodies.map((b) => `<xdr:twoCellAnchor>${b}</xdr:twoCellAnchor>`).join('');
    zip.file('xl/drawings/d.xml', `<xdr:wsDr xmlns:xdr="x" xmlns:a="a">${anchors}</xdr:wsDr>`);
    return readDrawing(zip, 'xl/drawings/d.xml', THEME_COLORS);
  };

  it('図形の名前と調整値を返し、コネクタは塗らない', async () => {
    const list = await items([
      shape(prst('star5', '<a:gd name="adj" fmla="val 30000"/><a:gd name="hf" fmla="*/ 1 2 3"/><a:gd name="x"/>')),
      shape(prst('flowChartDocument')),
      shape(prst('flowChartOffpageConnector')),
      shape(prst('bentConnector3', '<a:gd name="adj1" fmla="val -5000"/>')),
      shape('<a:prstGeom prst="curvedConnector4"/>'),
    ]);
    expect(list.map((i) => [i.shape!.kind, i.shape!.preset, i.shape!.adj, i.shape!.fill])).toEqual([
      ['preset', 'star5', { adj: 30000 }, '#ff0000'],
      ['preset', 'flowChartDocument', undefined, '#ff0000'],
      ['preset', 'flowChartOffpageConnector', undefined, '#ff0000'],
      ['preset', 'bentConnector3', { adj1: -5000 }, undefined],
      ['preset', 'curvedConnector4', undefined, undefined],
    ]);
  });

  it('太矢印は、種類と調整値を返す(四角の角の丸みなどの調整値は返さない)', async () => {
    const list = await items([
      shape(prst('downArrow', '<a:gd name="adj1" fmla="val 60000"/><a:gd name="adj2" fmla="val 40000"/>')),
      shape(prst('roundRect', '<a:gd name="adj" fmla="val 1000"/>')),
    ]);
    expect(list.map((i) => [i.shape!.kind, i.shape!.preset, i.shape!.adj])).toEqual([
      ['downArrow', undefined, { adj1: 60000, adj2: 40000 }],
      ['roundRect', undefined, undefined],
    ]);
  });

  it('フリーフォームは枠に対する比率の命令にする。読めないものは四角にする', async () => {
    const path =
      `<a:path w="100" h="100" stroke="0"><a:moveTo>${pt(0, 0)}</a:moveTo><a:lnTo>${pt(100, 50)}</a:lnTo>` +
      `<a:quadBezTo>${pt(50, 50)}${pt(0, 100)}</a:quadBezTo><a:cubicBezTo>${pt(1, 1)}${pt(2, 2)}${pt(50, 50)}</a:cubicBezTo>` +
      `<a:arcTo wR="50" hR="50" stAng="10800000" swAng="10800000"/><a:close/></a:path>`;
    const open = `<a:path fill="none"><a:moveTo>${pt(0, 0)}</a:moveTo><a:lnTo>${pt(200, 100)}</a:lnTo></a:path>`;
    const long = `<a:path><a:moveTo>${pt(0, 0)}</a:moveTo>${`<a:lnTo>${pt(1, 1)}</a:lnTo>`.repeat(MAX_SEGMENTS)}</a:path>`;
    const list = await items([
      shape(cust(path + open)),
      shape(cust(`<a:path><a:moveTo>${pt('x1', 0)}</a:moveTo></a:path>`)),
      shape(cust('<a:path><a:unknown/></a:path>')),
      shape(cust('<a:path><a:lnTo/></a:path>')),
      shape(cust('<a:path><a:arcTo wR="a" hR="1" stAng="0" swAng="0"/></a:path>')),
      shape(cust('')),
      shape(cust(long + long), '', ''),
      shape('<a:custGeom/>'),
    ]);
    const [first, ...rest] = list.map((i) => i.shape!);
    expect(first.kind).toBe('freeform');
    expect(first.paths![0]).toMatchObject({ noStroke: true });
    expect(first.paths![0].segments.slice(0, 4)).toEqual([
      ['M', 0, 0],
      ['L', 1, 0.5],
      ['Q', 0.5, 0.5, 0, 1],
      ['C', 0.01, 0.01, 0.02, 0.02, 0.5, 0.5],
    ]);
    // 半円は 2 つの曲線になり、直径の分だけ右へ進む
    expect(first.paths![0].segments.slice(4).map((s) => s[0])).toEqual(['C', 'C', 'Z']);
    expect(first.paths![0].segments[5].slice(-2)).toEqual([1.5, 0.5]);
    expect(first.paths![1]).toEqual({
      noFill: true,
      segments: [
        ['M', 0, 0],
        ['L', 1, 1],
      ],
    });
    expect(rest.map((s) => s.kind)).toEqual(['rect', 'rect', 'rect', 'rect', 'rect', 'rect', 'rect']);
  });

  it('弧は見た目の角度で読み、1 周までにする。多すぎる道筋は四角にする', async () => {
    const arcTo = (rx: number, ry: number, sw: string): string =>
      cust(`<a:path w="200" h="100"><a:moveTo>${pt(200, 50)}</a:moveTo><a:arcTo wR="${rx}" hR="${ry}" stAng="0" swAng="${sw}"/></a:path>`);
    const half = `<a:path><a:moveTo>${pt(0, 0)}</a:moveTo>${`<a:lnTo>${pt(1, 1)}</a:lnTo>`.repeat(MAX_SEGMENTS / 2)}</a:path>`;
    const list = await items([
      shape(arcTo(100, 50, '2700000')),
      shape(arcTo(100, 50, '1000000000000000')),
      shape(arcTo(100, 50, '1e999')),
      shape(cust(half + half)),
    ]);
    const [slant, round] = list.slice(0, 2).map((i) => i.shape!.paths![0].segments);
    // 中心 (100,50) から 45 度の方向の点で終わる
    const [x, y] = slant.at(-1)!.slice(-2) as number[];
    expect(x * 200 - 100).toBeCloseTo((y * 100 - 50) * 1, 1);
    expect(x * 200 - 100).toBeCloseTo(44.72, 1);
    expect(round).toHaveLength(5);
    expect(list.slice(2).map((i) => i.shape!.kind)).toEqual(['rect', 'rect']);
  });

  it('90 度前後に回転した図形は、固定位置の枠の縦横を戻す', async () => {
    const list = await items([shape(prst('rect'), 'rot="5400000"'), shape(prst('rect'), 'rot="-5400000"'), shape(prst('rect'), 'rot="10800000"')]);
    expect(list.map((i) => i.swap)).toEqual([true, true, undefined]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getCell('A1').value = 'a';
    ws.addImage(wb.addImage({ buffer: Buffer.from('x') as unknown as ExcelJS.Buffer, extension: 'png' }), 'A1:B2');
    const data: Buffer = Buffer.from(await wb.xlsx.writeBuffer()) as Buffer;
    const zip = await JSZip.loadAsync(data);
    const pos = (col: number, row: number): string => `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
    const anchor = (rot: string): string =>
      `<xdr:twoCellAnchor><xdr:from>${pos(1, 1)}</xdr:from><xdr:to>${pos(2, 11)}</xdr:to>${shape(prst('rect'), rot)}<xdr:clientData/></xdr:twoCellAnchor>`;
    const drawing = 'xl/drawings/drawing1.xml';
    zip.file(drawing, (await zip.file(drawing)!.async('string')).replace('</xdr:wsDr>', `${anchor('')}${anchor('rot="5400000"')}</xdr:wsDr>`));
    const file = path.join(tmpDir(), 'r.xlsx');
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
    clearExcelCache();
    const [sheet] = await readWorkbook(file);
    const [plain, turned] = sheet.shapes;
    expect([turned.width, turned.height]).toEqual([plain.height, plain.width]);
    expect(turned.left + turned.width / 2).toBeCloseTo(plain.left + plain.width / 2, 0);
    expect(turned.top + turned.height / 2).toBeCloseTo(plain.top + plain.height / 2, 0);
  });
});
