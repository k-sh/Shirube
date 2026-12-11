import { Component, computed, input, signal } from '@angular/core';
import type { SheetView } from '../core/models';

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
      @if (current(); as sheet) {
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
    }
  `,
})
export class ExcelViewComponent {
  readonly sheets = input<SheetView[]>([]);
  readonly active = signal(0);
  readonly current = computed(() => this.sheets()[Math.min(this.active(), this.sheets().length - 1)]);
}
