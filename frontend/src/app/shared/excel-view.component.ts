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
  templateUrl: './excel-view.component.html',
  styleUrl: './excel-view.component.css',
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
