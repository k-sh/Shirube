import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-login-page',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="login-wrap">
      <form class="card login-card" (ngSubmit)="submit()" #f="ngForm">
        <h1 class="login-brand"><img class="brand-mark large" src="favicon.svg" alt="" width="32" height="32" />{{ auth.config().title }}</h1>
        <p class="login-tagline" data-testid="login-tagline">社内ナレッジの AI 司書</p>
        <label>
          ユーザ名
          <input name="username" [(ngModel)]="username" required autocomplete="username" data-testid="login-username" />
        </label>
        <label>
          パスワード
          <input name="password" type="password" [(ngModel)]="password" required autocomplete="current-password" data-testid="login-password" />
        </label>
        @if (error()) {
          <p class="error banner" role="alert" data-testid="login-error"><app-icon name="warning" />{{ error() }}</p>
        }
        <button class="primary" type="submit" [disabled]="busy() || !username || !password" data-testid="login-submit">ログイン</button>
      </form>
    </div>
  `,
})
export class LoginPage {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  username = '';
  password = '';
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.login(this.username, this.password);
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      await this.router.navigateByUrl(returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//') ? returnUrl : '/chat');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
