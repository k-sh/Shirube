import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeRoot, SearchHit, SearchMode, SearchParams, SearchResult } from '../../core/models';
import { errorMessage, knowledgeQuery, splitRanges } from '../../core/util';
import { IconComponent, type IconName } from '../../shared/icon.component';
import { KIND_ICON } from '../../shared/kind-icon';
import { markdownHeadingLines } from '../../shared/markdown.component';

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
  templateUrl: './knowledge-search.component.html',
  styleUrl: './knowledge-search.component.css',
})
export class KnowledgeSearchComponent {
  private readonly svc = inject(KnowledgeService);
  /** 開いているファイル(結果の中で強調する) */
  readonly selected = input<{ root: KnowledgeRoot; path: string } | null>(null);
  /** 検索するナレッジの名前(選択中のナレッジ。設定が届くまでは null) */
  readonly kb = input<string | null>(null);
  /** 画面の設定(ナレッジの一覧)を読み込んだか。読み込むまでは検索を始めない(ナレッジを指定しない検索を送らないため) */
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
  /** 表示している結果の検索の条件(入力した言葉だけで検索し直すときに使う) */
  private sent: SearchParams | null = null;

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

  /** 入力欄の条件で検索する */
  async run(): Promise<void> {
    const q = this.q();
    const kb = this.kb();
    if (!q.trim() || !this.ready()) return;
    await this.send({
      ...(kb ? { kb } : {}),
      q,
      mode: this.mode(),
      regex: this.regex(),
      caseSensitive: this.caseSensitive(),
      // 前後の空白(IME で入る末尾の空白など)は除く。空白だけなら絞り込まない
      dir: this.dir().trim(),
      dirRegex: this.dirRegex(),
    });
  }

  /** 表示している結果と同じ条件で、用語辞書で広げずに検索し直す(入力欄を書き換えていても、結果の言葉を使う) */
  async runExact(): Promise<void> {
    if (this.sent) await this.send({ ...this.sent, exact: true });
  }

  private async send(params: SearchParams): Promise<void> {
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
      const r = await this.svc.search(params, pending.signal);
      this.sent = params;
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
