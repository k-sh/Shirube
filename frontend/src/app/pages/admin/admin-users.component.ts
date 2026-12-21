import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import type { Role, User } from '../../core/models';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-admin-users',
  imports: [FormsModule, IconComponent],
  templateUrl: './admin-users.component.html',
  styleUrl: './admin-users.component.css',
})
export class AdminUsersComponent {
  private readonly admin = inject(AdminService);
  private readonly auth = inject(AuthService);
  readonly users = signal<User[]>([]);
  /** 検索語(ユーザ名・表示名で絞り込む。サーバには送らない) */
  readonly query = signal('');
  /** 検索語を空白(全角を含む)で区切った語(小文字にそろえる) */
  private readonly terms = computed(() => this.query().toLowerCase().split(/\s+/).filter(Boolean));
  /** 検索語のすべてをユーザ名または表示名に含むアカウント */
  readonly filtered = computed(() => {
    const terms = this.terms();
    if (!terms.length) return this.users();
    return this.users().filter((u) => {
      const text = `${u.username}\n${u.displayName}`.toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  });
  /** 件数の表示(検索中は「該当 N 件 / 全 M 件」) */
  readonly countText = computed(() => (this.terms().length ? `該当 ${this.filtered().length} 件 / 全 ${this.users().length} 件` : `${this.users().length} 件`));
  readonly error = signal('');
  readonly message = signal('');
  readonly me = (): number | undefined => this.auth.user()?.id;
  /** パスワード再設定の対象(入力欄を伏せ字・確認付きで表示する) */
  readonly resetTarget = signal<User | null>(null);
  resetPw = '';
  resetConfirm = '';
  form: { username: string; displayName: string; password: string; role: Role } = { username: '', displayName: '', password: '', role: 'user' };

  constructor() {
    void this.load();
  }

  value(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }

  async load(): Promise<void> {
    try {
      this.users.set(await this.admin.users());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    this.error.set('');
    this.message.set('');
    try {
      await action();
      this.message.set(done);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
    await this.load();
  }

  async create(): Promise<void> {
    await this.run(async () => {
      await this.admin.createUser(this.form);
      this.form = { username: '', displayName: '', password: '', role: 'user' };
    }, 'アカウントを追加しました');
  }

  async update(u: User, patch: { role?: Role; isActive?: boolean }): Promise<void> {
    await this.run(() => this.admin.updateUser(u.id, patch), `${u.username} を更新しました`);
  }

  resetPassword(u: User): void {
    this.error.set('');
    this.message.set('');
    this.resetPw = this.resetConfirm = '';
    this.resetTarget.set(u);
  }

  cancelReset(): void {
    this.resetPw = this.resetConfirm = '';
    this.resetTarget.set(null);
  }

  async submitReset(u: User): Promise<void> {
    if (this.resetPw !== this.resetConfirm) {
      this.message.set('');
      this.error.set('新しいパスワードが一致しません');
      return;
    }
    const pw = this.resetPw;
    let ok = false;
    await this.run(async () => {
      await this.admin.resetPassword(u.id, pw);
      ok = true;
    }, `${u.username} のパスワードを再設定しました`);
    if (ok) this.cancelReset();
  }

  async remove(u: User): Promise<void> {
    if (!confirm(`${u.username} を削除しますか?会話履歴とファイルも削除されます。`)) return;
    await this.run(() => this.admin.deleteUser(u.id), `${u.username} を削除しました`);
  }
}
