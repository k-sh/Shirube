import fs from 'node:fs';
import path from 'node:path';
import { isInside, realRoot, resolveWithin, toRel } from '../src/services/safe-path';
import { tmpDir, write } from './helpers';

describe('resolveWithin', () => {
  const base = tmpDir();
  const root = path.join(base, 'root');
  write(root, 'a/b.md', 'x');
  write(base, 'out.md', 'x');
  fs.symlinkSync(path.join(base, 'out.md'), path.join(root, 'link.md'));
  fs.symlinkSync(path.join(root, 'a'), path.join(root, 'alink'));

  it('配下の相対パスを実パスに解決する', () => {
    expect(resolveWithin(root, 'a/b.md')).toBe(fs.realpathSync(path.join(root, 'a/b.md')));
    expect(resolveWithin(root, 'a\\b.md')).toBe(fs.realpathSync(path.join(root, 'a/b.md')));
    expect(resolveWithin(root, '')).toBe(fs.realpathSync(root));
    expect(resolveWithin(root, 'alink/b.md')).toBe(fs.realpathSync(path.join(root, 'a/b.md')));
  });

  it.each(['../out.md', 'a/../../out.md', '/etc/passwd', 'C:/x', '.hidden', 'a/.git/x', 'a\0b'])('不正パス %s は BAD_PATH', (p) => {
    expect(() => resolveWithin(root, p)).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
  });

  it('文字列以外は BAD_PATH', () => {
    expect(() => resolveWithin(root, 1 as unknown as string)).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
  });

  it('ルート外を指すシンボリックリンクは NOT_FOUND', () => {
    expect(() => resolveWithin(root, 'link.md')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('存在しないファイルは NOT_FOUND、mustExist=false なら論理パス', () => {
    expect(() => resolveWithin(root, 'none.md')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(resolveWithin(root, 'new/x.md', { mustExist: false })).toBe(path.join(fs.realpathSync(root), 'new/x.md'));
  });

  it('ルートが無い場合は NOT_FOUND', () => {
    expect(() => realRoot(path.join(base, 'nope'))).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('isInside / toRel', () => {
    expect(isInside('/a', '/a')).toBe(true);
    expect(isInside('/a', '/a/b')).toBe(true);
    expect(isInside('/a', '/ab')).toBe(false);
    expect(toRel('/a', '/a/b/c')).toBe('b/c');
  });
});
