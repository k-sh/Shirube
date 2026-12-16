import { DatePipe } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';
import type { AgentFileChange, AgentVersionSummary } from '../../core/models';

/** 開いた版と比べている版(changes は読み込み中は null) */
export interface HistoryComparison {
  version: number;
  other: number;
  from: number;
  to: number;
  changes: AgentFileChange[] | null;
}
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
            @if (v.note) {
              <span class="config-version-note" [attr.title]="v.note" data-testid="history-note-text">{{ v.note }}</span>
            }
            <span class="muted">{{ user(v) }} ・ {{ v.changes.length }} ファイル</span>
          </button>
          @if (expanded() === v.id) {
            <div class="config-version-detail" data-testid="history-detail">
              @if (editing() === v.id) {
                <div class="history-note-form">
                  <label>
                    メモ
                    <input
                      type="text"
                      maxlength="200"
                      [value]="noteText()"
                      (input)="noteText.set($any($event.target).value)"
                      (keydown)="noteKey($event, v)"
                      placeholder="この版でしたことを一言で"
                      data-testid="history-note-input"
                    />
                  </label>
                  <div class="row">
                    <button type="button" class="primary" (click)="saveNote(v)" [disabled]="noteSaving()" data-testid="history-note-save">メモを保存</button>
                    <button type="button" (click)="cancelNote()" [disabled]="noteSaving()" data-testid="history-note-cancel">取り消し</button>
                  </div>
                  @if (noteError()) {
                    <p class="error small" role="alert" data-testid="history-note-error">{{ noteError() }}</p>
                  }
                </div>
              } @else {
                <button type="button" class="link history-note-edit" (click)="editNote(v)" data-testid="history-note-edit">
                  {{ v.note ? 'メモを直す' : 'メモを書く' }}
                </button>
              }
              <label class="history-compare">
                比べる版
                <select (change)="chooseOther(v, $any($event.target).value)" data-testid="history-compare">
                  <option value="" [selected]="!comparisonOf(v)">直前の版</option>
                  @for (o of items(); track o.id) {
                    @if (o.id !== v.id) {
                      <option [value]="o.id" [selected]="comparisonOf(v)?.other === o.id">版 {{ o.id }}({{ o.latest ? '現在' : (o.createdAt | date: 'MM-dd HH:mm') }})</option>
                    }
                  }
                </select>
              </label>
              @if (comparisonOf(v); as cmp) {
                <p class="history-compare-title" data-testid="history-compare-title">版 {{ cmp.from }} → 版 {{ cmp.to }} で変わったファイル</p>
              }
              @if (!shownChanges(v)) {
                <p class="muted small" role="status">読み込み中…</p>
              } @else if (!shownChanges(v)!.length) {
                <p class="muted" [attr.data-testid]="comparisonOf(v) ? 'history-compare-empty' : null">
                  {{ comparisonOf(v) ? '違いはありません' : '変わったファイルはありません' }}
                </p>
              }
              <ul class="history-files">
                @for (c of shownChanges(v) ?? []; track c.path) {
                  <li>
                    <span class="chip" data-testid="history-kind">{{ kindLabel[c.kind] }}</span>
                    <button
                      type="button"
                      class="link"
                      [class.active]="selected()?.version === v.id && selected()?.path === c.path"
                      [attr.aria-current]="selected()?.version === v.id && selected()?.path === c.path ? 'true' : null"
                      (click)="openFile(v, c)"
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
  /** 開いた版と別の版を比べている状態(比べていなければ null) */
  readonly comparison = input<HistoryComparison | null>(null);
  readonly more = output<void>();
  /** 比べる版を選んだ(other が null なら直前の版) */
  readonly compare = output<{ version: AgentVersionSummary; other: number | null }>();
  readonly openCompared = output<{ version: AgentVersionSummary; comparison: HistoryComparison; change: AgentFileChange }>();
  readonly openDiff = output<{ version: AgentVersionSummary; change: AgentFileChange }>();
  readonly restoreAll = output<AgentVersionSummary>();
  readonly restoreSkill = output<AgentVersionSummary>();
  /** メモを保存する要求(done に、失敗の説明か、成功なら null を渡す) */
  readonly noteSave = output<{ version: AgentVersionSummary; note: string; done: (error: string | null) => void }>();

  readonly kindLabel = CHANGE_KIND_LABEL;
  readonly user = userLabel;
  /** 変わったファイルを開いている版 */
  readonly expanded = signal<number | null>(null);
  /** メモを書き換えている版 */
  readonly editing = signal<number | null>(null);
  readonly noteText = signal('');
  readonly noteSaving = signal(false);
  readonly noteError = signal('');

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
    const closing = this.expanded() === v.id;
    // 版を開き直す・閉じると、比べていた状態は「直前の版」に戻す
    if (this.comparison()) this.compare.emit({ version: v, other: null });
    this.expanded.set(closing ? null : v.id);
    this.editing.set(null);
  }

  /**
   * メモの入力を始める。
   *
   * @param v - 版
   */
  editNote(v: AgentVersionSummary): void {
    this.noteText.set(v.note ?? '');
    this.noteError.set('');
    this.editing.set(v.id);
  }

  /** メモの入力をやめる */
  cancelNote(): void {
    this.editing.set(null);
  }

  /**
   * メモの欄のキー操作。Enter で保存、Esc で取り消す(日本語入力の変換中は除く)。
   *
   * @param e - キーボードイベント
   * @param v - 版
   */
  noteKey(e: Event, v: AgentVersionSummary): void {
    const k = e as KeyboardEvent;
    if (k.isComposing) return;
    if (k.key === 'Enter') {
      e.preventDefault();
      this.saveNote(v);
    } else if (k.key === 'Escape') {
      e.stopPropagation();
      this.cancelNote();
    }
  }

  /**
   * メモを保存する(空なら消す)。
   *
   * @param v - 版
   */
  saveNote(v: AgentVersionSummary): void {
    if (this.noteSaving()) return;
    this.noteSaving.set(true);
    this.noteError.set('');
    this.noteSave.emit({
      version: v,
      note: this.noteText(),
      done: (error) => {
        this.noteSaving.set(false);
        if (error) this.noteError.set(error);
        else this.editing.set(null);
      },
    });
  }

  /**
   * 開いた版を比べているときの状態。
   *
   * @param v - 版
   * @returns 比べているとき、その状態
   */
  comparisonOf(v: AgentVersionSummary): HistoryComparison | null {
    const c = this.comparison();
    return c && c.version === v.id ? c : null;
  }

  /**
   * 詳細に出す変わったファイル(比べているときは 2 つの版の間のもの。読み込み中は null)。
   *
   * @param v - 版
   * @returns 変わったファイル
   */
  shownChanges(v: AgentVersionSummary): AgentFileChange[] | null {
    const c = this.comparisonOf(v);
    return c ? c.changes : v.changes;
  }

  /**
   * 比べる版を選ぶ。
   *
   * @param v - 開いている版
   * @param value - 選択欄の値(空は直前の版)
   */
  chooseOther(v: AgentVersionSummary, value: string): void {
    this.compare.emit({ version: v, other: value === '' ? null : Number(value) });
  }

  /**
   * ファイルの差分を開く(比べているときは 2 つの版の差分)。
   *
   * @param v - 開いている版
   * @param c - 変わったファイル
   */
  openFile(v: AgentVersionSummary, c: AgentFileChange): void {
    const cmp = this.comparisonOf(v);
    if (cmp) this.openCompared.emit({ version: v, comparison: cmp, change: c });
    else this.openDiff.emit({ version: v, change: c });
  }
}
