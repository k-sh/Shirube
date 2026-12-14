import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeRoot, SearchHit, SearchMode, SearchRange, SearchResult } from '../../core/models';
import { errorMessage, knowledgeQuery } from '../../core/util';
import { IconComponent, type IconName } from '../../shared/icon.component';
import { KIND_ICON } from './kind-icon';
import { markdownHeadingLines } from '../../shared/markdown.component';

/** 文字列の一部分(hit は検索語に一致した部分) */
export interface TextPart {
  text: string;
  hit: boolean;
}

/**
 * 一致位置で文字列を分ける(範囲は並べ替え・重なりの統合・文字列の範囲への切り詰めを行う)。
 *
 * @param text - 分ける文字列(一致した行)
 * @param ranges - 一致位置。[開始, 終了) の文字位置(0 始まり)の組
 * @returns 一致した部分かどうかの印を付けた、文字列の断片の並び
 */
export function splitRanges(text: string, ranges: SearchRange[] = []): TextPart[] {
  const merged: SearchRange[] = [];
  const sorted = ranges
    .map(([s, e]): SearchRange => [Math.max(0, s), Math.min(text.length, e)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const parts: TextPart[] = [];
  let pos = 0;
  for (const [s, e] of merged) {
    if (s > pos) parts.push({ text: text.slice(pos, s), hit: false });
    parts.push({ text: text.slice(s, e), hit: true });
    pos = e;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), hit: false });
  return parts;
}

/**
 * Markdown の指定の行以前に始まる最後の見出しが、何番目の見出しかを求める。
 * 順番は MarkdownComponent が描画する h1〜h6 の順番に合わせる。
 *
 * @param markdown - Markdown の本文
 * @param line - 行番号(1 始まり)
 * @returns 見出しの順番(0 始まり)。その行以前に見出しがなければ -1
 */
export function headingIndexAt(markdown: string, line: number): number {
  return markdownHeadingLines(markdown).filter((l) => l <= line).length - 1;
}

/**
 * 入力エラー(400)の details のうち、検索語(q)と検索範囲(dir)のものを欄ごとのエラーにする。
 *
 * @param e - API の呼び出しで起きたエラー
 * @returns 欄ごとのエラーの文言(欄ごとに最初の 1 件)。入力エラーでなければ空
 */
function fieldErrorsOf(e: unknown): { q?: string; dir?: string } {
  if (!(e instanceof HttpErrorResponse) || e.status !== 400) return {};
  const details = (e.error as { error?: { details?: { path: string; message: string }[] } } | null)?.error?.details ?? [];
  const out: { q?: string; dir?: string } = {};
  for (const d of details) if (d.path === 'q' || d.path === 'dir') out[d.path] ??= d.message;
  return out;
}

/**
 * ナレッジの検索欄と結果。
 * 結果の表示中(active)は、ナレッジ画面がツリーを隠す
 */
