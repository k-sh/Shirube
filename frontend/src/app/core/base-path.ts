import { Pipe, type PipeTransform } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';

/**
 * 公開しているサブパス(`<base href>` の path から末尾の `/` を除いたもの)。
 * ルートで公開しているときは空。
 *
 * @returns サブパス(例 `/knowledge`)。ルートなら空文字
 */
export function basePath(): string {
  return new URL(document.baseURI).pathname.replace(/\/+$/, '');
}

/**
 * API の URL(`/api/…`)を、公開しているサブパスの下へ向ける。
 * `<a href>`・`<img src>`・`<iframe src>`・`fetch`・`window.open` に渡す URL に使う。
 *
 * @param url - URL
 * @returns `/api/` で始まる URL にはサブパスを前置したもの。ほかはそのまま
 */
export function appUrl(url: string): string {
  return url.startsWith('/api/') ? basePath() + url : url;
}

/** テンプレートで API の URL をサブパスの下へ向ける(`appUrl` と同じ) */
@Pipe({ name: 'appUrl' })
export class AppUrlPipe implements PipeTransform {
  /**
   * @param url - URL
   * @returns サブパスの下へ向けた URL
   */
  transform(url: string): string {
    return appUrl(url);
  }
}

/**
 * HttpClient の要求のうち `/api/` で始まる URL を、サブパスの下へ向ける。
 *
 * @param req - 送る要求
 * @param next - 次の処理
 * @returns 応答
 */
export const basePathInterceptor: HttpInterceptorFn = (req, next) => {
  const url = appUrl(req.url);
  return next(url === req.url ? req : req.clone({ url }));
};
