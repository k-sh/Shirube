import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { AgentFileChange, AgentVersionSummary } from '../../core/models';
import { errorMessage } from '../../core/util';
import { DiffViewComponent } from './diff-view.component';

/** 一覧の 1 回に読み込む件数 */
export const HISTORY_PAGE = 50;

/** 変更の種類の表示 */
export const CHANGE_KIND_LABEL: Record<AgentFileChange['kind'], string> = { added: '追加', modified: '変更', deleted: '削除' };

/**
 * 版のパスを表示用にする(`skills/<名前>/<パス>` は SKILL「<名前>」の <パス>)。
 *
 * @param path - 版のパス
 * @returns 表示
 */
export function fileLabel(path: string): string {
  const m = /^skills\/([^/]+)\/(.+)$/.exec(path);
  return m ? `SKILL「${m[1]}」の ${m[2]}` : path;
}

/**
 * 版を作った操作の表示。
 *
 * @param v - 版
 * @returns 表示
 */
export function actionLabel(v: Pick<AgentVersionSummary, 'action' | 'detail'>): string {
  const d = v.detail ?? {};
  switch (v.action) {
    case 'initial':
      return '最初の版';
    case 'external':
      return '画面の外での変更';
    case 'agents_md_saved':
      return 'AGENTS.md を保存';
    case 'skill_created':
      return `SKILL「${d.name}」を作成`;
    case 'skill_deleted':
      return `SKILL「${d.name}」を削除`;
    case 'skill_file_saved':
      return `SKILL「${d.name}」の ${d.path} を保存`;
    case 'skill_file_deleted':
      return `SKILL「${d.name}」の ${d.path} を削除`;
    case 'restored':
      return `版 ${d.from} に戻す`;
    case 'file_restored':
      return `版 ${d.from} の ${fileLabel(d.path ?? '')} に戻す`;
    case 'renamed':
      return `${d.from} の名前を ${d.to} に変更`;
    case 'skill_restored':
      return `版 ${d.from} の SKILL「${d.name}」に戻す`;
  }
}

/**
 * 変更履歴タブ。AGENT 設定(AGENTS.md と SKILL)の版の一覧・差分と、版・ファイルを戻す操作。
 */
