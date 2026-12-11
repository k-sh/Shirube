import { Component, computed, input, linkedSignal } from '@angular/core';
import type { SheetView } from '../core/models';

/** シート指定(1 始まりの番号またはシート名)をインデックスに変換する。該当なしは先頭 */
export function sheetIndex(sheets: SheetView[], sheet: string | null): number {
  if (!sheet) return 0;
  const byName = sheets.findIndex((s) => s.name === sheet);
  if (byName >= 0) return byName;
  if (/^\d+$/.test(sheet)) {
    const n = Number(sheet) - 1;
    if (n >= 0 && n < sheets.length) return n;
  }
  return 0;
}

/** Excel のシートを表として表示する(参照専用) */
@Component({
  selector: 'app-excel-view',
  template: `
    @if (sheets().length === 0) {
      <p class="muted">シートがありません</p>
    } @else {
      <div class="sheet-tabs" role="tablist">
        @for (s of sheets(); track s.name; let i = $index) {
          <button type="button" role="tab" [class.active]="i === active()" [attr.aria-selected]="i === active()" (click)="active.set(i)">
            {{ s.name }}
          </button>
        }
      </div>
      @let sheet = current();
      <div class="sheet-table-wrap">
        <table class="sheet-table">
          <tbody>
            @for (row of sheet.rows; track $index; let r = $index) {
              <tr>
                <th class="row-head">{{ r + 1 }}</th>
                @for (cell of row; track $index) {
                  <td>{{ cell }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (sheet.rows.length === 0) {
        <p class="muted">空のシートです</p>
      }
      @if (sheet.truncated) {
        <p class="muted">※ 大きなシートのため先頭部分のみ表示しています</p>
      }
    }
  `,
})
export class ExcelViewComponent {
  readonly sheets = input<SheetView[]>([]);
  /** 最初に表示するシート(1 始まりの番号またはシート名。原本のフロントマター sheet) */
  readonly initialSheet = input<string | null>(null);
  /** 表示中のシート。sheets / initialSheet が変わると指定シートに戻る */
  readonly active = linkedSignal(() => sheetIndex(this.sheets(), this.initialSheet()));
  readonly current = computed(() => this.sheets()[Math.min(this.active(), this.sheets().length - 1)]);
}
