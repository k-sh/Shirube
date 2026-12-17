import { AppError } from '../errors';

/** 登録された 1 つのナレッジ(名前を付けたナレッジディレクトリと、その原本ディレクトリ) */
export interface KnowledgeBase {
  /** 番号(環境変数 `KNOWLEDGE_DIR<番号>` の番号) */
  index: number;
  /** ナレッジの名前(英小文字・数字・ハイフン) */
  name: string;
  /** ナレッジディレクトリの絶対パス */
  dir: string;
  /** 原本ディレクトリの絶対パス。原本のないナレッジでは省略 */
  originalsDir?: string;
}

/** 管理画面に出すナレッジの情報(環境変数の名前と値、プレースホルダと置き換え後の値) */
export interface KnowledgeBaseInfo {
  index: number;
  /** ナレッジの名前 */
  name: string;
  /** 名前の環境変数(`KNOWLEDGE_NAME<番号>`) */
  nameVar: string;
  dir: string;
  /** ナレッジディレクトリの環境変数(`KNOWLEDGE_DIR<番号>`) */
  dirVar: string;
  originalsDir: string | null;
  /** 原本ディレクトリの環境変数(`ORIGINALS_DIR<番号>`) */
  originalsVar: string;
  /** プレースホルダ(`{{KNOWLEDGE_DIR<番号>}}`) */
  placeholder: string;
  /** 置き換え後の値(作業ディレクトリの中の場所) */
  workspacePath: string;
}

/** ナレッジの名前の規則(英小文字・数字・ハイフン。64 文字以内) */
export const KNOWLEDGE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * 登録されたナレッジの一覧と、ナレッジパスの解決。
 * ナレッジパスは、AI が作業ディレクトリの `knowledge/` の下に見るパスで、ナレッジ・原本のファイルを指す共通の識別子とする。
 * 先頭のセグメントがナレッジの名前、残りがナレッジ内の相対パスになる。
 */
export class KnowledgeBases {
  /**
   * @param bases - 登録順のナレッジ
   * @throws Error ナレッジが 1 つもないとき
   */
  constructor(private readonly bases: KnowledgeBase[]) {
    if (bases.length === 0) throw new Error('ナレッジが 1 つもありません');
  }

  /**
   * 登録されたナレッジを返す。
   *
   * @returns 登録順のナレッジ
   */
  list(): KnowledgeBase[] {
    return [...this.bases];
  }

  /**
   * 名前でナレッジを探す。
   *
   * @param name - ナレッジの名前
   * @returns ナレッジ。登録されていなければ undefined
   */
  get(name: string): KnowledgeBase | undefined {
    return this.bases.find((b) => b.name === name);
  }

  /**
   * 番号でナレッジを探す。
   *
   * @param index - ナレッジの番号
   * @returns ナレッジ。登録されていなければ undefined
   */
  byIndex(index: number): KnowledgeBase | undefined {
    return this.bases.find((b) => b.index === index);
  }

  /**
   * ナレッジの、AI の作業ディレクトリの中の場所を返す(`{{KNOWLEDGE_DIR<番号>}}` の置き換え後の値)。
   *
   * @param base - ナレッジ
   * @returns `knowledge/<名前>/`
   */
  workspacePath(base: KnowledgeBase): string {
    return `knowledge/${base.name}/`;
  }

  /**
   * 管理画面に出す、ナレッジごとの環境変数の名前と値、プレースホルダと置き換え後の値を返す。
   *
   * @returns 登録順のナレッジの情報
   */
  info(): KnowledgeBaseInfo[] {
    return this.bases.map((b) => ({
      index: b.index,
      name: b.name,
      nameVar: `KNOWLEDGE_NAME${b.index}`,
      dir: b.dir,
      dirVar: `KNOWLEDGE_DIR${b.index}`,
      originalsDir: b.originalsDir ?? null,
      originalsVar: `ORIGINALS_DIR${b.index}`,
      placeholder: `{{KNOWLEDGE_DIR${b.index}}}`,
      workspacePath: this.workspacePath(b),
    }));
  }

  /**
   * ナレッジパスを、ナレッジとナレッジ内の相対パスに分ける。相対パスの検証(`..`・隠しファイルなど)は safe-path が行う。
   *
   * @param kpath - ナレッジパス
   * @returns ナレッジと、ナレッジ内の相対パス(ナレッジの名前だけのときは空文字)
   * @throws AppError(NOT_FOUND) 先頭のセグメントが登録されたナレッジの名前でないとき(空のパスを含む)
   */
  resolve(kpath: string): { base: KnowledgeBase; rel: string } {
    const slash = kpath.indexOf('/');
    const name = slash < 0 ? kpath : kpath.slice(0, slash);
    const base = this.get(name);
    if (!base) throw new AppError('NOT_FOUND', 'ナレッジが見つかりません');
    return { base, rel: slash < 0 ? '' : kpath.slice(slash + 1) };
  }

  /**
   * ナレッジ内の相対パスをナレッジパスにする。
   *
   * @param base - ナレッジ
   * @param rel - ナレッジ内の相対パス(空文字はナレッジのディレクトリ自体)
   * @returns ナレッジパス `<名前>/<相対パス>`(相対パスが空なら名前だけ)
   */
  toKpath(base: KnowledgeBase, rel: string): string {
    return rel ? `${base.name}/${rel}` : base.name;
  }
}
