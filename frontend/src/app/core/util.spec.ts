import { HttpErrorResponse } from '@angular/common/http';
import { errorMessage, formatBytes, knowledgeQuery, readCookie } from './util';

describe('util', () => {
  it('errorMessage: API エラー本文・詳細・接続不可・その他', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 400, error: { error: { message: '不正' } } }))).toBe('不正');
    expect(
      errorMessage(new HttpErrorResponse({ status: 400, error: { error: { message: '不正', details: [{ path: 'a.b', message: 'x' }] } } })),
    ).toBe('不正: a.b x');
    expect(errorMessage(new HttpErrorResponse({ status: 0 }))).toBe('サーバに接続できません');
    expect(errorMessage(new HttpErrorResponse({ status: 502, error: null }))).toBe('エラーが発生しました (502)');
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage('x')).toBe('エラーが発生しました');
  });

  it('readCookie', () => {
    expect(readCookie('A', 'A=1; B=%E3%81%82')).toBe('1');
    expect(readCookie('B', 'A=1; B=%E3%81%82')).toBe('あ');
    expect(readCookie('C', 'A=1')).toBeUndefined();
    document.cookie = 'XSRF-TOKEN=tok';
    expect(readCookie('XSRF-TOKEN')).toBe('tok');
  });

  it('formatBytes', () => {
    expect(formatBytes(10)).toBe('10 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('knowledgeQuery', () => {
    expect(knowledgeQuery('a.md')).toEqual({ path: 'a.md' });
    expect(knowledgeQuery('a.xlsx', 'originals')).toEqual({ root: 'originals', path: 'a.xlsx' });
    expect(knowledgeQuery('a.xlsx', 'originals', '2')).toEqual({ root: 'originals', path: 'a.xlsx', sheet: '2' });
  });
});
