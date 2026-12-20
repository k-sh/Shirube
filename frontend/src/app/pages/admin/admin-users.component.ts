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
  template: `
    <section class="card">
      <h3>アカウントの追加</h3>
      <form class="inline-form" (ngSubmit)="create()">
        <input name="username" [(ngModel)]="form.username" placeholder="ユーザ名" required data-testid="new-username" />
        <input name="displayName" [(ngModel)]="form.displayName" placeholder="表示名" required data-testid="new-displayname" />
        <input name="password" type="password" [(ngModel)]="form.password" placeholder="初期パスワード(8 文字以上)" required data-testid="new-password" />
        <select name="role" [(ngModel)]="form.role" data-testid="new-role">
          <option value="user">一般</option>
          <option value="admin">管理者</option>
        </select>
        <button class="primary" type="submit" [disabled]="!form.username || !form.displayName || !form.password" data-testid="create-user">追加</button>
      </form>
    </section>
    @if (error()) {
      <p class="error" role="alert" data-testid="admin-error">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success" role="status">{{ message() }}</p>
    }
    @if (resetTarget(); as t) {
      <section class="card" data-testid="reset-form">
        <h3>{{ t.username }} のパスワード再設定</h3>
        <form class="inline-form" (ngSubmit)="submitReset(t)">
          <input name="resetPassword" type="password" [(ngModel)]="resetPw" placeholder="新しいパスワード(8 文字以上)" autocomplete="new-password" aria-label="新しいパスワード" data-testid="reset-password" />
          <input name="resetConfirm" type="password" [(ngModel)]="resetConfirm" placeholder="新しいパスワード(確認)" autocomplete="new-password" aria-label="新しいパスワード(確認)" data-testid="reset-confirm" />
          <button class="primary" type="submit" [disabled]="!resetPw || !resetConfirm" data-testid="reset-submit">設定</button>
          <button type="button" (click)="cancelReset()" data-testid="reset-cancel">キャンセル</button>
        </form>
      </section>
    }
    <div class="user-search">
      <div class="history-search">
        <span class="history-search-icon" aria-hidden="true"><app-icon name="search" [size]="14" /></span>
        <input
          type="search"
          [value]="query()"
          (input)="query.set(value($event))"
          (keydown.escape)="query.set('')"
          placeholder="ユーザ名・表示名で検索"
          aria-label="アカウントを検索"
          maxlength="200"
          data-testid="user-search"
        />
        @if (query()) {
          <button type="button" class="icon history-search-clear" title="検索をクリア" aria-label="検索をクリア" (click)="query.set('')" data-testid="user-search-clear">
            <app-icon name="x" [size]="14" />
          </button>
        }
      </div>
      <span class="user-count" role="status" data-testid="user-count">{{ countText() }}</span>
    </div>
    <table class="grid" data-testid="user-table">
      <thead>
        <tr><th>ユーザ名</th><th>表示名</th><th>ロール</th><th>状態</th><th>操作</th></tr>
      </thead>
      <tbody>
        @for (u of filtered(); track u.id) {
          <tr [attr.data-username]="u.username">
            <td>{{ u.username }}</td>
            <td>{{ u.displayName }}</td>
            <td>
              <select [ngModel]="u.role" (ngModelChange)="update(u, { role: $event })" [disabled]="u.id === me()" aria-label="ロール" data-testid="user-role">
                <option value="user">一般</option>
                <option value="admin">管理者</option>
              </select>
            </td>
            <td>
              <label class="checkbox">
                <input type="checkbox" [ngModel]="u.isActive" (ngModelChange)="update(u, { isActive: $event })" [disabled]="u.id === me()" data-testid="user-active" />
                有効
              </label>
            </td>
            <td class="actions">
              <button type="button" (click)="resetPassword(u)" data-testid="user-reset">パスワード再設定</button>
              <button type="button" class="danger" (click)="remove(u)" [disabled]="u.id === me()" data-testid="user-delete">削除</button>
            </td>
          </tr>
        } @empty {
          @if (users().length) {
            <tr><td colspan="5" class="muted" data-testid="user-empty">該当するアカウントがありません</td></tr>
          }
        }
      </tbody>
    </table>
  `,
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
