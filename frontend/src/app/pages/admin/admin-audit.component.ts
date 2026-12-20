import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { AuditFilter, AuditLog, SystemInfo } from '../../core/models';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-admin-audit',
  imports: [DatePipe, IconComponent],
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
              <th>名前</th>
              <th>ナレッジディレクトリ</th>
              <th>原本ディレクトリ</th>
            </tr>
          </thead>
          <tbody>
            @for (b of s.knowledgeBases; track b.index) {
              <tr>
                <td>{{ b.index }}</td>
                <td><code>{{ b.nameVar }}</code> {{ b.name }}</td>
                <td><code>{{ b.dirVar }}</code> {{ b.dir }}</td>
                <td><code>{{ b.originalsVar }}</code> {{ b.originalsDir ?? 'なし(未設定)' }}</td>
              </tr>
            }
          </tbody>
        </table>
        <dl class="kv">
          @if (s.configHome; as home) {
            <dt>{{ home.name }}</dt><dd>{{ home.path }}</dd>
          }
          <dt>実行中 / 待機中のエージェント</dt><dd>{{ s.runningAgents }} / {{ s.waitingAgents }}</dd>
          <dt>Node.js</dt><dd>{{ s.nodeVersion }}</dd>
        </dl>
        <p class="muted small">ディレクトリはセキュリティのため環境変数(KNOWLEDGE_DIR&lt;番号&gt; / KNOWLEDGE_NAME&lt;番号&gt; / ORIGINALS_DIR&lt;番号&gt;)でのみ変更できます。</p>
        <button type="button" (click)="cleanup()" data-testid="run-cleanup">期限切れファイルを今すぐ削除</button>
        @if (message()) {
          <span class="success" role="status">{{ message() }}</span>
        }
      </section>
    }
    <div class="row"><h3>監査ログ</h3><button type="button" (click)="load()" data-testid="audit-reload">更新</button></div>
    <form class="audit-filter" role="search" aria-label="監査ログの検索" (submit)="$event.preventDefault(); searchNow()">
      <label class="audit-field audit-q">
        <span class="field-label">キーワード</span>
        <span class="history-search">
          <span class="history-search-icon" aria-hidden="true"><app-icon name="search" [size]="14" /></span>
          <input
            type="search"
            [value]="q()"
            (input)="setQuery(value($event))"
            (keydown.escape)="setQuery('')"
            placeholder="ユーザ・操作・詳細で検索"
            aria-label="キーワード"
            maxlength="200"
            data-testid="audit-q"
          />
          @if (q()) {
            <button type="button" class="icon history-search-clear" title="検索語をクリア" aria-label="検索語をクリア" (click)="setQuery(''); searchNow()" data-testid="audit-q-clear">
              <app-icon name="x" [size]="14" />
            </button>
          }
        </span>
      </label>
      <label class="audit-field">
        <span class="field-label">操作</span>
        <select [value]="action()" (change)="action.set(value($event)); searchNow()" aria-label="操作" data-testid="audit-action">
          <option value="">すべて</option>
          @for (a of actions(); track a) {
            <option [value]="a" [selected]="a === action()">{{ a }}</option>
          }
        </select>
      </label>
      <label class="audit-field">
        <span class="field-label">開始日</span>
        <input type="date" [value]="from()" (change)="from.set(value($event)); searchNow()" aria-label="開始日" data-testid="audit-from" />
      </label>
      <label class="audit-field">
        <span class="field-label">終了日</span>
        <input type="date" [value]="to()" (change)="to.set(value($event)); searchNow()" aria-label="終了日" data-testid="audit-to" />
      </label>
      <button type="button" class="audit-clear" (click)="clearFilter()" data-testid="audit-clear">条件をクリア</button>
    </form>
    @if (dateError()) {
      <p class="error" role="alert" data-testid="audit-date-error">{{ dateError() }}</p>
    }
    <p class="audit-count" role="status" data-testid="audit-count">{{ countText() }}</p>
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
        } @empty {
          @if (loaded()) {
            <tr><td colspan="4" class="muted" data-testid="audit-empty">該当する記録がありません</td></tr>
          }
        }
      </tbody>
    </table>
  `,
})
export class AdminAuditComponent {
  private readonly admin = inject(AdminService);
  readonly logs = signal<AuditLog[]>([]);
  readonly total = signal(0);
  readonly actions = signal<string[]>([]);
  /** 一度でも記録を読み込んだか(読み込む前に「該当なし」を出さない) */
  readonly loaded = signal(false);
  readonly system = signal<SystemInfo | null>(null);
  readonly error = signal('');
  readonly message = signal('');
  /** 検索条件(キーワード・操作・開始日・終了日(日付 YYYY-MM-DD)) */
  readonly q = signal('');
  readonly action = signal('');
  readonly from = signal('');
  readonly to = signal('');
  /** 開始日が終了日より後のときのメッセージ */
  readonly dateError = computed(() => (this.from() && this.to() && this.from() > this.to() ? '開始日が終了日より後です。日付を直してください' : ''));
  readonly countText = computed(() => {
    const shown = this.logs().length;
    const total = this.total();
    return total > shown ? `該当 ${total} 件(新しい順に ${shown} 件を表示。条件を絞ってください)` : `該当 ${total} 件`;
  });
  /** 検索の連番(続けて検索したとき、古い応答で表を上書きしない) */
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    void this.load();
  }

  value(ev: Event): string {
    return (ev.target as HTMLInputElement | HTMLSelectElement).value;
  }

  /**
   * ブラウザの時刻での日の始まりを返す。
   * @param date - 日付(YYYY-MM-DD)
   * @param days - 何日後の始まりにするか(終了日の翌日なら 1)
   * @returns ISO 8601 の日時
   */
  private dayStart(date: string, days = 0): string {
    const d = new Date(`${date}T00:00:00`);
    d.setDate(d.getDate() + days);
    return d.toISOString();
  }

  private filter(): AuditFilter {
    return {
      q: this.q().trim() || undefined,
      action: this.action() || undefined,
      from: this.from() ? this.dayStart(this.from()) : undefined,
      to: this.to() ? this.dayStart(this.to(), 1) : undefined,
    };
  }

  /**
   * キーワードの入力: 入力が止まってから検索する。
   * @param v - 入力された検索語
   */
  setQuery(v: string): void {
    this.q.set(v);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.searchNow(), 300);
  }

  /** いますぐ、いまの条件で記録を検索する(条件の日付が誤っているときは検索しない) */
  async searchNow(): Promise<void> {
    clearTimeout(this.timer);
    if (this.dateError()) return;
    await this.loadLogs();
  }

  clearFilter(): void {
    this.q.set('');
    this.action.set('');
    this.from.set('');
    this.to.set('');
    void this.searchNow();
  }

  /** 記録を読み込む(古い応答は捨てる)。失敗したら、それまでの表を残す */
  private async loadLogs(): Promise<void> {
    const seq = ++this.seq;
    try {
      const r = await this.admin.auditLogs(this.filter());
      if (seq !== this.seq) return;
      this.logs.set(r.logs);
      this.total.set(r.total);
      this.actions.set(r.actions);
      this.loaded.set(true);
      this.error.set('');
    } catch (e) {
      if (seq === this.seq) this.error.set(errorMessage(e));
    }
  }

  /** 記録とシステム情報を、いまの条件のまま読み直す */
  async load(): Promise<void> {
    await Promise.all([this.dateError() ? Promise.resolve() : this.loadLogs(), this.loadSystem()]);
  }

  private async loadSystem(): Promise<void> {
    try {
      this.system.set(await this.admin.system());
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
