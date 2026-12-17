import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';
import { readImage, readWorkbook, type SheetView } from './excel.service';
import { BROKEN, checkOffice, type OfficePreview } from './office-check';
import type { KnowledgeBase, KnowledgeBases } from './knowledge-bases';
import { isVisibleInside, logicalRel, realRoot, resolveWithin, toRel } from './safe-path';
import { type Classified, classifyFile, EXT_KIND, type FileKind, type FormatRule, formatByName, MAX_TEXT_BYTES, type TextFormat } from './text-format';

/**
 * 表示用データを作れる Excel(.xlsx / .xlsm)かを判定する(種類の判定と同じく拡張子で決める)。
 *
 * @param name - 画面に出る名前(リンクならリンクの名前)
 * @returns .xlsx / .xlsm なら true
 */
function isPreviewableExcel(name: string): boolean {
  return ['.xlsx', '.xlsm'].includes(path.extname(name).toLowerCase());
}

export type { FileKind };
export type RootName = 'knowledge' | 'originals';

export interface TreeEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  kind?: FileKind;
  /** kind が text のときの表示形式 */
  format?: TextFormat;
  size?: number;
}

export interface FileView {
  root: RootName;
  path: string;
  name: string;
  kind: FileKind;
  /** kind が text のときの表示形式 */
  format?: TextFormat;
  size: number;
  content?: string;
  sheets?: SheetView[];
  rawUrl: string;
  /** HTML の表示用 URL(パス形式。相対パスの資源を同じ配信口で解決する) */
  htmlUrl?: string;
  /** Word・PowerPoint を画面で表示できるか */
  preview?: OfficePreview;
  original?: string;
  /** フロントマター sheet の値(数字なら 1 始まりのシート番号、それ以外はシート名) */
  originalSheet?: string;
}

/** 根拠ファイルに対応する原本(sheet は原本が Excel のときだけ) */
export interface OriginalRef {
  path: string;
  sheet?: string;
}

export const EXCEL_EXTS = ['.xlsx', '.xlsm', '.xls'];

/**
 * HTML の表示用配信口の URL を作る。
 *
 * @param root - ナレッジか原本か
 * @param rel - root からの相対パス
 * @returns パスの各部分をエンコードした URL
 */
