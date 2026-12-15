import { DatePipe } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';
import type { AgentFileChange, AgentVersionSummary } from '../../core/models';
import { actionLabel, CHANGE_KIND_LABEL, userLabel } from './agent-labels';

/**
 * AGENT 設定の版の履歴。版を押すと変わったファイルと戻す操作を出し、ファイルを押すと親が編集エリアに差分を出す。
 */
@Component({
  selector: 'app-config-history',
  imports: [DatePipe],
  template: `
    <h3 class="config-pane-title">履歴</h3>
    <p class="muted small" data-testid="history-note">保存・作成・削除・名前の変更のたびに、全体を版として残します(改善案の適用を含む。最新の 100 個まで)。</p>
    <ul class="config-versions" data-testid="history-list">
      @for (v of items(); track v.id) {
        <li [class.open]="expanded() === v.id" data-testid="history-row">
          <button type="button" class="config-version" (click)="toggle(v)" [attr.aria-expanded]="expanded() === v.id" data-testid="history-open">
            <span class="config-version-head">
              <strong>版 {{ v.id }}</strong>
              @if (v.latest) {
                <span class="chip brand" data-testid="history-latest">現在</span>
              }
              <span class="muted">{{ v.createdAt | date: 'MM-dd HH:mm' }}</span>
            </span>
            <span class="config-version-action" data-testid="history-action">{{ action(v) }}</span>
            <span class="muted">{{ user(v) }} ・ {{ v.changes.length }} ファイル</span>
          </button>
          @if (expanded() === v.id) {
            <div class="config-version-detail" data-testid="history-detail">
              @if (!v.changes.length) {
                <p class="muted">変わったファイルはありません</p>
              }
              <ul class="history-files">
                @for (c of v.changes; track c.path) {
                  <li>
                    <span class="chip" data-testid="history-kind">{{ kindLabel[c.kind] }}</span>
                    <button
                      type="button"
                      class="link"
                      [class.active]="selected()?.version === v.id && selected()?.path === c.path"
                      [attr.aria-current]="selected()?.version === v.id && selected()?.path === c.path ? 'true' : null"
                      (click)="openDiff.emit({ version: v, change: c })"
                      data-testid="history-file"
                    >
                      {{ c.path }}
                    </button>
                  </li>
                }
              </ul>
              <div class="row">
                @if (!v.latest) {
                  <button type="button" (click)="restoreAll.emit(v)" [disabled]="busy()" data-testid="history-restore">全体をこの版の状態に戻す</button>
                }
                @if (v.action === 'skill_deleted' && v.previous !== null) {
                  <button type="button" (click)="restoreSkill.emit(v)" [disabled]="busy()" data-testid="history-restore-skill">この SKILL を削除前に戻す</button>
                }
              </div>
            </div>
          }
        </li>
      }
    </ul>
    @if (items().length < total()) {
      <button type="button" (click)="more.emit()" [disabled]="loading()" data-testid="history-more">さらに読み込む</button>
    }
  `,
})
export class ConfigHistoryComponent {
  readonly items = input.required<AgentVersionSummary[]>();
  readonly total = input(0);
  readonly loading = input(false);
  /** 戻す操作の途中か */
  readonly busy = input(false);
  /** 指示ファイルのパス(操作の文言に使う) */
  readonly instructions = input('AGENTS.md');
  /** 編集エリアに差分を出しているファイル */
  readonly selected = input<{ version: number; path: string } | null>(null);
  readonly more = output<void>();
  readonly openDiff = output<{ version: AgentVersionSummary; change: AgentFileChange }>();
  readonly restoreAll = output<AgentVersionSummary>();
  readonly restoreSkill = output<AgentVersionSummary>();

  readonly kindLabel = CHANGE_KIND_LABEL;
  readonly user = userLabel;
  /** 変わったファイルを開いている版 */
  readonly expanded = signal<number | null>(null);

  /**
   * 版の操作の文言。
   *
   * @param v - 版
   * @returns 文言
   */
  action(v: AgentVersionSummary): string {
    return actionLabel(v, this.instructions());
  }

  /**
   * 版の変わったファイルを開く・閉じる。
   *
   * @param v - 版
   */
  toggle(v: AgentVersionSummary): void {
    this.expanded.update((id) => (id === v.id ? null : v.id));
  }
}