@Component({
  selector: 'app-knowledge-search',
  imports: [RouterLink, IconComponent],
  template: `
    <form class="search-form" role="search" aria-label="ナレッジの検索" (submit)="$event.preventDefault(); run()" data-testid="search-form">
      <div class="sheet-tabs search-mode" role="tablist" aria-label="検索の種類">
        <button type="button" role="tab" [class.active]="mode() === 'content'" [attr.aria-selected]="mode() === 'content'" (click)="mode.set('content')" data-testid="search-mode-content">全文</button>
        <button type="button" role="tab" [class.active]="mode() === 'name'" [attr.aria-selected]="mode() === 'name'" (click)="mode.set('name')" data-testid="search-mode-name">ファイル名</button>
      </div>
      <div class="search-row">
        <input
          type="search"
          [value]="q()"
          (input)="q.set(value($event))"
          [placeholder]="mode() === 'content' ? '本文を検索' : 'ファイル名を検索'"
          aria-label="検索語"
          [attr.aria-invalid]="fieldErrors().q ? 'true' : null"
          [attr.aria-describedby]="fieldErrors().q ? 'search-q-error' : null"
          data-testid="search-q"
        />
        <button type="submit" class="primary search-submit" aria-label="検索" [disabled]="!ready()" data-testid="search-run"><app-icon name="search" /></button>
      </div>
      @if (fieldErrors().q; as msg) {
        <p class="field-error" id="search-q-error" role="alert" data-testid="search-q-error">{{ msg }}</p>
      }
      <div class="search-options">
        <label class="checkbox"><input type="checkbox" [checked]="regex()" (change)="regex.set(checked($event))" data-testid="search-regex" />正規表現</label>
        <label class="checkbox"><input type="checkbox" [checked]="caseSensitive()" (change)="caseSensitive.set(checked($event))" data-testid="search-case" />大文字・小文字を区別</label>
      </div>
      <div class="search-dir">
        <label class="field-label" for="search-dir-input">ディレクトリで絞り込み</label>
        <input
          id="search-dir-input"
          type="text"
          [value]="dir()"
          (input)="dir.set(value($event))"
          placeholder="例: system1、本番$"
          [attr.aria-invalid]="fieldErrors().dir ? 'true' : null"
          [attr.aria-describedby]="fieldErrors().dir ? 'search-dir-error' : null"
          data-testid="search-dir"
        />
        @if (fieldErrors().dir; as msg) {
          <p class="field-error" id="search-dir-error" role="alert" data-testid="search-dir-error">{{ msg }}</p>
        }
        <label class="checkbox"><input type="checkbox" [checked]="dirRegex()" (change)="dirRegex.set(checked($event))" data-testid="search-dir-regex" />正規表現</label>
      </div>
    </form>

    @if (active()) {
      <div class="search-results" data-testid="search-results">
        <div class="search-summary" aria-live="polite">
          <div class="search-summary-text">
            @if (searching()) {
              <p class="search-status" data-testid="search-searching"><span class="spinner" aria-hidden="true"></span>検索中…</p>
            } @else if (cancelled()) {
              <p class="search-status muted" data-testid="search-cancelled">ほかの画面で新しい検索を始めたため、この検索は中止しました</p>
            } @else if (error()) {
              <p class="error" role="alert" data-testid="search-error">{{ error() }}</p>
            } @else if (result(); as r) {
              @if (r.files.length) {
                <p class="search-status" data-testid="search-count">{{ r.files.length }} ファイル・{{ r.totalMatches }} 件</p>
              } @else {
                <p class="search-status muted" data-testid="search-empty">見つかりませんでした</p>
              }
            }
          </div>
          <button type="button" class="subtle" (click)="clear()" data-testid="search-clear"><app-icon name="x" />クリア</button>
        </div>
        @if (!searching() && result(); as r) {
          @if (r.truncated) {
            <p class="search-note" data-testid="search-truncated">
              @switch (r.truncated) {
                @case ('time') {
                  時間がかかりすぎたため途中までの結果です。検索語やディレクトリで絞り込んでください。
                }
                @case ('depth') {
                  階層が深すぎる(20 階層を超える)ディレクトリは検索していません。
                }
                @default {
                  上限に達したため一部のみ表示しています。検索語やディレクトリで絞り込んでください。
                }
              }
            </p>
          }
          @if (r.skippedLarge > 0) {
            <p class="search-note" data-testid="search-skipped">サイズの上限(2MB)を超える {{ r.skippedLarge }} ファイルは検索していません。</p>
          }
          <ul class="search-list">
            @for (f of r.files; track f.path) {
              <li class="search-file">
                <a class="tree-item search-file-link" [class.active]="isSelected(f)" [routerLink]="['/knowledge']" [queryParams]="knowledgeQuery(f.path)" [title]="f.path" data-testid="search-file">
                  <app-icon [name]="icon(f)" />
                  @if (r.mode === 'name') {
                    <span class="search-name"
                      ><span class="tree-name">@for (part of split(f.name, f.ranges); track $index) {@if (part.hit) {<mark>{{ part.text }}</mark>} @else {{{ part.text }}}}</span
                      ><span class="search-path">{{ dirOf(f.path) }}</span></span
                    >
                  } @else {
                    <span class="tree-name">{{ f.path }}</span><span class="search-badge" data-testid="search-file-count">{{ f.matchCount }}</span>
                  }
                </a>
                @if (r.mode === 'content') {
                  <ul class="search-lines">
                    @for (m of f.matches; track m.line) {
                      <li>
                        <a class="search-line" [routerLink]="['/knowledge']" [queryParams]="{ path: f.path, line: m.line }" (click)="jump.emit({ path: f.path, line: m.line })" [title]="m.text" data-testid="search-line"
                          ><span class="search-line-no">{{ m.line }}</span
                          ><span class="search-line-text">@if (m.before) {…}@for (part of split(m.text, m.ranges); track $index) {@if (part.hit) {<mark>{{ part.text }}</mark>} @else {{{ part.text }}}}@if (m.after) {…}</span></a
                        >
                      </li>
                    }
                    @if (more(f); as n) {
                      <li class="search-more muted" data-testid="search-more">ほか {{ n }} 行</li>
                    }
                  </ul>
                }
              </li>
            }
          </ul>
        }
      </div>
    }
  `,
})
export class KnowledgeSearchComponent {
  private readonly svc = inject(KnowledgeService);
  /** 開いているファイル(結果の中で強調する) */
  readonly selected = input<{ root: KnowledgeRoot; path: string } | null>(null);
  /** 検索するナレッジの名前(複数構成で選択中のナレッジ。単一構成では null) */
  readonly kb = input<string | null>(null);
  /** 画面の設定(ナレッジの一覧)を読み込んだか。読み込むまでは検索を始めない(複数構成でナレッジを指定しない検索を送らないため) */
  readonly ready = input(true);
  /** 一致した行を選んだ(同じ行を選び直したとき、URL が変わらなくても移動し直すため) */
  readonly jump = output<{ path: string; line: number }>();

