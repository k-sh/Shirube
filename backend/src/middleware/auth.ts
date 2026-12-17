import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors';
import type { UserRow } from '../repositories/user.repository';
import type { AuthService } from '../services/auth.service';

export const AUTH_COOKIE = 'qa_token';
export const XSRF_COOKIE = 'XSRF-TOKEN';
export const XSRF_HEADER = 'x-xsrf-token';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserRow;
  }
}

/**
 * Cookie の JWT を検証して req.user を設定する(未ログインでもエラーにしない)。
 *
 * @param auth - トークンの検証に使う認証サービス
 * @returns Express のミドルウェア
 */
export function attachUser(auth: AuthService) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    req.user = auth.verify(req.cookies?.[AUTH_COOKIE]);
    next();
  };
}

export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(new AppError('UNAUTHENTICATED', 'ログインしてください'));
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(new AppError('UNAUTHENTICATED', 'ログインしてください'));
  if (req.user.role !== 'admin') return next(new AppError('FORBIDDEN', '管理者権限が必要です'));
  next();
}

/**
 * ログイン・CSRF の Cookie の Path。
 *
 * @param basePath - 公開するサブパス(ルートなら空)
 * @returns サブパスなら `<サブパス>/`、ルートなら `/`
 */
export function cookiePath(basePath: string): string {
  return basePath ? `${basePath}/` : '/';
}

/**
 * CSRF 対策(Double Submit Cookie)。
 * XSRF-TOKEN Cookie を発行し、状態変更リクエストでは同値の X-XSRF-TOKEN ヘッダを要求する。
 *
 * @param secure - true なら Cookie に Secure 属性を付ける(HTTPS で運用するとき)
 * @param cookieDir - Cookie の Path(サブパスで公開するときは `<サブパス>/`)
 * @returns Express のミドルウェア
 */
export function csrf(secure: boolean, cookieDir: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    let token: string | undefined = req.cookies?.[XSRF_COOKIE];
    if (!token) {
      token = crypto.randomBytes(24).toString('hex');
      res.cookie(XSRF_COOKIE, token, { sameSite: 'strict', secure, httpOnly: false, path: cookieDir });
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const header = req.get(XSRF_HEADER);
    const cookie = req.cookies?.[XSRF_COOKIE];
    if (!cookie || !header || header.length !== cookie.length || !crypto.timingSafeEqual(Buffer.from(header), Buffer.from(cookie))) {
      return next(new AppError('CSRF', '不正なリクエストです(CSRF)'));
    }
    next();
  };
}
