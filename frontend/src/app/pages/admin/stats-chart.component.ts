import { Component, computed, input, signal } from '@angular/core';

/** グラフの 1 日分の値(value2 は上下の縦棒の下向きの値) */
export interface ChartPoint {
  /** 日付(YYYY-MM-DD) */
  date: string;
  /** 値(null は記録なし) */
  value: number | null;
  value2?: number;
}

/** グラフの種類(縦棒・折れ線・上下の縦棒) */
export type ChartKind = 'bar' | 'line' | 'diverging';

/** 描く領域の幅(viewBox の単位) */
const W = 640;
/** 描く領域の高さ(viewBox の単位) */
const H = 180;
/** 余白(上・右・下・左。viewBox の単位) */
const M = { top: 10, right: 8, bottom: 24, left: 56 };
/** 縦棒の上端の角の丸み(viewBox の単位) */
const R = 2;

/**
 * 0 から max までを、切りのよい間隔(1・2・5 × 10 の累乗)で 3〜5 本程度に区切る目盛り。
 *
 * @param max - 最大値(0 以下なら 1 として扱う)
 * @param integer - 間隔を 1 以上の整数にするか(件数のグラフ)
 * @returns 0 から始まる目盛りの値
 */
export function niceTicks(max: number, integer: boolean): number[] {
  const top = max > 0 ? max : 1;
  const raw = top / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  // raw ÷ pow は 1 以上 10 未満なので、10 × pow までに必ず見つかる
  let step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw)!;
  if (integer) step = Math.max(1, Math.ceil(step));
  const ticks: number[] = [];
  for (let v = 0; v < top + step; v += step) {
    ticks.push(Number(v.toPrecision(12)));
    if (v >= top) break;
  }
  return ticks;
}

/**
 * 横軸の日付を出す間隔(7 日以下はすべて、31 日以下は 5 日ごと、それより長ければ 15 日ごと)。
 *
 * @param n - 日数
 * @returns 何日ごとに出すか
 */
export function labelEvery(n: number): number {
  return n <= 7 ? 1 : n <= 31 ? 5 : 15;
}

/**
 * YYYY-MM-DD を M/D にする。
 *
 * @param date - 日付
 * @returns 短い日付
 */