@Component({
  selector: 'app-admin-history',
  imports: [DatePipe, DiffViewComponent],
  template: `
    <p class="muted" data-testid="history-note">
      AGENTS.md と SKILL を保存・作成・削除するたびに、全体を版として残します(最新の 100 個まで)。改善案の適用も残ります。版を選ぶと変わったファイルと差分を確かめられ、その版の状態に戻せます。
    </p>
    @if (error()) {
      <p class="error" role="alert" data-testid="history-error">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success small" role="status" data-testid="history-message">{{ message() }}</p>
    }
    <div class="history-layout">
      <div>
        <table class="grid small history-table" data-testid="history-table">
          <thead>
            <tr><th class="col-version">版</th><th class="col-date">日時</th><th class="col-user">管理者</th><th>操作</th><th class="num col-files">ファイル</th></tr>
          </thead>
          <tbody>
            @for (v of items(); track v.id) {
              <tr [class.open]="selected()?.id === v.id" data-testid="history-row">
                <td class="nowrap">
                  <button type="button" class="link" (click)="select(v)" [attr.aria-pressed]="selected()?.id === v.id" data-testid="history-open">版 {{ v.id }}</button>
                  @if (v.latest) {
                    <span class="chip brand" data-testid="history-latest">現在</span>
                  }
                </td>
                <td class="nowrap">{{ v.createdAt | date: 'yyyy-MM-dd HH:mm' }}</td>
                <td class="nowrap">{{ userText(v) }}</td>
                <td data-testid="history-action">{{ action(v) }}</td>
                <td class="num">{{ v.changes.length }}</td>
              </tr>
            }
          </tbody>
        </table>
        @if (items().length < total()) {
          <div class="row">
            <button type="button" (click)="more()" [disabled]="loading()" data-testid="history-more">さらに読み込む</button>
          </div>
        }
      </div>

      @if (selected(); as v) {
        <section class="card history-detail" data-testid="history-detail">
          <h3>版 {{ v.id }}: {{ action(v) }}</h3>
          <p class="muted small">{{ v.createdAt | date: 'yyyy-MM-dd HH:mm:ss' }} ・ {{ userText(v) }}</p>
          @if (!v.latest) {
            <div class="row">
              <button type="button" (click)="restore(v)" [disabled]="busy()" data-testid="history-restore">この版の状態に戻す</button>
            </div>
          }
          @if (!v.changes.length) {
            <p class="muted small">変わったファイルはありません</p>
          }
          <ul class="history-files">
            @for (c of v.changes; track c.path) {
              <li>
                <span class="chip" data-testid="history-kind">{{ kindLabel[c.kind] }}</span>
                <button type="button" class="link" [class.active]="file() === c.path" (click)="openFile(v, c.path)" data-testid="history-file">{{ label(c.path) }}</button>
              </li>
            }
          </ul>
          @if (file(); as p) {
            <div class="history-diff" data-testid="history-diff">
              <div class="row">
                <strong class="small">{{ label(p) }}(版 {{ v.id }} の直前 → 版 {{ v.id }})</strong>
                @if (canRestoreFile()) {
                  <button type="button" (click)="restoreFile(v, p)" [disabled]="busy()" data-testid="history-restore-file">このファイルをこの版に戻す</button>
                }
              </div>
              @if (diff(); as d) {
                <app-diff-view [before]="d.before" [after]="d.after ?? ''" />
              } @else {
                <p class="muted small" role="status">読み込み中…</p>
              }
            </div>
          }
        </section>
      }
    </div>
  `,
})
export class AdminHistoryComponent implements OnInit {
  private readonly admin = inject(AdminService);
  readonly kindLabel = CHANGE_KIND_LABEL;
  readonly action = actionLabel;
  readonly label = fileLabel;
  readonly items = signal<AgentVersionSummary[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly selected = signal<AgentVersionSummary | null>(null);
  /** 差分を表示しているファイル */
  readonly file = signal<string | null>(null);
  readonly diff = signal<{ before: string | null; after: string | null } | null>(null);
  /** 差分の要求の番号(遅れて返った前のファイルを捨てる) */
  private fileSeq = 0;

  /** 表示中のファイルを戻せるか(最新の版と、その版で削除されたファイルは戻せない) */
  readonly canRestoreFile = computed(() => {
    const v = this.selected();
    const p = this.file();
    return !!v && !v.latest && v.changes.some((c) => c.path === p && c.kind !== 'deleted');
  });

  ngOnInit(): void {
    void this.load();
  }

  /**
   * 一覧を最初から読み込む。
   *
   * @param selectLatest - 読み込んだら最新の版を選ぶか
   * @returns 読み込みの完了
   */
  async load(selectLatest = false): Promise<void> {
    this.loading.set(true);
    try {
      const r = await this.admin.agentHistory(HISTORY_PAGE, 0);
      this.items.set(r.items);
      this.total.set(r.total);
      const keep = selectLatest ? r.items[0] : r.items.find((v) => v.id === this.selected()?.id);
      if (keep) this.select(keep);
      else this.clearSelection();
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 続きを読み込む。
   *
   * @returns 読み込みの完了
   */
  async more(): Promise<void> {
    this.loading.set(true);
    try {
      const r = await this.admin.agentHistory(HISTORY_PAGE, this.items().length);
      this.items.update((xs) => [...xs, ...r.items.filter((v) => !xs.some((x) => x.id === v.id))]);
      this.total.set(r.total);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 版を選ぶ。変わったファイルが 1 つなら、その差分を開く。
   *
   * @param v - 版
   */
  select(v: AgentVersionSummary): void {
    const same = this.selected()?.id === v.id;
    this.selected.set(v);
    if (same && this.file()) return;
    this.file.set(null);
    this.diff.set(null);
    if (v.changes.length === 1) void this.openFile(v, v.changes[0].path);
  }

  /**
   * ファイルの差分を開く。
   *
   * @param v - 版
   * @param path - ファイルのパス
   * @returns 読み込みの完了
   */
  async openFile(v: AgentVersionSummary, path: string): Promise<void> {
    const n = ++this.fileSeq;
    this.file.set(path);
    this.diff.set(null);
    try {
      const d = await this.admin.agentHistoryFile(v.id, path);
      if (n === this.fileSeq) this.diff.set(d);
    } catch (e) {
      if (n === this.fileSeq) this.error.set(errorMessage(e));
    }
  }

  /**
   * 全体を版の状態に戻す。
   *
   * @param v - 版
   * @returns 完了
   */
  async restore(v: AgentVersionSummary): Promise<void> {
    const newer = this.items().findIndex((x) => x.id === v.id);
    if (!confirm(`版 ${v.id} の状態に戻します。この版より後の変更(${newer} 個の版)は取り消されますが、今の内容は履歴に残ります。`)) return;
    await this.run(() => this.admin.restoreAgentVersion(v.id, this.latestId()), `版 ${v.id} の状態に戻しました`);
  }

  /**
   * ファイルを版の内容に戻す。
   *
   * @param v - 版
   * @param path - ファイルのパス
   * @returns 完了
   */
  async restoreFile(v: AgentVersionSummary, path: string): Promise<void> {
    if (!confirm(`${fileLabel(path)} を版 ${v.id} の内容に戻します。今の内容は履歴に残ります。`)) return;
    await this.run(() => this.admin.restoreAgentVersion(v.id, this.latestId(), { path }), `${fileLabel(path)} を版 ${v.id} の内容に戻しました`);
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
   * 一覧の最新の版の ID(戻す求めの前提)。
   *
   * @returns 版の ID
   */
  private latestId(): number {
    return this.items()[0].id;
  }

  private clearSelection(): void {
    this.selected.set(null);
    this.file.set(null);
    this.diff.set(null);
  }

  /**
   * 戻す操作を行い、結果を表示して一覧を読み直す。
   *
   * @param op - 戻す操作(残した版の ID を返す)
   * @param done - 成功したときの表示
   * @returns 完了
   */
  private async run(op: () => Promise<number | null>, done: string): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      const version = await op();
      this.message.set(version === null ? '今の内容と同じため、変更はありません' : done);
      await this.load(version !== null);
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 409) {
        this.error.set('ほかの変更が先に保存されました。一覧を読み直したので、もう一度戻してください');
        await this.load();
      } else {
        this.error.set(errorMessage(e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
