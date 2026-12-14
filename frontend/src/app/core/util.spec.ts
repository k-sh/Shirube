import { HttpErrorResponse } from '@angular/common/http';
import { copyText, errorMessage, formatBytes, formatDateTime, formatDuration, knowledgeQuery, readCookie, splitKnowledgePath } from './util';

describe('util', () => {
  it('errorMessage: API エラー本文・詳細・接続不可・その他', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 400, error: { error: { message: '不正' } } }))).toBe('不正');
    expect(errorMessage(new HttpErrorResponse({ status: 400, error: { error: { message: '不正', details: [{ path: 'a.b', message: 'x' }] } } }))).toBe(
      '不正: a.b x',
    );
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

  it('formatDateTime: 端末の時刻でゼロ埋めし、読めない日時は空文字', () => {
    const d = new Date(2026, 0, 2, 3, 4, 5);
    expect(formatDateTime(d.toISOString())).toBe('2026/01/02 03:04');
    expect(formatDateTime(d.toISOString(), true)).toBe('2026/01/02 03:04:05');
    expect(formatDateTime(new Date(2026, 11, 31, 23, 59).toISOString())).toBe('2026/12/31 23:59');
    expect(formatDateTime('')).toBe('');
    expect(formatDateTime('bad')).toBe('');
  });

  it('formatDuration: 1 分未満は小数 1 桁の秒、1 分以上は分と 2 桁の秒', () => {
    expect(formatDuration(0)).toBe('0.0 秒');
    expect(formatDuration(-5)).toBe('0.0 秒');
    expect(formatDuration(440)).toBe('0.4 秒');
    expect(formatDuration(12_345)).toBe('12.3 秒');
    expect(formatDuration(59_940)).toBe('59.9 秒');
    expect(formatDuration(59_950)).toBe('1 分 00 秒');
    expect(formatDuration(60_000)).toBe('1 分 00 秒');
    expect(formatDuration(65_400)).toBe('1 分 05 秒');
    expect(formatDuration(3_600_000)).toBe('60 分 00 秒');
  });

  it('splitKnowledgePath: 単一構成はそのまま、複数構成は先頭をナレッジの名前に', () => {
    expect(splitKnowledgePath('sys/a.md', { names: ['default'], nested: false })).toEqual({ kb: null, rel: 'sys/a.md' });
    expect(splitKnowledgePath('sys/a.md')).toEqual({ kb: null, rel: 'sys/a.md' });
    const nested = { names: ['sys', 'b'], nested: true };
    expect(splitKnowledgePath('sys/dir/a.md', nested)).toEqual({ kb: 'sys', rel: 'dir/a.md' });
    expect(splitKnowledgePath('b', nested)).toEqual({ kb: 'b', rel: '' });
    expect(splitKnowledgePath('', nested)).toEqual({ kb: null, rel: '' });
  });

  it('knowledgeQuery', () => {
    expect(knowledgeQuery('a.md')).toEqual({ path: 'a.md' });
    expect(knowledgeQuery('a.xlsx', 'originals')).toEqual({ root: 'originals', path: 'a.xlsx' });
    expect(knowledgeQuery('a.xlsx', 'originals', '2')).toEqual({ root: 'originals', path: 'a.xlsx', sheet: '2' });
  });

  describe('copyText', () => {
    /** 安全なコンテキストかどうか・Clipboard API の有無・execCommand の結果を差し替えた document */
    function fakeDoc(opts: { secure: boolean; writeText?: (t: string) => Promise<void>; exec?: () => boolean }) {
      const doc = document.implementation.createHTMLDocument('t');
      const clipboard = opts.writeText ? { writeText: vi.fn(opts.writeText) } : undefined;
      Object.defineProperty(doc, 'defaultView', { value: { isSecureContext: opts.secure, navigator: { clipboard } } });
      let copiedValue: string | undefined;
      const exec = vi.fn((cmd: string) => {
        copiedValue = (doc.activeElement as HTMLTextAreaElement | null)?.value ?? doc.querySelector('textarea')?.value;
        expect(cmd).toBe('copy');
        return opts.exec ? opts.exec() : true;
      });
      Object.defineProperty(doc, 'execCommand', { value: exec });
      return { doc, clipboard, exec, copied: () => copiedValue };
    }

    it('安全なコンテキストでは Clipboard API で書き込む', async () => {
      const f = fakeDoc({ secure: true, writeText: async () => undefined });
      expect(await copyText('# 回答', f.doc)).toBe(true);
      expect(f.clipboard?.writeText).toHaveBeenCalledWith('# 回答');
      expect(f.exec).not.toHaveBeenCalled();
    });

    it('HTTP(安全でないコンテキスト)では execCommand で代替し、一時要素を残さない', async () => {
      const f = fakeDoc({ secure: false, writeText: async () => undefined });
      expect(await copyText('本文\n2 行目', f.doc)).toBe(true);
      expect(f.clipboard?.writeText).not.toHaveBeenCalled();
      expect(f.copied()).toBe('本文\n2 行目');
      expect(f.doc.querySelector('textarea')).toBeNull();
    });

    it('Clipboard API が拒否されたら代替し、代替も失敗・例外なら false', async () => {
      const denied = fakeDoc({ secure: true, writeText: async () => Promise.reject(new Error('denied')) });
      expect(await copyText('a', denied.doc)).toBe(true);
      expect(denied.exec).toHaveBeenCalled();
      expect(await copyText('a', fakeDoc({ secure: false, exec: () => false }).doc)).toBe(false);
      const thrown = fakeDoc({
        secure: false,
        exec: () => {
          throw new Error('unsupported');
        },
      });
      expect(await copyText('a', thrown.doc)).toBe(false);
      expect(thrown.doc.querySelector('textarea')).toBeNull();
    });

    it('defaultView が無くても代替手段を使う(既定は document)', async () => {
      const doc = document.implementation.createHTMLDocument('t');
      Object.defineProperty(doc, 'execCommand', { value: () => true });
      expect(await copyText('a', doc)).toBe(true);
    });
  });
});
