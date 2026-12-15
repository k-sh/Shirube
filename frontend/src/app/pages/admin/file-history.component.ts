import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { AgentVersionSummary } from '../../core/models';
import { errorMessage } from '../../core/util';
import { actionLabel, fileLabel, HISTORY_PAGE } from './admin-history.component';
import { DiffViewComponent } from './diff-view.component';

/**
 * 編集欄の横に出す、1 つのファイルの履歴。そのファイルを変えた版の一覧・差分と、ファイルを版の内容に戻す操作。
 */
@Component({
  selector: 'app-file-history',
  imports: [DatePipe, DiffViewComponent],
  template: `
    <section class="card file-history" aria-label="このファイルの履歴" data-testid="file-history">
      <h3>履歴</h3>
      @if (error()) {
        <p class="error small" role="alert" data-testid="file-history-error">{{ error() }}</p>
      }
      @if (message()) {
        <p class="success small" role="status" data-testid="file-history-message">{{ message() }}</p>
      }
      @if (!items().length && !loading() && !error()) {
        <p class="muted small" data-testid="file-history-empty">このファイルの版はまだありません</p>
      }
      <ul class="file-history-list">
        @for (v of items(); track v.id) {
          <li [class.open]="selected()?.id === v.id" data-testid="file-history-row">
            <button type="button" class="file-history-item" (click)="select(v)" [attr.aria-pressed]="selected()?.id === v.id" data-testid="file-history-open">
              <span class="file-history-head">
                <strong>版 {{ v.id }}</strong>
                @if (current(v)) {
                  <span class="chip brand" data-testid="file-history-current">現在</span>
                }
                @if (deleted(v)) {
                  <span class="chip">削除</span>
                }
                <span class="muted">{{ v.createdAt | date: 'MM-dd HH:mm' }}</span>
              </span>
              <span class="muted">{{ userText(v) }} ・ {{ action(v) }}</span>
            </button>
          </li>
        }
      </ul>
      @if (items().length < total()) {
        <button type="button" (click)="more()" [disabled]="loading()" data-testid="file-history-more">さらに読み込む</button>
      }
      @if (selected(); as v) {
        <div class="file-history-diff" data-testid="file-history-diff">
          <p class="small"><strong>版 {{ v.id }} の直前 → 版 {{ v.id }}</strong></p>
          @if (!current(v) && !deleted(v)) {
            <button type="button" (click)="restore(v)" [disabled]="busy()" data-testid="file-history-restore">このファイルをこの版に戻す</button>
          }
          @if (diff(); as d) {
            <app-diff-view [before]="d.before" [after]="d.after ?? ''" />
          } @else {
            <p class="muted small" role="status">読み込み中…</p>
          }
        </div>
      }
    </section>
  `,
})
export class FileHistoryComponent {
  private readonly admin = inject(AdminService);
  /** ファイルのパス(`AGENTS.md` か `skills/<名前>/<相対パス>`) */
  readonly path = input.required<string>();
  /** 編集欄に保存していない変更があるか */
  readonly dirty = input(false);
  /** ファイルを戻したとき(親が編集欄を読み直す) */
  readonly restored = output<void>();

  readonly action = actionLabel;
  readonly items = signal<AgentVersionSummary[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly selected = signal<AgentVersionSummary | null>(null);
  readonly diff = signal<{ before: string | null; after: string | null } | null>(null);
  /** 一覧・差分の要求の番号(遅れて返った前のファイル・版の応答を捨てる) */
  private listSeq = 0;
  private diffSeq = 0;
  /** 開いているファイルの表示 */
  readonly label = computed(() => fileLabel(this.path()));

  constructor() {
    effect(() => {
      this.path();
      untracked(() => {
        this.message.set('');
        void this.reload();
      });
    });
  }

  /**
   * 一覧を最初から読み直す。選んでいた版がまだあれば、選んだままにする。
   *
   * @returns 読み込みの完了
   */
  async reload(): Promise<void> {
    const n = ++this.listSeq;
    const path = this.path();
    this.loading.set(true);
    try {
      const r = await this.admin.agentHistory(HISTORY_PAGE, 0, path);
      if (n !== this.listSeq) return;
      this.items.set(r.items);
      this.total.set(r.total);
      this.error.set('');
      const keep = r.items.find((v) => v.id === this.selected()?.id);
      if (keep) this.selected.set(keep);
      else this.clearSelection();
    } catch (e) {
      if (n === this.listSeq) this.error.set(errorMessage(e));
    } finally {
      if (n === this.listSeq) this.loading.set(false);
    }
  }

  /**
   * 続きを読み込む。
   *
   * @returns 読み込みの完了
   */
  async more(): Promise<void> {
    const n = this.listSeq;
    this.loading.set(true);
    try {
      const r = await this.admin.agentHistory(HISTORY_PAGE, this.items().length, this.path());
      if (n !== this.listSeq) return;
      this.items.update((xs) => [...xs, ...r.items.filter((v) => !xs.some((x) => x.id === v.id))]);
      this.total.set(r.total);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 版を選び、このファイルの直前の版からの差分を読み込む。
   *
   * @param v - 版
   * @returns 読み込みの完了
   */
  async select(v: AgentVersionSummary): Promise<void> {
    const n = ++this.diffSeq;
    this.selected.set(v);
    this.diff.set(null);
    try {
      const d = await this.admin.agentHistoryFile(v.id, this.path());
      if (n === this.diffSeq) this.diff.set(d);
    } catch (e) {
      if (n === this.diffSeq) this.error.set(errorMessage(e));
    }
  }

  /**
   * このファイルの今の内容の版か(このファイルを変えた最新の版。全体の最新の版とは限らない)。
   *
   * @param v - 版
   * @returns 今の内容の版なら true
   */
  current(v: AgentVersionSummary): boolean {
    return this.items()[0]?.id === v.id;
  }

  /**
   * その版でこのファイルが削除されたか。
   *
   * @param v - 版
   * @returns 削除されたら true
   */
  deleted(v: AgentVersionSummary): boolean {
    return v.changes.some((c) => c.path === this.path() && c.kind === 'deleted');
  }

  /**
   * 操作した管理者の表示。
   *
   * @param v - 版
   * @returns 表示
   */
  userText(v: AgentVersionSummary): string {
    return v.userDeleted ? '削除されたアカウント' : (v.userName ?? '—');
  }

  /**
   * ファイルを版の内容に戻す。全体の最新の版を前提にし、ほかの変更が先にあれば 409 になる。
   *
   * @param v - 版
   * @returns 完了
   */
  async restore(v: AgentVersionSummary): Promise<void> {
    const path = this.path();
    const lose = this.dirty() ? '保存していない編集欄の内容は失われます。' : '';
    if (!confirm(`${fileLabel(path)} を版 ${v.id} の内容に戻します。${lose}今の内容は履歴に残ります。`)) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      const base = (await this.admin.agentHistory(1, 0)).items[0].id;
      const version = await this.admin.restoreAgentVersion(v.id, base, { path });
      this.message.set(version === null ? '今の内容と同じため、変更はありません' : `版 ${v.id} の内容に戻しました`);
      if (version !== null) this.restored.emit();
      await this.reload();
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 409) {
        await this.reload();
        this.error.set('ほかの変更が先に保存されました。履歴を読み直したので、もう一度戻してください');
      } else {
        this.error.set(errorMessage(e));
      }
    } finally {
      this.busy.set(false);
    }
  }

  private clearSelection(): void {
    this.diffSeq++;
    this.selected.set(null);
    this.diff.set(null);
  }
}
