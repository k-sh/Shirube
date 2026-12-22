import fs from 'node:fs';
import path from 'node:path';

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
 */
export function placeKnowledge(target: string, link: string): void {
  try {
    // 種類の指定は Windows だけが使う
    fs.symlinkSync(path.resolve(target), link, 'junction');
    fs.readdirSync(link);
  } catch (e) {
    removeLink(link);
    if (!warned) {
      warned = true;
      console.warn(`[knowledge-compass] ナレッジへのリンクを作れないため、質問のたびに写します(ナレッジが大きいと時間がかかります): ${(e as Error).message}`);
    }
    copyKnowledge(fs.realpathSync(target), link);
  }
}

/**
 * 隠しファイルと、ディレクトリの中のリンク(外を指せる)を除いて写す。
 *
 * @param from - 写し元(実パス)
 * @param to - 写し先
 */
function copyKnowledge(from: string, to: string): void {
  fs.cpSync(from, to, {
    recursive: true,
    filter: (src) => src === from || (!path.basename(src).startsWith('.') && !fs.lstatSync(src).isSymbolicLink()),
  });
}

/**
 * リンクだけを消す(リンク先の中身には触れない)。リンクでなければ何もしない。
 *
 * @param link - 消すリンク
 */
function removeLink(link: string): void {
  if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(link);
}

/**
 * 作業ディレクトリを消す。ナレッジへのリンクを先に外し、リンク先のナレッジが消えないようにする。
 *
 * @param runDir - 作業ディレクトリ
 */
export function removeRunDir(runDir: string): void {
  const dir = path.join(runDir, KNOWLEDGE_LINKS);
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    for (const name of fs.readdirSync(dir)) removeLink(path.join(dir, name));
  }
  fs.rmSync(runDir, { recursive: true, force: true });
}
