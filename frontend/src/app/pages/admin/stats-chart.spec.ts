import { TestBed } from '@angular/core/testing';
import { barPath, ChartPoint, labelEvery, niceTicks, shortDate, StatsChartComponent } from './stats-chart.component';

const days = (n: number, f: (i: number) => Partial<ChartPoint>): ChartPoint[] =>
  Array.from({ length: n }, (_, i) => ({ date: `2026-03-${String(i + 1).padStart(2, '0')}`, value: i, ...f(i) }));

const words = (node: Node | null | undefined) => {
  if (!node) return undefined;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.textContent!.trim());
  return parts.filter(Boolean).join(' ');
};

describe('StatsChartComponent', () => {
  async function create(inputs: Record<string, unknown>) {
    TestBed.configureTestingModule({});
    const f = TestBed.createComponent(StatsChartComponent);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }
  const all = (el: HTMLElement, id: string) => [...el.querySelectorAll(`[data-testid=${id}]`)];

  it('目盛りの計算', () => {
    expect(niceTicks(0, true)).toEqual([0, 1]);
    expect(niceTicks(3, true)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(9, true)).toEqual([0, 5, 10]);
    expect(niceTicks(17, true)).toEqual([0, 5, 10, 15, 20]);
    expect(niceTicks(4200, false)).toEqual([0, 2000, 4000, 6000]);
    expect(niceTicks(0.3, false)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(niceTicks(95, false)).toEqual([0, 50, 100]);
    expect(labelEvery(7)).toBe(1);
    expect(labelEvery(30)).toBe(5);
    expect(labelEvery(90)).toBe(15);
    expect(shortDate('2026-03-04')).toBe('3/4');
    expect(barPath(0, 100, 100, 10)).toBe('');
    expect(barPath(0, 100, 50, 10)).toBe('M0,100 V52 Q0,50 2,50 H8 Q10,50 10,52 V100 Z');
    expect(barPath(0, 100, 101, 10)).toBe('M0,100 V100 Q0,101 1,101 H9 Q10,101 10,100 V100 Z');
  });

  it('縦棒: 値のある日だけ棒、目盛り、7 日は日付をすべて出す。表で見る', async () => {
    const { el } = await create({ kind: 'bar', label: '質問の数', names: ['質問'], points: days(7, () => ({})) });
    expect(all(el, 'chart-bar')).toHaveLength(6);
    expect(all(el, 'chart-tick').map((t) => t.textContent)).toEqual(['0', '2', '4', '6']);
    expect(all(el, 'chart-date').map((t) => t.textContent)).toEqual(['3/1', '3/2', '3/3', '3/4', '3/5', '3/6', '3/7']);
    expect(el.querySelector('[data-testid=chart-legend]')).toBeNull();
    expect(el.querySelector('figcaption')?.textContent).toBe('質問の数');
    expect(el.querySelector('[data-testid=chart-plot]')?.getAttribute('aria-label')).toBe('質問の数(←/→ で日を選ぶ)');
    const table = el.querySelector('[data-testid=chart-table]')!;
    expect([...table.querySelectorAll('th')].map((t) => t.textContent?.trim())).toEqual(['日付', '質問']);
    expect(words([...table.querySelectorAll('tbody tr')][2])).toBe('2026-03-03 2');
  });

  it('30 日・90 日は最新の日から 5 日・15 日ごとに日付を出す', async () => {
    const { el, f } = await create({ points: days(30, () => ({})) });
    expect(all(el, 'chart-date').map((t) => t.textContent)).toEqual(['3/5', '3/10', '3/15', '3/20', '3/25', '3/30']);
    f.componentRef.setInput(
      'points',
      Array.from({ length: 90 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), value: 1 })),
    );
    await f.whenStable();
    expect(all(el, 'chart-date')).toHaveLength(6);
    expect(all(el, 'chart-date').at(-1)?.textContent).toBe('3/31');
  });

  it('折れ線: 記録のない日で線を切り、点は記録のある日だけ。表は「—」', async () => {
    const pts = days(7, (i) => ({ value: [1000, 2000, null, 3000, null, 4000, 5000][i] }));
    const { el } = await create({ kind: 'line', label: '平均応答時間', points: pts, format: (v: number) => `${v / 1000} 秒` });
    // [1000,2000] と [4000,5000] が線、3000 は 1 点だけなので線にしない
    expect(all(el, 'chart-line')).toHaveLength(2);
    expect(all(el, 'chart-dot')).toHaveLength(5);
    expect(all(el, 'chart-tick').map((t) => t.textContent)).toEqual(['0 秒', '2 秒', '4 秒', '6 秒']);
    expect(words([...el.querySelectorAll('[data-testid=chart-table] tbody tr')][2])).toBe('2026-03-03 —');
  });

  it('折れ線: 最後まで記録が続けば最後の線も描く。すべて記録なしなら線なし', async () => {
    const { el, f } = await create({ kind: 'line', points: days(3, (i) => ({ value: i + 1 })) });
    expect(all(el, 'chart-line')).toHaveLength(1);
    f.componentRef.setInput(
      'points',
      days(3, () => ({ value: null })),
    );
    await f.whenStable();
    expect(all(el, 'chart-line')).toHaveLength(0);
    expect(all(el, 'chart-tick').map((t) => t.textContent)).toEqual(['0', '0.5', '1']);
  });

  it('上下の縦棒: 0 を中心に上下の大きい方で目盛り、凡例、上・下の棒、表は 2 列', async () => {
    const pts = days(3, (i) => ({ value: [2, 0, 1][i], value2: [0, 3, undefined][i] }));
    const { el, c } = await create({ kind: 'diverging', label: '評価', names: ['役に立った', '役に立たなかった'], points: pts });
    expect(all(el, 'chart-tick').map((t) => t.textContent)).toEqual(['3', '2', '1', '0', '1', '2', '3']);
    expect(c.y(0)).toBeCloseTo((10 + 180 - 24) / 2);
    expect(all(el, 'chart-bar')).toHaveLength(2);
    expect(all(el, 'chart-bar-down')).toHaveLength(1);
    expect(words(el.querySelector('[data-testid=chart-legend]'))).toBe('役に立った 役に立たなかった');
    const rows = [...el.querySelectorAll('[data-testid=chart-table] tbody tr')].map((r) => words(r));
    expect(rows).toEqual(['2026-03-01 2 0', '2026-03-02 0 3', '2026-03-03 1 0']);
  });

  it('ポインタを重ねると補助線と吹き出し、外れると消す', async () => {
    const { el, f } = await create({ kind: 'diverging', names: ['役に立った', '役に立たなかった'], points: days(7, () => ({ value2: 1 })) });
    all(el, 'chart-hit')[1].dispatchEvent(new Event('pointerenter'));
    await f.whenStable();
    expect(el.querySelector('[data-testid=chart-crosshair]')).not.toBeNull();
    const tip = el.querySelector<HTMLElement>('[data-testid=chart-tooltip]')!;
    expect(words(tip)).toBe('2026-03-02 役に立った 1 役に立たなかった 1');
    expect(tip.classList.contains('flip')).toBe(false);
    expect(el.querySelector('[data-testid=chart-live]')?.textContent).toBe('2026-03-02 役に立った 1、役に立たなかった 1');
    all(el, 'chart-hit')[6].dispatchEvent(new Event('pointerenter'));
    await f.whenStable();
    expect(el.querySelector('[data-testid=chart-tooltip]')?.classList.contains('flip')).toBe(true);
    el.querySelector('svg')!.dispatchEvent(new Event('pointerleave'));
    await f.whenStable();
    expect(el.querySelector('[data-testid=chart-tooltip]')).toBeNull();
    expect(el.querySelector('[data-testid=chart-live]')?.textContent).toBe('');
  });

  it('キーボード: ←/→・Home/End で日を移り、ほかのキーとフォーカスが外れたら', async () => {
    const { el, f, c } = await create({ points: days(5, () => ({})) });
    const plot = el.querySelector<HTMLElement>('[data-testid=chart-plot]')!;
    const key = (k: string) => {
      const e = new KeyboardEvent('keydown', { key: k, cancelable: true });
      plot.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(key('ArrowLeft')).toBe(true);
    expect(c.active()).toBe(4);
    key('ArrowLeft');
    expect(c.active()).toBe(3);
    key('ArrowRight');
    key('ArrowRight');
    expect(c.active()).toBe(4);
    key('Home');
    key('ArrowLeft');
    expect(c.active()).toBe(0);
    key('End');
    expect(c.active()).toBe(4);
    c.active.set(null);
    key('ArrowRight');
    expect(c.active()).toBe(4);
    expect(key('a')).toBe(false);
    expect(c.active()).toBe(4);
    await f.whenStable();
    expect(el.querySelector('[data-testid=chart-live]')?.textContent).toBe('2026-03-05 値 4');
    plot.dispatchEvent(new Event('blur'));
    expect(c.active()).toBeNull();
  });

  it('日がなければキーは何もしない', async () => {
    const { el, c } = await create({});
    el.querySelector('[data-testid=chart-plot]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(c.active()).toBeNull();
    expect(all(el, 'chart-tick').map((t) => t.textContent)).toEqual(['0', '1']);
  });
});