export function shortDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)}`;
}

/**
 * 縦棒の形(基線から離れた側の角を丸める)。
 *
 * @param x - 左端
 * @param y0 - 基線
 * @param y1 - 棒の先端
 * @param w - 幅
 * @returns SVG の path の d
 */
export function barPath(x: number, y0: number, y1: number, w: number): string {
  const h = Math.abs(y0 - y1);
  if (h === 0) return '';
  const r = Math.min(R, h, w / 2);
  const dir = y1 < y0 ? 1 : -1; // 上向きは 1
  const tip = y1 + dir * r;
  return [`M${x},${y0}`, `V${tip}`, `Q${x},${y1} ${x + r},${y1}`, `H${x + w - r}`, `Q${x + w},${y1} ${x + w},${tip}`, `V${y0}`, 'Z'].join(' ');
}

/**
 * 日ごとの推移のグラフ(SVG)。目盛り・日付・吹き出し(ポインタと ←/→)・表で見る を備える。
 */
@Component({
  selector: 'app-stats-chart',
  template: `
    <figure class="stats-chart" [attr.data-kind]="kind()">
      <figcaption class="stats-chart-title">{{ label() }}</figcaption>
      @if (kind() === 'diverging') {
        <div class="stats-legend" data-testid="chart-legend">
          <span><i class="swatch good"></i>{{ names()[0] }}</span>
          <span><i class="swatch bad"></i>{{ names()[1] }}</span>
        </div>
      }
      <div
        class="stats-chart-plot"
        role="group"
        tabindex="0"
        [attr.aria-label]="label() + '(←/→ で日を選ぶ)'"
        (keydown)="onKey($event)"
        (blur)="active.set(null)"
        data-testid="chart-plot"
      >
        <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" aria-hidden="true" (pointerleave)="active.set(null)">
          @for (t of ticks(); track t) {
            <line class="grid-line" [attr.x1]="m.left" [attr.x2]="w - m.right" [attr.y1]="y(t)" [attr.y2]="y(t)" />
            <text class="tick" [attr.x]="m.left - 6" [attr.y]="y(t)" text-anchor="end" dominant-baseline="middle" data-testid="chart-tick">{{ tickText(t) }}</text>
          }
          <line class="axis" [attr.x1]="m.left" [attr.x2]="w - m.right" [attr.y1]="y(0)" [attr.y2]="y(0)" />
          @for (l of xLabels(); track l.i) {
            <text class="tick" [attr.x]="cx(l.i)" [attr.y]="h - 6" text-anchor="middle" data-testid="chart-date">{{ l.text }}</text>
          }
          @if (active() !== null) {
            <line class="crosshair" [attr.x1]="cx(active()!)" [attr.x2]="cx(active()!)" [attr.y1]="m.top" [attr.y2]="y0()" data-testid="chart-crosshair" />
          }
          @switch (kind()) {
            @case ('line') {
              @for (seg of segments(); track $index) {
                <path class="line" [attr.d]="seg" data-testid="chart-line" />
              }
              @for (p of points(); track p.date; let i = $index) {
                @if (p.value !== null) {
                  <circle class="dot" [attr.cx]="cx(i)" [attr.cy]="y(p.value)" [attr.r]="active() === i ? 4 : 2.5" data-testid="chart-dot" />
                }
              }
            }
            @default {
              @for (p of points(); track p.date; let i = $index) {
                @if (p.value) {
                  <path class="bar" [class.good]="kind() === 'diverging'" [attr.d]="bar(i, p.value, 1)" data-testid="chart-bar" />
                }
                @if (kind() === 'diverging' && p.value2) {
                  <path class="bar bad" [attr.d]="bar(i, p.value2, -1)" data-testid="chart-bar-down" />
                }
              }
            }
          }
          @for (p of points(); track p.date; let i = $index) {
            <rect class="hit" [attr.x]="m.left + i * band()" [attr.y]="m.top" [attr.width]="band()" [attr.height]="h - m.top - m.bottom" (pointerenter)="active.set(i)" data-testid="chart-hit" />
          }
        </svg>
        @if (active() !== null) {
          <div class="stats-tooltip" [style.left.%]="(cx(active()!) / w) * 100" [class.flip]="cx(active()!) > w * 0.7" data-testid="chart-tooltip">
            <strong>{{ points()[active()!].date }}</strong>
            @for (v of describe(active()!); track v.name) {
              <span>{{ v.name }} {{ v.text }}</span>
            }
          </div>
        }
      </div>
      <span class="sr-only" aria-live="polite" data-testid="chart-live">{{ liveText() }}</span>
      <details class="stats-chart-table">
        <summary>表で見る</summary>
        <table class="grid small stats-table" data-testid="chart-table">
          <thead>
            <tr>
              <th>日付</th>
              @for (n of seriesNames(); track n) {
                <th class="num">{{ n }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (p of points(); track p.date; let i = $index) {
              <tr>
                <td>{{ p.date }}</td>
                @for (v of describe(i); track v.name) {
                  <td class="num">{{ v.text }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </details>
    </figure>
  `,
})
export class StatsChartComponent {
  readonly kind = input<ChartKind>('bar');
  readonly points = input<ChartPoint[]>([]);
  /** グラフの名前(見出しと読み上げ) */
  readonly label = input('');
  /** 値の名前(上下の縦棒は上・下の 2 つ) */
  readonly names = input<string[]>(['値']);
  /** 値の表示 */
  readonly format = input<(v: number) => string>((v) => String(v));

  readonly w = W;
  readonly h = H;
  readonly m = M;
  /** 吹き出しを出す日(points の添字) */
  readonly active = signal<number | null>(null);

  readonly seriesNames = computed(() => (this.kind() === 'diverging' ? this.names().slice(0, 2) : this.names().slice(0, 1)));
  /** 1 日分の横幅 */
  readonly band = computed(() => (W - M.left - M.right) / Math.max(1, this.points().length));
  private readonly maxUp = computed(() => Math.max(0, ...this.points().map((p) => p.value ?? 0)));
  private readonly maxDown = computed(() => (this.kind() === 'diverging' ? Math.max(0, ...this.points().map((p) => p.value2 ?? 0)) : 0));
  /** 上向きの目盛り(上下の縦棒は上下の大きい方に合わせ、0 を中心にする) */
  private readonly upTicks = computed(() => niceTicks(Math.max(this.maxUp(), this.maxDown()), this.kind() !== 'line'));
  readonly ticks = computed(() => {
    const up = this.upTicks();
    return this.kind() === 'diverging'
      ? [
          ...up
            .slice(1)
            .map((t) => -t)
            .reverse(),
          ...up,
        ]
      : up;
  });
  /** 0 の位置 */
  readonly y0 = computed(() => this.y(0));
  readonly xLabels = computed(() => {
    const n = this.points().length;
    const every = labelEvery(n);
    return this.points()
      .map((p, i) => ({ i, text: shortDate(p.date) }))
      .filter((l) => (n - 1 - l.i) % every === 0);
  });
  /** 折れ線(記録のない日で切る) */
  readonly segments = computed(() => {
    const segs: string[] = [];
    let cur: string[] = [];
    this.points().forEach((p, i) => {
      if (p.value === null) {
        if (cur.length > 1) segs.push(cur.join(' '));
        cur = [];
        return;
      }
      cur.push(`${cur.length ? 'L' : 'M'}${this.cx(i)},${this.y(p.value)}`);
    });
    if (cur.length > 1) segs.push(cur.join(' '));
    return segs;
  });
  readonly liveText = computed(() => {
    const i = this.active();
    if (i === null) return '';
    return `${this.points()[i].date} ${this.describe(i)
      .map((v) => `${v.name} ${v.text}`)
      .join('、')}`;
  });

  /**
   * 値の縦の位置。
   *
   * @param v - 値
   * @returns y 座標
   */
  y(v: number): number {
    const up = this.upTicks();
    const top = up[up.length - 1];
    const bottom = this.kind() === 'diverging' ? -top : 0;
    return M.top + ((top - v) / (top - bottom)) * (H - M.top - M.bottom);
  }

  /**
   * 日の中心の横の位置。
   *
   * @param i - 日の添字
   * @returns x 座標
   */
  cx(i: number): number {
    return M.left + (i + 0.5) * this.band();
  }

  /**
   * 縦棒の形。
   *
   * @param i - 日の添字
   * @param v - 値(正の数)
   * @param dir - 1 は上向き、-1 は下向き
   * @returns SVG の path の d
   */
  bar(i: number, v: number, dir: 1 | -1): string {
    const bw = this.band() * 0.6;
    return barPath(this.cx(i) - bw / 2, this.y0(), this.y(dir * v), bw);
  }

  /**
   * 目盛りの表示(下向きは絶対値)。
   *
   * @param t - 目盛りの値
   * @returns 表示
   */
  tickText(t: number): string {
    return this.format()(Math.abs(t));
  }

  /**
   * 日の値の名前と表示(吹き出し・表・読み上げ)。
   *
   * @param i - 日の添字
   * @returns 値ごとの名前と表示
   */
  describe(i: number): Array<{ name: string; text: string }> {
    const p = this.points()[i];
    const f = this.format();
    const [n1, n2] = this.seriesNames();
    const out = [{ name: n1, text: p.value === null ? '—' : f(p.value) }];
    if (this.kind() === 'diverging') out.push({ name: n2, text: f(p.value2 ?? 0) });
    return out;
  }

  /**
   * ←/→・Home/End で吹き出しの日を移る。
   *
   * @param e - キーの操作
   */
  onKey(e: KeyboardEvent): void {
    const n = this.points().length;
    if (!n) return;
    const cur = this.active();
    let next: number;
    switch (e.key) {
      case 'ArrowLeft':
        next = cur === null ? n - 1 : Math.max(0, cur - 1);
        break;
      case 'ArrowRight':
        next = cur === null ? n - 1 : Math.min(n - 1, cur + 1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = n - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    this.active.set(next);
  }
}
