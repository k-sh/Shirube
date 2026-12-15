import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { ChatService } from '../../core/chat.service';
import type { AgentConfigLayout, FeedbackDetail, FeedbackRating, FeedbackStatus, FeedbackSummary, ProposalChange, ProposalResult } from '../../core/models';
import { copyText, errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';
import { MarkdownComponent } from '../../shared/markdown.component';
import { RouteTrailComponent } from '../chat/route-trail.component';
import { ThoughtListComponent } from '../chat/thought-list.component';
import { DiffViewComponent } from './diff-view.component';
import { toLayoutPath } from './agent-labels';

/** 一覧の 1 回に読み込む件数 */
export const FEEDBACK_PAGE = 50;
/** 改善案に使えるフィードバックの件数の上限 */
export const PROPOSAL_MAX = 20;

/**
 * ファイルがない(404)エラーか。
 *
 * @param e - エラー
 * @returns 404 なら true
 */
function notFound(e: unknown): boolean {
  return e instanceof HttpErrorResponse && e.status === 404;
}

/** 改善案の変更の適用の状態 */
interface ApplyState {
  state: 'applying' | 'applied' | 'error';
  message?: string;
}

/**
 * フィードバックタブ。利用者のフィードバックの一覧・詳細・状態の切り替え・削除と、
 * 選んだフィードバックからの AGENTS.md・SKILL の改善案の作成・適用。
 */
@Component({
  selector: 'app-admin-feedback',
  imports: [DatePipe, FormsModule, IconComponent, MarkdownComponent, RouteTrailComponent, ThoughtListComponent, DiffViewComponent],
  template: `
    <p class="muted">利用者が回答に付けた評価とメモです。質問・思考の過程・回答の写しを残しているため、会話が削除されても確かめられます。</p>
    @if (error()) {
      <p class="error" role="alert" data-testid="feedback-admin-error">{{ error() }}</p>
    }
    <div class="row feedback-filters">
      <label>評価
        <select [ngModel]="rating()" (ngModelChange)="rating.set($event); load(true)" name="rating" data-testid="filter-rating">
          <option value="all">すべて</option>
          <option value="good">役に立った</option>
          <option value="bad">役に立たなかった</option>
        </select>
      </label>
      <label>状態
        <select [ngModel]="status()" (ngModelChange)="status.set($event); load(true)" name="status" data-testid="filter-status">
          <option value="open">未対応</option>
          <option value="done">対応済み</option>
          <option value="all">すべて</option>
        </select>
      </label>
      <label class="checkbox"><input type="checkbox" [ngModel]="hasMemo()" (ngModelChange)="hasMemo.set($event); load(true)" name="hasMemo" data-testid="filter-memo" />メモありのみ</label>
      <button type="button" (click)="load(true)">更新</button>
    </div>

    <section class="card proposal-bar">
      <div class="row">
        <button type="button" class="primary" [disabled]="!selected().size || proposing()" (click)="propose()" data-testid="propose">
          選んだ {{ selected().size }} 件から改善案を作る
        </button>
        <label>モデル
          <select [ngModel]="model()" (ngModelChange)="model.set($event)" name="model" data-testid="proposal-model">
            <option value="">{{ defaultModel() ? defaultModel() + '(既定)' : '既定のモデル' }}</option>
            @for (m of models(); track m) {
              <option [value]="m">{{ m }}</option>
            }
          </select>
        </label>
        <span class="muted small">1〜{{ max }} 件を選べます</span>
      </div>
      @if (limitNotice()) {
        <p class="feedback-warning small" role="alert" data-testid="select-limit">選べるのは {{ max }} 件までです</p>
      }
      @if (proposing()) {
        <p role="status" data-testid="proposing">改善案を作成しています…(数分かかることがあります)</p>
      }
      @if (proposalError()) {
        <p class="error" role="alert" data-testid="proposal-error">{{ proposalError() }}</p>
      }
    </section>

    @if (proposal(); as p) {
      <section class="card proposal" data-testid="proposal">
        <h3>改善案</h3>
        <p class="warning banner" role="note"><app-icon name="warning" />AI による提案です。適用する前に差分を確かめてください。フィードバックの内容は利用者の入力です</p>
        <p class="proposal-summary" data-testid="proposal-summary">{{ p.summary }}</p>
        @if (p.ignored) {
          <p class="muted small" data-testid="proposal-ignored">除外した変更: {{ p.ignored }} 件(対象外のファイル・空・重複・変更なし)</p>
        }
        @if (!p.changes.length) {
          <p class="muted" data-testid="proposal-empty">変更の提案はありません</p>
        }
        @for (c of p.changes; track c.path) {
          <article class="proposal-change" data-testid="proposal-change">
            <div class="row">
              <code class="proposal-path" data-testid="proposal-path">{{ shown(c.path) }}</code>
              <span class="chip" data-testid="change-action">{{ c.action === 'create' ? '新規' : '更新' }}</span>
              @if (applyState()[c.path]?.state === 'applied') {
                <span class="success small" role="status" data-testid="change-applied"><app-icon name="check" [size]="14" />適用済み</span>
              }
            </div>
            @if (c.reason) {
              <p class="small">{{ c.reason }}</p>
            }
            <app-diff-view [before]="c.before" [after]="c.after" />
            @if (applyState()[c.path]?.state === 'error') {
              <p class="error small" role="alert" data-testid="change-error">{{ applyState()[c.path]?.message }}</p>
            }
            <div class="row">
              <button type="button" class="primary" [disabled]="applyState()[c.path]?.state === 'applying' || applyState()[c.path]?.state === 'applied'" (click)="apply(c)" data-testid="apply-change">適用</button>
              <button type="button" (click)="copy(c)" data-testid="copy-change">{{ copiedPath() === c.path ? 'コピーしました' : '内容をコピー' }}</button>
            </div>
          </article>
        }
        <div class="row">
          <button type="button" (click)="markDone()" [disabled]="!proposalIds().length" data-testid="mark-done">改善案に使ったフィードバックを対応済みにする</button>
        </div>
      </section>
    }

    <table class="grid small feedback-table" data-testid="feedback-table">
      <thead>
        <tr><th><span class="sr-only">選択</span></th><th>日時</th><th>評価</th><th>質問</th><th>メモ</th><th>利用者</th><th>状態</th><th>操作</th></tr>
      </thead>
      <tbody>
        @for (f of items(); track f.id) {
          <tr [class.open]="detail()?.id === f.id" data-testid="feedback-row">
            <td><input type="checkbox" [checked]="selected().has(f.id)" (change)="toggle(f.id, $any($event.target).checked, $event)" [attr.aria-label]="'選択: ' + f.question" data-testid="feedback-select" /></td>
            <td class="nowrap">{{ f.createdAt | date: 'yyyy-MM-dd HH:mm' }}</td>
            <td class="nowrap" data-testid="feedback-rating">
              <app-icon [name]="f.rating === 'good' ? 'thumbs-up' : 'thumbs-down'" [size]="14" />{{ ratingLabel(f.rating) }}
            </td>
            <td>
              <button type="button" class="link feedback-open" (click)="open(f.id)" [attr.aria-expanded]="detail()?.id === f.id" data-testid="feedback-open">{{ f.question || '(質問なし)' }}</button>
            </td>
            <td class="feedback-memo-cell">{{ f.memo }}</td>
            <td>{{ f.userName ?? '削除されたアカウント' }}</td>
            <td class="nowrap" data-testid="feedback-status">{{ f.status === 'done' ? '対応済み' : '未対応' }}</td>
            <td class="nowrap">
              <button type="button" (click)="setStatus([f.id], f.status === 'done' ? 'open' : 'done')" data-testid="toggle-status">{{ f.status === 'done' ? '未対応に戻す' : '対応済みにする' }}</button>
              <button type="button" class="danger" (click)="remove(f)" data-testid="delete-feedback">削除</button>
            </td>
          </tr>
          @if (detail()?.id === f.id) {
            @if (detail(); as d) {
              <tr class="feedback-detail-row">
                <td colspan="8">
                  <div class="feedback-detail" data-testid="feedback-detail">
                    <h4>質問</h4>
                    <p class="pre">{{ d.question || '(なし)' }}</p>
                    <dl class="kv">
                      <dt>対象システム</dt><dd>{{ d.system ?? '指定なし' }}</dd>
                      <dt>モデル</dt><dd><code>{{ d.model ?? '-' }}</code></dd>
                      <dt>元の回答</dt><dd>{{ d.messageExists ? 'あり' : '削除済み(写しのみ)' }}</dd>
                    </dl>
                    @if (d.routes.length) {
                      <h4>経路</h4>
                      <app-route-trail [routes]="d.routes" />
                    }
                    <h4>思考の過程({{ d.thoughts.length }} 件)</h4>
                    @if (d.thoughts.length) {
                      <app-thought-list [steps]="d.thoughts" />
                    } @else {
                      <p class="muted">なし</p>
                    }
                    <h4>回答</h4>
                    <div class="feedback-answer"><app-markdown [content]="d.answer" /></div>
                    <h4>メモ</h4>
                    <p class="pre" data-testid="detail-memo">{{ d.memo || '(なし)' }}</p>
                  </div>
                </td>
              </tr>
            }
          }
        } @empty {
          <tr><td colspan="8" class="muted">フィードバックはありません</td></tr>
        }
      </tbody>
    </table>
    @if (items().length < total()) {
      <button type="button" (click)="load(false)" data-testid="load-more">さらに読み込む({{ items().length }} / {{ total() }} 件)</button>
    }
  `,
})
export class AdminFeedbackComponent {
  private readonly admin = inject(AdminService);
  private readonly chat = inject(ChatService);
  readonly max = PROPOSAL_MAX;

  readonly rating = signal<FeedbackRating | 'all'>('all');
  readonly status = signal<FeedbackStatus | 'all'>('open');
  readonly hasMemo = signal(false);
  readonly items = signal<FeedbackSummary[]>([]);
  readonly total = signal(0);
  readonly detail = signal<FeedbackDetail | null>(null);
  readonly error = signal('');

  readonly selected = signal<ReadonlySet<number>>(new Set());
  readonly limitNotice = signal(false);
  readonly models = signal<string[]>([]);
  readonly defaultModel = signal('');
  /** 改善案に使うモデル(空文字は既定のモデル) */
  readonly model = signal('');
  readonly proposing = signal(false);
  readonly proposalError = signal('');
  readonly proposal = signal<ProposalResult | null>(null);
  /** 改善案に使ったフィードバックの ID */
  readonly proposalIds = signal<number[]>([]);
  readonly applyState = signal<Record<string, ApplyState>>({});
  readonly copiedPath = signal<string | null>(null);
  readonly ratingLabel = (r: FeedbackRating): string => (r === 'good' ? '役に立った' : '役に立たなかった');
  /** 読み込みの連番(絞り込みを変えたとき、前の応答を捨てる) */
  private seq = 0;

  /** 改善案のパスを見せる構成(読めなければ Codex) */
  readonly layout = signal<AgentConfigLayout>('codex');

  constructor() {
    void this.load(true);
    void this.loadModels();
    void this.loadLayout();
  }

  private async loadLayout(): Promise<void> {
    try {
      this.layout.set((await this.admin.agentConfigTree()).layout);
    } catch {
      // パスの見せ方だけなので、読めなければ保存の場所のパスのまま見せる
    }
  }

  /**
   * 改善案のパス(保存の場所のパス)を、選んだ構成のパスにする。
   *
   * @param path - 保存の場所のパス
   * @returns 構成のパス
   */
  shown(path: string): string {
    return toLayoutPath(this.layout(), path);
  }

  /**
   * 一覧を読み込む。
   *
   * @param reset - true なら 1 ページ目から読み直す。false なら続きを足す
   */
  async load(reset: boolean): Promise<void> {
    const seq = ++this.seq;
    const offset = reset ? 0 : this.items().length;
    try {
      const r = this.rating();
      const s = this.status();
      const page = await this.admin.feedback({
        rating: r === 'all' ? undefined : r,
        status: s === 'all' ? undefined : s,
        hasMemo: this.hasMemo(),
        limit: FEEDBACK_PAGE,
        offset,
      });
      if (seq !== this.seq) return;
      // 読み込みの間に並びが変わって同じ行が返っても、重ねて出さない
      const known = new Set(reset ? [] : this.items().map((f) => f.id));
      this.items.set([...(reset ? [] : this.items()), ...page.items.filter((f) => !known.has(f.id))]);
      this.total.set(page.total);
      this.error.set('');
    } catch (e) {
      if (seq === this.seq) this.error.set(errorMessage(e));
    }
  }

  private async loadModels(): Promise<void> {
    try {
      const m = await this.chat.models();
      this.models.set(m.models.filter((x) => x !== m.defaultModel));
      this.defaultModel.set(m.defaultModel);
    } catch {
      // モデルの一覧が取れなくても、既定のモデルで作れる
    }
  }

  /**
   * 詳細を開く。開いているものを押したら閉じる。
   *
   * @param id - フィードバックの ID
   */
  async open(id: number): Promise<void> {
    if (this.detail()?.id === id) {
      this.detail.set(null);
      return;
    }
    try {
      this.detail.set(await this.admin.feedbackDetail(id));
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 状態を切り替えて一覧を読み直す。
   *
   * @param ids - フィードバックの ID
   * @param status - 新しい状態
   */
  async setStatus(ids: number[], status: FeedbackStatus): Promise<void> {
    try {
      await this.admin.setFeedbackStatus(ids, status);
      await this.load(true);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 確認のうえ削除する。
   *
   * @param f - 削除するフィードバック
   */
  async remove(f: FeedbackSummary): Promise<void> {
    if (!confirm(`このフィードバックを削除します。よろしいですか?\n${f.question}`)) return;
    try {
      await this.admin.deleteFeedback(f.id);
      if (this.detail()?.id === f.id) this.detail.set(null);
      if (this.selected().has(f.id)) this.toggle(f.id, false);
      await this.load(true);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 改善案に使うフィードバックを選ぶ・外す。上限を超えては選べない。
   *
   * @param id - フィードバックの ID
   * @param on - 選ぶなら true
   * @param event - チェックの変更のイベント(上限を超えたらチェックを戻す)
   */
  toggle(id: number, on: boolean, event?: Event): void {
    const next = new Set(this.selected());
    if (on && next.size >= PROPOSAL_MAX) {
      this.limitNotice.set(true);
      if (event) (event.target as HTMLInputElement).checked = false;
      return;
    }
    this.limitNotice.set(false);
    if (on) next.add(id);
    else next.delete(id);
    this.selected.set(next);
  }

  /** 選んだフィードバックから改善案を作る */
  async propose(): Promise<void> {
    const ids = [...this.selected()];
    this.proposing.set(true);
    this.proposalError.set('');
    try {
      const p = await this.admin.proposals(ids, this.model() || null);
      this.proposal.set(p);
      this.proposalIds.set(ids);
      this.applyState.set({});
    } catch (e) {
      this.proposalError.set(errorMessage(e));
    } finally {
      this.proposing.set(false);
    }
  }

  /**
   * 確認のうえ、変更を保存する(AGENTS.md、またはスキルのファイル)。
   *
   * @param c - 適用する変更
   */
  async apply(c: ProposalChange): Promise<void> {
    if (!confirm(`${this.shown(c.path)} を${c.action === 'create' ? '新規作成' : '上書き'}します。よろしいですか?`)) return;
    this.setApply(c.path, { state: 'applying' });
    const isAgents = c.path === 'AGENTS.md';
    const [, name, ...rest] = c.path.split('/');
    const rel = rest.join('/');
    try {
      // 改善案を作った後に編集された内容を、黙って上書きしない
      const current = isAgents
        ? (await this.admin.agentsMd()).content
        : await this.admin.skillFile(name, rel).catch((e: unknown) => (notFound(e) ? null : Promise.reject(e)));
      if (current !== c.before) {
        this.setApply(c.path, {
          state: 'error',
          message: '改善案を作った後に、このファイルが変更されています。改善案を作り直すか、内容をコピーして手で反映してください',
        });
        return;
      }
      if (isAgents) await this.admin.saveAgentsMd(c.after);
      else await this.admin.saveSkillFile(name, rel, c.after);
      this.setApply(c.path, { state: 'applied' });
      this.proposal.update((p) => p && { ...p, changes: p.changes.map((x) => (x.path === c.path ? { ...x, before: c.after } : x)) });
    } catch (e) {
      this.setApply(c.path, { state: 'error', message: errorMessage(e) });
    }
  }

  /**
   * 変更後の内容をコピーする。
   *
   * @param c - コピーする変更
   */
  async copy(c: ProposalChange): Promise<void> {
    if (await copyText(c.after)) this.copiedPath.set(c.path);
  }

  /** 改善案に使ったフィードバックを対応済みにする */
  async markDone(): Promise<void> {
    await this.setStatus(this.proposalIds(), 'done');
    if (!this.error()) {
      this.selected.set(new Set());
      this.proposalIds.set([]);
    }
  }

  private setApply(path: string, s: ApplyState): void {
    this.applyState.update((m) => ({ ...m, [path]: s }));
  }
}
