import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';

const user = { id: 1, username: 'u', displayName: 'U', role: 'admin' as const, isActive: true, createdAt: '' };

describe('AuthService', () => {
  let svc: AuthService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('loadConfig: 成功時は反映、失敗時は既定値', async () => {
    let p = svc.loadConfig();
    http.expectOne('/api/config').flush({ title: 'T', welcomeMessage: 'W', maxUploadMb: 1, allowedExtensions: [] });
    await p;
    expect(svc.config().title).toBe('T');
    p = svc.loadConfig();
    http.expectOne('/api/config').flush(null, { status: 500, statusText: 'x' });
    await p;
    expect(svc.config().title).toBe('T');
  });

  it('ensureLoaded: 初回のみ問い合わせ、401 なら null', async () => {
    let p = svc.ensureLoaded();
    http.expectOne('/api/auth/me').flush({ user });
    expect(await p).toEqual(user);
    expect(svc.isAdmin()).toBe(true);
    expect(await svc.ensureLoaded()).toEqual(user);
    svc.user.set(undefined);
    p = svc.ensureLoaded();
    http.expectOne('/api/auth/me').flush(null, { status: 401, statusText: 'x' });
    expect(await p).toBeNull();
    expect(svc.isAdmin()).toBe(false);
  });

  it('login / logout(失敗してもクリア)/ changePassword / clear', async () => {
    let p: Promise<unknown> = svc.login('u', 'p');
    const req = http.expectOne('/api/auth/login');
    expect(req.request.body).toEqual({ username: 'u', password: 'p' });
    req.flush({ user });
    await p;
    expect(svc.user()).toEqual(user);
    // ログイン後は設定を取り直し、ログイン済みにだけ返る案内できるシステムを受け取る
    http
      .expectOne('/api/config')
      .flush({ title: 'T', welcomeMessage: 'W', maxUploadMb: 1, allowedExtensions: [], systems: ['s1'], knowledge: { names: ['a'], nested: true } });
    await Promise.resolve();
    await Promise.resolve();
    expect(svc.config().systems).toEqual(['s1']);

    p = svc.logout();
    http.expectOne('/api/auth/logout').flush({}, { status: 500, statusText: 'x' });
    await expect(p).rejects.toBeTruthy();
    expect(svc.user()).toBeNull();
    expect(svc.config().systems).toBeUndefined();
    expect(svc.config().knowledge).toBeUndefined();
    expect(svc.config().title).toBe('T');

    p = svc.changePassword('a', 'b');
    const r = http.expectOne('/api/auth/password');
    expect(r.request.body).toEqual({ currentPassword: 'a', newPassword: 'b' });
    r.flush({ ok: true });
    await p;

    svc.user.set(user);
    svc.clear();
    expect(svc.user()).toBeNull();
  });
});
