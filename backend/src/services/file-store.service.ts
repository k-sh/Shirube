import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors';
import type { AuditRepository } from '../repositories/audit.repository';
import type { FileKind, FileRepository, FileRow } from '../repositories/file.repository';
import type { AppSettings } from './settings.service';
import { removeRunDir } from './agent/knowledge-link';

const MIME: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json',
  '.yaml': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8',
  '.xml': 'text/plain; charset=utf-8',
  '.html': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xlsm': 'application/vnd.ms-excel.sheet.macroEnabled.12',
  '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
};

export function mimeOf(name: string): string {
  return MIME[path.extname(name).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * ファイル名から危険な文字を除去する(DB への保存と Content-Disposition に使う)。
 *
 * @param name - 元のファイル名
 * @returns ディレクトリ部分を除き、制御文字・パスに使えない記号を 1 文字ずつ `_` に、先頭に続く `.` をまとめて 1 つの `_` に
 *   置き換え、200 文字までに切ったファイル名。空になったときは `file`
 */
export function sanitizeFileName(name: string): string {
  const base = path.basename(name.replace(/\\/g, '/'));
  const cleaned = base
    // 制御文字(U+0000〜U+001F)を取り除くための意図的な指定
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '_')
    .slice(0, 200);
  return cleaned || 'file';
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RUN_DIR_MAX_AGE_MS = DAY_MS;

/** 一時ファイル(添付・AI 生成物)の保存と期限管理 */
export class FileStore {
  readonly filesDir: string;
  readonly runsDir: string;

  constructor(
    dataDir: string,
    private readonly repo: FileRepository,
    private readonly audit: AuditRepository,
    private readonly getSettings: () => AppSettings,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.filesDir = path.join(dataDir, 'files');
    this.runsDir = path.join(dataDir, 'runs');
    fs.mkdirSync(this.filesDir, { recursive: true });
    fs.mkdirSync(this.runsDir, { recursive: true });
  }

  maxUploadBytes(): number {
    return Math.floor(this.getSettings().files.maxUploadMb * 1024 * 1024);
  }

  validateUpload(originalName: string, size: number): void {
    const ext = path.extname(originalName).toLowerCase();
    if (!this.getSettings().files.allowedExtensions.includes(ext)) {
      throw new AppError('VALIDATION', `この形式のファイルは添付できません: ${ext || '(拡張子なし)'}`);
    }
    if (size > this.maxUploadBytes()) {
      throw new AppError('TOO_LARGE', `ファイルサイズが上限(${this.getSettings().files.maxUploadMb}MB)を超えています`);
    }
  }

  saveUpload(userId: number, sessionId: string, originalName: string, data: Buffer): FileRow {
    this.validateUpload(originalName, data.length);
    return this.store(userId, sessionId, null, 'upload', originalName, (dest) => fs.writeFileSync(dest, data, { mode: 0o600 }));
  }

  /**
   * AI が生成したファイルを複製して登録する(メッセージへの紐付けは後で行う)。
   *
   * @param userId - 質問した利用者の ID
   * @param sessionId - セッションの ID
   * @param srcPath - AI が書き出したファイルのパス
   * @param name - 画面に出すファイル名
   * @returns 登録したファイル
   */
  registerOutput(userId: number, sessionId: string, srcPath: string, name: string): FileRow {
    return this.store(userId, sessionId, null, 'output', name, (dest) => {
      fs.copyFileSync(srcPath, dest);
      fs.chmodSync(dest, 0o600);
    });
  }

  private store(userId: number, sessionId: string, messageId: number | null, kind: FileKind, name: string, write: (dest: string) => void): FileRow {
    const id = crypto.randomUUID();
    const dest = this.blobPath(id);
    write(dest);
    const created = this.now();
    const row: FileRow = {
      id,
      user_id: userId,
      session_id: sessionId,
      message_id: messageId,
      kind,
      original_name: sanitizeFileName(name),
      mime: mimeOf(name),
      size: fs.statSync(dest).size,
      created_at: created.toISOString(),
      expires_at: new Date(created.getTime() + this.getSettings().files.retentionDays * DAY_MS).toISOString(),
    };
    this.repo.insert(row);
    return row;
  }

  blobPath(id: string): string {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'ファイルが見つかりません');
    return path.join(this.filesDir, id);
  }

  /**
   * 所有者本人の、保存期限内のファイルを返す。
   *
   * @param id - ファイルの ID
   * @param userId - 所有者であるはずの利用者の ID
   * @returns ファイルの情報
   * @throws AppError(NOT_FOUND) ファイルがない・他人のファイル・保存期限切れのとき
   */
  getOwned(id: string, userId: number): FileRow {
    const row = /^[0-9a-f-]{36}$/.test(id) ? this.repo.findById(id) : undefined;
    if (!row || row.user_id !== userId) throw new AppError('NOT_FOUND', 'ファイルが見つかりません');
    if (new Date(row.expires_at) <= this.now() || !fs.existsSync(this.blobPath(id))) {
      throw new AppError('NOT_FOUND', 'ファイルの保存期限が切れています');
    }
    return row;
  }

  removeBlob(id: string): void {
    fs.rmSync(this.blobPath(id), { force: true });
  }

  /**
   * 期限切れのファイルと古い実行ディレクトリを削除する。
   *
   * @returns 削除したファイルの数と実行ディレクトリの数
   */
  cleanup(): { files: number; runs: number } {
    const expired = this.repo.listExpired(this.now().toISOString());
    for (const f of expired) {
      this.removeBlob(f.id);
      this.repo.delete(f.id);
    }
    let runs = 0;
    const limit = this.now().getTime() - RUN_DIR_MAX_AGE_MS;
    for (const name of fs.readdirSync(this.runsDir)) {
      const p = path.join(this.runsDir, name);
      if (fs.statSync(p).mtimeMs < limit) {
        removeRunDir(p);
        runs++;
      }
    }
    if (expired.length || runs) this.audit.log(null, 'cleanup', { files: expired.length, runs });
    return { files: expired.length, runs };
  }

  /**
   * 起動時と、設定した間隔ごとにクリーンアップを実行する。
   *
   * @returns 定期実行を止める関数
   */
  startScheduler(): () => void {
    let timer: NodeJS.Timeout | undefined;
    const tick = (): void => {
      try {
        this.cleanup();
      } catch (e) {
        console.error('[cleanup] failed', e);
      }
      timer = setTimeout(tick, this.getSettings().files.cleanupIntervalMin * 60_000);
      timer.unref();
    };
    tick();
    return () => clearTimeout(timer);
  }
}
