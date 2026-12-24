import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { ChatService } from './chat.service';
import type { ChatEvent } from './models';

function sseResponse(text: string): Response {
  return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('ChatService', () => {
  let svc: ChatService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(ChatService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('回答の中止', async () => {
    const p = svc.stop('s1', 3);
    const req = http.expectOne({ method: 'POST', url: '/api/sessions/s1/stop' });
    expect(req.request.body).toEqual({ messageId: 3 });
    req.flush(null);
    await p;
  });

  it('セッション CRUD とメッセージ取得', async () => {
    const s = { id: 's1', title: 't', model: null, system: null, pinnedAt: null, createdAt: '', updatedAt: '' };
    let p: Promise<unknown> = svc.list();
    http.expectOne('/api/sessions').flush({ sessions: [s] });
    expect(await p).toEqual([s]);
    p = svc.create();
    http.expectOne({ method: 'POST', url: '/api/sessions' }).flush({ session: s });
    expect(await p).toEqual(s);
    p = svc.create('fast');
    const created = http.expectOne({ method: 'POST', url: '/api/sessions' });
    expect(created.request.body).toEqual({ model: 'fast' });
    created.flush({ session: s });
    await p;
    p = svc.create(null, 'system1');
    const withSystem = http.expectOne({ method: 'POST', url: '/api/sessions' });
    expect(withSystem.request.body).toEqual({ system: 'system1' });
    withSystem.flush({ session: s });
    await p;
    p = svc.setSystem('s1', 'system2');
    const ps = http.expectOne({ method: 'PATCH', url: '/api/sessions/s1' });
    expect(ps.request.body).toEqual({ system: 'system2' });
    ps.flush({ session: s });
    await p;
    p = svc.models();
    http.expectOne('/api/models').flush({ models: ['a'], defaultModel: 'a' });
    expect(await p).toEqual({ models: ['a'], defaultModel: 'a' });
    p = svc.setModel('s1', null);
    const pm = http.expectOne({ method: 'PATCH', url: '/api/sessions/s1' });
    expect(pm.request.body).toEqual({ model: null });
    pm.flush({ session: s });
    await p;
    p = svc.searchHistory('夜間 バッチ');
    const sh = http.expectOne((req) => req.url === '/api/sessions/search');
    expect(sh.request.params.get('q')).toBe('夜間 バッチ');
    sh.flush({ results: [], truncated: false });
    expect(await p).toEqual({ results: [], truncated: false });
    p = svc.setPinned('s1', true);
    const pp = http.expectOne({ method: 'PATCH', url: '/api/sessions/s1' });
    expect(pp.request.body).toEqual({ pinned: true });
    pp.flush({ session: s });
    await p;
    p = svc.setFeedback('s1', 5, { rating: 'bad', memo: 'm' });
    const pf = http.expectOne({ method: 'PUT', url: '/api/sessions/s1/messages/5/feedback' });
    expect(pf.request.body).toEqual({ rating: 'bad', memo: 'm' });
    pf.flush({ feedback: { rating: 'bad', memo: 'm' } });
    expect(await p).toEqual({ rating: 'bad', memo: 'm' });
    p = svc.deleteFeedback('s1', 5);
    http.expectOne({ method: 'DELETE', url: '/api/sessions/s1/messages/5/feedback' }).flush({ ok: true });
    await p;
    p = svc.rename('s1', 'n');
    const r = http.expectOne({ method: 'PATCH', url: '/api/sessions/s1' });
    expect(r.request.body).toEqual({ title: 'n' });
    r.flush({ session: s });
    await p;
    p = svc.remove('s1');
    http.expectOne({ method: 'DELETE', url: '/api/sessions/s1' }).flush({ ok: true });
    await p;
    p = svc.messages('s1');
    http.expectOne('/api/sessions/s1/messages').flush({ messages: [], busy: false });
    expect(await p).toEqual({ messages: [], busy: false });
  });

  it('upload は multipart で送る', async () => {
    const p = svc.upload('s1', new File(['x'], 'a.txt'));
    const r = http.expectOne('/api/sessions/s1/files');
    expect(r.request.body).toBeInstanceOf(FormData);
    expect((r.request.body as FormData).get('file')).toBeInstanceOf(File);
    r.flush({ file: { id: 'f' } });
    expect(await p).toEqual({ id: 'f' });
  });

  it('ask: CSRF ヘッダ付きで送信し SSE を受け取る', async () => {
    document.cookie = 'XSRF-TOKEN=abc';
    const fetchFn = vi.fn().mockResolvedValue(sseResponse('event: progress\ndata: {"type":"progress","text":"p"}\n\nevent: done\ndata: {"type":"done"}\n\n'));
    svc.fetchFn = fetchFn;
    const events: ChatEvent[] = [];
    await svc.ask('s1', 'q', ['f1'], (e) => events.push(e));
    expect(events).toEqual([{ type: 'progress', text: 'p' }, { type: 'done' }]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('/api/sessions/s1/messages');
    expect(init.headers['X-XSRF-TOKEN']).toBe('abc');
    expect(JSON.parse(init.body)).toEqual({ content: 'q', fileIds: ['f1'] });
  });

  it('ask: CSRF Cookie が無い場合は空ヘッダ', async () => {
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    const fetchFn = vi.fn().mockResolvedValue(sseResponse(''));
    svc.fetchFn = fetchFn;
    await svc.ask('s1', 'q', [], () => undefined);
    expect(fetchFn.mock.calls[0][1].headers['X-XSRF-TOKEN']).toBe('');
  });

  it('ask: エラー応答はメッセージ付きで例外', async () => {
    svc.fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: '生成中です' } }), { status: 409 }));
    await expect(svc.ask('s', 'q', [], () => undefined)).rejects.toThrow('生成中です');
    svc.fetchFn = vi.fn().mockResolvedValue(new Response('not json', { status: 500 }));
    await expect(svc.ask('s', 'q', [], () => undefined)).rejects.toThrow('送信に失敗しました (500)');
    svc.fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 400 }));
    await expect(svc.ask('s', 'q', [], () => undefined)).rejects.toThrow('送信に失敗しました (400)');
  });

  it('ask: ログイン切れ(401)はログイン状態を消してログイン画面へ戻す', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    auth.user.set({ id: 1, username: 'u', displayName: 'U', role: 'user', isActive: true, createdAt: '' });
    svc.fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'ログインしてください' } }), { status: 401 }));
    await expect(svc.ask('s', 'q', [], () => undefined)).rejects.toThrow('ログインしてください');
    expect(auth.user()).toBeNull();
    expect(nav).toHaveBeenCalledWith(['/login']);
  });

  it('既定の fetchFn はグローバル fetch を呼ぶ', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse(''));
    await TestBed.runInInjectionContext(() => new ChatService()).fetchFn('/x');
    expect(spy).toHaveBeenCalledWith('/x');
    spy.mockRestore();
  });
});
