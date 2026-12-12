import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TextFormat } from '../../core/models';
import { HighlightService, MAX_HIGHLIGHT_CHARS } from '../../shared/highlight.service';
import { CsvViewComponent, MAX_TABLE_ROWS, parseDelimited } from './csv-view.component';
import { FORMAT_LABELS, lineCount, TextViewComponent } from './text-view.component';

describe('parseDelimited', () => {
  it('引用符内の区切り文字・改行・"" を 1 つのセルとして扱う', () => {
    expect(parseDelimited('名前,説明\n"a,b","1行目\n2行目"\n"say ""hi""",x\n', ',')).toEqual([
      ['名前', '説明'],
      ['a,b', '1行目\n2行目'],
      ['say "hi"', 'x'],
    ]);
  });

  it('CRLF・CR・BOM・末尾の改行なし・空のセル', () => {
    expect(parseDelimited('﻿a,b\r\n1,\r\n,2', ',')).toEqual([
      ['a', 'b'],
      ['1', ''],
      ['', '2'],
    ]);
    expect(parseDelimited('a\rb\r', ',')).toEqual([['a'], ['b']]);
    expect(parseDelimited('a,\n', ',')).toEqual([['a', '']]);
  });

  it('タブ区切りと、列数の不ぞろいを最大の列数にそろえる', () => {
    expect(parseDelimited('a\tb\tc\n1\n1\t2\t3\t4\n', '\t')).toEqual([
      ['a', 'b', 'c', ''],
      ['1', '', '', ''],
      ['1', '2', '3', '4'],
    ]);
  });

  it('空の入力・途中の引用符', () => {
    expect(parseDelimited('', ',')).toEqual([]);
    expect(parseDelimited('a"b,c', ',')).toEqual([['a"b', 'c']]);
    expect(parseDelimited('"未終了', ',')).toEqual([['未終了']]);
  });
});

@Component({
  imports: [TextViewComponent],
  template: `<app-text-view [content]="content()" [format]="format()" />`,
})
class TextHost {
  readonly content = signal('');
  readonly format = signal<TextFormat>('plain');
}

describe('TextViewComponent', () => {
  let hl: { highlight: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    hl = { highlight: vi.fn(async (code: string) => `<span class="hljs-keyword">${code}</span>`) };
    TestBed.configureTestingModule({ providers: [{ provide: HighlightService, useValue: hl }] });
  });

  async function render(content: string, format: TextFormat) {
    const f = TestBed.createComponent(TextHost);
    f.componentInstance.content.set(content);
    f.componentInstance.format.set(format);
    await f.whenStable();
    const tv = f.debugElement.children[0].componentInstance as TextViewComponent;
    await tv.rendered;
    await f.whenStable();
    return { f, tv, el: f.nativeElement as HTMLElement };
  }

  it('lineCount と FORMAT_LABELS', () => {
    expect(lineCount('')).toBe(1);
    expect(lineCount('a')).toBe(1);
    expect(lineCount('a\n')).toBe(1);
    expect(lineCount('a\nb')).toBe(2);
    expect(lineCount('\n\n')).toBe(2);
    expect(FORMAT_LABELS.sql).toBe('SQL');
  });

  it('プレーンテキストは行番号付きで色分けしない', async () => {
    const { el } = await render('a\nb\n', 'plain');
    expect(el.querySelector('.line-numbers')?.textContent).toBe('1\n2');
    expect(el.querySelector('.line-numbers')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('[data-testid=text-view]')?.textContent).toBe('a\nb\n');
    expect(el.querySelector('.hljs')).toBeNull();
    expect(hl.highlight).not.toHaveBeenCalled();
  });

  it('コード形式は色分けし、内容・形式の変更に追従する', async () => {
    const { f, tv, el } = await render('int x;', 'c');
    expect(hl.highlight).toHaveBeenCalledWith('int x;', 'c');
    expect(el.querySelector('code.hljs .hljs-keyword')?.textContent).toBe('int x;');
    f.componentInstance.format.set('plain');
    await f.whenStable();
    await tv.rendered;
    await f.whenStable();
    expect(el.querySelector('.hljs')).toBeNull();
  });

  it('色分けできない場合は色分けせずに表示し、古い結果は捨てる', async () => {
    let resolveOld!: (v: string) => void;
    hl.highlight.mockImplementationOnce(() => new Promise((r) => (resolveOld = r))).mockResolvedValueOnce(null);
    const f = TestBed.createComponent(TextHost);
    f.componentInstance.format.set('sql');
    f.componentInstance.content.set('old');
    await f.whenStable();
    f.componentInstance.content.set('new');
    await f.whenStable();
    const tv = f.debugElement.children[0].componentInstance as TextViewComponent;
    await tv.rendered;
    resolveOld('<span>old</span>');
    await Promise.resolve();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.hljs')).toBeNull();
    expect(el.querySelector('[data-testid=text-view]')?.textContent).toBe('new');
  });

  it('大きいファイルは理由を添える', async () => {
    hl.highlight.mockResolvedValue(null);
    const { el } = await render('x'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'json');
    expect(el.querySelector('[data-testid=text-view-note]')?.textContent).toContain('色分けしていません');
    const small = await render('x'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'plain');
    expect(small.el.querySelector('[data-testid=text-view-note]')).toBeNull();
  });
});

@Component({
  imports: [CsvViewComponent],
  template: `<app-csv-view [content]="content()" [delimiter]="delimiter()" />`,
})
class CsvHost {
  readonly content = signal('');
  readonly delimiter = signal(',');
}

describe('CsvViewComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [{ provide: HighlightService, useValue: { highlight: vi.fn() } }] }));

  async function render(content: string, delimiter = ',') {
    const f = TestBed.createComponent(CsvHost);
    f.componentInstance.content.set(content);
    f.componentInstance.delimiter.set(delimiter);
    await f.whenStable();
    return { f, el: f.nativeElement as HTMLElement };
  }

  it('先頭行を見出しにした表で表示し、テキストに切り替えられる', async () => {
    const { f, el } = await render('名前,説明\n"a,b","1\n2"\n');
    expect(el.querySelector('[data-testid=csv-mode-table]')?.getAttribute('aria-selected')).toBe('true');
    expect(Array.from(el.querySelectorAll('th')).map((t) => t.textContent)).toEqual(['名前', '説明']);
    expect(Array.from(el.querySelectorAll('tbody td')).map((t) => t.textContent)).toEqual(['a,b', '1\n2']);
    expect(el.querySelector('[data-testid=csv-truncated]')).toBeNull();
    (el.querySelector('[data-testid=csv-mode-text]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('[data-testid=csv-table]')).toBeNull();
    expect(el.querySelector('[data-testid=text-view]')?.textContent).toBe('名前,説明\n"a,b","1\n2"\n');
    expect(el.querySelector('[data-testid=csv-mode-text]')?.getAttribute('aria-selected')).toBe('true');
    (el.querySelector('[data-testid=csv-mode-table]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('[data-testid=csv-table]')).not.toBeNull();
  });

  it('上限を超える行は省略して案内し、空のファイルはテキストで表示する', async () => {
    const lines = ['h', ...Array.from({ length: MAX_TABLE_ROWS + 5 }, (_, i) => String(i))].join('\n');
    const { el } = await render(lines);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(MAX_TABLE_ROWS);
    expect(el.querySelector('[data-testid=csv-truncated]')?.textContent).toContain('2,000');
    const empty = await render('');
    expect(empty.el.querySelector('[data-testid=csv-table]')).toBeNull();
    expect(empty.el.querySelector('[data-testid=text-view]')).not.toBeNull();
  });
});
