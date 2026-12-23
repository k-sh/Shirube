import { DatePipe } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';
import type { AgentFileChange, AgentVersionSummary } from '../../core/models';

import { HelpButtonComponent } from '../../shared/help-button.component';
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
  imports: [HelpButtonComponent, DatePipe],
  templateUrl: './config-history.component.html',
  styleUrl: './config-history.component.css',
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
