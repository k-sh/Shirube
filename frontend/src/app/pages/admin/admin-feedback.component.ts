import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { AgentConfigDraftService } from '../../core/agent-config-draft.service';
import { ChatService } from '../../core/chat.service';
import type {
  AgentConfigLayout,
  AutoProposalSummary,
  FeedbackDetail,
  FeedbackRating,
  FeedbackStatus,
  FeedbackSummary,
  ProposalRejection,
  ProposalResult,
} from '../../core/models';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';
import { MarkdownComponent } from '../../shared/markdown.component';
import { RouteTrailComponent } from '../chat/route-trail.component';
import { ThoughtListComponent } from '../chat/thought-list.component';
import { DiffViewComponent } from './diff-view.component';
import { toLayoutPath } from './agent-labels';

import { HelpButtonComponent } from '../../shared/help-button.component';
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

/**
 * フィードバックタブ。利用者のフィードバックの一覧・詳細・状態の切り替え・削除と、
 * 選んだフィードバックからの AGENTS.md・SKILL の改善案の作成・適用。
 */
@Component({
  selector: 'app-admin-feedback',
  imports: [HelpButtonComponent, DatePipe, FormsModule, IconComponent, MarkdownComponent, RouteTrailComponent, ThoughtListComponent, DiffViewComponent],
  templateUrl: './admin-feedback.component.html',
  styleUrl: './admin-feedback.component.css',
})
export class AdminFeedbackComponent {
  private readonly admin = inject(AdminService);
  private readonly chat = inject(ChatService);
  private readonly draft = inject(AgentConfigDraftService);
  /** 改善案を AGENT 設定の未保存の変更に加えた(画面を AGENT 設定へ切り替える) */
  readonly openInConfig = output<void>();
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
  /** 自動で作った改善案の一覧 */
  readonly autoItems = signal<AutoProposalSummary[]>([]);
  /** 開いている自動の改善案(手で作ったときは null) */
  readonly autoOpen = signal<AutoProposalSummary | null>(null);
  /** 自動で作った改善案の表を読み直した(サブタブの数を読み直す) */
  readonly autoChanged = output<void>();
  readonly autoStatusLabel = (s: AutoProposalSummary['status']): string => ({ open: '未確認', done: '対応済み', rejected: '不採用', failed: '失敗' })[s];
  readonly proposal = signal<ProposalResult | null>(null);
  /** 改善案に使ったフィードバックの ID */
  readonly proposalIds = signal<number[]>([]);
  /** 仮適用の失敗の説明 */
  readonly stageError = signal('');
  readonly staging = signal(false);
  /** 理由を付けて採用しなかった改善案 */
  readonly rejections = signal<ProposalRejection[]>([]);
  /** 採用しない理由の欄を出している */
  readonly rejecting = signal(false);
  readonly rejectReason = signal('');
  readonly rejectSaving = signal(false);
  readonly ratingLabel = (r: FeedbackRating): string => (r === 'good' ? '役に立った' : '役に立たなかった');
  /** 読み込みの連番(絞り込みを変えたとき、前の応答を捨てる) */
  private seq = 0;

  /** 改善案のパスを見せる構成(読めなければ Codex) */
  readonly layout = signal<AgentConfigLayout>('codex');

  constructor() {
    void this.load(true);
    void this.loadAuto();
    void this.loadModels();
    void this.loadLayout();
    void this.loadRejections();
  }

  /** 採用しなかった改善案の一覧を読み直す */
  async loadRejections(): Promise<void> {
    try {
      this.rejections.set(await this.admin.rejections());
    } catch (e) {
      this.proposalError.set(errorMessage(e));
    }
  }

  /** 理由の欄を閉じて空にする */
  closeRejection(): void {
    this.rejecting.set(false);
    this.rejectReason.set('');
  }

  /**
   * 改善案を採用せず、使ったフィードバックを対応済みにする。理由があれば先に記録し、記録に失敗したら何も変えない。
   */
  async reject(): Promise<void> {
    const p = this.proposal();
    if (!p || this.rejectSaving()) return;
    this.rejectSaving.set(true);
    this.stageError.set('');
    // 送っている間に別の改善案へ切り替わっても、押したときの改善案を扱う
    const ids = this.proposalIds();
    const autoId = this.autoOpen()?.id ?? null;
    try {
      const reason = this.rejectReason().trim();
      if (reason) {
        const changes = p.changes.map((c) => ({ path: c.path, reason: c.reason }));
        await this.admin.addRejection({ reason, summary: p.summary, changes, autoId });
        // 対応済みにするのに失敗してやり直しても、重ねて記録しない
        this.rejectReason.set('');
        await this.loadRejections();
        await this.loadAuto();
      }
      await this.markDone(ids);
    } catch (e) {
      this.stageError.set(errorMessage(e));
    } finally {
      this.rejectSaving.set(false);
    }
  }

