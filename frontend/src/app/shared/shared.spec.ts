import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ExcelViewComponent, sheetIndex } from './excel-view.component';
import { joinPath, MarkdownComponent } from './markdown.component';
import { ICONS, IconComponent, createIconSvg, type IconName } from './icon.component';
import { MERMAID_THEME, MermaidService } from './mermaid.service';
import { HighlightService, MAX_HIGHLIGHT_CHARS, resolveLanguage } from './highlight.service';
import { makeSheet } from '../testing-sheet';

@Component({
  imports: [MarkdownComponent],
  template: `<app-markdown [content]="content()" [baseDir]="baseDir()" [rootDir]="rootDir()" (renderComplete)="completed = completed + 1" (anchorClick)="anchors.push($event)" />`,
})
class HostComponent {
  readonly content = signal('');
  readonly baseDir = signal<string | null>(null);
  readonly rootDir = signal('');
  completed = 0;
  anchors: string[] = [];
}

describe('MarkdownComponent', () => {
  let mermaid: { render: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    mermaid = { render: vi.fn().mockResolvedValue('<svg><g><text>図</text></g><script>alert(1)</script></svg>') };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: MermaidService, useValue: mermaid }] });
  });

  async function render(content: string, baseDir: string | null = null, rootDir = '') {
    const f = TestBed.createComponent(HostComponent);
    f.componentInstance.content.set(content);
    f.componentInstance.baseDir.set(baseDir);
    f.componentInstance.rootDir.set(rootDir);
    await f.whenStable();
    const md = f.debugElement.children[0].componentInstance as MarkdownComponent;
    await md.rendered;
    return { f, md, el: f.nativeElement.querySelector('app-markdown') as HTMLElement };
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
    // 先頭に BOM があっても見出しにせず除く
    const bom = await render('\uFEFF---\noriginal: x.xlsx\n---\n# 本文');
    expect(bom.el.querySelectorAll('h1, h2')).toHaveLength(1);
    expect(bom.el.textContent?.trim()).toBe('本文');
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
    expect(nav).toHaveBeenCalledWith(['/knowledge'], { queryParams: { path: 'sys/手順.md' }, fragment: undefined });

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

  it('rootDir 指定時は相対リンク・相対画像の .. を rootDir の中に止める', async () => {
    const { el } = await render('[外](../../../b/x.md) ![i](../../img.png)', 'sys/sub', 'sys');
    expect(el.querySelector('a')?.getAttribute('data-knowledge-path')).toBe('sys/b/x.md');
    expect(el.querySelector('img')?.getAttribute('src')).toBe(`/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('sys/img.png')}`);
  });

  it('見出しに章の名前(GitHub の規則)の目印を付け、<a id> / <a name> の値も目印にする。id 属性は付けない', async () => {
    const { el, md } = await render(
      '# 概要\n\n## Getting Started!\n\n## 概要\n\n### 手順 (1) & 注意\n\n<a id="top"></a><a name="old"></a>\n\n<h4 id="cookie">x</h4>',
      'sys',
    );
    const anchors = Array.from(el.querySelectorAll('[data-anchor]')).map((e) => e.getAttribute('data-anchor'));
    expect(anchors).toEqual(['概要', 'getting-started', '概要-1', '手順-1--注意', 'top', 'old', 'x']);
    expect(el.querySelector('[id]')).toBeNull();
    expect(el.querySelector('a[name]')).toBeNull();
    expect(md.findAnchor('概要-1')?.tagName).toBe('H2');
    expect(md.findAnchor(encodeURIComponent('概要'))?.tagName).toBe('H1');
    expect(md.findAnchor('top')?.tagName).toBe('A');
    expect(md.findAnchor('なし')).toBeNull();
    expect(md.findAnchor('%E0%A4%A')).toBeNull();
    // 見出しを文書の順番で取得する(knowledge-view 8.7)
    expect(md.headingAt(0)?.textContent).toBe('概要');
    expect(md.headingAt(4)?.textContent).toBe('x');
    expect(md.headingAt(5)).toBeNull();
    expect(md.headingAt(-1)).toBeNull();
  });

  it('章付きリンク: knowledge:// と相対リンクは章を付けて移動し、同じファイル内の章は移動せず通知する', async () => {
    const { el, f } = await render(
      `[a](knowledge://${encodeURI('sys/手順.md')}#${encodeURIComponent('概要')}) [b](./other.md#%E6%89%8B%E9%A0%86) [c](#${encodeURIComponent('概要')}) [d](#)`,
      'sys',
    );
    const links = el.querySelectorAll('a');
    expect(links[0].getAttribute('href')).toBe(`/knowledge?path=${encodeURIComponent('sys/手順.md')}#${encodeURIComponent('概要')}`);
    expect(links[0].getAttribute('data-knowledge-anchor')).toBe('概要');
    expect(links[1].getAttribute('data-knowledge-path')).toBe('sys/other.md');
    expect(links[1].getAttribute('data-knowledge-anchor')).toBe('手順');
    expect(links[2].getAttribute('data-anchor-link')).toBe('概要');
    expect(links[3].getAttribute('data-anchor-link')).toBeNull();

    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    links[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(nav).toHaveBeenCalledWith(['/knowledge'], { queryParams: { path: 'sys/other.md' }, fragment: '手順' });
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[2].dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(f.componentInstance.anchors).toEqual(['概要']);
    expect(nav).toHaveBeenCalledTimes(1);
  });

  it('チャットの回答(baseDir なし)では #章 リンクを通知の対象にしない', async () => {
    const { el } = await render('[c](#x)');
    expect(el.querySelector('a')?.getAttribute('data-anchor-link')).toBeNull();
  });

  it('描画が完了するたびに renderComplete を発行し、途中で内容が変わった古い描画は発行しない', async () => {
    let resolve!: (v: string) => void;
    mermaid.render.mockReturnValueOnce(new Promise<string>((r) => (resolve = r)));
    const f = TestBed.createComponent(HostComponent);
    f.componentInstance.content.set('```mermaid\ngraph TD; A-->B\n```');
    await f.whenStable();
    const md = f.debugElement.children[0].componentInstance as MarkdownComponent;
    const first = md.rendered;
    f.componentInstance.content.set('本文');
    await f.whenStable();
    await md.rendered;
    expect(f.componentInstance.completed).toBe(1);
    resolve('<svg></svg>');
    await first;
    expect(f.componentInstance.completed).toBe(1);
  });

  it('baseDir 未指定の相対画像はそのまま', async () => {
    const { el } = await render('![x](a.png)');
    expect(el.querySelector('img')?.getAttribute('src')).toBe('a.png');
  });

  it('言語名付きのコードブロックを色分けし、言語名なし・対応外・mermaid は色分けしない', async () => {
    const hl = TestBed.inject(HighlightService);
    const spy = vi.spyOn(hl, 'highlight');
    const { el } = await render('```ts\nconst a = 1;\n```\n\n```\nplain\n```\n\n```cobol\nMOVE\n```');
    const codes = el.querySelectorAll('pre code');
    expect(codes[0].classList.contains('hljs')).toBe(true);
    expect(codes[0].querySelector('.hljs-keyword')?.textContent).toBe('const');
    expect(codes[0].textContent).toBe('const a = 1;\n');
    expect(codes[1].classList.contains('hljs')).toBe(false);
    expect(codes[2].classList.contains('hljs')).toBe(false);
    expect(codes[2].textContent).toBe('MOVE\n');
    mermaid.render.mockRejectedValue(new Error('x'));
    spy.mockClear();
    await render('```mermaid\nbad\n```');
    expect(spy).not.toHaveBeenCalled();
  });

  it('joinPath', () => {
    expect(joinPath('', 'a/b')).toBe('a/b');
    expect(joinPath('a', '../../x')).toBe('x');
    expect(joinPath('a/b', './c//d')).toBe('a/b/c/d');
    expect(joinPath('k/a', '../../x', 'k')).toBe('k/x');
    expect(joinPath('k', '..', 'k')).toBe('k');
  });
});

