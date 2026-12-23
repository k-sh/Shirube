import { Component, computed, input } from '@angular/core';
import type { ChartView } from '../core/models';
import { layoutChart } from './excel-chart-layout';

/** Excel のグラフを SVG で描く。大きさは親が決める */
@Component({
  selector: 'app-excel-chart',
  imports: [],
  templateUrl: './excel-chart.component.html',
  styleUrl: './excel-chart.component.css',
})
export class ExcelChartComponent {
  readonly chart = input.required<ChartView>();
  readonly width = input.required<number>();
  readonly height = input.required<number>();
  readonly items = computed(() => layoutChart(this.chart(), this.width(), this.height()));
}
