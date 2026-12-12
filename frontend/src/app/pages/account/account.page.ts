import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-account-page',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page narrow">
      <h2 class="page-title">アカウント</h2>
      <p>ユーザ名: <strong>{{ auth.user()?.username }}</strong>({{ auth.user()?.displayName }})</p>
      <form class="card" (ngSubmit)="submit()">
        <h3>パスワード変更</h3>
        <label>現在のパスワード <input type="password" name="current" [(ngModel)]="current" data-testid="pw-current" /></label>
        <label>新しいパスワード(8 文字以上) <input type="password" name="next" [(ngModel)]="next" data-testid="pw-new" /></label>
        <label>新しいパスワード(確認) <input type="password" name="confirm" [(ngModel)]="confirm" data-testid="pw-confirm" /></label>
        @if (error()) {
          <p class="error banner" role="alert"><app-icon name="warning" />{{ error() }}</p>
        }
        @if (done()) {
          <p class="success banner" role="status"><app-icon name="check" />パスワードを変更しました</p>
        }
        <button class="primary" type="submit" [disabled]="busy() || !current || !next" data-testid="pw-submit">変更</button>
      </form>
    </div>
  `,
})
export class AccountPage {
  readonly auth = inject(AuthService);
  current = '';
  next = '';
  confirm = '';
  readonly error = signal('');
  readonly done = signal(false);
  /** 送信中(続けて押しても 2 回目を送らない。2 回目は古いパスワードで失敗し、成功したのに失敗と表示されるため) */
  readonly busy = signal(false);

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    this.done.set(false);
    if (this.next !== this.confirm) {
      this.error.set('新しいパスワードが一致しません');
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.changePassword(this.current, this.next);
      this.done.set(true);
      this.current = this.next = this.confirm = '';
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
