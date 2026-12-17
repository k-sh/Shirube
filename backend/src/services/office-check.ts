import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

/** Word・PowerPoint の表示前の確認の上限(大きすぎる・展開すると巨大になるファイルはブラウザで描画しない) */
export const OFFICE_LIMITS = { maxBytes: 50 * 1024 * 1024, maxEntries: 10_000, maxUncompressedBytes: 300 * 1024 * 1024 };
/**
 * Excel の表示前の確認の上限。Excel はサーバ(メインスレッド)で全体を解析して表示用データを作るため、
 * 解析で他の処理を長く止めないよう Word・PowerPoint(解析はブラウザ)より小さくする
 */
export const EXCEL_LIMITS = { maxBytes: 10 * 1024 * 1024, maxEntries: 10_000, maxUncompressedBytes: 100 * 1024 * 1024 };

/** PDF の表示前の確認の上限(大きすぎるファイルはブラウザで描画しない) */
export const PDF_LIMITS = { maxBytes: 50 * 1024 * 1024 };

export interface OfficePreview {
  ok: boolean;
  reason?: string;
}

const REQUIRED_PART: Record<string, string> = {
  '.docx': 'word/document.xml',
  '.pptx': 'ppt/presentation.xml',
  '.xlsx': 'xl/workbook.xml',
  '.xlsm': 'xl/workbook.xml',
};

const TOO_LARGE = 'ファイルが大きすぎて表示できません';
export const BROKEN = 'ファイルが壊れているか、対応していない形式です';
/** PDF の先頭で `%PDF-` を探す長さ(バイト) */
const PDF_HEAD_BYTES = 1024;
const CACHE_SIZE = 50;
const cache = new Map<string, OfficePreview>();

export function clearOfficeCache(): void {
  cache.clear();
}

/**
 * JSZip が中央ディレクトリから読んだ展開後のサイズを返す(JSZip の内部プロパティを読む)。
 *
 * @param entry - ZIP のエントリ
 * @returns 展開後のサイズ(バイト)
 */
function uncompressedSize(entry: JSZip.JSZipObject): number {
  return (entry as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize;
}

async function check(full: string, ext: string, size: number): Promise<OfficePreview> {
  const part = REQUIRED_PART[ext];
  if (!part) return { ok: false, reason: '旧形式のためプレビューできません。ダウンロードしてご確認ください' };
  const limits = part.startsWith('xl/') ? EXCEL_LIMITS : OFFICE_LIMITS;
  if (size > limits.maxBytes) return { ok: false, reason: TOO_LARGE };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await fs.promises.readFile(full));
  } catch {
    return { ok: false, reason: BROKEN };
  }
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (entries.length > limits.maxEntries) return { ok: false, reason: TOO_LARGE };
  const total = entries.reduce((sum, e) => sum + uncompressedSize(e), 0);
  if (total > limits.maxUncompressedBytes) return { ok: false, reason: TOO_LARGE };
  if (!zip.file(part)) return { ok: false, reason: BROKEN };
  return { ok: true };
}

/**
 * PDF を画面で表示できるかを確かめる(サイズと、先頭の 1,024 バイトにある `%PDF-`)。
 *
 * @param full - ファイルの絶対パス
 * @param size - ファイルサイズ(バイト)
 * @returns 表示できるか。できなければその理由
 */
async function checkPdfFile(full: string, size: number): Promise<OfficePreview> {
  if (size > PDF_LIMITS.maxBytes) return { ok: false, reason: TOO_LARGE };
  const fh = await fs.promises.open(full, 'r');
  try {
    const buf = Buffer.alloc(Math.min(size, PDF_HEAD_BYTES));
    await fh.read(buf, 0, buf.length, 0);
    return buf.includes('%PDF-') ? { ok: true } : { ok: false, reason: BROKEN };
  } finally {
    await fh.close();
  }
}

/**
 * Word・PowerPoint・Excel(.xlsx / .xlsm)・PDF を画面で表示できるかを確かめる(パス・拡張子・更新日時・サイズでキャッシュ)。
 *
 * @param full - ファイルの絶対パス
 * @param name - 形式を決める名前(画面に出る名前。リンクならリンクの名前)。その拡張子で形式を決める(種類の判定と同じ)
 * @returns 表示できるか。できなければその理由
 */
export async function checkOffice(full: string, name = full): Promise<OfficePreview> {
  const ext = path.extname(name).toLowerCase();
  const st = fs.statSync(full);
  const key = `${full}\0${ext}\0${st.mtimeMs}\0${st.size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = ext === '.pdf' ? await checkPdfFile(full, st.size) : await check(full, ext, st.size);
  cache.set(key, result);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return result;
}