describe('HighlightService', () => {
  it('別名を解決する', () => {
    for (const [a, b] of [
      ['C', 'c'],
      ['h', 'c'],
      ['make', 'makefile'],
      ['mk', 'makefile'],
      ['ts', 'typescript'],
      ['tsx', 'typescript'],
      ['yml', 'yaml'],
      ['sh', 'bash'],
      ['shell', 'bash'],
      ['zsh', 'bash'],
      ['js', 'javascript'],
      ['py', 'python'],
      ['html', 'xml'],
      ['json', 'json'],
      ['sql', 'sql'],
      ['powershell', 'powershell'],
      ['ps1', 'powershell'],
      ['batch', 'dos'],
      ['bat', 'dos'],
      ['cmd', 'dos'],
    ]) {
      expect(resolveLanguage(a)).toBe(b);
    }
    expect(resolveLanguage('cobol')).toBeUndefined();
  });

  it('実際の highlight.js で対応言語をすべて色分けし、エスケープを保つ', async () => {
    const svc = new HighlightService();
    const samples: Array<[string, string]> = [
      ['#include <stdio.h>\nint main(void) { return 0; }', 'c'],
      ['all:\n\tcc main.c', 'makefile'],
      ['const a: number = 1;', 'typescript'],
      ['key: value', 'yaml'],
      ['{"a": 1}', 'json'],
      ['SELECT * FROM t;', 'sql'],
      ['echo "hi"', 'bash'],
      ['let x = 1;', 'javascript'],
      ['def f(): pass', 'python'],
      ['<a href="x">t</a>', 'xml'],
      ['# memo\nfunction F { param($a) Write-Host $a }', 'powershell'],
      ['REM memo\n@echo off\nset A=1', 'dos'],
    ];
    for (const [code, lang] of samples) {
      const html = (await svc.highlight(code, lang)) as string;
      expect(html).toContain('hljs-');
      const div = document.createElement('div');
      div.innerHTML = html;
      expect(div.textContent).toBe(code);
      expect(div.querySelector(':not(span)')).toBeNull();
    }
  });

  it('対応外・大きすぎる入力・失敗は null、失敗後は読み込み直す', async () => {
    const svc = new HighlightService();
    const api = { highlight: vi.fn().mockReturnValue({ value: '<span class="hljs-string">x</span><img src=x onerror=alert(1)>' }) };
    svc.loader = vi.fn().mockRejectedValueOnce(new Error('load')).mockResolvedValue(api);
    expect(await svc.highlight('x', 'cobol')).toBeNull();
    expect(await svc.highlight('x'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'c')).toBeNull();
    expect(svc.loader).not.toHaveBeenCalled();
    expect(await svc.highlight('x', 'c')).toBeNull();
    expect(await svc.highlight('x', 'c')).toBe('<span class="hljs-string">x</span>');
    expect(svc.loader).toHaveBeenCalledTimes(2);
    expect(api.highlight).toHaveBeenCalledWith('x', { language: 'c', ignoreIllegals: true });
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
    expect(api.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ securityLevel: 'strict', htmlLabels: false, theme: 'base', themeVariables: MERMAID_THEME }),
    );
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
    f.componentRef.setInput('sheets', [makeSheet('S1', [['a', 'b']]), makeSheet('S2', [], { truncated: true })]);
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
    const sheets = [makeSheet('S1', [['a']]), makeSheet('集計', [['b']])];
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
    const sheets = [makeSheet('A', []), makeSheet('2', []), makeSheet('C', [])];
    expect(sheetIndex(sheets, null)).toBe(0);
    expect(sheetIndex(sheets, '3')).toBe(2);
    expect(sheetIndex(sheets, 'C')).toBe(2);
    // 数字のシート名は名前を優先
    expect(sheetIndex(sheets, '2')).toBe(1);
    expect(sheetIndex(sheets, '0')).toBe(0);
    expect(sheetIndex(sheets, '9')).toBe(0);
    expect(sheetIndex(sheets, '無い')).toBe(0);
  });

  it('列幅・行の高さ・結合・書式を反映し、非表示の行・列は描画しない', async () => {
    const f = TestBed.createComponent(ExcelViewComponent);
    f.componentRef.setInput('sheets', [
      makeSheet(
        'S',
        [
          ['見出し', '隠し', 'c'],
          ['結合', '', ''],
          ['隠し行', '', ''],
        ],
        {
          colWidths: [100, 0, 50],
          rowHeights: [30, 20, 0],
          merges: [{ row: 1, col: 0, rowSpan: 1, colSpan: 3 }],
          styleIds: [
            [0, -1, -1],
            [-1, -1, -1],
            [-1, -1, -1],
          ],
          styles: [{ bold: true, background: '#ffff00' }],
        },
      ),
    ]);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(Array.from(el.querySelectorAll('col')).map((c) => c.style.width)).toEqual(['40px', '100px', '50px']);
    expect(Array.from(el.querySelectorAll('thead th.col-head')).map((t) => t.textContent)).toEqual(['A', 'C']);
    expect(Array.from(el.querySelectorAll('tbody tr')).map((r) => (r as HTMLElement).style.height)).toEqual(['30px', '20px']);
    expect(el.textContent).not.toContain('隠し');
    const merged = el.querySelector('td[data-cell="1:0"]') as HTMLTableCellElement;
    expect(merged.colSpan).toBe(2);
    expect(merged.textContent?.trim()).toBe('結合');
    const head = el.querySelector('td[data-cell="0:0"]') as HTMLElement;
    expect(head.style.fontWeight).toBe('bold');
    expect(head.style.backgroundColor).toBe('rgb(255, 255, 0)');
    expect((el.querySelector('[data-testid=sheet-canvas]') as HTMLElement).style.width).toBe('190px');
  });

  it('画像を見出しの分だけずらした位置に重ね、表示できない・読み込みに失敗した画像は枠を出す。範囲外の省略を表示する', async () => {
    const f = TestBed.createComponent(ExcelViewComponent);
    const images = [
      { index: 0, left: 10, top: 5, width: 50, height: 40, supported: true, url: '/api/knowledge/excel-image?x&image=0' },
      { index: 1, left: 0, top: 0, width: 30, height: 20, supported: false },
      { index: 2, left: 64, top: 20, width: 10, height: 10, supported: true, url: '/api/knowledge/excel-image?x&image=2' },
    ];
    f.componentRef.setInput('sheets', [makeSheet('S', [['a', 'b']], { images, truncated: true }), makeSheet('T', [['c']], { images: [images[2]] })]);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const imgs = el.querySelectorAll<HTMLImageElement>('[data-testid=sheet-image]');
    expect(imgs).toHaveLength(2);
    expect([imgs[0].style.left, imgs[0].style.top, imgs[0].style.width, imgs[0].style.height]).toEqual(['50px', '27px', '50px', '40px']);
    expect(imgs[0].getAttribute('alt')).toBe('シートの画像 1');
    const bad = el.querySelector('[data-testid=sheet-image-unsupported]') as HTMLElement;
    expect(bad.textContent?.trim()).toBe('表示できない画像');
    expect([bad.style.left, bad.style.top]).toEqual(['40px', '22px']);
    expect(el.querySelector('[data-testid=sheet-truncated]')).not.toBeNull();

    imgs[1].dispatchEvent(new Event('error'));
    await f.whenStable();
    expect(el.querySelectorAll('[data-testid=sheet-image]')).toHaveLength(1);
    expect(el.querySelectorAll('[data-testid=sheet-image-unsupported]')).toHaveLength(2);
    // 別のシートの同じ番号の画像は影響を受けない
    (el.querySelectorAll('[role=tab]')[1] as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelectorAll('[data-testid=sheet-image]')).toHaveLength(1);
    expect(el.querySelector('[data-testid=sheet-truncated]')).toBeNull();
  });

  it('シートが無い場合', async () => {
    const f = TestBed.createComponent(ExcelViewComponent);
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('シートがありません');
  });
});

