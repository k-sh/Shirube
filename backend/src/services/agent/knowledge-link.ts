import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveWithin } from '../safe-path';

/** 作業ディレクトリの中の、ナレッジを置くディレクトリの名前 */
export const KNOWLEDGE_LINKS = 'knowledge';

let warned = false;

/**
 * 作業ディレクトリに、ナレッジのディレクトリを置く。
 * リンクを張る(Windows では、管理者権限も開発者モードも要らないジャンクション。ほかの OS では通常のシンボリックリンク)。
 * リンクを張れない・張ったリンクが読めない場所(ネットワーク共有など)では、写しを 1 回作って使い回し、写しにリンクする。
 * 写しにもリンクできなければ、中身を写す。
 *
 * @param target - ナレッジのディレクトリ
 * @param link - 作業ディレクトリ内の置き場所
 * @param mirrorRoot - 使い回す写しを置くディレクトリ(省略時は毎回写す)
 * @param within - 置くのがナレッジの一部のとき、ナレッジのディレクトリと、その中の場所(写しはナレッジ全体で 1 つ)
 * @returns 写し終わると解決する(リンクを張れたときは、すぐに解決する)
 */
export function placeKnowledge(target: string, link: string, mirrorRoot?: string, within?: { root: string; rel: string }): Promise<void> {
  const error = tryLink(target, link);
  if (!error) return Promise.resolve();
  if (!warned) {
    warned = true;
    console.warn(`[knowledge-compass] ナレッジへのリンクを作れないため、写しを使います(ナレッジが大きいと時間がかかります): ${error.message}`);
  }
  const copy = (from: string): Promise<void> => {
    const root = fs.realpathSync(from);
    return copyDir(root, '', link, new Set([root]));
  };
  if (!mirrorRoot) return copy(target);
  return mirrorOf(within?.root ?? target, mirrorRoot).then((dir) => {
    const mirror = path.join(dir, within?.rel ?? '');
    return tryLink(mirror, link) ? copy(mirror) : undefined;
  });
}

/**
 * リンクを張り、読めることを確かめる。
 *
 * @param target - リンクの先
 * @param link - リンクの場所
 * @returns 張れなければ理由
 */
function tryLink(target: string, link: string): Error | undefined {
  let linked = false;
  try {
    // 種類の指定は Windows だけが使う
    fs.symlinkSync(path.resolve(target), link, 'junction');
    linked = true;
    fs.readdirSync(link);
    return undefined;
  } catch (e) {
    // 読めないジャンクションは lstat がリンクと答えないことがあるため、作ったものは種類を調べずに外す
    if (linked) fs.unlinkSync(link);
    return e as Error;
  }
}

/** 作っている途中の写し(同じ写しを同時に作らない) */
const building = new Map<string, Promise<string>>();

/**
 * ナレッジの写しを返す。ファイルの一覧・大きさ・更新時刻が変わったら作り直す。
 * 前の写しは実行中の質問が使うことがあるため消さない(サーバの起動時にまとめて消す)。
 *
 * @param target - ナレッジのディレクトリ
 * @param mirrorRoot - 写しを置くディレクトリ
 * @returns 写しのディレクトリ
 */
export async function mirrorOf(target: string, mirrorRoot: string): Promise<string> {
  const root = fs.realpathSync(target);
  const hash = (text: string): string => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  const dir = path.join(mirrorRoot, hash(root), hash(await signature(root, '', new Set([root]))));
  if (fs.existsSync(dir)) return dir;
  let task = building.get(dir);
  if (!task) {
    const tmp = `${dir}.tmp`;
    task = fs.promises
      .rm(tmp, { recursive: true, force: true })
      .then(() => copyDir(root, '', tmp, new Set([root])))
      .then(() => fs.promises.rename(tmp, dir))
      .then(() => dir)
      .finally(() => building.delete(dir));
    building.set(dir, task);
  }
  return task;
}

/**
 * 写す対象の一覧(パス・大きさ・更新時刻)を作る。
 *
 * @param root - ナレッジの実パス
 * @param rel - 調べるディレクトリの、ナレッジからの相対パス
 * @param ancestors - たどってきたディレクトリの実パス(リンクの循環を止める)
 * @returns 1 行 1 件
 */
async function signature(root: string, rel: string, ancestors: Set<string>): Promise<string> {
  const lines: string[] = [];
  for (const name of (await fs.promises.readdir(path.join(root, rel))).sort()) {
    if (name.startsWith('.')) continue;
    const child = path.join(rel, name);
    try {
      const real = resolveWithin(root, child);
      const stat = await fs.promises.stat(real);
      if (stat.isFile()) lines.push(`${child}\t${stat.size}\t${stat.mtimeMs}`);
      else if (stat.isDirectory() && !ancestors.has(real)) lines.push(child, await signature(root, child, new Set([...ancestors, real])));
    } catch {
      // 読めないもの・外を指すリンクは、写しにも含めない
    }
  }
  return lines.join('\n');
}

