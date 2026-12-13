import type { Db } from '../db/database';
import { nowIso } from '../db/database';

export type Role = 'admin' | 'user';

export interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  is_active: number;
  /** トークンの版。パスワードの変更・リセットで 1 上がり、それより前に発行したトークンは無効になる */
  token_version: number;
  created_at: string;
}

/** API で返すユーザ情報(パスワードハッシュを含まない) */
export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export function toPublicUser(u: UserRow): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    role: u.role,
    isActive: u.is_active === 1,
    createdAt: u.created_at,
  };
}

export class UserRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  findByUsername(username: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
  }

  list(): UserRow[] {
    return this.db.prepare('SELECT * FROM users ORDER BY id').all() as UserRow[];
  }

  create(input: { username: string; displayName: string; passwordHash: string; role: Role }): UserRow {
    const info = this.db
      .prepare('INSERT INTO users (username, display_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(input.username, input.displayName, input.passwordHash, input.role, nowIso());
    return this.findById(Number(info.lastInsertRowid)) as UserRow;
  }

  update(id: number, patch: { displayName?: string; role?: Role; isActive?: boolean }): void {
    const u = this.findById(id);
    if (!u) return;
    this.db
      .prepare('UPDATE users SET display_name = ?, role = ?, is_active = ? WHERE id = ?')
      .run(patch.displayName ?? u.display_name, patch.role ?? u.role, patch.isActive === undefined ? u.is_active : patch.isActive ? 1 : 0, id);
  }

  /**
   * パスワードを変え、トークンの版を上げる(それまでに発行したトークンを無効にする)。
   *
   * @param id - 利用者の ID
   * @param passwordHash - 新しいパスワードの bcrypt ハッシュ
   */
  setPassword(id: number, passwordHash: string): void {
    this.db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(passwordHash, id);
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  countActiveAdmins(): number {
    const r = this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1").get() as { c: number };
    return r.c;
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  }
}
