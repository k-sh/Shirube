import { Component, computed, input } from '@angular/core';
import type { SheetShape } from '../core/models';
import { ExcelChartComponent } from './excel-chart.component';
import { geometry } from './excel-geometry';

const COLOR = /^#[0-9a-f]{6}$/i;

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
      rightArrow: [
        [0, h / 4],
        [w - h / 2, h / 4],
        [w - h / 2, 0],
        [w, h / 2],
        [w - h / 2, h],
        [w - h / 2, (h * 3) / 4],
        [0, (h * 3) / 4],
      ],
      leftArrow: [
        [w, h / 4],
        [h / 2, h / 4],
        [h / 2, 0],
        [0, h / 2],
        [h / 2, h],
        [h / 2, (h * 3) / 4],
        [w, (h * 3) / 4],
      ],
      downArrow: [
        [w / 4, 0],
        [w / 4, h - w / 2],
        [0, h - w / 2],
        [w / 2, h],
        [w, h - w / 2],
        [(w * 3) / 4, h - w / 2],
        [(w * 3) / 4, 0],
      ],
      upArrow: [
        [w / 4, h],
        [w / 4, w / 2],
        [0, w / 2],
        [w / 2, 0],
        [w, w / 2],
        [(w * 3) / 4, w / 2],
        [(w * 3) / 4, h],
      ],
    };
    const tip = Math.min(w, h) / 2;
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
