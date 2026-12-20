import { afterRenderEffect, Component, computed, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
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
  template: `
    @if (tooLarge()) {
      <p class="muted text-view-note" data-testid="text-view-note">大きいファイルのため色分けしていません</p>
    }
    <div class="text-view" [attr.data-format]="format()">
      <pre class="line-numbers" aria-hidden="true">{{ numbers() }}</pre>
      <!-- 帯は本文の pre(最も長い行の幅まで広がる)の中に置き、横にスクロールしても行に付いて動く -->
      <pre class="code-lines">@if (hitLine(); as n) {<span #hit class="line-hit" [style.top]="'calc(var(--space-4) + ' + (n - 1) + ' * 1lh)'" aria-hidden="true" data-testid="line-hit" [attr.data-line]="n"></span>}@if (html(); as h) {<code class="hljs" data-testid="text-view" [innerHTML]="h"></code>} @else {<code data-testid="text-view">{{ content() }}</code>}</pre>
    </div>
  `,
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
