import type { Db } from '../db/database';

export type FileKind = 'upload' | 'output';

export interface FileRow {
  id: string;
  user_id: number;
  session_id: string | null;
  message_id: number | null;
  kind: FileKind;
  original_name: string;
  mime: string;
  size: number;
  created_at: string;
  expires_at: string;
}

export interface PublicFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: FileKind;
  messageId: number | null;
  expiresAt: string;
  expired: boolean;
  url: string;
}

export function toPublicFile(f: FileRow, now: Date = new Date()): PublicFile {
  return {
    id: f.id,
    name: f.original_name,
    mime: f.mime,
    size: f.size,
    kind: f.kind,
    messageId: f.message_id,
    expiresAt: f.expires_at,
    expired: new Date(f.expires_at) <= now,
    url: `/api/files/${f.id}/content`,
  };
}

export class FileRepository {
  constructor(private readonly db: Db) {}

  insert(row: FileRow): void {
    this.db
      .prepare(
        `INSERT INTO files (id, user_id, session_id, message_id, kind, original_name, mime, size, created_at, expires_at)
         VALUES (@id, @user_id, @session_id, @message_id, @kind, @original_name, @mime, @size, @created_at, @expires_at)`,
      )
      .run(row);
  }

  findById(id: string): FileRow | undefined {
    return this.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow | undefined;
  }

  listBySession(sessionId: string): FileRow[] {
    return this.db.prepare('SELECT * FROM files WHERE session_id = ? ORDER BY created_at').all(sessionId) as FileRow[];
  }

  listByUser(userId: number): FileRow[] {
    return this.db.prepare('SELECT * FROM files WHERE user_id = ?').all(userId) as FileRow[];
  }

  attachToMessage(ids: string[], messageId: number): void {
    const stmt = this.db.prepare('UPDATE files SET message_id = ? WHERE id = ?');
    for (const id of ids) stmt.run(messageId, id);
  }

  listExpired(nowIso: string): FileRow[] {
    return this.db.prepare('SELECT * FROM files WHERE expires_at <= ?').all(nowIso) as FileRow[];
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM files WHERE id = ?').run(id);
  }
}
