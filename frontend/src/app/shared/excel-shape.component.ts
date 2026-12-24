import { Component, computed, input } from '@angular/core';
import type { SheetShape } from '../core/models';
import { ExcelChartComponent } from './excel-chart.component';
import { geometry } from './excel-geometry';

const COLOR = /^#[0-9a-f]{6}$/i;

/**
 * 太矢印の頂点。Excel と同じく、矢じりの長さは短いほうの辺を基準にし、図形の長さを超えない。
 *
 * @param direction - 矢印の向き(right・left・up・down)
 * @param w - 幅(px)
 * @param h - 高さ(px)
 * @param adj - 調整値(adj1 は軸の太さ、adj2 は矢じりの長さ。10 万分率)
 * @returns 頂点
 */
function blockArrow(direction: string, w: number, h: number, adj: Record<string, number> | undefined): Array<[number, number]> {
  const across = direction === 'up' || direction === 'down' ? w : h;
  const along = across === w ? h : w;
  const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), max);
  const half = (across * clamp(adj?.['adj1'] ?? 50000, 100000)) / 200000;
  const head = Math.min((Math.min(w, h) * clamp(adj?.['adj2'] ?? 50000, Infinity)) / 100000, along);
  // 矢印の進む向きの位置と、それに直角な向きの位置で形を作り、向きに合わせて置く
  const shape: Array<[number, number]> = [
    [0, across / 2 - half],
    [along - head, across / 2 - half],
    [along - head, 0],
    [along, across / 2],
    [along - head, across],
    [along - head, across / 2 + half],
    [0, across / 2 + half],
  ];
  return shape.map(([p, q]) => (direction === 'right' ? [p, q] : direction === 'left' ? [along - p, q] : direction === 'down' ? [q, p] : [q, along - p]));
}

/** シートの図形(テキストボックス・四角形・矢印など)を 1 つ描く。位置は親が決める */
@Component({
  selector: 'app-excel-shape',
  imports: [ExcelChartComponent],
  templateUrl: './excel-shape.component.html',
  styleUrl: './excel-shape.component.css',
})
export class ExcelShapeComponent {
  readonly shape = input.required<SheetShape>();

  /** 線と塗り(色は '#rrggbb' の形のものだけを使う) */
  readonly paint = computed(() => {
    const s = this.shape();
    const width = s.line ? (s.lineWidth ?? 1) : 0;
    return {
      fill: s.fill && COLOR.test(s.fill) ? s.fill : 'none',
      stroke: s.line && COLOR.test(s.line) ? s.line : 'none',
      width,
      dash: s.dashed ? `${width * 4} ${width * 3}` : null,
    };
  });

  /** 多角形の頂点 */
  readonly points = computed(() => {
    const { kind, width: w, height: h } = this.shape();
    const list: Partial<Record<SheetShape['kind'], Array<[number, number]>>> = {
      diamond: [
        [w / 2, 0],
        [w, h / 2],
        [w / 2, h],
        [0, h / 2],
      ],
      triangle: [
        [w / 2, 0],
        [w, h],
        [0, h],
      ],
    };
    const tip = Math.min(w, h) / 2;
    const arrow = /^(right|left|up|down)Arrow$/.exec(kind)?.[1];
    if (arrow) list[kind] = blockArrow(arrow, w, h, this.shape().adj);
    list.chevron = [
      [0, 0],
      [w - tip, 0],
      [w, h / 2],
      [w - tip, h],
      [0, h],
      [tip, h / 2],
    ];
    list.homePlate = [
      [0, 0],
      [w - tip, 0],
      [w, h / 2],
      [w - tip, h],
      [0, h],
    ];
    return list[kind]?.map((p) => p.join(',')).join(' ') ?? null;
  });

  /** 直線・コネクタ・星・フローチャート・フリーフォームの道筋 */
  readonly geometry = computed(() => geometry(this.shape()));

  /** 反転した図形は、絵だけを裏返す(文字は裏返さない)。線とフリーフォームは道筋の側で反転する */
  readonly mirror = computed(() => {
    const s = this.shape();
    if (s.kind === 'line' || s.kind === 'freeform' || /^(bent|curved)Connector/.test(s.preset ?? '')) return null;
    if (!s.flipH && !s.flipV) return null;
    return `translate(${s.flipH ? s.width : 0} ${s.flipV ? s.height : 0}) scale(${s.flipH ? -1 : 1} ${s.flipV ? -1 : 1})`;
  });
}
