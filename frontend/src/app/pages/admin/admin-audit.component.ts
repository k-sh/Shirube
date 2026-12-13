import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { AuditLog, SystemInfo } from '../../core/models';
import { errorMessage } from '../../core/util';

@Component({
  selector: 'app-admin-audit',
  imports: [DatePipe],
  template: `
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    @if (system(); as s) {
      <section class="card">
        <h3>システム情報(読み取り専用)</h3>
        <table class="grid small" data-testid="sys-knowledge-bases">
          <thead>
            <tr>
              <th>番号</th>
              @if (nested()) {
                <th>名前</th>
              }
              <th>ナレッジディレクトリ</th>
              <th>原本ディレクトリ</th>
            </tr>
          </thead>
          <tbody>
            @for (b of s.knowledgeBases; track b.index) {
              <tr>
                <td>{{ b.index }}</td>
                @if (nested()) {
                  <td><code>{{ b.nameVar }}</code> {{ b.name }}</td>
                }
                <td><code>{{ b.dirVar }}</code> {{ b.dir }}</td>
                <td>
                  <code>{{ b.originalsVar }}</code>
                  {{ b.originalsDir ?? 'なし(未設定)' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
        <dl class="kv">
          <dt>CODEX_HOME</dt><dd>{{ s.codexHome }}</dd>
          <dt>実行中 / 待機中のエージェント</dt><dd>{{ s.runningAgents }} / {{ s.waitingAgents }}</dd>
          <dt>Node.js</dt><dd>{{ s.nodeVersion }}</dd>
        </dl>
        <p class="muted small">ディレクトリはセキュリティのため環境変数(KNOWLEDGE_DIR&lt;番号&gt; / KNOWLEDGE_NAME&lt;番号&gt; / ORIGINALS_DIR&lt;番号&gt;、または KNOWLEDGE_DIR / ORIGINALS_DIR)でのみ変更できます。</p>
        <button type="button" (click)="cleanup()" data-testid="run-cleanup">期限切れファイルを今すぐ削除</button>
        @if (message()) {
          <span class="success" role="status">{{ message() }}</span>
        }
      </section>
    }
    <div class="row"><h3>監査ログ</h3><button type="button" (click)="load()">更新</button></div>
    <table class="grid small" data-testid="audit-table">
      <thead>
        <tr><th>日時</th><th>ユーザ</th><th>操作</th><th>詳細</th></tr>
      </thead>
      <tbody>
        @for (l of logs(); track l.id) {
          <tr>
            <td>{{ l.created_at | date: 'yyyy-MM-dd HH:mm:ss' }}</td>
            <td>{{ l.username ?? '-' }}</td>
            <td>{{ l.action }}</td>
            <td class="detail">{{ l.detail }}</td>
          </tr>
        }
      </tbody>
    </table>
  `,
})
export class AdminAuditComponent {
  private readonly admin = inject(AdminService);
  /** 複数構成(名前のあるナレッジ)なら true(ナレッジの名前の列を出す) */
  readonly nested = computed(() => !!this.system()?.knowledgeBases.some((b) => b.name !== null));
  readonly logs = signal<AuditLog[]>([]);
  readonly system = signal<SystemInfo | null>(null);
  readonly error = signal('');
  readonly message = signal('');

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      const [logs, system] = await Promise.all([this.admin.auditLogs(), this.admin.system()]);
      this.logs.set(logs);
      this.system.set(system);
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async cleanup(): Promise<void> {
    try {
      this.error.set('');
      this.message.set('');
      const r = await this.admin.cleanup();
      this.message.set(`ファイル ${r.files} 件、作業ディレクトリ ${r.runs} 件を削除しました`);
      await this.load();
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }
}
