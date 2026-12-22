import fs from 'node:fs';
import path from 'node:path';
import { resolveWithin } from '../safe-path';

/** 作業ディレクトリの中の、ナレッジを置くディレクトリの名前 */
export const KNOWLEDGE_LINKS = 'knowledge';

let warned = false;

/**
 * 作業ディレクトリに、ナレッジのディレクトリを置く。
 * リンクを張る(Windows では、管理者権限も開発者モードも要らないジャンクション。ほかの OS では通常のシンボリックリンク)。
 * リンクを張れない・張ったリンクが読めない場所(ネットワーク共有など)では、中身を写す。
 *
 * @param target - ナレッジのディレクトリ
 * @param link - 作業ディレクトリ内の置き場所
 * @returns 写し終わると解決する(リンクを張れたときは、すぐに解決する)
 */
export function placeKnowledge(target: string, link: string): Promise<void> {
  let linked = false;
  try {
    // 種類の指定は Windows だけが使う
    fs.symlinkSync(path.resolve(target), link, 'junction');
    linked = true;
    fs.readdirSync(link);
    return Promise.resolve();
  } catch (e) {
    // 読めないジャンクションは lstat がリンクと答えないことがあるため、作ったものは種類を調べずに外す
    if (linked) fs.unlinkSync(link);
    if (!warned) {
      warned = true;
      console.warn(`[knowledge-compass] ナレッジへのリンクを作れないため、質問のたびに写します(ナレッジが大きいと時間がかかります): ${(e as Error).message}`);
    }
    const root = fs.realpathSync(target);
    return copyDir(root, '', link, new Set([root]));
  }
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

/**
 * 作業ディレクトリを消す。ナレッジへのリンクを先に外し、リンク先のナレッジが消えないようにする。
 *
 * @param runDir - 作業ディレクトリ(`runs` に残ったファイルも渡せる)
 */
export function removeRunDir(runDir: string): void {
  const dir = path.join(runDir, KNOWLEDGE_LINKS);
  if (fs.lstatSync(runDir, { throwIfNoEntry: false })?.isDirectory() && fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    for (const name of fs.readdirSync(dir)) {
      const link = path.join(dir, name);
      if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link);
    }
  }
  fs.rmSync(runDir, { recursive: true, force: true });
}
