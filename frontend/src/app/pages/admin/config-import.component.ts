import { Component, ElementRef, HostListener, inject, input, output } from '@angular/core';
import type { ArchiveSkipped } from '../../core/models';

/** 取り込む SKILL の確かめに出す 1 行 */
export interface ImportRow {
  name: string;
  /** 既にある SKILL を置き換えるか(false なら新規) */
  replace: boolean;
  /** ファイルの数 */
  files: number;
}

/**
 * zip から読んだ SKILL を、未保存の変更に加える前に確かめるポップアップ。
 * SKILL ごとに新規か置き換えかとファイルの数を出し、取り込まないファイルは理由とともに畳んで示す。
 */
@Component({
  selector: 'app-config-import',
  template: `
    <form class="context-popup archive-popup" [style.left.px]="x()" [style.top.px]="y()" (submit)="$event.preventDefault(); confirm.emit()" data-testid="import-popup">
      <strong>{{ fileName() }} から取り込む SKILL</strong>
      <ul class="archive-skills" data-testid="import-skills">
        @for (r of rows(); track r.name) {
          <li class="archive-skill" data-testid="import-skill">
            <code>{{ r.name }}</code>
            <span class="chip" [class.warn]="r.replace" data-testid="import-kind">{{ r.replace ? '置き換え' : '新規' }}</span>
            <span class="muted small">{{ r.files }} ファイル</span>
          </li>
        }
      </ul>
      @if (skipped().length) {
        <details class="small" data-testid="import-skipped">
          <summary>取り込まないファイル {{ skipped().length }} 件</summary>
          <ul class="archive-skipped">
            @for (s of skipped(); track s.path) {
              <li>
                <code>{{ s.path }}</code> <span class="muted">{{ s.reason }}</span>
              </li>
            }
          </ul>
        </details>
      }
      <div class="row">
        <button type="submit" class="primary" data-testid="import-ok">未保存の変更に加える</button>
        <button type="button" (click)="dismiss.emit()" data-testid="import-cancel">取り消し</button>
      </div>
    </form>
  `,
})
export class ConfigImportComponent {
  readonly fileName = input.required<string>();
  readonly rows = input.required<ImportRow[]>();
  readonly skipped = input<ArchiveSkipped[]>([]);
  /** 表示する位置(画面の左上からの px) */
  readonly x = input(0);
  readonly y = input(0);
  readonly confirm = output<void>();
  readonly dismiss = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Esc で閉じる */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.dismiss.emit();
  }

  /**
   * ポップアップの外を押したら閉じる。
   *
   * @param e - ポインタの操作
   */
  @HostListener('document:pointerdown', ['$event'])
  onOutside(e: Event): void {
    if (!this.host.nativeElement.contains(e.target as Node)) this.dismiss.emit();
  }
}
