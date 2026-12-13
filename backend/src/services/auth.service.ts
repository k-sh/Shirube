import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AppError } from '../errors';
import type { AuditRepository } from '../repositories/audit.repository';
import type { FileRepository } from '../repositories/file.repository';
import type { Role, UserRepository, UserRow } from '../repositories/user.repository';
import type { FileStore } from './file-store.service';

export const PASSWORD_MIN = 8;
const BCRYPT_ROUNDS = 10;
export const TOKEN_TTL_SEC = 8 * 60 * 60;
// タイミング攻撃対策:存在しないユーザでも比較処理を行うためのダミーハッシュ
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

export interface TokenPayload {
  sub: number;
  /** 発行時のトークンの版(users.token_version) */
  ver: number;
}

export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly audit: AuditRepository,
    private readonly jwtSecret: string,
  ) {}

  hash(password: string): string {
    return bcrypt.hashSync(password, BCRYPT_ROUNDS);
  }

  validatePassword(password: string): void {
    if (password.length < PASSWORD_MIN) {
      throw new AppError('VALIDATION', `パスワードは${PASSWORD_MIN}文字以上にしてください`);
    }
  }

  /**
   * ログインする。失敗の理由(ユーザ不在・パスワードの誤り・停止中)は区別せず、同じエラーにする。
   *
   * @param username - ユーザ名
   * @param password - パスワード
   * @returns ログインした利用者と、発行したトークン
   * @throws AppError(UNAUTHENTICATED) ログインできないとき
   */
  login(username: string, password: string): { user: UserRow; token: string } {
    const user = this.users.findByUsername(username);
    const ok = bcrypt.compareSync(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok || user.is_active !== 1) {
      this.audit.log(user?.id ?? null, 'login_failed', { username });
      throw new AppError('UNAUTHENTICATED', 'ユーザ名またはパスワードが正しくありません');
    }
    this.audit.log(user.id, 'login');
    return { user, token: this.issueToken(user.id) };
  }

  issueToken(userId: number): string {
    const ver = this.users.findById(userId)?.token_version ?? 0;
    return jwt.sign({ sub: userId, ver } satisfies TokenPayload, this.jwtSecret, { algorithm: 'HS256', expiresIn: TOKEN_TTL_SEC });
  }

  /**
   * トークンを検証し、有効なユーザを返す(DB の最新状態で判定する)。
   * パスワードの変更・リセットより前に発行したトークン(版が古い)は無効。
   *
   * @param token - Cookie から取り出したトークン
   * @returns 有効な利用者。トークンがない・無効・利用者が停止中なら undefined
   */
  verify(token: string | undefined): UserRow | undefined {
    if (!token) return undefined;
    try {
      const payload = jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] }) as unknown as TokenPayload;
      const user = this.users.findById(Number(payload.sub));
      return user && user.is_active === 1 && payload.ver === user.token_version ? user : undefined;
    } catch {
      return undefined;
    }
  }

  changePassword(userId: number, current: string, next: string): void {
    const user = this.users.findById(userId);
    if (!user || !bcrypt.compareSync(current, user.password_hash)) {
      throw new AppError('VALIDATION', '現在のパスワードが正しくありません');
    }
    this.validatePassword(next);
    this.users.setPassword(userId, this.hash(next));
    this.audit.log(userId, 'password_changed');
  }

  /**
   * 管理者が存在しなければ初期管理者を作成する。
   *
   * @param username - 初期管理者のユーザ名
   * @param password - 初期管理者のパスワード。省略するとランダムに生成する
   * @returns 生成したパスワード。パスワードを指定したときと、管理者が既にいるときは undefined
   */
  ensureInitialAdmin(username: string, password: string | undefined): string | undefined {
    if (this.users.countActiveAdmins() > 0) return undefined;
    const generated = password ? undefined : crypto.randomBytes(9).toString('base64url');
    const pw = password ?? (generated as string);
    const existing = this.users.findByUsername(username);
    if (existing) {
      this.users.update(existing.id, { role: 'admin', isActive: true });
      this.users.setPassword(existing.id, this.hash(pw));
    } else {
      this.users.create({ username, displayName: '管理者', passwordHash: this.hash(pw), role: 'admin' });
    }
    return generated;
  }
}

/** 管理者によるユーザ管理 */
export class UserAdminService {
  constructor(
    private readonly users: UserRepository,
    private readonly files: FileRepository,
    private readonly fileStore: FileStore,
    private readonly auth: AuthService,
    private readonly audit: AuditRepository,
  ) {}

  create(actorId: number, input: { username: string; displayName: string; password: string; role: Role }): UserRow {
    if (this.users.findByUsername(input.username)) throw new AppError('CONFLICT', 'そのユーザ名は既に使われています');
    this.auth.validatePassword(input.password);
    const user = this.users.create({
      username: input.username,
      displayName: input.displayName,
      passwordHash: this.auth.hash(input.password),
      role: input.role,
    });
    this.audit.log(actorId, 'user_created', { userId: user.id, username: user.username, role: user.role });
    return user;
  }

  update(actorId: number, id: number, patch: { displayName?: string; role?: Role; isActive?: boolean }): UserRow {
    const target = this.mustFind(id);
    const demoting = patch.role === 'user' && target.role === 'admin';
    const deactivating = patch.isActive === false && target.is_active === 1;
    if (id === actorId && (demoting || deactivating)) {
      throw new AppError('FORBIDDEN', '自分自身の権限変更・停止はできません');
    }
    if ((demoting || deactivating) && target.role === 'admin' && this.users.countActiveAdmins() <= 1) {
      throw new AppError('FORBIDDEN', '最後の管理者は変更できません');
    }
    this.users.update(id, patch);
    this.audit.log(actorId, 'user_updated', { userId: id, ...patch });
    return this.mustFind(id);
  }

  resetPassword(actorId: number, id: number, password: string): void {
    this.mustFind(id);
    this.auth.validatePassword(password);
    this.users.setPassword(id, this.auth.hash(password));
    this.audit.log(actorId, 'user_password_reset', { userId: id });
  }

  /**
   * 利用者と関連データ(セッション・メッセージ・ファイル)を削除する。
   *
   * @param actorId - 操作する管理者の ID
   * @param id - 削除する利用者の ID
   * @throws AppError(FORBIDDEN) 自分自身、または最後の有効な管理者を削除しようとしたとき
   */
  delete(actorId: number, id: number): void {
    const target = this.mustFind(id);
    if (id === actorId) throw new AppError('FORBIDDEN', '自分自身は削除できません');
    if (target.role === 'admin' && target.is_active === 1 && this.users.countActiveAdmins() <= 1) {
      throw new AppError('FORBIDDEN', '最後の管理者は削除できません');
    }
    for (const f of this.files.listByUser(id)) this.fileStore.removeBlob(f.id);
    this.users.delete(id);
    this.audit.log(actorId, 'user_deleted', { userId: id, username: target.username });
  }

  private mustFind(id: number): UserRow {
    const u = this.users.findById(id);
    if (!u) throw new AppError('NOT_FOUND', 'ユーザが見つかりません');
    return u;
  }
}
