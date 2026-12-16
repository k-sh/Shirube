import type { Readable } from 'node:stream';
import JSZip from 'jszip';
import { AppError } from '../../errors';
import { SKILL_NAME_RE, SKILLS_PREFIX, MAX_FILES_PER_SKILL } from './agent-workspace';

/** zip の大きさの上限(バイト) */
export const ARCHIVE_MAX_BYTES = 5 * 1024 * 1024;
/** zip のエントリ数の上限 */
const MAX_ENTRIES = 2000;
/** 取り込むファイル 1 つの大きさの上限(バイト。保存できるファイルの上限と同じ) */
const MAX_FILE_BYTES = 1024 * 1024;
/** 展開した内容の合計の上限(バイト。取り込んだ内容をまとめての保存の本文に収めるため) */
const MAX_TOTAL_BYTES = 1.5 * 1024 * 1024;
const TOO_LARGE = 'zip が大きすぎます(5MB まで、展開後の合計 1.5MB まで)';
const SYMLINK_MASK = 0o170000;
const SYMLINK = 0o120000;

/** 取り込む SKILL */
export interface ArchiveSkill {
  /** SKILL の名前 */
  name: string;
  /** SKILL のフォルダからの相対パスと内容(パスの順) */
  files: { path: string; content: string }[];
}

/** 取り込まないもの */
export interface ArchiveSkipped {
  /** zip の中のパス(SKILL ごと除くときは SKILL のフォルダ) */
  path: string;
  /** 取り込まない理由 */
  reason: string;
}

/**
 * 文字列を文字コードの順に比べる(実行する環境の言語設定によらず、並びを決める)。
 *
 * @param a - 文字列
 * @param b - 文字列
 * @returns 比べた結果
 */
const cmp = (a: string, b: string): number => Number(a > b) - Number(a < b);

/**
 * SKILL を zip にする。
 *
 * @param files - 保存済みのファイル(`AgentWorkspace.readConfigFiles` の結果。`skills/<名前>/<相対パス>`)
 * @param skill - 書き出す SKILL の名前(省略ですべて)
 * @returns zip(`<名前>/<相対パス>`)
 * @throws AppError(VALIDATION) 名前が規則に合わないとき
 * @throws AppError(NOT_FOUND) その SKILL がないとき
 */
export async function exportSkills(files: Map<string, string>, skill?: string): Promise<Buffer> {
  if (skill !== undefined) {
    if (!SKILL_NAME_RE.test(skill)) throw new AppError('VALIDATION', 'SKILL の名前が正しくありません');
    if (![...files.keys()].some((p) => p.startsWith(`${SKILLS_PREFIX}${skill}/`))) throw new AppError('NOT_FOUND', 'SKILL が見つかりません');
  }
  const zip = new JSZip();
  for (const [p, content] of files) {
    if (!p.startsWith(SKILLS_PREFIX)) continue;
    const rest = p.slice(SKILLS_PREFIX.length);
    if (skill !== undefined && !rest.startsWith(`${skill}/`)) continue;
    zip.file(rest, content);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * SKILL.md のフロントマターの `name` を読む。
 *
 * @param content - SKILL.md の内容
 * @returns 名前(なければ null)
 */
function frontmatterName(content: string): string | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content.replace(/^\uFEFF/, ''));
  const n = m ? /^name:\s*["']?([^\s"']+)["']?\s*$/m.exec(m[1]) : null;
  return n ? n[1] : null;
}

/**
 * zip のエントリを、大きさを数えながら読む(宣言の大きさは信用しない)。上限を超えたらそこで止める。
 *
 * @param entry - zip のエントリ
 * @param limit - 読む大きさの上限(バイト)
 * @returns 内容(上限を超えたら null)
 */
