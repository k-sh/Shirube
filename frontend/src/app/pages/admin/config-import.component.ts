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
  templateUrl: './config-import.component.html',
  styleUrl: './config-import.component.css',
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
