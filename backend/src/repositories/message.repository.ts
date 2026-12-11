import type { Db } from '../db/database';
import { nowIso } from '../db/database';

export type MessageRole = 'user' | 'assistant';
export type MessageStatus = 'ok' | 'blocked' | 'error';

export interface Citation {
  path: string;
  original?: string;
}

export interface MessageRow {
  id: number;
  session_id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  citations: string | null;
  created_at: string;
}

export interface MessageView {
  id: number;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  citations: Citation[];
  createdAt: string;
}

export function toMessageView(m: MessageRow): MessageView {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    status: m.status,
    citations: m.citations ? (JSON.parse(m.citations) as Citation[]) : [],
    createdAt: m.created_at,
  };
}

export class MessageRepository {
  constructor(private readonly db: Db) {}

  add(sessionId: string, role: MessageRole, content: string, status: MessageStatus = 'ok', citations: Citation[] = []): MessageRow {
    const info = this.db
      .prepare('INSERT INTO messages (session_id, role, content, status, citations, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sessionId, role, content, status, citations.length ? JSON.stringify(citations) : null, nowIso());
    return this.db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid)) as MessageRow;
  }

  listBySession(sessionId: string): MessageRow[] {
    return this.db.prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY id').all(sessionId) as MessageRow[];
  }

  countBySession(sessionId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM messages WHERE session_id = ?').get(sessionId) as { c: number }).c;
  }
}