/** 調査の作業ディレクトリに置かない、ナレッジの直下の指示ファイル(組み立てたものに置き換える) */
const REPLACED_FILES = new Set(['agents.md', 'claude.md', 'gemini.md']);

/**
 * ナレッジの直下の項目を、実体のディレクトリに 1 つずつ置く(起動する場所を作業ディレクトリの中にするため)。
 * `.` で始まるもの、指示ファイル、外を指すリンク、すでにある名前は置かない。
 *
 * @param target - ナレッジのディレクトリ
 * @param dest - 置き先(実体のディレクトリ)
 * @param mirrorRoot - リンクを作れないときに使い回す写しを置くディレクトリ
 * @returns 置き終わると解決する
 */
export async function placeEntries(target: string, dest: string, mirrorRoot?: string): Promise<void> {
  const root = fs.realpathSync(target);
  for (const name of fs.readdirSync(root)) {
    const to = path.join(dest, name);
    if (name.startsWith('.') || REPLACED_FILES.has(name.toLowerCase()) || fs.lstatSync(to, { throwIfNoEntry: false })) continue;
    try {
      const real = resolveWithin(root, name);
      if (fs.statSync(real).isDirectory()) await placeKnowledge(real, to, mirrorRoot, { root, rel: name });
      else await placeFile(real, to, mirrorRoot, { root, rel: name });
    } catch (e) {
      console.warn(`[knowledge-compass] ナレッジを置けませんでした(飛ばします): ${name}: ${(e as Error).message}`);
    }
  }
}

/**
 * ファイルをリンクで置く。リンクを作れなければ(Windows は権限が要る)、使い回す写しからのハードリンク、それもできなければ写す。
 *
 * @param from - 元のファイル
 * @param to - 置き先
 * @param mirrorRoot - 使い回す写しを置くディレクトリ
 * @param within - ナレッジのディレクトリと、その中の場所
 */
async function placeFile(from: string, to: string, mirrorRoot: string | undefined, within: { root: string; rel: string }): Promise<void> {
  try {
    fs.symlinkSync(from, to, 'file');
    return;
  } catch {
    // 次の方法で置く
  }
  if (mirrorRoot) {
    try {
      fs.linkSync(path.join(await mirrorOf(within.root, mirrorRoot), within.rel), to);
      return;
    } catch {
      // ハードリンクを作れない場所は写す
    }
  }
  await fs.promises.copyFile(from, to);
}

/**
 * ナレッジのディレクトリを写す(サーバを止めないよう非同期)。
 * 隠しファイルと、外を指すリンクは写さない。読めないファイルは飛ばす(検索と同じ扱い)。
 *
 * @param root - ナレッジの実パス
 * @param rel - 写すディレクトリの、ナレッジからの相対パス
 * @param to - 写し先
 * @param ancestors - たどってきたディレクトリの実パス(リンクの循環を止める)
 */
async function copyDir(root: string, rel: string, to: string, ancestors: Set<string>): Promise<void> {
  await fs.promises.mkdir(to, { recursive: true });
  for (const name of await fs.promises.readdir(path.join(root, rel))) {
    if (name.startsWith('.')) continue;
    const child = path.join(rel, name);
    try {
      // ナレッジの中を指すリンクは実体を写し、外・隠しファイルを指すものは例外になる
      const real = resolveWithin(root, child);
      const stat = await fs.promises.stat(real);
      if (stat.isFile()) await fs.promises.copyFile(real, path.join(to, name));
      else if (stat.isDirectory() && !ancestors.has(real)) await copyDir(root, child, path.join(to, name), new Set([...ancestors, real]));
    } catch (e) {
      console.warn(`[knowledge-compass] ナレッジを写せませんでした(飛ばします): ${child}: ${(e as Error).message}`);
    }
  }
}

/** 作業ディレクトリの中でリンクを探す深さ(`runs/<id>/k-<名前>/knowledge/<名前>/<項目>`) */
const LINK_DEPTH = 5;

/**
 * ディレクトリの下のリンクを外す(リンクの先はたどらない)。
 *
 * @param dir - 起点
 * @param depth - 残りの深さ
 */
function unlinkLinks(dir: string, depth: number): void {
  if (depth === 0 || !fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) fs.unlinkSync(full);
    else if (stat.isDirectory()) unlinkLinks(full, depth - 1);
  }
}

/**
 * 作業ディレクトリを消す。ナレッジへのリンクを先に外し、リンク先のナレッジが消えないようにする。
 *
 * @param runDir - 作業ディレクトリ(`runs` に残ったファイルも渡せる)
 */
export function removeRunDir(runDir: string): void {
  unlinkLinks(runDir, LINK_DEPTH);
  fs.rmSync(runDir, { recursive: true, force: true });
}
