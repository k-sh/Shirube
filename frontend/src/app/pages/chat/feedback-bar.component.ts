import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ChatService } from '../../core/chat.service';
import type { Feedback, FeedbackRating, Message } from '../../core/models';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

/** メモの上限(文字。サーバの検証と同じ) */
export const FEEDBACK_MEMO_MAX = 2000;

/**
 * 回答へのフィードバック(「役に立った」「役に立たなかった」と任意のメモ)。
 * 遮断・エラーの回答には出さない。押すとすぐ保存し、失敗したら元に戻してエラーを出す。
 * ホストは `display: contents` で、ボタンは回答の下端の行に並び、メモ欄・保存したメモはその下の行に出る。
 */
@Component({
  selector: 'app-feedback-bar',
  imports: [IconComponent],
  host: { style: 'display: contents' },
  templateUrl: './feedback-bar.component.html',
  styleUrl: './feedback-bar.component.css',
})
export class FeedbackBarComponent {
  private readonly chat = inject(ChatService);
  /** 回答のあるセッションの ID */
  readonly sessionId = input.required<string>();
  /** 回答のメッセージ */
  readonly message = input.required<Message>();
  /** 保存・取り消しに成功したときの、新しいフィードバック(取り消しは null) */
  readonly changed = output<Feedback | null>();

  readonly memoMax = FEEDBACK_MEMO_MAX;
  readonly badPlaceholder = '例: system2 の運用手順書も見てほしかった。『夜間バッチ』は『日次処理』とも書かれている';
  readonly buttons = [
    { rating: 'good', label: '役に立った', icon: 'thumbs-up' },
    { rating: 'bad', label: '役に立たなかった', icon: 'thumbs-down' },
  ] as const;

  /** 保存前の楽観的な表示(undefined なら message の値) */
  private readonly optimistic = signal<Feedback | null | undefined>(undefined);
  readonly current = computed(() => {
    const o = this.optimistic();
    return o === undefined ? (this.message().feedback ?? null) : o;
  });
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly draft = signal('');
  readonly error = signal('');

  /**
   * 評価のボタンを押す。選択中を押したら取り消す。
   *
   * @param rating - 押した評価
   */
  async rate(rating: FeedbackRating): Promise<void> {
    const prev = this.current();
    if (prev?.rating === rating) {
      await this.commit(null, () => this.chat.deleteFeedback(this.sessionId(), this.message().id).then(() => null));
      return;
    }
    const next: Feedback = { rating, memo: prev?.memo ?? '' };
    if (await this.commit(next, () => this.chat.setFeedback(this.sessionId(), this.message().id, next))) this.openEditor();
  }

  /** メモ欄の内容を保存する */
  async saveMemo(): Promise<void> {
    const f = this.current() as Feedback;
    const next: Feedback = { rating: f.rating, memo: this.draft().trim() };
    if (await this.commit(next, () => this.chat.setFeedback(this.sessionId(), this.message().id, next))) this.editing.set(false);
  }

  /** メモ欄を開く(保存済みのメモを入れる) */
  openEditor(): void {
    this.error.set('');
    this.draft.set(this.current()?.memo ?? '');
    this.editing.set(true);
  }

  /**
   * 楽観的に表示を変えて保存する。失敗したら元に戻してエラーを出す。
   *
   * @param next - 保存後の表示
   * @param save - 保存の処理(サーバが返した値で表示を確定する)
   * @returns 成功したか
   */
  private async commit(next: Feedback | null, save: () => Promise<Feedback | null>): Promise<boolean> {
    this.error.set('');
    this.busy.set(true);
    this.optimistic.set(next);
    try {
      const saved = await save();
      this.changed.emit(saved);
      if (!saved) this.editing.set(false);
      return true;
    } catch (e) {
      this.error.set(errorMessage(e));
      return false;
    } finally {
      // 成功したら親のメッセージが新しい値に変わる。失敗したら元(親の値)に戻る
      this.optimistic.set(undefined);
      this.busy.set(false);
    }
  }
}
