import { AppError } from '../errors';

/** 登録された 1 つのナレッジ(名前を付けたナレッジディレクトリと、その原本ディレクトリ) */
export interface KnowledgeBase {
  /** 番号(環境変数 `KNOWLEDGE_DIR<番号>` の番号。単一構成では 1) */
  index: number;
  /** ナレッジの名前(英小文字・数字・ハイフン。単一構成では `default`) */
  name: string;
  /** ナレッジディレクトリの絶対パス */
  dir: string;
  /** 原本ディレクトリの絶対パス。原本のないナレッジでは省略 */
  originalsDir?: string;
}

/** 管理画面に出すナレッジの情報(環境変数の名前と値、プレースホルダと置き換え後の値) */
export interface KnowledgeBaseInfo {
  index: number;
  /** ナレッジの名前。単一構成では null */
  name: string | null;
  /** 名前の環境変数(`KNOWLEDGE_NAME<番号>`)。単一構成では null */
  nameVar: string | null;
  dir: string;
  /** ナレッジディレクトリの環境変数(`KNOWLEDGE_DIR<番号>`。単一構成では `KNOWLEDGE_DIR`) */
  dirVar: string;
  originalsDir: string | null;
  /** 原本ディレクトリの環境変数(`ORIGINALS_DIR<番号>`。単一構成では `ORIGINALS_DIR`) */
  originalsVar: string;
  /** プレースホルダ(`{{KNOWLEDGE_DIR<番号>}}`) */
  placeholder: string;
  /** 置き換え後の値(作業ディレクトリの中の場所) */
  workspacePath: string;
}

/** ナレッジの名前の規則(英小文字・数字・ハイフン。64 文字以内) */
export const KNOWLEDGE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** 単一構成(`KNOWLEDGE_DIR`)のナレッジの名前。画面には出さない */
export const SINGLE_KNOWLEDGE_NAME = 'default';

/**
 * 登録されたナレッジの一覧と、ナレッジパスの解決。
 * ナレッジパスは、AI が作業ディレクトリの `knowledge/` の下に見るパスで、ナレッジ・原本のファイルを指す共通の識別子とする。
 * 複数構成では先頭のセグメントがナレッジの名前、単一構成ではパス全体がナレッジ内の相対パスになる。
 */
export class KnowledgeBases {
  /**
   * @param bases - 登録順のナレッジ
   * @param nested - 複数構成(`KNOWLEDGE_DIR<番号>`)なら true。作業ディレクトリでは各ナレッジを `knowledge/<名前>/` に置く
   * @throws Error ナレッジが 1 つもない、または単一構成でナレッジが 1 つでないとき
   */
  constructor(
    private readonly bases: KnowledgeBase[],
    readonly nested: boolean,
  ) {
    if (bases.length === 0) throw new Error('ナレッジが 1 つもありません');
    if (!nested && bases.length !== 1) throw new Error('単一構成のナレッジは 1 つだけです');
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
   * @returns 複数構成では `knowledge/<名前>/`、単一構成では `knowledge/`
   */
  workspacePath(base: KnowledgeBase): string {
    return this.nested ? `knowledge/${base.name}/` : 'knowledge/';
  }

  /**
   * 管理画面に出す、ナレッジごとの環境変数の名前と値、プレースホルダと置き換え後の値を返す。
   *
   * @returns 登録順のナレッジの情報
   */
  info(): KnowledgeBaseInfo[] {
    return this.bases.map((b) => ({
      index: b.index,
      name: this.nested ? b.name : null,
      nameVar: this.nested ? `KNOWLEDGE_NAME${b.index}` : null,
      dir: b.dir,
      dirVar: this.nested ? `KNOWLEDGE_DIR${b.index}` : 'KNOWLEDGE_DIR',
      originalsDir: b.originalsDir ?? null,
      originalsVar: this.nested ? `ORIGINALS_DIR${b.index}` : 'ORIGINALS_DIR',
      placeholder: `{{KNOWLEDGE_DIR${b.index}}}`,
      workspacePath: this.workspacePath(b),
    }));
  }

  /**
   * ナレッジパスを、ナレッジとナレッジ内の相対パスに分ける。相対パスの検証(`..`・隠しファイルなど)は safe-path が行う。
   *
   * @param kpath - ナレッジパス
   * @returns ナレッジと、ナレッジ内の相対パス(ナレッジの名前だけのときは空文字)
   * @throws AppError(NOT_FOUND) 複数構成で、先頭のセグメントが登録されたナレッジの名前でないとき(空のパスを含む)
   */
  resolve(kpath: string): { base: KnowledgeBase; rel: string } {
    if (!this.nested) return { base: this.bases[0], rel: kpath };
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
   * @returns ナレッジパス。複数構成では `<名前>/<相対パス>`(相対パスが空なら名前だけ)
   */
  toKpath(base: KnowledgeBase, rel: string): string {
    if (!this.nested) return rel;
    return rel ? `${base.name}/${rel}` : base.name;
  }
}
