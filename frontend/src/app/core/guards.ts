import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * ログインしている利用者だけが開けるようにする。
 *
 * @param _route - 開こうとしている画面(使わない)
 * @param state - 開こうとしている URL(ログイン後に戻る先にする)
 * @returns ログインしていれば true。していなければログイン画面への URL
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/**
 * 管理者だけが開けるようにする。
 *
 * @returns 管理者なら true。そうでなければチャット画面への URL
 */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user?.role === 'admin' ? true : router.createUrlTree(['/chat']);
};
