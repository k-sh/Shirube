import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HTML_URL_PREFIX, HtmlViewComponent, parseHtmlUrl } from '../pages/knowledge/html-view.component';
import { HighlightService } from '../shared/highlight.service';
import { MarkdownComponent } from '../shared/markdown.component';
import { MermaidService } from '../shared/mermaid.service';
import { AdminService } from './admin.service';
import { AppUrlPipe, appUrl, basePath, basePathInterceptor } from './base-path';
import { ChatService } from './chat.service';
import type { KnowledgeFile } from './models';

/**
 * `<base href>` を設定する(各テストの終わりに元へ戻す)。
 *
 * @param href - `<base href>` の値
 */
function setBase(href: string): void {
  let el = document.head.querySelector('base');
  if (!el) {
    el = document.createElement('base');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

describe('サブパスでの公開(frontend)', () => {
  afterEach(() => {
    document.head.querySelector('base')?.remove();
  });

  it('basePath / appUrl: ルートなら何も変えず、サブパスなら /api/ の URL にだけ前置する', () => {
    expect([basePath(), appUrl('/api/x')]).toEqual(['', '/api/x']);
    setBase('/');
    expect(basePath()).toBe('');
    setBase('/knowledge/');
    expect(basePath()).toBe('/knowledge');
    expect(appUrl('/api/sessions?x=1')).toBe('/knowledge/api/sessions?x=1');
    expect(appUrl('/knowledge/api/x')).toBe('/knowledge/api/x');
    expect(appUrl('https://example.com/api/x')).toBe('https://example.com/api/x');
    expect(appUrl('relative/api')).toBe('relative/api');
    setBase('/a/b/');
    expect(basePath()).toBe('/a/b');
  });

  it('pipe と interceptor: HttpClient の /api/ の要求にサブパスを前置し、それ以外はそのまま', async () => {
    setBase('/knowledge/');
    expect(new AppUrlPipe().transform('/api/files/1/content')).toBe('/knowledge/api/files/1/content');
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([basePathInterceptor])), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpClient);
    const ctrl = TestBed.inject(HttpTestingController);
    const a = firstValueFrom(http.get('/api/sessions'));
    ctrl.expectOne('/knowledge/api/sessions').flush({ ok: 1 });
    expect(await a).toEqual({ ok: 1 });
    const b = firstValueFrom(http.get('https://example.com/data'));
    ctrl.expectOne('https://example.com/data').flush({});
    await b;
    ctrl.verify();
  });

  it('fetch: 質問の送信と試し実行の URL がサブパスの下を向く。書き出しの URL も同じ', async () => {
    setBase('/knowledge/');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const chat = TestBed.inject(ChatService);
    const fetchChat = vi.fn().mockResolvedValue(new Response('event: done\ndata: {"type":"done"}\n\n', { status: 200 }));
    chat.fetchFn = fetchChat;
    await chat.ask('s1', 'q', [], () => undefined);
    expect(fetchChat.mock.calls[0][0]).toBe('/knowledge/api/sessions/s1/messages');
    const admin = TestBed.inject(AdminService);
    const fetchTrial = vi.fn().mockResolvedValue(new Response('event: done\ndata: {}\n\n', { status: 200 }));
    admin.fetchFn = fetchTrial;
    await admin.agentTrial({ question: 'q', model: null, system: null, changes: [] }, () => undefined, new AbortController().signal);
    expect(fetchTrial.mock.calls[0][0]).toBe('/knowledge/api/admin/agent-config/trial');
    expect(admin.agentConfigExportUrl()).toBe('/knowledge/api/admin/agent-config/export');
    expect(admin.agentConfigExportUrl('a b')).toBe('/knowledge/api/admin/agent-config/export?skill=a%20b');
  });

  it('HTML の表示: 枠の URL にサブパスを前置し、枠の中のリンクからサブパスを除いてナレッジを読み取る', async () => {
    setBase('/knowledge/');
    const o = 'http://h';
    expect(parseHtmlUrl(new URL(`http://h/knowledge${HTML_URL_PREFIX}knowledge/a/x.html`), o)).toEqual({ root: 'knowledge', path: 'a/x.html' });
    expect(parseHtmlUrl(new URL(`http://h${HTML_URL_PREFIX}knowledge/a/x.html`), o)).toBeNull();
    const file: KnowledgeFile = {
      root: 'knowledge',
      path: 'a/x',
      name: 'x',
      kind: 'html',
      size: 1,
      rawUrl: '/api/knowledge/raw?root=knowledge&path=a%2Fx',
      htmlUrl: `${HTML_URL_PREFIX}knowledge/a/x.html`,
      content: '<p>x</p>',
    };
    @Component({ imports: [HtmlViewComponent], template: `<app-html-view [file]="file()" />` })
    class Host {
      readonly file = signal(file);
    }
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: HighlightService, useValue: { highlight: vi.fn().mockResolvedValue(null) } }] });
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    expect((f.nativeElement as HTMLElement).querySelector('iframe')?.getAttribute('src')).toBe('/knowledge/api/knowledge/html/knowledge/a/x.html');
    vi.unstubAllGlobals();
  });

  it('Markdown の表示: 保存済みの本文の /api/ のリンクと画像、knowledge:// の画像、ナレッジへのリンクがサブパスの下を向く', async () => {
    setBase('/knowledge/');
    @Component({ imports: [MarkdownComponent], template: `<app-markdown [content]="content" />` })
    class Host {
      content =
        '[ファイル](/api/files/1/content) ![図](/api/knowledge/raw?root=knowledge&path=a.png) ![図2](knowledge://sys/b.png) [手順](knowledge://sys/c.md)';
    }
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: MermaidService, useValue: { render: vi.fn() } }] });
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const md = f.debugElement.children[0].componentInstance as MarkdownComponent;
    await md.rendered;
    const el = f.nativeElement as HTMLElement;
    const links = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/knowledge/api/files/1/content', `/knowledge/knowledge?path=${encodeURIComponent('sys/c.md')}`]);
    expect([...el.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([
      '/knowledge/api/knowledge/raw?root=knowledge&path=a.png',
      '/knowledge/api/knowledge/raw?root=knowledge&path=sys%2Fb.png',
    ]);
  });
});
