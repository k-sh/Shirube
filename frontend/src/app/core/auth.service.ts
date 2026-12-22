import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { AppConfig, User } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  /** undefined = 未確認, null = 未ログイン */
  readonly user = signal<User | null | undefined>(undefined);
  readonly config = signal<AppConfig>({ title: 'Knowledge Compass', welcomeMessage: '', maxUploadMb: 20, allowedExtensions: [] });
  readonly isAdmin = computed(() => this.user()?.role === 'admin');

  async loadConfig(): Promise<void> {
    try {
      this.config.set(await firstValueFrom(this.http.get<AppConfig>('/api/config')));
    } catch {
      // 既定値のまま
    }
  }

  /**
   * ログイン状態を確認する(まだ確認していないときだけ通信する)。
   *
   * @returns ログイン中の利用者。ログインしていなければ null
   */
  async ensureLoaded(): Promise<User | null> {
    const current = this.user();
    if (current !== undefined) return current;
    try {
      const res = await firstValueFrom(this.http.get<{ user: User }>('/api/auth/me'));
      this.user.set(res.user);
    } catch {
      this.user.set(null);
    }
    return this.user() as User | null;
  }

  async login(username: string, password: string): Promise<User> {
    const res = await firstValueFrom(this.http.post<{ user: User }>('/api/auth/login', { username, password }));
    this.user.set(res.user);
    // 案内できるシステムなど、ログイン済みにだけ返る設定を取り直す
    void this.loadConfig();
    return res.user;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.clear();
    }
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/password', { currentPassword, newPassword }));
  }

  /** 401 を受けたときに状態をクリアする */
  clear(): void {
    this.user.set(null);
    this.config.update(({ systems: _systems, knowledge: _knowledge, ...rest }) => rest);
  }
}
