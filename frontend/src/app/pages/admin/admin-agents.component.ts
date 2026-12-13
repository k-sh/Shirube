import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { errorMessage } from '../../core/util';

@Component({
  selector: 'app-admin-agents',
  imports: [FormsModule],
  template: `
    <p class="muted">
      エージェントへの共通指示です。<code>{{ '{{KNOWLEDGE_DIR}}' }}</code> はナレッジディレクトリ(複数のナレッジでは <code>knowledge/</code>)、
      <code>{{ '{{KNOWLEDGE_LIST}}' }}</code> はナレッジの一覧と、それぞれを参照するスキル、<code>{{ '{{SYSTEMS}}' }}</code> は案内できるシステム、
      <code>{{ '{{OUTPUT_DIR}}' }}</code> は出力先に置換されます。
    </p>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    <textarea class="code-editor" rows="24" [(ngModel)]="content" name="agentsMd" [disabled]="!loaded()" data-testid="agents-md"></textarea>
    <div class="row">
      <!-- 読み込めていない(空の)内容で上書きしないよう、読み込めるまで保存できない -->
      <button class="primary" type="button" (click)="save()" [disabled]="!loaded()" data-testid="save-agents-md">保存</button>
      @if (!loaded() && error()) {
        <button type="button" (click)="load()" data-testid="reload-agents-md">再読み込み</button>
      }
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
  /** 読み込みに成功したか */
  readonly loaded = signal(false);

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.content.set(await this.admin.agentsMd());
      this.loaded.set(true);
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async save(): Promise<void> {
    if (!this.loaded()) return;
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
