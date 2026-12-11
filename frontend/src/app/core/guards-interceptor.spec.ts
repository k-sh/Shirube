import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { adminGuard, authGuard } from './guards';

const user = { id: 1, username: 'u', displayName: 'U', role: 'user' as const, isActive: true, createdAt: '' };

describe('guards', () => {
  let auth: { ensureLoaded: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    auth = { ensureLoaded: vi.fn() };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: auth }] });
  });
  const run = (g: typeof authGuard, url = '/x') =>
    TestBed.runInInjectionContext(() => g({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot)) as Promise<boolean | UrlTree>;

  it('authGuard: ログイン済みは通過、未ログインは returnUrl 付きでログインへ', async () => {
    auth.ensureLoaded.mockResolvedValue(user);
    expect(await run(authGuard)).toBe(true);
    auth.ensureLoaded.mockResolvedValue(null);
    const tree = (await run(authGuard, '/knowledge?path=a')) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(tree)).toBe('/login?returnUrl=%2Fknowledge%3Fpath%3Da');
  });

  it('adminGuard: 管理者のみ通過', async () => {
    auth.ensureLoaded.mockResolvedValue({ ...user, role: 'admin' });
    expect(await run(adminGuard)).toBe(true);
    auth.ensureLoaded.mockResolvedValue(user);
    expect(TestBed.inject(Router).serializeUrl((await run(adminGuard)) as UrlTree)).toBe('/chat');
    auth.ensureLoaded.mockResolvedValue(null);
    expect((await run(adminGuard)) instanceof UrlTree).toBe(true);
  });
});

describe('authInterceptor', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let auth: AuthService;
  let router: Router;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()] });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  it('API の 401 で状態をクリアしてログインへ', async () => {
    auth.user.set(user);
    const p = firstValueFrom(http.get('/api/sessions'));
    ctrl.expectOne('/api/sessions').flush(null, { status: 401, statusText: 'x' });
    await expect(p).rejects.toBeTruthy();
    expect(auth.user()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('認証 API の 401 や他のエラーはそのまま', async () => {
    auth.user.set(user);
    const p1 = firstValueFrom(http.get('/api/auth/me'));
    ctrl.expectOne('/api/auth/me').flush(null, { status: 401, statusText: 'x' });
    await expect(p1).rejects.toBeTruthy();
    const p2 = firstValueFrom(http.get('/api/x'));
    ctrl.expectOne('/api/x').flush(null, { status: 500, statusText: 'x' });
    await expect(p2).rejects.toBeTruthy();
    expect(auth.user()).toEqual(user);
    expect(router.navigate).not.toHaveBeenCalled();
    const p3 = firstValueFrom(http.get('/api/y'));
    ctrl.expectOne('/api/y').flush({ ok: 1 });
    expect(await p3).toEqual({ ok: 1 });
  });
});
