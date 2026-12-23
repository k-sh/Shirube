import { Component, computed, input } from '@angular/core';
import type { SheetShape } from '../core/models';
import { ExcelChartComponent } from './excel-chart.component';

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

  /** 直線の両端と矢じり */
  readonly line = computed(() => {
    const s = this.shape();
    const [x1, x2] = s.flipH ? [s.width, 0] : [0, s.width];
    const [y1, y2] = s.flipV ? [s.height, 0] : [0, s.height];
    const size = 6 + this.paint().width * 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = (x: number, y: number, dir: number): string =>
      [
        [x, y],
        [x - size * Math.cos(dir - 0.45), y - size * Math.sin(dir - 0.45)],
        [x - size * Math.cos(dir + 0.45), y - size * Math.sin(dir + 0.45)],
      ]
        .map((p) => p.map((v) => Math.round(v * 10) / 10).join(','))
        .join(' ');
    return { x1, y1, x2, y2, start: s.headArrow ? head(x1, y1, angle + Math.PI) : null, end: s.tailArrow ? head(x2, y2, angle) : null };
  });
}