  readonly q = signal('');
  readonly mode = signal<SearchMode>('content');
  readonly regex = signal(false);
  readonly caseSensitive = signal(false);
  readonly dir = signal('');
  readonly dirRegex = signal(false);

  readonly result = signal<SearchResult | null>(null);
  readonly searching = signal(false);
  readonly error = signal('');
  readonly fieldErrors = signal<{ q?: string; dir?: string }>({});
  /** ほかの画面(タブ)の同じ利用者の検索で中止された(409。この画面の古い検索は seq で捨てるため、ここに来るのはほかの画面の検索) */
  readonly cancelled = signal(false);
  /** 結果・検索中・中止の案内・エラーを表示しているか(ナレッジ画面はこの間ツリーを隠す) */
  readonly active = computed(() => this.searching() || this.cancelled() || !!this.error() || !!this.result());

  readonly knowledgeQuery = knowledgeQuery;
  readonly split = splitRanges;
  private seq = 0;
  /** 実行中の検索の要求(クリア・画面を離れる・次の検索で切断し、サーバの検索も止める) */
  private pending: AbortController | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.abortPending());
    // ナレッジを切り替えたら、前のナレッジの結果・検索中の要求を閉じる(入力した条件は残す)。
    // 設定が遅れて届き、未定(null)から最初のナレッジに決まったときは切り替えではないので閉じない。
    // 途中で未定(null)を挟んでも(a → null → b)、最後に決まっていたナレッジと比べる
    let last: string | null = null;
    effect(() => {
      const kb = this.kb();
      if (kb === null) return;
      if (last !== null && last !== kb) untracked(() => this.clear());
      last = kb;
    });
  }

  private abortPending(): void {
    this.pending?.abort();
    this.pending = null;
  }

  async run(): Promise<void> {
    const q = this.q();
    const kb = this.kb();
    if (!q.trim() || !this.ready()) return;
    const seq = ++this.seq;
    this.abortPending();
    const pending = new AbortController();
    this.pending = pending;
    this.searching.set(true);
    this.cancelled.set(false);
    this.error.set('');
    this.fieldErrors.set({});
    this.result.set(null);
    try {
      const r = await this.svc.search(
        {
          ...(kb ? { kb } : {}),
          q,
          mode: this.mode(),
          regex: this.regex(),
          caseSensitive: this.caseSensitive(),
          // 前後の空白(IME で入る末尾の空白など)は除く。空白だけなら絞り込まない
          dir: this.dir().trim(),
          dirRegex: this.dirRegex(),
        },
        pending.signal,
      );
      if (seq === this.seq) this.result.set(r);
    } catch (e) {
      if (seq !== this.seq) return;
      const fields = fieldErrorsOf(e);
      if (e instanceof HttpErrorResponse && e.status === 409) this.cancelled.set(true);
      else if (fields.q || fields.dir) this.fieldErrors.set(fields);
      else this.error.set(errorMessage(e));
    } finally {
      if (seq === this.seq) {
        this.searching.set(false);
        this.pending = null;
      }
    }
  }

  /** 結果を閉じてツリーに戻す(入力した条件は残す。検索中の応答は捨てる) */
  clear(): void {
    this.seq++;
    this.abortPending();
    this.searching.set(false);
    this.cancelled.set(false);
    this.result.set(null);
    this.error.set('');
    this.fieldErrors.set({});
  }

  isSelected(f: SearchHit): boolean {
    const s = this.selected();
    return !!s && s.root === 'knowledge' && s.path === f.path;
  }

  icon(f: SearchHit): IconName {
    return KIND_ICON[f.kind];
  }

  dirOf(path: string): string {
    return path.split('/').slice(0, -1).join('/');
  }

  /**
   * 表示しなかった一致行の数を求める。
   *
   * @param f - ファイルごとの検索結果
   * @returns 一致した行のうち、結果に含まれなかった行の数
   */
  more(f: SearchHit): number {
    return (f.matchCount ?? 0) - (f.matches?.length ?? 0);
  }

  value(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  checked(e: Event): boolean {
    return (e.target as HTMLInputElement).checked;
  }
}
