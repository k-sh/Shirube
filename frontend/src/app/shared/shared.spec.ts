import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ExcelViewComponent, sheetIndex } from './excel-view.component';
import { joinPath, MarkdownComponent } from './markdown.component';
import { MermaidService } from './mermaid.service';

@Component({
  imports: [MarkdownComponent],
  template: `<app-markdown [content]="content()" [baseDir]="baseDir()" />`,
})
class HostComponent {
  readonly content = signal('');
  readonly baseDir = signal<string | null>(null);
}

describe('MarkdownComponent', () => {
  let mermaid: { render: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    mermaid = { render: vi.fn().mockResolvedValue('<svg><g><text>図</text></g><script>alert(1)</script></svg>') };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: MermaidService, useValue: mermaid }] });
  });

  async function render(content: string, baseDir: string | null = null) {
    const f = TestBed.createComponent(HostComponent);
    f.componentInstance.content.set(content);
    f.componentInstance.baseDir.set(baseDir);
    await f.whenStable();
    const md = f.debugElement.children[0].componentInstance as MarkdownComponent;
    await md.rendered;
    return { f, el: f.nativeElement.querySelector('app-markdown') as HTMLElement };
  }

  it('Markdown(表・コード)をレンダリングし、スクリプトを除去する', async () => {
    const { el } = await render('# 見出し\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```\n\n<script>alert(1)</script><img src=x onerror="alert(1)">');
    expect(el.querySelector('h1')?.textContent).toBe('見出し');
    expect(el.querySelector('table td')?.textContent).toBe('1');
    expect(el.querySelector('pre code')?.textContent).toContain('x');
    expect(el.querySelector('script')).toBeNull();
    expect(el.querySelector('img')?.getAttribute('onerror')).toBeNull();
  });

  it('フロントマターは表示しない', async () => {
    const { el } = await render('---\ntitle: x\n---\n本文');
    expect(el.textContent?.trim()).toBe('本文');
  });

  it('mermaid ブロックを SVG に変換(サニタイズ済み)', async () => {
    const { el } = await render('```mermaid\ngraph TD; A-->B\n```');
    expect(mermaid.render).toHaveBeenCalledWith('graph TD; A-->B\n');
    expect(el.querySelector('.mermaid-diagram svg')).not.toBeNull();
    expect(el.querySelector('.mermaid-diagram script')).toBeNull();
    expect(el.querySelector('pre')).toBeNull();
  });

  it('mermaid の構文エラーはコードを残しエラー表示', async () => {
    mermaid.render.mockRejectedValue(new Error('Parse error'));
    const { el } = await render('```mermaid\nbad\n```');
    expect(el.querySelector('pre code')?.textContent).toContain('bad');
    expect(el.querySelector('.mermaid-error')?.textContent).toContain('Parse error');
  });

  it('knowledge:// リンクと画像を変換し、クリックでナレッジへ遷移', async () => {
    const { el } = await render(
      `[手順](knowledge://${encodeURI('sys/手順.md')}) [壊れ](knowledge://%E0%A4%A) [外部](https://example.com) [内部](/api/files/1/content) ![図](knowledge://sys/a.png)`,
    );
    const links = el.querySelectorAll('a');
    expect(links[0].getAttribute('href')).toBe(`/knowledge?path=${encodeURIComponent('sys/手順.md')}`);
    expect(links[0].getAttribute('data-knowledge-path')).toBe('sys/手順.md');
    expect(links[1].getAttribute('data-knowledge-path')).toBe('%E0%A4%A');
    expect(links[2].getAttribute('target')).toBe('_blank');
    expect(links[2].getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[3].getAttribute('target')).toBeNull();
    expect(el.querySelector('img')?.getAttribute('src')).toBe('/api/knowledge/raw?root=knowledge&path=sys%2Fa.png');

    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[0].dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(nav).toHaveBeenCalledWith(['/knowledge'], { queryParams: { path: 'sys/手順.md' } });

    // 修飾キー付き・通常リンクはそのまま
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    links[0].dispatchEvent(ctrl);
    expect(ctrl.defaultPrevented).toBe(false);
    const meta = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
    links[0].dispatchEvent(meta);
    const shift = new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true });
    links[0].dispatchEvent(shift);
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[3].dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(nav).toHaveBeenCalledTimes(1);
  });

  it('baseDir 指定時は相対リンク・相対画像をナレッジ内に解決', async () => {
    const { el } = await render('[次](../other.md#sec) [同](./same.md) ![i](images/%E5%9B%B3.png) [アンカー](#top) [mail](mailto:a@b)', 'sys/sub');
    const links = el.querySelectorAll('a');
    expect(links[0].getAttribute('data-knowledge-path')).toBe('sys/other.md');
    expect(links[1].getAttribute('data-knowledge-path')).toBe('sys/sub/same.md');
    expect(links[2].getAttribute('data-knowledge-path')).toBeNull();
    expect(links[3].getAttribute('data-knowledge-path')).toBeNull();
    expect(el.querySelector('img')?.getAttribute('src')).toBe(`/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('sys/sub/images/図.png')}`);
  });

  it('baseDir 未指定の相対画像はそのまま', async () => {
    const { el } = await render('![x](a.png)');
    expect(el.querySelector('img')?.getAttribute('src')).toBe('a.png');
  });

  it('joinPath', () => {
    expect(joinPath('', 'a/b')).toBe('a/b');
    expect(joinPath('a', '../../x')).toBe('x');
    expect(joinPath('a/b', './c//d')).toBe('a/b/c/d');
  });
});

