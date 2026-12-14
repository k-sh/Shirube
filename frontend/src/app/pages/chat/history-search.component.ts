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
  template: `
    <form class="history-search" role="search" aria-label="質問履歴の検索" (submit)="$event.preventDefault(); runNow()">
      <span class="history-search-icon" aria-hidden="true"><app-icon name="search" [size]="14" /></span>
      <input
        #field
        type="search"
        [value]="q()"
        (input)="setQuery(value($event))"
        (keydown.escape)="clear()"
        placeholder="質問履歴を検索"
        aria-label="質問履歴を検索"
        maxlength="200"
        data-testid="history-search-input"
      />
      @if (q()) {
        <button type="button" class="icon history-search-clear" title="検索をクリア" aria-label="検索をクリア" (click)="clear()" data-testid="history-search-clear">
          <app-icon name="x" [size]="14" />
        </button>
      }
    </form>

    @if (active()) {
      <div class="history-results" data-testid="history-results">
        @if (error()) {
          <p class="history-error" role="alert" data-testid="history-error">{{ error() }}</p>
        } @else if (result(); as r) {
          <h2 class="session-group-label" id="history-label" data-testid="history-count">検索結果({{ r.results.length }} 件)</h2>
          @if (r.results.length) {
            <ul class="history-list" aria-labelledby="history-label">
              @for (h of r.results; track h.session.id) {
                <li class="history-item" [class.active]="h.session.id === currentId()" data-testid="history-item">
                  <button type="button" class="history-title" [disabled]="disabled()" [title]="h.session.title" (click)="openSession.emit(h.session.id)" data-testid="history-title">
                    @for (part of split(h.session.title, h.titleRanges); track $index) {
                      @if (part.hit) {
                        <mark>{{ part.text }}</mark>
                      } @else {
                        {{ part.text }}
                      }
                    }
                  </button>
                  @if (h.matches.length) {
                    <ul class="history-matches">
                      @for (m of h.matches; track m.messageId) {
                        <li>
                          <button
                            type="button"
                            class="history-match"
                            [disabled]="disabled()"
                            (click)="openMessage.emit({ sessionId: h.session.id, messageId: m.messageId })"
                            data-testid="history-match"
                          >
                            <span class="history-match-text"
                              >@if (m.before) {…}@for (part of split(m.text, m.ranges); track $index) {@if (part.hit) {<mark>{{ part.text }}</mark>} @else {{{ part.text }}}}@if (m.after) {…}</span
                            >
                            <time class="history-match-time" [attr.datetime]="m.createdAt">{{ formatDateTime(m.createdAt) }}</time>
                          </button>
                        </li>
                      }
                    </ul>
                    @if (h.matchCount > h.matches.length) {
                      <p class="history-more" data-testid="history-more">ほか {{ h.matchCount - h.matches.length }} 件</p>
                    }
                  }
                </li>
              }
            </ul>
            @if (r.truncated) {
              <p class="history-note" data-testid="history-truncated">新しい 30 件を表示しています</p>
            }
          } @else {
            <p class="history-note" data-testid="history-empty">一致する質問はありません</p>
          }
        } @else {
          <p class="history-note" data-testid="history-loading">検索しています…</p>
        }
      </div>
    }
  `,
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
