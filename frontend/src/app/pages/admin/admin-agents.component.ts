import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { errorMessage } from '../../core/util';

@Component({
  selector: 'app-admin-agents',
  imports: [FormsModule],
  template: `
    <p class="muted">
      エージェントへの共通指示です。<code>{{ '{{KNOWLEDGE_DIR}}' }}</code> はナレッジディレクトリ、<code>{{ '{{OUTPUT_DIR}}' }}</code> は出力先に置換されます。
    </p>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    <textarea class="code-editor" rows="24" [(ngModel)]="content" name="agentsMd" data-testid="agents-md"></textarea>
    <div class="row">
      <button class="primary" type="button" (click)="save()" data-testid="save-agents-md">保存</button>
      @if (message()) {
        <span class="success" role="status">{{ message() }}</span>
      }
    </div>
  `,
})
export class AdminAgentsComponent {
  private readonly admin = inject(AdminService);
  /** zoneless のため非同期読込後も確実に再描画されるよう signal で保持する */
  readonly content = signal('');
  readonly error = signal('');
  readonly message = signal('');

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.content.set(await this.admin.agentsMd());
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async save(): Promise<void> {
    this.message.set('');
    try {
      await this.admin.saveAgentsMd(this.content());
      this.error.set('');
      this.message.set('保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }
}
