import { Component, computed, effect, inject, input, signal } from '@angular/core';
import type { TextFormat } from '../../core/models';
import { HighlightService, MAX_HIGHLIGHT_CHARS } from '../../shared/highlight.service';

/** 表示形式の名前(knowledge-view 5.6) */
export const FORMAT_LABELS: Record<TextFormat, string> = {
  plain: 'プレーンテキスト',
  c: 'C',
  makefile: 'Makefile',
  typescript: 'TypeScript',
  yaml: 'YAML',
  json: 'JSON',
  sql: 'SQL',
  xml: 'XML',
  csv: 'CSV',
  tsv: 'TSV',
};

/** 行数(末尾の改行の後ろは数えない。空でも 1 行) */
export function lineCount(text: string): number {
  const n = text.split('\n').length;
  return text.endsWith('\n') && n > 1 ? n - 1 : n;
}

/**
 * 行番号付きのテキスト表示(knowledge-view 5.1、5.2、5.7)。
 * コード形式は色分けし、色分けできない・大きすぎる場合は色分けせずに表示する。
 */
@Component({
  selector: 'app-text-view',
  template: `
    @if (tooLarge()) {
      <p class="muted text-view-note" data-testid="text-view-note">大きいファイルのため色分けしていません</p>
    }
    <div class="text-view" [attr.data-format]="format()">
      <pre class="line-numbers" aria-hidden="true">{{ numbers() }}</pre>
      @if (html(); as h) {
        <pre class="code-lines"><code class="hljs" data-testid="text-view" [innerHTML]="h"></code></pre>
      } @else {
        <pre class="code-lines"><code data-testid="text-view">{{ content() }}</code></pre>
      }
    </div>
  `,
})
export class TextViewComponent {
  readonly content = input('');
  readonly format = input<TextFormat>('plain');

  private readonly highlighter = inject(HighlightService);
  /** 色分け済みの HTML(色分けしない場合は null) */
  readonly html = signal<string | null>(null);
  readonly numbers = computed(() =>
    Array.from({ length: lineCount(this.content()) }, (_, i) => i + 1).join('\n'),
  );
  readonly tooLarge = computed(() => this.format() !== 'plain' && this.content().length > MAX_HIGHLIGHT_CHARS);
  /** 最新の色分けの完了を待つ(テスト用) */
  rendered: Promise<void> = Promise.resolve();
  private seq = 0;

  constructor() {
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
