import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';

/**
 * 利用者が入力した相対パスを検証し、root 配下に解決する。
 * - 絶対パス / NUL / ".." / "." で始まるセグメント(隠しファイル)は拒否する
 * - realpath でシンボリックリンクを解決し、root 外・root 内の隠しディレクトリ / 隠しファイルを指す場合は拒否する
 *
 * @param root - 公開してよいディレクトリ(ナレッジ・原本など)
 * @param relPath - root からの相対パス(利用者の入力)
 * @param opts - mustExist を false にすると、存在しないパスも拒否せず返す(既定は true)
 * @returns 実パス。mustExist が false で存在しない場合は正規化した論理パス
 * @throws AppError(BAD_PATH) 絶対パス・NUL・`..`・`.` で始まるセグメントを含むとき
 * @throws AppError(NOT_FOUND) 存在しないとき(mustExist が true の場合)、またはリンクが root の外・隠しファイルを指すとき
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

/**
 * root の実パスを返す。
 *
 * @param root - ディレクトリのパス
 * @returns シンボリックリンクを解決した実パス
 * @throws AppError(NOT_FOUND) root が存在しないとき
 */
export function realRoot(root: string): string {
  if (!fs.existsSync(root)) throw new AppError('NOT_FOUND', 'ディレクトリが見つかりません');
  return fs.realpathSync(root);
}

export function isInside(rootReal: string, target: string): boolean {
  const rel = path.relative(rootReal, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * 実パスが root 内で公開してよい場所かを判定する(隠しディレクトリ・隠しファイルを指すリンクから中身が見えないようにする)。
 *
 * @param rootReal - root の実パス
 * @param target - 判定する実パス
 * @returns root 内にあり、root からのパスに `.` で始まるセグメントがなければ true
 */
export function isVisibleInside(rootReal: string, target: string): boolean {
  return (
    isInside(rootReal, target) &&
    !toRel(rootReal, target)
      .split('/')
      .some((s) => s.startsWith('.'))
  );
}

/**
 * root からの相対パスにする。
 *
 * @param rootReal - root の実パス
 * @param target - root 内の実パス
 * @returns 区切りを "/" にした相対パス
 */
export function toRel(rootReal: string, target: string): string {
  return path.relative(rootReal, target).split(path.sep).join('/');
}

/**
 * 要求された相対パスを、ツリーや検索と同じ論理パスにそろえる。
 *
 * @param relPath - 要求された相対パス
 * @returns 区切りを "/" にし、空のセグメントを除いたパス
 */
export function logicalRel(relPath: string): string {
  return relPath
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s !== '')
    .join('/');
}
