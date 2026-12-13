import { Component, computed, effect, input, signal } from '@angular/core';
import { TextViewComponent } from './text-view.component';

/** 表に表示する最大の行数(見出しを除く) */
export const MAX_TABLE_ROWS = 2000;

/**
 * 区切り文字形式(CSV / TSV)を解析する(RFC 4180 に沿う)。
 * 引用符内の区切り文字・改行・"" を扱い、先頭の BOM と末尾の空行を除き、列数を最大の列数にそろえる。
 *
 * @param text - ファイルの内容
 * @param delimiter - 区切り文字(CSV は `,`、TSV はタブ)
 * @returns 行ごとのセルの配列
 */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const src = text.startsWith('﻿') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const endRow = (): void => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        cell += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && src[i + 1] === '\n') {
      endRow();
      i++;
    } else if (ch === '\n' || ch === '\r') endRow();
    else cell += ch;
    i++;
  }
  if (cell !== '' || row.length) endRow();
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => (r.length < width ? [...r, ...Array<string>(width - r.length).fill('')] : r));
}

/** CSV / TSV の表とテキストの切替表示 */
@Component({
  selector: 'app-csv-view',
  imports: [TextViewComponent],
  template: `
    <div class="sheet-tabs" role="tablist" aria-label="表示の切替">
      <button type="button" role="tab" [class.active]="mode() === 'table'" [attr.aria-selected]="mode() === 'table'" (click)="mode.set('table')" data-testid="csv-mode-table">表</button>
      <button type="button" role="tab" [class.active]="mode() === 'text'" [attr.aria-selected]="mode() === 'text'" (click)="mode.set('text')" data-testid="csv-mode-text">テキスト</button>
    </div>
    @if (mode() === 'table' && rows().length) {
      @if (truncated()) {
        <p class="muted" data-testid="csv-truncated">先頭 {{ max.toLocaleString() }} 行を表示しています。全体は「テキスト」で確認できます。</p>
      }
      <div class="csv-table-wrap">
        <table class="csv-table" data-testid="csv-table">
          <thead>
            <tr>
              @for (h of rows()[0]; track $index) {
                <th scope="col">{{ h }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (r of body(); track $index) {
              <tr>
                @for (c of r; track $index) {
                  <td>{{ c }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <app-text-view [content]="content()" format="plain" [line]="line()" [jump]="jump()" />
    }
  `,
})
export class CsvViewComponent {
  readonly content = input('');
  readonly delimiter = input(',');
  /** 強調する行(指定すると「テキスト」に切り替える) */
  readonly line = input<number | null>(null);
  /** 同じ行の選び直しの連番(変わるたびに表示を選び直して行へ移動する) */
  readonly jump = input(0);
  readonly mode = signal<'table' | 'text'>('table');
  readonly max = MAX_TABLE_ROWS;
  readonly rows = computed(() => parseDelimited(this.content(), this.delimiter()));

  constructor() {
    // 別のファイル・行に移ったら表示を選び直す(行の指定があればテキスト、なければ表)
    effect(() => {
      this.content();
      this.jump();
      this.mode.set(this.line() ? 'text' : 'table');
    });
  }
  readonly body = computed(() => this.rows().slice(1, MAX_TABLE_ROWS + 1));
  readonly truncated = computed(() => this.rows().length - 1 > MAX_TABLE_ROWS);
}
