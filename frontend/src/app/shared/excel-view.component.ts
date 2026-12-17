import { Component, computed, input, linkedSignal } from '@angular/core';
import { AppUrlPipe } from '../core/base-path';
import type { SheetImage, SheetView } from '../core/models';
import { buildGrid, COL_HEAD_HEIGHT, ROW_HEAD_WIDTH } from './excel-grid';

/**
 * シートの指定を、シートの並びでの位置に変換する。
 *
 * @param sheets - ブックのシート
 * @param sheet - シートの指定(シート名、または 1 始まりの番号)。未指定は null
 * @returns シートの位置(0 始まり)。該当なし・未指定は先頭(0)
 */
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

/**
 * Excel のシートを、列幅・行の高さ・非表示・結合・基本書式を反映した表として表示する(参照専用)。
 * 画像は表と同じ大きさのレイヤに、ファイルで配置されたセル位置と大きさで重ねる。
 */
@Component({
  selector: 'app-excel-view',
  imports: [AppUrlPipe],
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
      @let g = grid();
      <div class="sheet-table-wrap">
        <div class="sheet-canvas" [style.width.px]="headWidth + g.width" [style.height.px]="headHeight + g.height" data-testid="sheet-canvas">
          <table class="sheet-table" [style.width.px]="headWidth + g.width">
            <colgroup>
              <col [style.width.px]="headWidth" />
              @for (c of g.cols; track c.index) {
                <col [style.width.px]="c.width" />
              }
            </colgroup>
            <thead>
              <tr [style.height.px]="headHeight">
                <th class="corner"></th>
                @for (c of g.cols; track c.index) {
                  <th class="col-head" scope="col">{{ c.letter }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of g.rows; track row.index) {
                <tr [style.height.px]="row.height">
                  <th class="row-head" scope="row">{{ row.index + 1 }}</th>
                  @for (cell of row.cells; track cell.col) {
                    <td
                      [attr.rowspan]="cell.rowSpan > 1 ? cell.rowSpan : null"
                      [attr.colspan]="cell.colSpan > 1 ? cell.colSpan : null"
                      [attr.data-cell]="cell.row + ':' + cell.col"
                      [style]="cell.style"
                    >
                      <div class="xl-cell" [style.max-height.px]="cell.height">{{ cell.text }}</div>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
          @for (img of sheet.images; track img.index) {
            @if (img.supported && img.url && !failed().has(imageKey(img))) {
              <img
                class="sheet-image"
                [src]="img.url | appUrl"
                [alt]="'シートの画像 ' + (img.index + 1)"
                [style.left.px]="headWidth + img.left"
                [style.top.px]="headHeight + img.top"
                [style.width.px]="img.width"
                [style.height.px]="img.height"
                (error)="markFailed(img)"
                data-testid="sheet-image"
              />
            } @else {
              <div
                class="sheet-image-unsupported"
                role="img"
                aria-label="表示できない画像"
                [style.left.px]="headWidth + img.left"
                [style.top.px]="headHeight + img.top"
                [style.width.px]="img.width"
                [style.height.px]="img.height"
                data-testid="sheet-image-unsupported"
              >
                <span>表示できない画像</span>
              </div>
            }
          }
        </div>
      </div>
      @if (sheet.rows.length === 0) {
        <p class="muted">空のシートです</p>
      }
      @if (sheet.truncated) {
        <p class="muted" data-testid="sheet-truncated">※ 大きなシートのため先頭部分のみ表示しています(範囲外の画像は表示しません)</p>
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
  readonly grid = computed(() => buildGrid(this.current()));
  /** 読み込みに失敗した画像(シート番号:画像番号)。sheets が変わると空に戻る */
  readonly failed = linkedSignal<SheetView[], Set<string>>({ source: this.sheets, computation: () => new Set() });
  readonly headWidth = ROW_HEAD_WIDTH;
  readonly headHeight = COL_HEAD_HEIGHT;

  imageKey(img: SheetImage): string {
    return `${this.active()}:${img.index}`;
  }

  markFailed(img: SheetImage): void {
    this.failed.update((s) => new Set(s).add(this.imageKey(img)));
  }
}
