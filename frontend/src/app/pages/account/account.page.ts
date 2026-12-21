import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-account-page',
  imports: [FormsModule, IconComponent],
  templateUrl: './account.page.html',
  styleUrl: './account.page.css',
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
