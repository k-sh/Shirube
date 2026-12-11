import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';
import { readWorkbook, type SheetView } from './excel.service';
import { isInside, realRoot, resolveWithin, toRel } from './safe-path';

export type FileKind = 'markdown' | 'text' | 'image' | 'excel' | 'other';
export type RootName = 'knowledge' | 'originals';

export interface TreeEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  kind?: FileKind;
  size?: number;
}

export interface FileView {
  root: RootName;
  path: string;
  name: string;
  kind: FileKind;
  size: number;
  content?: string;
  sheets?: SheetView[];
  rawUrl: string;
  original?: string;
}

const EXT_KIND: Record<string, FileKind> = {
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.txt': 'text',
  '.csv': 'text',
  '.tsv': 'text',
  '.log': 'text',
  '.json': 'text',
  '.yaml': 'text',
  '.yml': 'text',
  '.xml': 'text',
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
};

export const EXCEL_EXTS = ['.xlsx', '.xlsm', '.xls'];
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;

export function kindOf(name: string): FileKind {
  return EXT_KIND[path.extname(name).toLowerCase()] ?? 'other';
}

/** Markdown のフロントマターから原本パス(original / source_excel / source)を取り出す */
export function frontMatterOriginal(markdown: string): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!m) return undefined;
  const line = /^(?:original|source_excel|source)\s*:\s*(.+)$/m.exec(m[1]);
  return line ? line[1].trim().replace(/^["']|["']$/g, '') : undefined;
}

/** ナレッジ・原本ディレクトリの読み取り専用アクセス */
export class KnowledgeService {
  private originalIndex: { builtAt: number; map: Map<string, string> } | undefined;

  constructor(
    readonly knowledgeDir: string,
    readonly originalsDir: string | undefined,
    private readonly indexTtlMs = 60_000,
  ) {}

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
      else if (st.isFile()) entries.push({ name: d.name, path: p, type: 'file', kind: kindOf(d.name), size: st.size });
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
    const kind = kindOf(full);
    const size = fs.statSync(full).size;
    const view: FileView = {
      root,
      path: relNorm,
      name: path.basename(full),
      kind,
      size,
      rawUrl: `/api/knowledge/raw?root=${root}&path=${encodeURIComponent(relNorm)}`,
    };
    if (kind === 'markdown' || kind === 'text') {
      if (size > MAX_TEXT_BYTES) throw new AppError('TOO_LARGE', 'ファイルが大きすぎてプレビューできません');
      view.content = fs.readFileSync(full, 'utf8');
    } else if (kind === 'excel' && path.extname(full).toLowerCase() !== '.xls') {
      view.sheets = await readWorkbook(full);
    }
    if (root === 'knowledge') view.original = this.findOriginal(relNorm, view.content);
    return view;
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
    if (text) {
      const fm = frontMatterOriginal(text);
      if (fm) {
        const hit = tryRel(fm.replace(/^\.?\//, ''));
        if (hit) return hit;
      }
    }

    const stem = rel.replace(/\.[^./]+$/, '');
    for (const ext of EXCEL_EXTS) {
      const hit = tryRel(stem + ext);
      if (hit) return hit;
    }
    const base = path.posix.basename(stem).toLowerCase();
    return this.originalsByStem().get(base);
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
