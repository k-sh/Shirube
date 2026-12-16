import { Component, input, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { DraftChange } from '../../core/agent-config-draft.service';

/** 変更の種類の文言 */
const KIND_LABEL: Record<DraftChange['kind'], string> = { modified: '変更', added: '追加', renamed: '名前の変更', deleted: '削除' };

/**
 * AGENT 設定の画面の上の「未保存の変更」の帯。件数・変更の一覧(差分・元に戻す)・メモ・保存・すべて破棄を出す。
 * 操作は親へ伝えるだけで、API の呼び出しと確認は親が行う。
 */
@Component({
  selector: 'app-config-draft-bar',
  imports: [FormsModule],
  template: `
    <div class="config-draft" data-testid="config-draft">
      <div class="config-draft-head">
        @if (changes().length) {
          <button type="button" class="subtle config-draft-toggle" [attr.aria-expanded]="listOpen()" aria-controls="config-draft-list" (click)="listOpen.set(!listOpen())" data-testid="draft-toggle">
            {{ listOpen() ? '▾' : '▸' }} <strong>未保存の変更 {{ changes().length }} 件</strong>
          </button>
        } @else {
          <span class="config-draft-count muted" data-testid="draft-count">未保存の変更はありません</span>
        }
        <input
          type="text"
          class="config-draft-note"
          maxlength="200"
          placeholder="変更のメモ(任意)"
          aria-label="変更のメモ"
          [ngModel]="note()"
          (ngModelChange)="note.set($event)"
          (keydown.enter)="onEnter($event)"
          [disabled]="!changes().length"
          data-testid="draft-note"
        />
        <button type="button" class="primary" (click)="save.emit()" [disabled]="!changes().length || saving()" data-testid="draft-save">変更を保存</button>
        <button type="button" (click)="discard.emit()" [disabled]="!changes().length || saving()" data-testid="draft-discard">すべて破棄</button>
      </div>
      @if (listOpen() && changes().length) {
        <ul class="config-draft-list" id="config-draft-list" data-testid="draft-list">
          @for (c of changes(); track c.path) {
            <li class="draft-row" data-testid="draft-row">
              <span class="chip draft-chip-{{ c.kind }}">{{ label[c.kind] }}</span>
              @if (c.kind === 'deleted') {
                <span class="draft-path deleted">{{ c.path }}</span>
              } @else if (c.kind === 'renamed') {
                <span class="draft-path muted" data-testid="draft-from">{{ c.from }}</span>
                →
                <button type="button" class="link draft-path" (click)="openFile.emit(c.path)" data-testid="draft-open">{{ c.path }}</button>
              } @else {
                <button type="button" class="link draft-path" (click)="openFile.emit(c.path)" data-testid="draft-open">{{ c.path }}</button>
              }
              <span class="draft-actions">
                <button type="button" class="subtle small" (click)="diff.emit(c)" [attr.aria-label]="c.path + ' の差分'" data-testid="draft-diff">差分</button>
                <button type="button" class="subtle small" (click)="revert.emit(c)" [attr.aria-label]="c.path + ' を元に戻す'" data-testid="draft-revert">元に戻す</button>
              </span>
            </li>
          }
        </ul>
      }
      @if (error()) {
        <p class="error small draft-error" role="alert" data-testid="draft-error">{{ error() }}</p>
      }
    </div>
  `,
})
export class ConfigDraftBarComponent {
  /** 未保存の変更 */
  readonly changes = input<DraftChange[]>([]);
  /** 変更のメモ */
  readonly note = model('');
  /** 保存中か */
  readonly saving = input(false);
  /** 保存の失敗の説明 */
  readonly error = input('');
  readonly save = output<void>();
  readonly discard = output<void>();
  readonly openFile = output<string>();
  readonly diff = output<DraftChange>();
  readonly revert = output<DraftChange>();
  /** 変更の一覧を開いているか */
  readonly listOpen = signal(false);
  readonly label = KIND_LABEL;

  /**
   * メモの欄で Enter を押したら保存する(日本語入力の変換中は除く)。
   *
   * @param e - キーボードのイベント
   */
  onEnter(e: Event): void {
    if ((e as KeyboardEvent).isComposing) return;
    e.preventDefault();
    if (this.changes().length && !this.saving()) this.save.emit();
  }
}
