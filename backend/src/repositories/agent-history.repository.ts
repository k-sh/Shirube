import { createHash } from 'node:crypto';
import type { Db } from '../db/database';

/** AGENT 設定の版の行 */
export interface AgentVersionRow {
  id: number;
  created_at: string;
  /** 操作した管理者(起動時の版・アカウントが削除されたら null) */
  user_id: number | null;
  action: string;
  /** 対象(スキル名・パス・戻した版)の JSON */
  detail: string | null;
  /** `{ [path]: hash }` の JSON */
  files: string;
  /** 版のメモ(なければ null) */
  note: string | null;
}

/** 一覧に出す版(操作した管理者の表示名を添える) */
export type AgentVersionListRow = AgentVersionRow & { user_name: string | null };

/**
 * 内容のハッシュ(SHA-256 の 16 進)。
 *
 * @param content - 内容
 * @returns ハッシュ
 */
export function contentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export class AgentHistoryRepository {
  constructor(private readonly db: Db) {}

  /**
   * 版を保存し、上限を超えた古い版と、どの版からも使われない内容を消す。
   *
   * @param v - 版
   * @param v.createdAt - 日時
   * @param v.userId - 操作した管理者(起動時の版は null)
   * @param v.action - 操作
   * @param v.detail - 対象(なければ null)
   * @param v.files - パス → 内容
   * @param v.note - メモ(なければ省略か null)
   * @param max - 残す版の数
   * @returns 保存した版の ID
   */
  add(
    v: { createdAt: string; userId: number | null; action: string; detail: object | null; files: Map<string, string>; note?: string | null },
    max: number,
  ): number {
    return this.db.transaction(() => {
      const manifest: Record<string, string> = {};
      const putBlob = this.db.prepare('INSERT OR IGNORE INTO agent_blobs (hash, content) VALUES (?, ?)');
      for (const [p, content] of [...v.files].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const hash = contentHash(content);
        putBlob.run(hash, content);
        manifest[p] = hash;
      }
      const id = Number(
        this.db
          .prepare('INSERT INTO agent_versions (created_at, user_id, action, detail, files, note) VALUES (?, ?, ?, ?, ?, ?)')
          .run(v.createdAt, v.userId, v.action, v.detail ? JSON.stringify(v.detail) : null, JSON.stringify(manifest), v.note ?? null).lastInsertRowid,
      );
      this.db.prepare('DELETE FROM agent_versions WHERE id NOT IN (SELECT id FROM agent_versions ORDER BY id DESC LIMIT ?)').run(max);
      this.db.prepare('DELETE FROM agent_blobs WHERE hash NOT IN (SELECT DISTINCT j.value FROM agent_versions v, json_each(v.files) j)').run();
      return id;
    })();
  }

  /**
   * 版のメモを保存する(null で消す)。
   *
   * @param id - 版の ID
   * @param note - メモ(消すなら null)
   * @returns 版があって保存したか
   */
  setNote(id: number, note: string | null): boolean {
    return this.db.prepare('UPDATE agent_versions SET note = ? WHERE id = ?').run(note, id).changes > 0;
  }

  latest(): AgentVersionRow | undefined {
    return this.db.prepare('SELECT * FROM agent_versions ORDER BY id DESC LIMIT 1').get() as AgentVersionRow | undefined;
  }

  find(id: number): AgentVersionRow | undefined {
    return this.db.prepare('SELECT * FROM agent_versions WHERE id = ?').get(id) as AgentVersionRow | undefined;
  }

  /**
   * 指定の版の 1 つ前の版を返す。
   *
   * @param id - 版の ID
   * @returns 直前の版(なければ undefined)
   */
  previous(id: number): AgentVersionRow | undefined {
    return this.db.prepare('SELECT * FROM agent_versions WHERE id < ? ORDER BY id DESC LIMIT 1').get(id) as AgentVersionRow | undefined;
  }

  /**
   * 版を新しい順に返す。
   *
   * @param limit - 件数
   * @param offset - 飛ばす件数
   * @returns 版と、版の総数
   */
  list(limit: number, offset: number): { rows: AgentVersionListRow[]; total: number } {
    const rows = this.db
      .prepare('SELECT v.*, u.display_name AS user_name FROM agent_versions v LEFT JOIN users u ON u.id = v.user_id ORDER BY v.id DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as AgentVersionListRow[];
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM agent_versions').get() as { n: number }).n;
    return { rows, total };
  }

  /**
   * 内容を返す。
   *
   * @param hash - 内容のハッシュ
   * @returns 内容(なければ undefined)
   */
  blob(hash: string): string | undefined {
    return (this.db.prepare('SELECT content FROM agent_blobs WHERE hash = ?').get(hash) as { content: string } | undefined)?.content;
  }
}
