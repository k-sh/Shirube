import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

/** Word・PowerPoint の表示前の確認の上限(knowledge-qa-system 20.5) */
export const OFFICE_LIMITS = { maxBytes: 50 * 1024 * 1024, maxEntries: 10_000, maxUncompressedBytes: 300 * 1024 * 1024 };

export interface OfficePreview {
  ok: boolean;
  reason?: string;
}

const REQUIRED_PART: Record<string, string> = {
  '.docx': 'word/document.xml',
  '.pptx': 'ppt/presentation.xml',
};

const TOO_LARGE = 'ファイルが大きすぎて表示できません';
const BROKEN = 'ファイルが壊れているか、対応していない形式です';
const CACHE_SIZE = 50;
const cache = new Map<string, OfficePreview>();

export function clearOfficeCache(): void {
  cache.clear();
}

/** JSZip が中央ディレクトリから読んだ展開後のサイズ(内部プロパティ) */
function uncompressedSize(entry: JSZip.JSZipObject): number {
  return (entry as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize;
}

async function check(full: string, size: number): Promise<OfficePreview> {
  const part = REQUIRED_PART[path.extname(full).toLowerCase()];
  if (!part) return { ok: false, reason: '旧形式のためプレビューできません。ダウンロードしてご確認ください' };
  if (size > OFFICE_LIMITS.maxBytes) return { ok: false, reason: TOO_LARGE };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await fs.promises.readFile(full));
  } catch {
    return { ok: false, reason: BROKEN };
  }
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (entries.length > OFFICE_LIMITS.maxEntries) return { ok: false, reason: TOO_LARGE };
  const total = entries.reduce((sum, e) => sum + uncompressedSize(e), 0);
  if (total > OFFICE_LIMITS.maxUncompressedBytes) return { ok: false, reason: TOO_LARGE };
  if (!zip.file(part)) return { ok: false, reason: BROKEN };
  return { ok: true };
}

/** Word・PowerPoint を画面で表示できるかを確かめる(パス・更新日時・サイズでキャッシュ) */
export async function checkOffice(full: string): Promise<OfficePreview> {
  const st = fs.statSync(full);
  const key = `${full}\0${st.mtimeMs}\0${st.size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = await check(full, st.size);
  cache.set(key, result);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return result;
}