  /**
   * 確認のうえ、採用しなかった理由の記録を削除する。
   *
   * @param r - 記録
   */
  async removeRejection(r: ProposalRejection): Promise<void> {
    if (!confirm(`この理由を削除すると、次からの改善案で考慮されなくなります。よろしいですか?\n${r.reason}`)) return;
    try {
      await this.admin.deleteRejection(r.id);
      await this.loadRejections();
      await this.loadAuto();
    } catch (e) {
      this.proposalError.set(errorMessage(e));
    }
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

  /** 自動で作った改善案の一覧を読み直す */
  async loadAuto(): Promise<void> {
    try {
      this.autoItems.set(await this.admin.autoProposals());
      // 開いている改善案の状態と理由も新しくする
      const open = this.autoOpen();
      if (open) this.autoOpen.set(this.autoItems().find((a) => a.id === open.id) ?? open);
    } catch (e) {
      this.proposalError.set(errorMessage(e));
    }
    this.autoChanged.emit();
  }

  /**
   * 自動で作った改善案を開く(開いているものを押したら閉じる)。
   *
   * @param a - 一覧の行
   */
  async toggleAuto(a: AutoProposalSummary): Promise<void> {
    this.closeRejection();
    if (this.autoOpen()?.id === a.id) {
      this.autoOpen.set(null);
      this.proposal.set(null);
      this.proposalIds.set([]);
      return;
    }
    try {
      const item = await this.admin.autoProposal(a.id);
      if (!item.proposal) return;
      this.proposalError.set('');
      this.stageError.set('');
      this.proposal.set(item.proposal);
      this.proposalIds.set(item.feedbackIds);
      this.autoOpen.set(a);
    } catch (e) {
      this.proposalError.set(errorMessage(e));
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
      this.autoOpen.set(null);
      this.closeRejection();
      this.proposal.set(p);
      this.proposalIds.set(ids);
      this.stageError.set('');
    } catch (e) {
      this.proposalError.set(errorMessage(e));
    } finally {
      this.proposing.set(false);
    }
  }

  /**
   * 改善案を AGENT 設定の未保存の変更に加える(仮適用)。保存済みの内容が改善案の後に変わっていたら何も加えない。
   * 未保存の変更があるファイルは、確認してから置き換える。
   */
  async stage(): Promise<void> {
    const p = this.proposal();
    if (!p || !p.changes.length || this.staging()) return;
    this.staging.set(true);
    this.stageError.set('');
    try {
      const items = [];
      const changed: string[] = [];
      for (const c of p.changes) {
        const path = this.shown(c.path);
        const current = await this.admin.agentConfigFile(path).then(
          (f) => f.content,
          (e: unknown) => (notFound(e) ? null : Promise.reject(e)),
        );
        if (current !== c.before) changed.push(path);
        items.push({ path, c });
      }
      if (changed.length) {
        this.stageError.set(`改善案を作った後に、次のファイルが変更されています: ${changed.join('、')}。改善案を作り直してください`);
        return;
      }
      const marks = this.draft.marks();
      const touched = items.filter((x) => marks.has(x.path)).map((x) => x.path);
      if (touched.length && !confirm(`次のファイルには未保存の変更があります。改善案の内容で置き換えますか?\n${touched.map((x) => `・${x}`).join('\n')}`))
        return;
      for (const { path, c } of items) {
        if (this.draft.entry(path)) this.draft.edit(path, c.after, c.before);
        else this.draft.add(path, c.after);
      }
      if (!this.draft.note()) this.draft.note.set(`改善案: ${p.summary.replace(/\s+/g, ' ').trim()}`.slice(0, 200));
      this.draft.feedbackIds.update((ids) => [...new Set([...ids, ...this.proposalIds()])]);
      this.draft.focus.set({
        path: items[0].path,
        message: `改善案の ${items.length} 件を仮適用しました。確かめて「変更を保存」を押すと、フィードバックも対応済みになります`,
      });
      this.openInConfig.emit();
    } catch (e) {
      this.stageError.set(errorMessage(e));
    } finally {
      this.staging.set(false);
    }
  }

  /**
   * 改善案に使ったフィードバックを対応済みにする。
   *
   * @param ids - フィードバックの ID(表示が別の改善案に切り替わっていたら、表示は変えない)
   */
  async markDone(ids: number[] = this.proposalIds()): Promise<void> {
    await this.setStatus(ids, 'done');
    if (!this.error()) {
      // ID の配列は改善案を開く・作るたびに入れ替わる
      if (this.proposalIds() === ids) {
        this.closeRejection();
        this.selected.set(new Set());
        this.proposalIds.set([]);
        if (this.autoOpen()) {
          this.autoOpen.set(null);
          this.proposal.set(null);
        }
      }
      await this.loadAuto();
    }
  }
}
