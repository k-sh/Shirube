/** SKILL の名前の規則(サーバの `SKILL_NAME_RE` と同じ) */
export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** パスの長さの上限(サーバの検証と同じ) */
const MAX_PATH = 600;

const NAME_RULE = 'SKILL の名前は、小文字の英数字とハイフンで、64 文字までです';

/**
 * SKILL の中の相対パスの形を確かめる。
 *
 * @param rel - SKILL のフォルダからの相対パス
 * @returns 誤りの説明(正しければ null)
 */
function checkRelative(rel: string): string | null {
  const segs = rel.split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.') || /[\\\0]/.test(s))) {
    return 'パスが正しくありません(空の名前・「.」で始まる名前・「..」・「\\」は使えません)';
  }
  return null;
}

/**
 * パスが、作業中のファイルやフォルダと重ならないか確かめる。
 *
 * @param path - 置こうとするファイルのパス
 * @param files - 作業中のファイルのパス(置き換わるファイルは除いておく)
 * @returns 誤りの説明(重ならなければ null)
 */
function checkFree(path: string, files: string[]): string | null {
  if (files.includes(path)) return `${path} は既にあります`;
  if (files.some((f) => f.startsWith(`${path}/`))) return `${path} は、同じ名前のフォルダがあります`;
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    const up = parts.slice(0, i).join('/');
    if (files.includes(up)) return `${up} はファイルのため、その下には作れません`;
  }
  return null;
}

/**
 * 新しい SKILL の名前を確かめる。
 *
 * @param name - SKILL の名前
 * @param skillsDir - SKILL のディレクトリ(構成のパス)
 * @param files - 作業中のファイルのパス
 * @returns 誤りの説明(正しければ null)
 */
export function checkNewSkill(name: string, skillsDir: string, files: string[]): string | null {
  if (!SKILL_NAME_RE.test(name)) return NAME_RULE;
  if (files.some((f) => f.startsWith(`${skillsDir}/${name}/`))) return `SKILL「${name}」は既にあります`;
  return null;
}

/**
 * SKILL の中の新しいファイルのパスを確かめる。
 *
 * @param folder - 作る先のフォルダ(構成のパス)
 * @param name - フォルダからの相対パス
 * @param files - 作業中のファイルのパス
 * @returns 誤りの説明(正しければ null)
 */
export function checkNewFile(folder: string, name: string, files: string[]): string | null {
  const bad = checkRelative(name);
  if (bad) return bad;
  const path = `${folder}/${name}`;
  if (path.length > MAX_PATH) return 'パスが長すぎます';
  return checkFree(path, files);
}

/**
 * 名前の変更(ファイル・フォルダ・SKILL)の移し先を確かめる。
 *
 * @param from - 今のパス
 * @param to - 新しいパス
 * @param kind - 対象の種類(SKILL のフォルダは 'skill')
 * @param skillsDir - SKILL のディレクトリ(構成のパス)
 * @param skill - 対象が属する SKILL の名前
 * @param files - 作業中のファイルのパス
 * @returns 誤りの説明(正しければ null)
 */
export function checkMove(from: string, to: string, kind: 'skill' | 'folder' | 'file', skillsDir: string, skill: string, files: string[]): string | null {
  if (kind === 'skill') {
    const name = to.slice(skillsDir.length + 1);
    if (!SKILL_NAME_RE.test(name)) return NAME_RULE;
  } else {
    const root = `${skillsDir}/${skill}/`;
    if (!to.startsWith(root)) return 'ほかの SKILL へは移せません';
    const bad = checkRelative(to.slice(root.length));
    if (bad) return bad;
    if (to === `${root}SKILL.md`) return 'SKILL.md の名前にはできません';
  }
  if (to.length > MAX_PATH) return 'パスが長すぎます';
  if (to.startsWith(`${from}/`)) return '自分自身の中には移せません';
  const moving = files.filter((f) => f === from || f.startsWith(`${from}/`));
  const rest = files.filter((f) => !moving.includes(f));
  for (const f of moving) {
    const bad = checkFree(to + f.slice(from.length), rest);
    if (bad) return bad;
  }
  return null;
}
