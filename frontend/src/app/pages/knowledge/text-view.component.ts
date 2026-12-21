import { afterRenderEffect, Component, computed, effect, ElementRef, inject, input, signal, viewChild, ViewEncapsulation } from '@angular/core';
import type { TextFormat } from '../../core/models';
import { HighlightService, MAX_HIGHLIGHT_CHARS } from '../../shared/highlight.service';

/** 表示形式の表示名 */
export const FORMAT_LABELS: Record<TextFormat, string> = {
  plain: 'プレーンテキスト',
  c: 'C',
  makefile: 'Makefile',
  typescript: 'TypeScript',
  yaml: 'YAML',
  json: 'JSON',
  sql: 'SQL',
  xml: 'XML',
  shell: 'シェル',
  powershell: 'PowerShell',
  batch: 'Windows バッチ',
  csv: 'CSV',
  tsv: 'TSV',
};

/**
 * テキストの行数を数える。
 *
 * @param text - テキスト
 * @returns 行数(末尾の改行の後ろは数えない。空でも 1 行)
 */
export function lineCount(text: string): number {
  const n = text.split('\n').length;
  return text.endsWith('\n') && n > 1 ? n - 1 : n;
}

/**
 * 行番号付きのテキスト表示。
 * コード形式は色分けし、色分けできない・大きすぎる場合は色分けせずに表示する。
 * line を指定すると、その行に帯を重ねて表示位置まで移動する。
 */
@Component({
  selector: 'app-text-view',
  templateUrl: './text-view.component.html',
  styleUrl: './text-view.component.css',
  encapsulation: ViewEncapsulation.None,
})
export class TextViewComponent {
  readonly content = input('');
  readonly format = input<TextFormat>('plain');
  /** 強調する行(1 始まり。null は強調しない) */
  readonly line = input<number | null>(null);
  /** 同じ行の選び直しの連番(変わるたびに行へ移動し直す) */
  readonly jump = input(0);

  private readonly highlighter = inject(HighlightService);
  /** 色分け済みの HTML(色分けしない場合は null) */
  readonly html = signal<string | null>(null);
  readonly numbers = computed(() => Array.from({ length: lineCount(this.content()) }, (_, i) => i + 1).join('\n'));
  /** 強調する行(行数を超える指定は最終行) */
  readonly hitLine = computed(() => {
    const line = this.line();
    return line && line > 0 ? Math.min(line, lineCount(this.content())) : null;
  });
  private readonly hit = viewChild<ElementRef<HTMLElement>>('hit');
  readonly tooLarge = computed(() => this.format() !== 'plain' && this.content().length > MAX_HIGHLIGHT_CHARS);
  /** 最新の色分けの完了を待つ(テスト用) */
  rendered: Promise<void> = Promise.resolve();
  private seq = 0;

  constructor() {
    // 帯の位置が描画に反映されてから、帯が見える位置まで移動する
    afterRenderEffect(() => {
      this.hitLine();
      this.jump();
      this.hit()?.nativeElement.scrollIntoView({ block: 'center' });
    });
    effect(() => {
      const content = this.content();
      const format = this.format();
      const seq = ++this.seq;
      this.html.set(null);
      if (format === 'plain') {
        this.rendered = Promise.resolve();
        return;
      }
      this.rendered = this.highlighter.highlight(content, format).then((h) => {
        if (seq === this.seq) this.html.set(h);
      });
    });
  }
}
