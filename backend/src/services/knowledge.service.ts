import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';
import { readImage, readWorkbook, type SheetView } from './excel.service';
import { checkOffice, type OfficePreview } from './office-check';
import { isInside, realRoot, resolveWithin, toRel } from './safe-path';
import { type FormatRule, formatByName, sniffFile, type TextFormat } from './text-format';

/** 表示用データを作れる Excel(.xlsx / .xlsm)か */
function isPreviewableExcel(file: string): boolean {
  return ['.xlsx', '.xlsm'].includes(path.extname(file).toLowerCase());
}

export type FileKind = 'markdown' | 'text' | 'html' | 'image' | 'excel' | 'word' | 'powerpoint' | 'other';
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

/** 根拠ファイルに対応する原本 Excel */
export interface OriginalRef {
  path: string;
  sheet?: string;
}

/** 拡張子で決まる種類(画像・Excel・Word・PowerPoint は表示形式の規則の対象外) */
const EXT_KIND: Record<string, FileKind> = {
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.svg': 'image',
  '.bmp': 'image',
  '.xlsx': 'excel',
  '.xlsm': 'excel',
  '.xls': 'excel',
  '.docx': 'word',
  '.doc': 'word',
  '.pptx': 'powerpoint',
  '.ppt': 'powerpoint',
};

export const EXCEL_EXTS = ['.xlsx', '.xlsm', '.xls'];
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** 名前だけで決まる種類(画像・Excel・既定の表。内容による判定と規則は使わない) */
/** HTML の表示用 URL(パスの各部分をエンコードする) */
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

export function kindOf(name: string): FileKind {
  return EXT_KIND[path.extname(name).toLowerCase()] ?? formatByName(name, '', [], false)?.kind ?? 'other';
}

interface Classified {
  kind: FileKind;
  format?: TextFormat;
}

