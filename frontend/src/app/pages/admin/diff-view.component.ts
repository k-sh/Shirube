import { Component, computed, input, linkedSignal } from '@angular/core';
import { diffLines } from 'diff';

/** 差分の 1 行。skip は畳んだ変わらない行のまとまり */
export type DiffRow = { kind: 'add' | 'del' | 'same'; text: string } | { kind: 'skip'; count: number; rows: DiffRow[]; at?: number };

/**
 * 行単位の差分を作る。変わらない行が続くところは、変更の前後 context 行を残して畳む。
 *
 * @param before - 今の内容(新規は null)
 * @param after - 変更後の内容
 * @param context - 変更の前後に残す変わらない行の数
 * @returns 差分の行
 */
export function diffRows(before: string | null, after: string, context = 3): DiffRow[] {
  const flat: Array<{ kind: 'add' | 'del' | 'same'; text: string }> = [];
  for (const part of diffLines(before ?? '', after)) {
    const lines = part.value.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const kind = part.added ? 'add' : part.removed ? 'del' : 'same';
    for (const text of lines) flat.push({ kind, text });
  }
  const rows: DiffRow[] = [];
  let i = 0;
  while (i < flat.length) {
    if (flat[i].kind !== 'same') {
      rows.push(flat[i++]);
      continue;
    }
    let j = i;
    while (j < flat.length && flat[j].kind === 'same') j++;
    const keepHead = i === 0 ? 0 : context;
    const keepTail = j === flat.length ? 0 : context;
    const run = flat.slice(i, j);
    if (run.length > keepHead + keepTail + 1) {
      rows.push(...run.slice(0, keepHead));
      const hidden = run.slice(keepHead, run.length - keepTail);
      rows.push({ kind: 'skip', count: hidden.length, rows: hidden });
      rows.push(...run.slice(run.length - keepTail));
    } else {
      rows.push(...run);
    }
    i = j;
  }
  return rows;
}

/**
 * 今の内容と変更後の内容の行単位の差分を表示する(追加は +、削除は − と色で示す)。
 * 変わらない行が続くところは畳み、押すと開く。本文は補間(テキスト)でのみ表示する。
 */
@Component({
  selector: 'app-diff-view',
  template: `
    <div class="diff-view" role="group" aria-label="差分" data-testid="diff-view">
      @for (r of rows(); track $index) {
        @if (r.kind === 'skip') {
          <button type="button" class="diff-skip" (click)="expand(r.at ?? 0)" data-testid="diff-skip">… 変更のない {{ r.count }} 行(押すと表示)</button>
        } @else {
          <div [class]="'diff-line diff-' + r.kind" [attr.data-kind]="r.kind">
            <span class="diff-mark" aria-hidden="true">{{ r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : ' ' }}</span>
            <span class="sr-only">{{ r.kind === 'add' ? '追加: ' : r.kind === 'del' ? '削除: ' : '' }}</span>
            <span class="diff-text">{{ r.text }}</span>
          </div>
        }
      }
    </div>
  `,
})
export class DiffViewComponent {
  /** 今の内容(新規は null) */
  readonly before = input.required<string | null>();
  /** 変更後の内容 */
  readonly after = input.required<string>();
  private readonly base = computed(() => diffRows(this.before(), this.after()));
  /** 開いた畳み(base での位置)。内容が変わったら閉じる */
  private readonly opened = linkedSignal<DiffRow[], ReadonlySet<number>>({ source: this.base, computation: () => new Set() });
  readonly rows = computed(() => {
    const opened = this.opened();
    return this.base().flatMap((r, i) => (r.kind === 'skip' ? (opened.has(i) ? r.rows : [{ ...r, at: i }]) : [r]));
  });

  /**
   * 畳んだ行を開く。
   *
   * @param at - 畳みの base での位置
   */
  expand(at: number): void {
    this.opened.update((s) => new Set([...s, at]));
  }
}
