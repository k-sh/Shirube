import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { AccountPage } from '../account/account.page';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  let auth: { login: ReturnType<typeof vi.fn>; config: () => { title: string } };
  let returnUrl: string | null;
  beforeEach(() => {
    returnUrl = null;
    auth = { login: vi.fn(), config: () => ({ title: 'QA' }) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              get queryParamMap() {
                return convertToParamMap(returnUrl ? { returnUrl } : {});
              },
            },
          },
        },
      ],
    });
  });

  async function setup() {
    const f = TestBed.createComponent(LoginPage);
    await f.whenStable();
    const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    f.componentInstance.username = 'u';
    f.componentInstance.password = 'p';
    return { f, nav };
  }

  it('タイトルと役割の説明「社内ナレッジの AI 司書」を表示する', async () => {
    const { f } = await setup();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.login-brand')?.textContent?.trim()).toBe('QA');
    expect(el.querySelector('[data-testid=login-tagline]')?.textContent).toBe('社内ナレッジの AI 司書');
  });

  it('成功時はチャットへ、returnUrl があればそこへ(外部 URL は無視)', async () => {
    auth.login.mockResolvedValue({});
    let { f, nav } = await setup();
    await f.componentInstance.submit();
    expect(auth.login).toHaveBeenCalledWith('u', 'p');
    expect(nav).toHaveBeenCalledWith('/chat');
    returnUrl = '/knowledge?path=a';
    ({ f, nav } = await setup());
    await f.componentInstance.submit();
    expect(nav).toHaveBeenCalledWith('/knowledge?path=a');
    returnUrl = '//evil.example.com';
    ({ f, nav } = await setup());
    await f.componentInstance.submit();
    expect(nav).toHaveBeenCalledWith('/chat');
    returnUrl = 'http://evil';
    ({ f, nav } = await setup());
    await f.componentInstance.submit();
    expect(nav).toHaveBeenCalledWith('/chat');
  });

  it('失敗時はエラーを表示', async () => {
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 401, error: { error: { message: 'ユーザ名またはパスワードが正しくありません' } } }));
    const { f } = await setup();
    await f.componentInstance.submit();
    await f.whenStable();
    expect(f.nativeElement.querySelector('[data-testid=login-error]').textContent).toContain('正しくありません');
    expect(f.componentInstance.busy()).toBe(false);
  });
});

describe('AccountPage', () => {
  let auth: { changePassword: ReturnType<typeof vi.fn>; user: () => object };
  beforeEach(() => {
    auth = { changePassword: vi.fn(), user: () => ({ username: 'u', displayName: 'U' }) };
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: auth }] });
  });

  it('確認不一致・成功・失敗', async () => {
    const f = TestBed.createComponent(AccountPage);
    await f.whenStable();
    const c = f.componentInstance;
    c.current = 'old';
    c.next = 'newpassword';
    c.confirm = 'other';
    await c.submit();
    expect(c.error()).toBe('新しいパスワードが一致しません');
    expect(auth.changePassword).not.toHaveBeenCalled();

    c.confirm = 'newpassword';
    auth.changePassword.mockResolvedValue(undefined);
    await c.submit();
    expect(auth.changePassword).toHaveBeenCalledWith('old', 'newpassword');
    expect(c.done()).toBe(true);
    expect(c.current).toBe('');
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('パスワードを変更しました');

    c.current = 'x';
    c.next = c.confirm = 'y';
    auth.changePassword.mockRejectedValue(new Error('現在のパスワードが正しくありません'));
    await c.submit();
    expect(c.error()).toBe('現在のパスワードが正しくありません');
    await f.whenStable();
    expect(f.nativeElement.querySelector('[role=alert]').textContent).toContain('正しくありません');
  });

  it('送信中は続けて押しても 2 回目を送らない', async () => {
    const f = TestBed.createComponent(AccountPage);
    await f.whenStable();
    const c = f.componentInstance;
    let finish!: () => void;
    auth.changePassword.mockReturnValue(new Promise<void>((r) => (finish = r)));
    c.current = 'old';
    c.next = c.confirm = 'newpassword';
    const first = c.submit();
    await f.whenStable();
    expect((f.nativeElement.querySelector('[data-testid=pw-submit]') as HTMLButtonElement).disabled).toBe(true);
    await c.submit();
    finish();
    await first;
    expect(auth.changePassword).toHaveBeenCalledTimes(1);
    expect(c.done()).toBe(true);
    expect(c.error()).toBe('');
    expect(c.busy()).toBe(false);
  });
});
