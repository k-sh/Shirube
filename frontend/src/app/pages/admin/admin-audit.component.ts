import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { AuditFilter, AuditLog, SystemInfo } from '../../core/models';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-admin-audit',
  imports: [DatePipe, IconComponent],
  templateUrl: './admin-audit.component.html',
  styleUrl: './admin-audit.component.css',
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