function readEntry(entry: JSZip.JSZipObject, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = entry.nodeStream('nodebuffer') as unknown as Readable;
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        stream.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

/**
 * zip から SKILL を読む。何も保存しない。
 *
 * @param zip - zip の内容
 * @param fileName - zip のファイル名(一番上に SKILL.md があるときの SKILL の名前の元)
 * @returns 取り込む SKILL(名前の順)と、取り込まないもの(パスの順)
 * @throws AppError(VALIDATION) zip として読めないとき・取り込める SKILL がないとき
 * @throws AppError(TOO_LARGE) エントリ数・大きさが上限を超えるとき
 */
export async function readSkillArchive(zip: Buffer, fileName: string): Promise<{ skills: ArchiveSkill[]; skipped: ArchiveSkipped[] }> {
  if (zip.length > ARCHIVE_MAX_BYTES) throw new AppError('TOO_LARGE', TOO_LARGE);
  let archive: JSZip;
  try {
    archive = await JSZip.loadAsync(zip);
  } catch {
    throw new AppError('VALIDATION', 'zip ファイルとして読めません');
  }
  const entries = Object.values(archive.files).filter((e) => !e.dir);
  if (entries.length > MAX_ENTRIES) throw new AppError('TOO_LARGE', TOO_LARGE);

  const skipped: ArchiveSkipped[] = [];
  const valid: JSZip.JSZipObject[] = [];
  for (const e of entries) {
    const segs = e.name.split('/');
    const base = segs[segs.length - 1];
    if (segs.includes('__MACOSX') || base === '.DS_Store' || base === 'Thumbs.db') skipped.push({ path: e.name, reason: '不要なファイルです' });
    else if (e.name.startsWith('/') || /[\\\0]/.test(e.name) || segs.some((s) => s === '' || s === '.' || s === '..'))
      skipped.push({ path: e.name, reason: '不正なパスです' });
    else valid.push(e);
  }

  // SKILL の根: SKILL.md のあるフォルダ。浅い順に見て、既に根の下にある SKILL.md は外側の SKILL のファイルとする
  const roots: string[] = [];
  const candidates = valid
    .filter((e) => e.name === 'SKILL.md' || e.name.endsWith('/SKILL.md'))
    .map((e) => e.name.slice(0, e.name.length - 'SKILL.md'.length).replace(/\/$/, ''))
    .sort((a, b) => a.split('/').length - b.split('/').length || cmp(a, b));
  for (const dir of candidates) {
    if (!roots.some((r) => r === '' || dir === r || dir.startsWith(`${r}/`))) roots.push(dir);
  }
  const rootOf = (p: string): string | undefined => roots.find((r) => r === '' || p.startsWith(`${r}/`));

  const byRoot = new Map<string, JSZip.JSZipObject[]>(roots.map((r) => [r, []]));
  for (const e of valid) {
    const r = rootOf(e.name);
    if (r === undefined) skipped.push({ path: e.name, reason: 'SKILL のフォルダの外です' });
    else (byRoot.get(r) as JSZip.JSZipObject[]).push(e);
  }

  const skills: ArchiveSkill[] = [];
  const names = new Set<string>();
  let total = 0;
  for (const root of roots) {
    const members = byRoot.get(root) as JSZip.JSZipObject[];
    const rel = (e: JSZip.JSZipObject): string => (root ? e.name.slice(root.length + 1) : e.name);
    const label = root ? `${root}/` : fileName;
    const files: ArchiveSkill['files'] = [];
    const own: ArchiveSkipped[] = [];
    for (const e of members) {
      const path = rel(e);
      const perm = (e as unknown as { unixPermissions: number | null }).unixPermissions;
      if (path.split('/').some((s) => s.startsWith('.'))) {
        own.push({ path: e.name, reason: '隠しファイルです' });
      } else if (perm !== null && (perm & SYMLINK_MASK) === SYMLINK) {
        own.push({ path: e.name, reason: 'リンクです' });
      } else {
        const remaining = MAX_TOTAL_BYTES - total;
        const buf = await readEntry(e, Math.min(MAX_FILE_BYTES, remaining));
        if (buf === null) {
          if (remaining < MAX_FILE_BYTES) throw new AppError('TOO_LARGE', TOO_LARGE);
          own.push({ path: e.name, reason: '1MB を超えています' });
          continue;
        }
        total += buf.length;
        if (buf.includes(0)) {
          own.push({ path: e.name, reason: 'テキストではありません' });
          continue;
        }
        try {
          files.push({ path, content: new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buf).replace(/^\uFEFF/, '') });
        } catch {
          own.push({ path: e.name, reason: 'テキストではありません' });
        }
      }
    }
    const top = files.find((f) => f.path === 'SKILL.md');
    const name = root ? root.slice(root.lastIndexOf('/') + 1) : ((top && frontmatterName(top.content)) ?? fileName.replace(/\.zip$/i, ''));
    let drop: string | null = null;
    if (!SKILL_NAME_RE.test(name)) drop = 'SKILL の名前が規則に合いません';
    else if (names.has(name)) drop = '同じ名前の SKILL が既にあります';
    else if (!top) drop = 'SKILL.md を読めません';
    else if (files.length > MAX_FILES_PER_SKILL) drop = `ファイルが ${MAX_FILES_PER_SKILL} 個を超えています`;
    if (drop) {
      skipped.push({ path: label, reason: drop });
      continue;
    }
    names.add(name);
    skipped.push(...own);
    skills.push({ name, files: files.sort((a, b) => cmp(a.path, b.path)) });
  }

  if (!skills.length) throw new AppError('VALIDATION', '取り込める SKILL がありません(SKILL.md が見つかりません)');
  return {
    skills: skills.sort((a, b) => cmp(a.name, b.name)),
    skipped: skipped.sort((a, b) => cmp(a.path, b.path)),
  };
}
