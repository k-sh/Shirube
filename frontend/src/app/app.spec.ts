import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, UrlSegment } from '@angular/router';
import { App } from './app';
import { chatMatcher, routes } from './app.routes';
import { AuthService } from './core/auth.service';

describe('App', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  });

  it('設定を読み込みタイトルに反映、未ログインではナビを出さない', async () => {
    const f = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController).expectOne('/api/config').flush({ title: 'QA!', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [] });
    await f.whenStable();
    expect(TestBed.inject(Title).getTitle()).toBe('QA!');
    expect(f.nativeElement.querySelector('.topbar')).toBeNull();
  });

  it('ログイン済みでナビを表示、管理者のみ管理リンク、ログアウト', async () => {
    const auth = TestBed.inject(AuthService);
    auth.user.set({ id: 1, username: 'u', displayName: 'ユーザ', role: 'user', isActive: true, createdAt: '' });
    const f = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController).expectOne('/api/config').flush({});
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=nav-admin]')).toBeNull();
    expect(el.querySelector('[data-testid=nav-account]')?.textContent).toContain('ユーザ');
    auth.user.set({ id: 1, username: 'u', displayName: 'ユーザ', role: 'admin', isActive: true, createdAt: '' });
    await f.whenStable();
    expect(el.querySelector('[data-testid=nav-admin]')).not.toBeNull();

    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const logout = vi.spyOn(auth, 'logout').mockResolvedValue();
    await f.componentInstance.logout();
    expect(logout).toHaveBeenCalled();
    expect(nav).toHaveBeenCalledWith(['/login']);
  });
});

describe('routes', () => {
  const seg = (...p: string[]) => p.map((s) => new UrlSegment(s, {}));
  it('chatMatcher は /chat と /chat/:id のみ一致', () => {
    expect(chatMatcher(seg('chat'))).toEqual({ consumed: seg('chat'), posParams: {} });
    expect(chatMatcher(seg('chat', 'abc'))!.posParams!['id'].path).toBe('abc');
    expect(chatMatcher(seg('chat', 'a', 'b'))).toBeNull();
    expect(chatMatcher(seg('admin'))).toBeNull();
    expect(chatMatcher([])).toBeNull();
  });

  it('各ページを遅延ロードできる', async () => {
    for (const r of routes.filter((x) => x.loadComponent)) {
      expect(await r.loadComponent!()).toBeTruthy();
    }
  });
});
