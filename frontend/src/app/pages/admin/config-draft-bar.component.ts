import { Component, input, model, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { AgentVersionSummary } from '../../core/models';
import { userLabel } from './agent-labels';
import type { DraftChange } from '../../core/agent-config-draft.service';

/** ほかの画面で保存された版と、未保存の変更と重なるファイル */
export interface EditConflict {
  version: AgentVersionSummary;
  paths: string[];
}

/** 変更の種類の文言 */
const KIND_LABEL: Record<DraftChange['kind'], string> = { modified: '変更', added: '追加', renamed: '名前の変更', deleted: '削除' };

/**
 * AGENT 設定の画面の上の「未保存の変更」の帯。件数・変更の一覧(差分・元に戻す)・メモ・保存・すべて破棄を出す。
 * 操作は親へ伝えるだけで、API の呼び出しと確認は親が行う。
 */
@Component({
  selector: 'app-config-draft-bar',
  imports: [FormsModule, DatePipe],
  templateUrl: './config-draft-bar.component.html',
  styleUrl: './config-draft-bar.component.css',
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
  /** ほかの画面の保存と重なっているとき(保存を止める) */
  readonly conflict = input<EditConflict | null>(null);
  readonly conflictFile = output<string>();
  readonly conflictContinue = output<void>();
  readonly user = userLabel;
  readonly save = output<void>();
  readonly discard = output<void>();
  readonly openFile = output<string>();
  readonly diff = output<DraftChange>();
  readonly revert = output<DraftChange>();
  /** 変更の一覧を開いているか */
  readonly listOpen = model(false);
  readonly label = KIND_LABEL;

  /**
   * メモの欄で Enter を押したら保存する(日本語入力の変換中は除く)。
   *
   * @param e - キーボードのイベント
   */
  onEnter(e: Event): void {
    if ((e as KeyboardEvent).isComposing) return;
    e.preventDefault();
    if (this.changes().length && !this.saving() && !this.conflict()) this.save.emit();
  }
}