describe('MermaidService', () => {
  it('遅延ロードし初期化は 1 回、連番 ID で描画', async () => {
    const api = { initialize: vi.fn(), render: vi.fn().mockResolvedValue({ svg: '<svg/>' }) };
    const svc = new MermaidService();
    svc.loader = vi.fn().mockResolvedValue(api);
    expect(await svc.render('a')).toBe('<svg/>');
    await svc.render('b');
    expect(svc.loader).toHaveBeenCalledTimes(1);
    expect(api.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', htmlLabels: false }));
    expect(api.render.mock.calls.map((c) => c[0])).toEqual(['mermaid-1', 'mermaid-2']);
  });

  it('既定ローダは mermaid モジュールを読み込む', async () => {
    const mod = await new MermaidService().loader();
    expect(typeof mod.render).toBe('function');
  });

  it('DI(ルートインジェクタ)から単一インスタンスとして取得できる', () => {
    TestBed.resetTestingModule();
    const a = TestBed.inject(MermaidService);
    expect(a).toBeInstanceOf(MermaidService);
    expect(TestBed.inject(MermaidService)).toBe(a);
  });
});

describe('ExcelViewComponent', () => {
  it('シートを切り替えて表示、空・切り詰めの表示', async () => {
    const f = TestBed.createComponent(ExcelViewComponent);
    f.componentRef.setInput('sheets', [
      { name: 'S1', rows: [['a', 'b']], merges: [], truncated: false },
      { name: 'S2', rows: [], merges: [], truncated: true },
    ]);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[role=tab]').length).toBe(2);
    expect(el.querySelector('td')?.textContent).toBe('a');
    (el.querySelectorAll('[role=tab]')[1] as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.textContent).toContain('空のシートです');
    expect(el.textContent).toContain('先頭部分のみ');
  });

  it('initialSheet(番号・シート名)で最初のシートを選び、変更時も追従する', async () => {
    const sheets = [
      { name: 'S1', rows: [['a']], merges: [], truncated: false },
      { name: '集計', rows: [['b']], merges: [], truncated: false },
    ];
    const f = TestBed.createComponent(ExcelViewComponent);
    f.componentRef.setInput('sheets', sheets);
    f.componentRef.setInput('initialSheet', '2');
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('td')?.textContent).toBe('b');
    expect(el.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim()).toBe('集計');
    f.componentRef.setInput('initialSheet', 'S1');
    await f.whenStable();
    expect(el.querySelector('td')?.textContent).toBe('a');
  });

  it('sheetIndex: 番号(1 始まり)・名前・範囲外・未指定', () => {
    const sheets = [
      { name: 'A', rows: [], merges: [], truncated: false },
      { name: '2', rows: [], merges: [], truncated: false },
      { name: 'C', rows: [], merges: [], truncated: false },
    ];
    expect(sheetIndex(sheets, null)).toBe(0);
    expect(sheetIndex(sheets, '3')).toBe(2);
    expect(sheetIndex(sheets, 'C')).toBe(2);
    // 数字のシート名は名前を優先
    expect(sheetIndex(sheets, '2')).toBe(1);
    expect(sheetIndex(sheets, '0')).toBe(0);
    expect(sheetIndex(sheets, '9')).toBe(0);
    expect(sheetIndex(sheets, '無い')).toBe(0);
  });

  it('シートが無い場合', async () => {
    const f = TestBed.createComponent(ExcelViewComponent);
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('シートがありません');
  });
});