/** Markdown のフロントマターから、指定キーのいずれかの値を取り出す(最初に一致した行) */
function frontMatterValue(markdown: string, keys: string[]): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!m) return undefined;
  const line = new RegExp(`^(?:${keys.join('|')})\\s*:\\s*(.+)$`, 'm').exec(m[1]);
  const value = line ? line[1].trim().replace(/^["']|["']$/g, '').trim() : '';
  return value || undefined;
}

/** Markdown のフロントマターから原本パス(original / source_excel / source)を取り出す */
export function frontMatterOriginal(markdown: string): string | undefined {
  return frontMatterValue(markdown, ['original', 'source_excel', 'source']);
}

/** Markdown のフロントマターから原本のシート(sheet: 1 始まりの番号またはシート名)を取り出す */
export function frontMatterSheet(markdown: string): string | undefined {
  return frontMatterValue(markdown, ['sheet']);
}

/** ナレッジ・原本ディレクトリの読み取り専用アクセス */
export class KnowledgeService {
  private originalIndex: { builtAt: number; map: Map<string, string> } | undefined;

  constructor(
    readonly knowledgeDir: string,
    readonly originalsDir: string | undefined,
    private readonly indexTtlMs = 60_000,
    private readonly getRules: () => FormatRule[] = () => [],
  ) {}

  /** 種類と表示形式を判定する(画像・Excel → 規則 → 既定 → 内容。要件 19) */
  private classify(root: RootName, rel: string, full: string): Classified {
    const name = path.basename(full);
    const byExt = EXT_KIND[path.extname(name).toLowerCase()];
    if (byExt) return { kind: byExt };
    const hit = formatByName(name, rel, this.getRules(), root === 'knowledge');
    if (hit) return hit;
    return sniffFile(full) ? { kind: 'text', format: 'plain' } : { kind: 'other' };
  }

  rootDir(root: RootName): string {
    if (root === 'knowledge') return this.knowledgeDir;
    if (!this.originalsDir) throw new AppError('NOT_FOUND', '原本ディレクトリが設定されていません');
    return this.originalsDir;
  }

  list(rel: string): TreeEntry[] {
    const root = realRoot(this.knowledgeDir);
    const dir = resolveWithin(this.knowledgeDir, rel);
    if (!fs.statSync(dir).isDirectory()) throw new AppError('BAD_PATH', 'ディレクトリではありません');
    const entries: TreeEntry[] = [];
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.name.startsWith('.')) continue;
      const full = path.join(dir, d.name);
      let real: string;
      try {
        real = fs.realpathSync(full);
      } catch {
        continue; // 壊れたシンボリックリンク
      }
      if (!isInside(root, real)) continue; // ルート外を指すリンクは表示しない
      const st = fs.statSync(real);
      const p = toRel(root, full);
      if (st.isDirectory()) entries.push({ name: d.name, path: p, type: 'dir' });
      else if (st.isFile()) entries.push({ name: d.name, path: p, type: 'file', ...this.classify('knowledge', p, real), size: st.size });
    }
    const rank = (e: TreeEntry): number => (e.type === 'dir' ? 0 : 1);
    return entries.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ja'));
  }

  /** ファイル実パスを返す(raw 配信用) */
  resolveFile(root: RootName, rel: string): string {
    const full = resolveWithin(this.rootDir(root), rel);
    if (!fs.statSync(full).isFile()) throw new AppError('BAD_PATH', 'ファイルではありません');
    return full;
  }

  async read(root: RootName, rel: string): Promise<FileView> {
    const full = this.resolveFile(root, rel);
    const relNorm = toRel(realRoot(this.rootDir(root)), full);
    const { kind, format } = this.classify(root, relNorm, full);
    const size = fs.statSync(full).size;
    const view: FileView = {
      root,
      path: relNorm,
      name: path.basename(full),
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
    } else if (kind === 'word' || kind === 'powerpoint') {
      view.preview = await checkOffice(full);
    } else if (isPreviewableExcel(full)) {
      const sheets = await readWorkbook(full);
      const base = `/api/knowledge/excel-image?root=${root}&path=${encodeURIComponent(relNorm)}`;
      sheets.forEach((sheet, s) => {
        for (const img of sheet.images) if (img.supported) img.url = `${base}&sheet=${s}&image=${img.index}`;
      });
      view.sheets = sheets;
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

  /** HTML の表示用配信口で返すファイルと Content-Type(HTML と判定されたものは text/html) */
  htmlAsset(root: RootName, rel: string): { full: string; mime: string } {
    const full = this.resolveFile(root, rel);
    const relNorm = toRel(realRoot(this.rootDir(root)), full);
    if (this.classify(root, relNorm, full).kind === 'html') return { full, mime: 'text/html; charset=utf-8' };
    return { full, mime: ASSET_MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream' };
  }

  /** Excel 内の画像を返す(パスはナレッジ / 原本ディレクトリ内に限る) */
  async readExcelImage(root: RootName, rel: string, sheet: number, image: number): Promise<{ mime: string; data: Buffer }> {
    const full = this.resolveFile(root, rel);
    if (!isPreviewableExcel(full)) throw new AppError('NOT_FOUND', '画像が見つかりません');
    return readImage(full, sheet, image);
  }

  /** ナレッジ上の相対パスが実在するファイルか(ルート外は false) */
  exists(rel: string): string | undefined {
    try {
      const full = this.resolveFile('knowledge', rel);
      return toRel(realRoot(this.knowledgeDir), full);
    } catch {
      return undefined;
    }
  }

  /**
   * 根拠ファイルに対応する原本 Excel を探す。
   * 1. フロントマター original/source_excel/source(原本ディレクトリ相対)
   * 2. 原本ディレクトリ内の同一相対パス(拡張子違い)
   * 3. 原本ディレクトリ全体で同名(拡張子違い)
   */
  findOriginal(rel: string, content?: string): string | undefined {
    return this.findOriginalRef(rel, content)?.path;
  }

  /** 原本 Excel と、フロントマター sheet で指定されたシートを返す */
  findOriginalRef(rel: string, content?: string): OriginalRef | undefined {
    if (!this.originalsDir || !fs.existsSync(this.originalsDir)) return undefined;
    const origRoot = realRoot(this.originalsDir);
    const tryRel = (candidate: string): string | undefined => {
      try {
        const full = resolveWithin(this.originalsDir as string, candidate);
        return fs.statSync(full).isFile() ? toRel(origRoot, full) : undefined;
      } catch {
        return undefined;
      }
    };

    let text = content;
    if (text === undefined && kindOf(rel) === 'markdown') {
      const full = this.resolveFile('knowledge', rel);
      text = fs.readFileSync(full, 'utf8').slice(0, 4096);
    }
    const sheet = text ? frontMatterSheet(text) : undefined;
    const ref = (p: string | undefined): OriginalRef | undefined => (p ? (sheet ? { path: p, sheet } : { path: p }) : undefined);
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
    const base = path.posix.basename(stem).toLowerCase();
    return ref(this.originalsByStem().get(base));
  }

  private originalsByStem(): Map<string, string> {
    const now = Date.now();
    if (this.originalIndex && now - this.originalIndex.builtAt < this.indexTtlMs) return this.originalIndex.map;
    const map = new Map<string, string>();
    const root = realRoot(this.originalsDir as string);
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
    this.originalIndex = { builtAt: now, map };
    return map;
  }
}