describe('IconComponent', () => {
  @Component({ imports: [IconComponent], template: '<app-icon [name]="name()" [size]="size()" />' })
  class Host {
    readonly name = signal<IconName>('copy');
    readonly size = signal(16);
  }

  it('Lucide のアイコンを装飾用の SVG として描き、名前と大きさの変更に追従する', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const host = (f.nativeElement as HTMLElement).querySelector('app-icon')!;
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.classList.contains('icon')).toBe(true);
    let svg = host.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('16');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    expect(svg.getAttribute('stroke-width')).toBe('1.5');
    expect(svg.children.length).toBe(ICONS.copy.length);
    f.componentInstance.name.set('signpost');
    f.componentInstance.size.set(20);
    await f.whenStable();
    expect(host.querySelectorAll('svg').length).toBe(1);
    svg = host.querySelector('svg')!;
    expect(svg.getAttribute('height')).toBe('20');
    expect(svg.children.length).toBe(ICONS.signpost.length);
  });

  it('子要素の属性をそのまま写す', () => {
    const svg = createIconSvg(document, [['circle', { cx: 12, cy: 12, r: 3 }]], 24);
    const c = svg.querySelector('circle')!;
    expect(c.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect([c.getAttribute('cx'), c.getAttribute('r')]).toEqual(['12', '3']);
  });
});
