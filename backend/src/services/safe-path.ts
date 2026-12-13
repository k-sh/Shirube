import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';

/**
 * ユーザ入力の相対パスを検証し、root 配下に解決する。
 * - 絶対パス / NUL / ".." / "." で始まるセグメント(隠しファイル)は拒否
 * - realpath でシンボリックリンクを解決し、root 外・root 内の隠しディレクトリ / 隠しファイルを指す場合は拒否
 * @returns 実パス(mustExist=false で存在しない場合は正規化した論理パス)
 */
export function resolveWithin(root: string, relPath: string, opts: { mustExist?: boolean } = {}): string {
  const mustExist = opts.mustExist ?? true;
  if (typeof relPath !== 'string' || relPath.includes('\0')) {
    throw new AppError('BAD_PATH', '不正なパスです');
  }
  const normalized = relPath.replace(/\\/g, '/');
  if (/^[a-zA-Z]:/.test(relPath) || normalized.startsWith('/')) {
    throw new AppError('BAD_PATH', '絶対パスは指定できません');
  }
  const segments = normalized.split('/').filter((s) => s !== '');
  for (const seg of segments) {
    if (seg === '..' || seg.startsWith('.')) throw new AppError('BAD_PATH', '不正なパスです');
  }
  const rootReal = realRoot(root);
  const target = path.join(rootReal, ...segments);
  if (!fs.existsSync(target)) {
    if (mustExist) throw new AppError('NOT_FOUND', 'ファイルが見つかりません');
    return target;
  }
  const real = fs.realpathSync(target);
  // ルート外・隠しディレクトリ内を指すリンクは存在しないものとして扱う
  if (!isVisibleInside(rootReal, real)) throw new AppError('NOT_FOUND', 'ファイルが見つかりません');
  return real;
}

/** root の実パス。root が存在しない場合は NOT_FOUND */
export function realRoot(root: string): string {
  if (!fs.existsSync(root)) throw new AppError('NOT_FOUND', 'ディレクトリが見つかりません');
  return fs.realpathSync(root);
}

export function isInside(rootReal: string, target: string): boolean {
  const rel = path.relative(rootReal, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * 実パスが root 内で公開してよい場所か(root 内にあり、root からのパスに `.` で始まるセグメントが無い)。
 * 隠しディレクトリ・隠しファイルを指すリンクから中身が見えないようにする
 */
export function isVisibleInside(rootReal: string, target: string): boolean {
  return (
    isInside(rootReal, target) &&
    !toRel(rootReal, target)
      .split('/')
      .some((s) => s.startsWith('.'))
  );
}

/** root からの相対パス(区切りは "/") */
export function toRel(rootReal: string, target: string): string {
  return path.relative(rootReal, target).split(path.sep).join('/');
}

/** 要求された相対パスを、ツリーや検索と同じ論理パス(区切りは "/"、空セグメントなし)にそろえる */
export function logicalRel(relPath: string): string {
  return relPath
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s !== '')
    .join('/');
}