export function htmlUrl(root: RootName, rel: string): string {
  return `/api/knowledge/html/${root}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

/** HTML の表示用配信口で返す資源の Content-Type(HTML 以外) */
const ASSET_MIME: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
};

/**
 * 名前だけで決まる種類を返す(画像・Excel・既定の表を使い、表示形式の規則と内容による判定は使わない)。
 *
 * @param name - ファイル名またはパス
 * @returns ファイルの種類。名前で決まらなければ 'other'
 */
export function kindOf(name: string): FileKind {
  return EXT_KIND[path.extname(name).toLowerCase()] ?? formatByName(name, '', [], false)?.kind ?? 'other';
}

/**
 * Markdown のフロントマターから、指定したキーのいずれかの値を取り出す(先頭の BOM は無視する)。
 *
 * @param markdown - Markdown の本文(先頭部分だけでよい)
 * @param keys - 探すキー
 * @returns 最初に一致した行の値(前後の空白と引用符を除く)。フロントマターがない・キーがなければ undefined
 */
function frontMatterValue(markdown: string, keys: string[]): string | undefined {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!m) return undefined;
  const line = new RegExp(`^(?:${keys.join('|')})\\s*:\\s*(.+)$`, 'm').exec(m[1]);
  const value = line
    ? line[1]
        .trim()
        .replace(/^["']|["']$/g, '')
        .trim()
    : '';
  return value || undefined;
}

/**
 * Markdown のフロントマターから原本のパス(original / source_excel / source)を取り出す。
 *
 * @param markdown - Markdown の本文(先頭部分だけでよい)
 * @returns 原本ディレクトリからの相対パス。書かれていなければ undefined
 */
export function frontMatterOriginal(markdown: string): string | undefined {
  return frontMatterValue(markdown, ['original', 'source_excel', 'source']);
}

/**
 * Markdown のフロントマターから、対応する原本のシート(sheet)を取り出す。
 *
 * @param markdown - Markdown の本文(先頭部分だけでよい)
 * @returns 1 始まりのシート番号またはシート名。書かれていなければ undefined
 */
export function frontMatterSheet(markdown: string): string | undefined {
  return frontMatterValue(markdown, ['sheet']);
}

/** ナレッジ・原本ディレクトリの読み取り専用アクセス */
export class KnowledgeService {
  /** ナレッジの名前ごとの、原本の索引(拡張子を除いた小文字のファイル名 → 原本ディレクトリ内の相対パス) */
  private readonly originalIndex = new Map<string, { builtAt: number; map: Map<string, string> }>();

  /**
   * @param bases - 登録されたナレッジ。パスはすべてナレッジパス(先頭がナレッジの名前)で受け取り、返す
   * @param indexTtlMs - 原本の索引を作り直すまでの時間(ミリ秒)
   * @param getRules - 表示形式の規則(管理設定)を返す関数
   */
  constructor(
    readonly bases: KnowledgeBases,
    private readonly indexTtlMs = 60_000,
    private readonly getRules: () => FormatRule[] = () => [],
  ) {}

  /**
   * 種類と表示形式を判定する(拡張子で決まる種類 → 規則 → 既定の表 → 内容 の順)。
   * 名前とディレクトリの規則は論理パス(リンクそのものの名前)で、内容の判定は実体で行う(検索と同じ)。
   *
   * @param root - ナレッジか原本か(ディレクトリの規則はナレッジのときだけ使う)
   * @param rel - 論理パス(ナレッジパス。ディレクトリの規則もナレッジの名前を含むパスで判定する)
   * @param full - 内容を読むときに使う実パス
   * @returns 種類と、テキストなら表示形式
   */
  private classify(root: RootName, rel: string, full: string): Classified {
    return classifyFile(path.posix.basename(rel), rel, full, this.getRules(), root === 'knowledge');
  }

  /**
   * ナレッジパスを、ナレッジ(または原本)のディレクトリと、その中の相対パスに分ける。
   *
   * @param root - ナレッジか原本か
   * @param kpath - ナレッジパス
   * @returns ナレッジ、読むディレクトリ、ディレクトリ内の相対パス
   * @throws AppError(NOT_FOUND) 登録されていないナレッジ、または原本ディレクトリのないナレッジの原本を指すとき
   */
  private locate(root: RootName, kpath: string): { base: KnowledgeBase; dir: string; rel: string } {
    const { base, rel } = this.bases.resolve(kpath);
    if (root === 'knowledge') return { base, dir: base.dir, rel };
    if (!base.originalsDir) throw new AppError('NOT_FOUND', '原本ディレクトリが設定されていません');
    return { base, dir: base.originalsDir, rel };
  }

  /**
   * ディレクトリの中身を一覧する(隠しファイル・ルート外へのリンク・壊れたリンクを除く。ディレクトリが先、名前順)。
   * 空のパスを指定すると、登録順のナレッジの一覧を返す。
   *
   * @param kpath - ナレッジパス
   * @returns ディレクトリとファイル(パスはナレッジパス)
   * @throws AppError(BAD_PATH) パスが規則に違反する、またはディレクトリでないとき
   * @throws AppError(NOT_FOUND) 登録されていないナレッジ、存在しないディレクトリ、ルート外・隠しディレクトリを指すとき
   */
  list(kpath: string): TreeEntry[] {
    if (kpath === '') return this.bases.list().map((b): TreeEntry => ({ name: b.name, path: b.name, type: 'dir' }));
    const { base, dir: rootDir, rel } = this.locate('knowledge', kpath);
    const root = realRoot(rootDir);
    const dir = resolveWithin(rootDir, rel);
    if (!fs.statSync(dir).isDirectory()) throw new AppError('BAD_PATH', 'ディレクトリではありません');
    const entries: TreeEntry[] = [];
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.name.startsWith('.')) continue;
      const full = path.join(dir, d.name);
      let real: string;
      let st: fs.Stats;
      try {
        real = fs.realpathSync(full);
        st = fs.statSync(real);
      } catch {
        continue; // 壊れたシンボリックリンク、走査中に消えたファイル(同期中など)は飛ばす
      }
      if (!isVisibleInside(root, real)) continue; // ルート外・隠しディレクトリ内を指すリンクは表示しない
      // 要求されたパスの下の論理パス(リンク経由で開いたディレクトリでも、検索・表示と同じパスになる)
      const p = this.bases.toKpath(base, logicalRel(`${rel}/${d.name}`));
      if (st.isDirectory()) entries.push({ name: d.name, path: p, type: 'dir' });
      else if (st.isFile()) entries.push({ name: d.name, path: p, type: 'file', ...this.classify('knowledge', p, real), size: st.size });
    }
    const rank = (e: TreeEntry): number => (e.type === 'dir' ? 0 : 1);
    return entries.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ja'));
  }

  /**
   * ファイルの実パスを返す(生のファイルの配信に使う)。
   *
   * @param root - ナレッジか原本か
   * @param kpath - ナレッジパス
   * @returns 実パス
   * @throws AppError(BAD_PATH) パスが規則に違反する(絶対パス・`..`・不正な文字など)、またはファイルでないとき
   * @throws AppError(NOT_FOUND) ファイルが存在しない、ルート外・隠しファイルを指す、またはナレッジ・原本ディレクトリが登録されていないとき
   */
  resolveFile(root: RootName, kpath: string): string {
    const { dir, rel } = this.locate(root, kpath);
    const full = resolveWithin(dir, rel);
    if (!fs.statSync(full).isFile()) throw new AppError('BAD_PATH', 'ファイルではありません');
    return full;
  }

  async read(root: RootName, kpath: string): Promise<FileView> {
    const full = this.resolveFile(root, kpath);
    // 分類と表示はツリー・検索と同じ論理パスで行う(リンク先の実パスではディレクトリ規則がずれる)
    const relNorm = logicalRel(kpath);
    const { kind, format } = this.classify(root, relNorm, full);
    const size = fs.statSync(full).size;
    const view: FileView = {
      root,
      path: relNorm,
      name: path.posix.basename(relNorm),
      kind,
      ...(format ? { format } : {}),
      size,
      rawUrl: `/api/knowledge/raw?root=${root}&path=${encodeURIComponent(relNorm)}`,
    };
    if (kind === 'markdown' || kind === 'text') {
      if (size > MAX_TEXT_BYTES) throw new AppError('TOO_LARGE', 'ファイルが大きすぎてプレビューできません');
      view.content = fs.readFileSync(full, 'utf8');
    } else if (kind === 'html') {
      // ソース表示用の内容は上限まで。表示は htmlUrl の枠で行う
      if (size <= MAX_TEXT_BYTES) view.content = fs.readFileSync(full, 'utf8');
      view.htmlUrl = htmlUrl(root, relNorm);
    } else if (kind === 'word' || kind === 'powerpoint' || kind === 'pdf') {
      view.preview = await checkOffice(full, relNorm);
    } else if (isPreviewableExcel(relNorm)) {
      // 解析の前にサイズ・展開後のサイズ・必須パーツを確かめる(大きいファイルの解析でサーバを止めない)
      const pre = await checkOffice(full, relNorm);
      if (pre.ok) await this.attachSheets(view, full);
      else view.preview = pre;
    }
    if (root === 'knowledge') {
      const ref = this.findOriginalRef(relNorm, view.content);
      if (ref) {
        view.original = ref.path;
        if (ref.sheet) view.originalSheet = ref.sheet;
      }
    }
    return view;
  }

  /**
   * Excel の表示用データを付ける。解析できない(中身が壊れている)ときはエラーにせず、表示できない旨を付ける。
   *
   * @param view - 表示用データを付けるファイルの情報(この関数が書き換える)
   * @param full - Excel ファイルの実パス
   */
  private async attachSheets(view: FileView, full: string): Promise<void> {
    try {
      const sheets = await readWorkbook(full);
      const base = `/api/knowledge/excel-image?root=${view.root}&path=${encodeURIComponent(view.path)}`;
      sheets.forEach((sheet, s) => {
        for (const img of sheet.images) if (img.supported) img.url = `${base}&sheet=${s}&image=${img.index}`;
      });
      view.sheets = sheets;
    } catch {
      view.preview = { ok: false, reason: BROKEN };
    }
  }

  /**
   * HTML の表示用配信口で返すファイルと Content-Type を決める。
   *
   * @param root - ナレッジか原本か
   * @param rel - ナレッジパス
   * @returns 実パスと Content-Type。HTML と判定されたものは text/html、それ以外は拡張子で決める
   * @throws AppError(BAD_PATH) パスが規則に違反する、またはファイルでないとき
   * @throws AppError(NOT_FOUND) ファイルが存在しない、またはルート外・隠しファイルを指すとき
   */
  htmlAsset(root: RootName, rel: string): { full: string; mime: string } {
    const full = this.resolveFile(root, rel);
    // 分類と表示はツリー・検索と同じ論理パスで行う(リンク先の実パスではディレクトリ規則がずれる)
    const relNorm = logicalRel(rel);
    if (this.classify(root, relNorm, full).kind === 'html') return { full, mime: 'text/html; charset=utf-8' };
    return { full, mime: ASSET_MIME[path.posix.extname(relNorm).toLowerCase()] ?? 'application/octet-stream' };
  }

  /**
   * Excel 内の画像を返す(パスはナレッジ / 原本ディレクトリ内に限る)。
   *
   * @param root - ナレッジか原本か
   * @param rel - ナレッジパス
   * @param sheet - シートの番号(0 始まり)
   * @param image - シート内の画像の番号(0 始まり)
   * @returns 画像の MIME タイプとデータ
   * @throws AppError(BAD_PATH) パスが規則に違反する、またはファイルでないとき
   * @throws AppError(NOT_FOUND) ファイルが存在しない・表示できる Excel でない・画像がないとき
   */
  async readExcelImage(root: RootName, rel: string, sheet: number, image: number): Promise<{ mime: string; data: Buffer }> {
    const full = this.resolveFile(root, rel);
    const name = logicalRel(rel);
    if (!isPreviewableExcel(name) || !(await checkOffice(full, name)).ok) throw new AppError('NOT_FOUND', '画像が見つかりません');
    return readImage(full, sheet, image);
  }

  /**
   * ナレッジパスが実在するファイルかを確かめる。
   *
   * @param kpath - ナレッジパス
   * @returns 実在すれば、その論理パス(リンクならリンクのパス)。ナレッジの外・未登録のナレッジ・存在しないときは undefined
   */
  exists(kpath: string): string | undefined {
    try {
      this.resolveFile('knowledge', kpath);
      // ツリー・検索・表示と同じ論理パス(リンクならリンクのパス)を返す
      return logicalRel(kpath);
    } catch {
      return undefined;
    }
  }

  /**
   * 根拠ファイルに対応する原本を探す。
   * 探すのは根拠ファイルと同じナレッジの原本ディレクトリの中だけで、次の順に探す。
   * 1. フロントマター original / source_excel / source(原本ディレクトリからの相対パス。種類を問わない)
   * 2. 原本ディレクトリ内の同じ相対パス(拡張子違いの Excel)
   * 3. 原本ディレクトリ全体で同じ名前(拡張子違いの Excel)
   *
   * @param kpath - 根拠ファイルのナレッジパス
   * @param content - 根拠ファイルの内容(渡せばファイルを読み直さない)
   * @returns 原本のナレッジパス(論理パス)。原本がなければ undefined
   */
  findOriginal(kpath: string, content?: string): string | undefined {
    return this.findOriginalRef(kpath, content)?.path;
  }

  /**
   * 原本と、フロントマター sheet で指定されたシートを返す(探す順は findOriginal と同じ)。
   * シートは原本が Excel のときだけ返す。
   *
   * @param kpath - 根拠ファイルのナレッジパス
   * @param content - 根拠ファイルの内容(渡せばファイルを読み直さない)
   * @returns 原本のナレッジパスとシート。原本がなければ undefined
   */
  findOriginalRef(kpath: string, content?: string): OriginalRef | undefined {
    let located: { base: KnowledgeBase; rel: string };
    try {
      located = this.bases.resolve(kpath);
    } catch {
      return undefined; // 登録されていないナレッジ
    }
    const { base, rel } = located;
    const originalsDir = base.originalsDir;
    if (!originalsDir || !fs.existsSync(originalsDir)) return undefined;
    // 返すのは原本ディレクトリ上の論理パス(リンクならリンクのパス)。実パスを返すと表示・ダウンロード時の分類がずれる
    const tryRel = (candidate: string): string | undefined => {
      try {
        const full = resolveWithin(originalsDir, candidate);
        return fs.statSync(full).isFile() ? this.bases.toKpath(base, logicalRel(candidate)) : undefined;
      } catch {
        return undefined;
      }
    };

    let text = content;
    if (text === undefined && kindOf(rel) === 'markdown') {
      const full = this.resolveFile('knowledge', kpath);
      text = fs.readFileSync(full, 'utf8').slice(0, 4096);
    }
    const sheet = text ? frontMatterSheet(text) : undefined;
    const ref = (p: string | undefined): OriginalRef | undefined => {
      if (!p) return undefined;
      return sheet && EXCEL_EXTS.includes(path.extname(p).toLowerCase()) ? { path: p, sheet } : { path: p };
    };
    const fm = text ? frontMatterOriginal(text) : undefined;
    if (fm) {
      const hit = tryRel(fm.replace(/^\.?\//, ''));
      if (hit) return ref(hit);
    }

    const stem = rel.replace(/\.[^./]+$/, '');
    for (const ext of EXCEL_EXTS) {
      const hit = tryRel(stem + ext);
      if (hit) return ref(hit);
    }
    const byStem = this.originalsByStem(base.name, originalsDir).get(path.posix.basename(stem).toLowerCase());
    return ref(byStem === undefined ? undefined : this.bases.toKpath(base, byStem));
  }

  /**
   * 原本ディレクトリの索引を返す(作ってから indexTtlMs の間は使い回す)。
   *
   * @param name - ナレッジの名前(索引をナレッジごとに分けて持つ)
   * @param originalsDir - 原本ディレクトリ
   * @returns 拡張子を除いた小文字のファイル名から、原本ディレクトリ内の相対パスへの対応(同じ名前は最初に見つけたもの)
   */
  private originalsByStem(name: string, originalsDir: string): Map<string, string> {
    const now = Date.now();
    const cached = this.originalIndex.get(name);
    if (cached && now - cached.builtAt < this.indexTtlMs) return cached.map;
    const map = new Map<string, string>();
    const root = realRoot(originalsDir);
    const walk = (dir: string, depth: number): void => {
      if (depth > 10) return;
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (d.name.startsWith('.')) continue;
        const full = path.join(dir, d.name);
        if (d.isDirectory()) walk(full, depth + 1);
        else if (d.isFile() && EXCEL_EXTS.includes(path.extname(d.name).toLowerCase())) {
          const key = d.name.replace(/\.[^.]+$/, '').toLowerCase();
          if (!map.has(key)) map.set(key, toRel(root, full));
        }
      }
    };
    walk(root, 0);
    this.originalIndex.set(name, { builtAt: now, map });
    return map;
  }
}
