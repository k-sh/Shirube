import { Component, DestroyRef, inject, input, output, signal, viewChild, type ElementRef } from '@angular/core';
import { ChatService } from '../../core/chat.service';
import type { HistorySearchResult } from '../../core/models';
import { errorMessage, formatDateTime, splitRanges } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

/** 検索結果から開く質問 */
export interface HistoryHit {
  sessionId: string;
  messageId: number;
}

/**
 * サイドバーの質問履歴の検索(検索欄と結果)。
 * 検索語がある間は `activeChange` で知らせ、親はセッション一覧の代わりにこの結果を出す。
 */
@Component({
  selector: 'app-history-search',
  imports: [IconComponent],
  templateUrl: './history-search.component.html',
  styleUrl: './history-search.component.css',
})
export class HistorySearchComponent {
  private readonly chat = inject(ChatService);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  /** 回答の生成中(結果からセッションを開けない) */
  readonly disabled = input(false);
  /** 表示中のセッション(結果の中で印を付ける) */
  readonly currentId = input<string | null>(null);
  /** 検索語があるか(親はセッション一覧の代わりに結果を出す) */
  readonly activeChange = output<boolean>();
  readonly openSession = output<string>();
  readonly openMessage = output<HistoryHit>();

  readonly q = signal('');
  readonly active = signal(false);
  readonly result = signal<HistorySearchResult | null>(null);
  readonly error = signal('');
  /** 入力が止まってから検索するまでの時間(ミリ秒。テストで短くできる) */
  delayMs = 300;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** 検索の連番(遅れて返った前の検索の結果を捨てる) */
  private seq = 0;
  readonly split = splitRanges;
  readonly formatDateTime = formatDateTime;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /**
   * 入力欄の値を取り出す。
   *
   * @param ev - input イベント
   * @returns 入力欄の値
   */
  value(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }

  /**
   * 検索語を変え、入力が止まってから検索する。空なら一覧の表示に戻す。
   *
   * @param q - 検索語
   */
  setQuery(q: string): void {
    this.q.set(q);
    clearTimeout(this.timer);
    if (!q.trim()) {
      this.reset();
      return;
    }
    this.setActive(true);
    this.timer = setTimeout(() => void this.run(), this.delayMs);
  }

  /** Enter: 待たずにすぐ検索する */
  runNow(): void {
    clearTimeout(this.timer);
    void this.run();
  }

  /** 検索語を消し、一覧の表示に戻す */
  clear(): void {
    clearTimeout(this.timer);
    this.q.set('');
    this.reset();
    this.field()?.nativeElement.focus();
  }

  private reset(): void {
    this.seq++;
    this.result.set(null);
    this.error.set('');
    this.setActive(false);
  }

  private setActive(active: boolean): void {
    if (this.active() === active) return;
    this.active.set(active);
    this.activeChange.emit(active);
  }

  private async run(): Promise<void> {
    const q = this.q().trim();
    if (!q) return;
    const seq = ++this.seq;
    try {
      const r = await this.chat.searchHistory(q);
      if (seq !== this.seq) return;
      this.result.set(r);
      this.error.set('');
    } catch (e) {
      if (seq === this.seq) this.error.set(errorMessage(e));
    }
  }
}
