import { Component, computed, DestroyRef, effect, ElementRef, inject, Injector, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { AppUrlPipe } from '../../core/base-path';
import { ChatService } from '../../core/chat.service';
import { createSidebarState, toggleSidebarWithFocus } from '../../core/sidebar-state';
import type {
  ChatEvent,
  ChatSession,
  Feedback,
  FileInfo,
  Message,
  ModelChoices,
  PromptInfo,
  ResearchState,
  ResearchStatus,
  RouteStep,
  ThoughtStep,
} from '../../core/models';
import {
  copyText,
  errorMessage,
  formatBytes,
  formatDateTime,
  formatDuration,
  knowledgeChips,
  knowledgeQuery,
  originalKind,
  thoughtGroups,
} from '../../core/util';
import { MarkdownComponent } from '../../shared/markdown.component';
import { IconComponent } from '../../shared/icon.component';
import { ClarifyCardComponent } from './clarify-card.component';
import { FeedbackBarComponent } from './feedback-bar.component';
import { HistorySearchComponent } from './history-search.component';
import { ThoughtListComponent } from './thought-list.component';
import { RouteTrailComponent } from './route-trail.component';

/** サイドバーのセッション一覧の欄 */
/** 送信待ちに積める件数 */
const QUEUE_MAX = 5;

/** 送信待ち(回答の生成中に積んだ質問) */
interface SendQueue {
  /** 積んだセッション(ID が決まる前は null)。別のセッションを表示している間は送らず、一覧も隠す */
  sessionId: string | null;
  items: string[];
  /** エラー・別のセッションへの移動などで送信を止めているか */
  stopped: boolean;
}

interface SessionGroup {
  key: 'pinned' | 'recent';
  /** 見出し(null は見出しなし) */
  label: string | null;
  testid: string;
  sessions: ChatSession[];
}

@Component({
  selector: 'app-chat-page',
  imports: [
    AppUrlPipe,
    FormsModule,
    RouterLink,
    MarkdownComponent,
    IconComponent,
    RouteTrailComponent,
    ClarifyCardComponent,
    ThoughtListComponent,
    FeedbackBarComponent,
    HistorySearchComponent,
  ],
  templateUrl: './chat.page.html',
  styleUrl: './chat.page.css',
})
export class ChatPage {
  readonly auth = inject(AuthService);
  private readonly chat = inject(ChatService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly composer = viewChild<ElementRef<HTMLTextAreaElement>>('composer');
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly injector = inject(Injector);
  private readonly sidebar = createSidebarState('chat');
  /** サイドバーが開いているか(chat-view 15) */
  readonly sidebarOpen = this.sidebar.open;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly sessions = signal<ChatSession[]>([]);
  readonly currentId = signal<string | null>(null);
  /** ピン留めしたセッション(ピン留めした日時の新しい順) */
  readonly pinnedSessions = computed(() =>
    this.sessions()
      .filter((s) => !!s.pinnedAt)
      .sort((a, b) => (b.pinnedAt as string).localeCompare(a.pinnedAt as string)),
  );
  /** ピン留めしていないセッション(sessions の順。質問を送ると先頭へ移る) */
  readonly recentSessions = computed(() => this.sessions().filter((s) => !s.pinnedAt));
  /** サイドバーの欄。ピン留めがなければ見出しなしの 1 つ、あれば「ピン留め」と「最近」(空なら出さない) */
  readonly sessionGroups = computed<SessionGroup[]>(() => {
    const pinned = this.pinnedSessions();
    const recent = this.recentSessions();
    if (!pinned.length) return [{ key: 'recent', label: null, testid: 'session-list', sessions: recent }];
    const groups: SessionGroup[] = [{ key: 'pinned', label: 'ピン留め', testid: 'pinned-list', sessions: pinned }];
    if (recent.length) groups.push({ key: 'recent', label: '最近', testid: 'session-list', sessions: recent });
    return groups;
  });
  /** ピン留めの保存中のセッション(二度押しで同じ要求を重ねない) */
  private readonly pinPending = new Set<string>();
  readonly messages = signal<Message[]>([]);
  /** 質問履歴の検索語がある間は、セッション一覧の代わりに検索結果を出す */
  readonly searching = signal(false);
  /** 検索結果から開いた質問(読み込み後にその位置へスクロールする。ある間は末尾へスクロールしない) */
  readonly focusMessageId = signal<number | null>(null);
  /** 一時的に強調している質問 */
  readonly flashMessageId = signal<number | null>(null);
  private focusTimer: ReturnType<typeof setTimeout> | undefined;
  /** 検索結果から開いた質問を強調する時間(ミリ秒。テストで短くできる) */
  focusMs = 2000;
  readonly pendingFiles = signal<FileInfo[]>([]);
  readonly busy = signal(false);
  /** 送信待ち(回答の生成中に積んだ質問。この画面の中だけで持ち、保存しない) */
  readonly queue = signal<SendQueue>({ sessionId: null, items: [], stopped: false });
  /** 送信待ちに積める件数 */
  readonly queueMax = QUEUE_MAX;
  /** 送信待ちが満杯か */
  readonly queueFull = computed(() => this.queue().items.length >= QUEUE_MAX);
  /** 送信待ちの一覧を出すか(積んだセッションを表示しているときだけ) */
  readonly queueVisible = computed(() => {
    const q = this.queue();
    return q.items.length > 0 && (q.sessionId === null || q.sessionId === this.currentId());
  });
  /** ↑↓ で入力欄に出している過去の質問の位置(出していなければ null)と、その本文 */
  private historyIndex: number | null = null;
  private historyText = '';
  /** 直前の送信がエラーの回答で終わったか */
  private answerFailed = false;
  /** 直前の送信の回答を中止したか */
  private answerStopped = false;
  readonly uploading = signal(false);
  readonly progress = signal('');
  readonly error = signal('');
  readonly editingId = signal<string | null>(null);
  readonly modelChoices = signal<ModelChoices | null>(null);
  /** コピー結果を表示中のメッセージ(ok=成功 / ng=失敗) */
  readonly copied = signal<{ id: number; ok: boolean } | null>(null);
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;
  /** セッション作成前(新しいチャット)に選んだモデル。null は既定のモデル */
  readonly draftModel = signal<string | null>(null);
  /** 選択欄に表示する値(''=既定のモデル。管理者が選択肢から外したモデルも既定扱い) */
  readonly selectedModel = computed(() => {
    const id = this.currentId();
    const model = id ? (this.sessions().find((s) => s.id === id)?.model ?? null) : this.draftModel();
    const choices = this.modelChoices();
    return model && choices?.models.includes(model) && model !== choices.defaultModel ? model : '';
  });
  /** 案内できるシステム(対象システムの選択肢) */
  readonly systems = computed(() => this.auth.config().systems ?? []);
  /** セッション作成前(新しいチャット)に選んだ対象システム。null は指定なし */
  readonly draftSystem = signal<string | null>(null);
  /** 対象システムの選択欄に表示する値(''=自動。管理者が外したシステムも自動扱い) */
  readonly selectedSystem = computed(() => {
    const id = this.currentId();
    const system = id ? (this.sessions().find((s) => s.id === id)?.system ?? null) : this.draftSystem();
    return system && this.systems().includes(system) ? system : '';
  });
  /** 既定以外の選択肢 */
  readonly otherModels = computed(() => {
    const c = this.modelChoices();
    return c ? c.models.filter((m) => m !== c.defaultModel) : [];
  });
  /** 生成中に route イベントで受け取ったエージェント */
  readonly pendingAgents = signal<string[]>([]);
  /** 生成中に thought で受け取った思考の過程(送信ごと・回答の受信で空にする) */
  readonly liveThoughts = signal<ThoughtStep[]>([]);
  /** 生成中の、ナレッジごとの調査の状態(複数のナレッジを調べるときだけ) */
  readonly research = signal<ResearchStatus[]>([]);
  readonly researchLabels: Record<ResearchState, string> = { waiting: '順番待ち', running: '調査中', done: '完了', failed: '失敗' };
  /** この画面で生成中の質問のセッション(生成中の思考の過程は、このセッションを表示しているときだけ出す) */
  readonly liveSession = signal<string | null>(null);
  /** この画面で質問が受け付けられ、回答を生成中のセッション */
  private readonly answering = signal<string | null>(null);
  /** 表示中のセッションを、別の画面で生成中か */
  private readonly remoteBusy = signal<string | null>(null);
  /** 表示中のセッションを別の画面で生成中で、この画面は送れないか */
  readonly elsewhere = computed(() => !this.busy() && this.remoteBusy() !== null && this.remoteBusy() === this.currentId());
  /** 表示中のセッションの回答を中止できるか */
  readonly stoppable = computed(() => {
    const id = this.currentId();
    return id !== null && (this.answering() === id || this.remoteBusy() === id);
  });
  /** 呼び出せるプロンプト(`/` を入力したときに読み込む) */
  private readonly prompts = signal<PromptInfo[]>([]);
  /** 入力欄の内容(`input` の実体。一覧の絞り込みに使う) */
  private readonly typed = signal('');
  /** Esc で一覧を閉じたときの内容(同じ内容の間は出さない) */
  private readonly dismissed = signal('');
  /** 一覧で選んでいる位置 */
  readonly promptIndex = signal(0);
  /** 一覧を読み込んだ対象システム(読み直しの判定に使う。未読込は undefined) */
  private promptsFor: string | undefined;
  /** 先頭が `/` で、まだ空白を入れていないときに出すプロンプトの一覧 */
  readonly promptMatches = computed(() => {
    const text = this.typed();
    const m = /^\/(\S*)$/.exec(text);
    if (!m || text === this.dismissed()) return [];
    const found = this.prompts().filter((p) => p.command.slice(1).includes(m[1]) || p.name.includes(m[1]));
    // 入力しきった呼び出しは先頭にする(Enter でそのまま送る)
    return found.sort((a, b) => Number(b.command === text) - Number(a.command === text));
  });
  /** 読み上げ用の領域に入れる文言(経路が決まったとき・確認を受けたとき) */
  readonly announce = signal('');
  /** 確認のメッセージ ID → 直後の利用者の質問が選択肢と一致したらその文言 */
  readonly answeredOptions = computed(() => {
    const map = new Map<number, string>();
    const list = this.messages();
    list.forEach((m, i) => {
      const next = list[i + 1];
      if (m.clarify && next?.role === 'user' && m.clarify.options.includes(next.content)) map.set(m.id, next.content);
    });
    return map;
  });
  readonly currentTitle = computed(() => this.sessions().find((s) => s.id === this.currentId())?.title ?? '新しいチャット');
  get input(): string {
    return this.typed();
  }
  set input(value: string) {
    this.typed.set(value);
  }
  editTitle = '';
  /** 送信時に作成したセッションへの遷移では履歴を再読込しない */
  private skipLoadFor: string | null = null;
  /** この画面で回答を生成中のセッション(生成中に別のセッションへ移っても、その回答を今の画面に入れない) */
  private streamingId: string | null = null;
  /** 保存中のセッションの設定(モデル・対象システム)。送信はこの完了を待ち、変更前の設定で質問しない */
  private settingSave: Promise<void> = Promise.resolve();
  /** 別の画面で生成中のセッションの完了を確かめるタイマー */
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  /** 生成中の確認の間隔(ミリ秒。テストで短くできる) */
  pollIntervalMs = 3000;
  readonly formatBytes = formatBytes;
  readonly formatDateTime = formatDateTime;
  readonly formatDuration = formatDuration;
  readonly knowledgeQuery = knowledgeQuery;
  readonly knowledgeChips = knowledgeChips;
  readonly thoughtGroups = thoughtGroups;
  readonly originalKind = originalKind;

  /** サイドバーを開く・閉じる。描画が終わってから、もう一方のボタンにフォーカスを移す */
  toggleSidebar(): void {
    toggleSidebarWithFocus(this.sidebar, this.host.nativeElement, this.injector);
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.pollTimer);
      clearTimeout(this.focusTimer);
    });
    void this.loadSessions();
    void this.loadModels();
    this.route.paramMap.subscribe((p) => {
      const id = p.get('id');
      if (id !== null && id === this.skipLoadFor) {
        this.skipLoadFor = null;
        return;
      }
      this.currentId.set(id);
      void this.loadMessages(id);
    });
    effect(() => {
      this.messages();
      this.progress();
      this.liveThoughts();
      // Markdown・図の描画で高さが変わるため、描画後にも再度スクロールする
      untracked(() => {
        // 検索結果から開いた質問があれば、末尾ではなくその質問へ
        const move = (): void => (this.focusMessageId() !== null ? this.revealFocus() : this.scrollToBottom());
        setTimeout(move, 0);
        setTimeout(move, 400);
      });
    });
  }

  async loadSessions(): Promise<void> {
    try {
      this.sessions.set(await this.chat.list());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async loadModels(): Promise<void> {
    try {
      this.modelChoices.set(await this.chat.models());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * モデルを切り替える(セッションがあれば保存し、次の質問から使う)。
   *
   * @param value - 選んだモデル。空文字は既定のモデル
   */
  async changeModel(value: string): Promise<void> {
    const model = value || null;
    const id = this.currentId();
    if (!id) {
      this.draftModel.set(model);
      return;
    }
    await this.saveSetting(async () => {
      try {
        const updated = await this.chat.setModel(id, model);
        this.sessions.update((list) => list.map((x) => (x.id === id ? updated : x)));
      } catch (e) {
        this.error.set(errorMessage(e));
      }
    });
  }

  /**
   * セッションの設定を保存する。送信が保存の完了を待てるよう、保存中の処理として記録する。
   *
   * @param save - 保存の処理(失敗は自分で扱う)
   */
  private async saveSetting(save: () => Promise<void>): Promise<void> {
    const run = this.settingSave.then(save);
    this.settingSave = run;
    await run;
  }

  /**
   * 対象システムを切り替える(セッションがあれば保存し、次の質問から使う)。
   *
   * @param value - 選んだ対象システム。空文字は自動(指定なし)
   * @param select - 選択欄。保存に失敗したら、その表示を元に戻す
   */
  async changeSystem(value: string, select?: HTMLSelectElement): Promise<void> {
    if (this.busy()) return;
    const system = value || null;
    const id = this.currentId();
    if (!id) {
      this.draftSystem.set(system);
      return;
    }
    await this.saveSetting(async () => {
      try {
        const updated = await this.chat.setSystem(id, system);
        this.sessions.update((list) => list.map((x) => (x.id === id ? updated : x)));
      } catch (e) {
        this.error.set(errorMessage(e));
        if (select) select.value = this.selectedSystem();
      }
    });
  }

  async loadMessages(id: string | null): Promise<void> {
    clearTimeout(this.pollTimer);
    this.historyIndex = null;
    this.messages.set([]);
    this.pendingFiles.set([]);
    this.error.set('');
    // 前のセッションの進捗(別の画面で生成中など)を持ち越さない。この画面で生成中のセッションに戻ったときは生成中と示す
    this.progress.set(id !== null && id === this.streamingId ? '回答を生成しています…' : '');
    this.pendingAgents.set([]);
    // 思考の過程は生成中の質問のもの。生成中は画面を移っても消さず、戻ったときに離れていた間の分も含めて出す(表示は生成中のセッションだけ)
    if (this.streamingId === null) {
      this.liveThoughts.set([]);
      this.research.set([]);
    }
    if (!id) return;
    await this.refreshMessages(id);
  }

  /**
   * 履歴を取り直す。別の画面で生成中なら、終わるまで間隔をあけて取り直す。
   *
   * @param id - セッションの ID
   */
  private async refreshMessages(id: string): Promise<void> {
    try {
      const res = await this.chat.messages(id);
      if (this.currentId() !== id) return;
      this.messages.set(res.messages);
      this.remoteBusy.set(res.busy && id !== this.streamingId ? id : null);
      if (id === this.streamingId) return; // この画面の生成は SSE で受け取る
      if (res.busy) {
        this.progress.set('別の画面で回答を生成中です…');
        this.pollTimer = setTimeout(() => void this.refreshMessages(id), this.pollIntervalMs);
      } else {
        this.progress.set('');
      }
    } catch (e) {
      if (this.currentId() !== id) return;
      this.remoteBusy.set(null);
      this.error.set(errorMessage(e));
    }
  }

  async newChat(): Promise<void> {
    if (this.busy()) return;
    this.clearFocus();
    await this.router.navigate(['/chat']);
  }

  async select(id: string): Promise<void> {
    if (this.busy()) return;
    this.clearFocus();
    await this.router.navigate(['/chat', id]);
  }

  /**
   * 質問履歴の検索結果から質問を開く。セッションを開き、その質問までスクロールして一時的に強調する。
   *
   * @param sessionId - セッションの ID
   * @param messageId - 質問のメッセージの ID
   */
  async openHit(sessionId: string, messageId: number): Promise<void> {
    if (this.busy()) return;
    this.clearFocus();
    // 強調の時間は、質問を見つけてスクロールしてから数える(読み込みが遅くても末尾へ流さない)
    this.focusMessageId.set(messageId);
    if (this.currentId() === sessionId) {
      setTimeout(() => this.revealFocus(), 0);
      return;
    }
    await this.router.navigate(['/chat', sessionId]);
  }

  private clearFocus(): void {
    clearTimeout(this.focusTimer);
    this.focusMessageId.set(null);
    this.flashMessageId.set(null);
  }

  /** 検索結果から開いた質問が見える位置までスクロールし、一時的に強調する(まだ描画されていなければ何もしない) */
  private revealFocus(): void {
    const id = this.focusMessageId();
    const el = this.scroller()?.nativeElement.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    if (this.flashMessageId() === id) return;
    this.flashMessageId.set(id);
    this.focusTimer = setTimeout(() => this.clearFocus(), this.focusMs);
  }

  /**
   * 回答のフィードバックの保存・取り消しを一覧に反映する。
   *
   * @param id - 回答のメッセージの ID
   * @param feedback - 新しいフィードバック(取り消しは null)
   */
  setFeedback(id: number, feedback: Feedback | null): void {
    this.messages.update((l) =>
      l.map((m) => {
        if (m.id !== id) return m;
        const { feedback: _old, ...rest } = m;
        return feedback ? { ...rest, feedback } : rest;
      }),
    );
  }

  /**
   * 回答の本文(Markdown)をコピーする。
   *
   * @param m - コピーする回答
   */
  async copyMessage(m: Message): Promise<void> {
    const ok = await copyText(m.content);
    this.copied.set({ id: m.id, ok });
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.copied.set(null), 2000);
  }

  startRename(s: ChatSession): void {
    this.editingId.set(s.id);
    this.editTitle = s.title;
  }

  async commitRename(s: ChatSession): Promise<void> {
    const title = this.editTitle.trim();
    this.editingId.set(null);
    if (!title || title === s.title) return;
    try {
      const updated = await this.chat.rename(s.id, title);
      this.sessions.update((list) => list.map((x) => (x.id === s.id ? updated : x)));
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * ピン留めを指定・解除する。成功したら一覧を読み直し、サーバの並び(外したものは更新日時の順の位置)に合わせる。
   *
   * @param s - 対象のセッション
   */
  async togglePin(s: ChatSession): Promise<void> {
    if (this.pinPending.has(s.id)) return;
    this.pinPending.add(s.id);
    // 押した時点の一覧の状態から、指定か解除かを決める
    const pinned = !!this.sessions().find((x) => x.id === s.id)?.pinnedAt;
    try {
      const updated = await this.chat.setPinned(s.id, !pinned);
      this.sessions.update((list) => list.map((x) => (x.id === s.id ? updated : x)));
      await this.loadSessions();
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.pinPending.delete(s.id);
    }
  }

  async remove(s: ChatSession): Promise<void> {
    if (!confirm(`「${s.title}」を削除しますか?`)) return;
    try {
      await this.chat.remove(s.id);
      this.sessions.update((list) => list.filter((x) => x.id !== s.id));
      if (this.currentId() === s.id) await this.router.navigate(['/chat']);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 表示中のセッションの ID を返す(まだなければ作成する)。
   *
   * @returns セッションの ID
   */
  private async ensureSession(): Promise<string> {
    const id = this.currentId();
    if (id) return id;
    // 対象システムは表示中の値で作る(選んだ後に案内できるシステムから外されたものは送らない)
    const s = await this.chat.create(this.draftModel(), this.selectedSystem() || null);
    this.sessions.update((list) => [s, ...list]);
    this.currentId.set(s.id);
    this.skipLoadFor = s.id;
    await this.router.navigate(['/chat', s.id], { replaceUrl: true });
    return s.id;
  }

  async onFiles(ev: Event): Promise<void> {
    const inputEl = ev.target as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    if (!files.length) return;
    this.error.set('');
    this.uploading.set(true);
    try {
      const id = await this.ensureSession();
      for (const f of files) {
        const info = await this.chat.upload(id, f);
        this.pendingFiles.update((l) => [...l, info]);
      }
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.uploading.set(false);
    }
  }

  removePending(f: FileInfo): void {
    this.pendingFiles.update((l) => l.filter((x) => x.id !== f.id));
  }

  /**
   * 入力欄が変わったとき。`/` で始まるときは、プロンプトの一覧を読み込む。
   *
   * @param value - 入力欄の内容
   */
  async onInput(value: string): Promise<void> {
    this.dismissed.set('');
    this.promptIndex.set(0);
    if (!value.startsWith('/')) {
      // 次に `/` を入力したときに読み直す(管理者の変更を反映する)
      this.promptsFor = undefined;
      return;
    }
    const system = this.selectedSystem();
    if (this.promptsFor === system) return;
    this.promptsFor = system;
    try {
      this.prompts.set(await this.chat.prompts(system || null));
    } catch {
      // 一覧が出せなくても、質問はそのまま送れる
      this.prompts.set([]);
    }
  }

  /**
   * 選んだプロンプトを入力欄に入れる(後ろに内容を書いて送る)。
   *
   * @param p - プロンプト
   */
  choosePrompt(p: PromptInfo): void {
    this.input = `${p.command} `;
  }

  /**
   * プロンプトの一覧を開いているときのキー操作。
   *
   * @param ev - キーの入力
   * @returns 扱ったら true
   */
  private promptKey(ev: KeyboardEvent): boolean {
    const list = this.promptMatches();
    if (!list.length || ev.isComposing) return false;
    const i = Math.min(this.promptIndex(), list.length - 1);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') this.promptIndex.set((i + (ev.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
    else if (ev.key === 'Escape') this.dismissed.set(this.input);
    else if ((ev.key === 'Enter' && !ev.shiftKey) || ev.key === 'Tab') {
      // 入力しきった呼び出しは、Enter でそのまま送る
      if (ev.key === 'Enter' && list[i].command === this.input) return false;
      this.choosePrompt(list[i]);
    } else return false;
    ev.preventDefault();
    return true;
  }

  /**
   * 表示中のセッションの回答の生成を中止する。
   *
   * @param ev - ボタンのクリック。ダブルクリックの 2 回目は無視する(「送信待ちに追加」を続けて押して、止めてしまわないため)
   */
  async stop(ev?: MouseEvent): Promise<void> {
    const id = this.currentId();
    // 生成中の回答は、最後の質問のもの
    const question = this.messages()
      .filter((m) => m.role === 'user')
      .at(-1);
    if (!this.stoppable() || id === null || !question || (ev && ev.detail > 1)) return;
    this.composer()?.nativeElement.focus();
    try {
      await this.chat.stop(id, question.id);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 送信ボタンのクリック。「中止」のときだけ止める(送信はフォームに任せる。
   * テンプレートの式が false を返すと送信が打ち消されるため、戻り値のないメソッドにする)。
   *
   * @param ev - クリック
   * @param stopping - ボタンが「中止」か
   */
  onButtonClick(ev: MouseEvent, stopping: boolean): void {
    if (stopping) void this.stop(ev);
  }

  onKeydown(ev: KeyboardEvent): void {
    if (this.promptKey(ev)) return;
    if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229 && this.stoppable()) {
      ev.preventDefault();
      void this.stop();
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      void this.send();
      return;
    }
    if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !ev.isComposing && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      this.browseHistory(ev);
    }
  }

  /**
   * 入力欄が空(または過去の質問を出したまま書き換えていない)ときに、↑ で前の質問、↓ で次の質問を入力欄に出す。
   * 対象は表示中のセッションで送った質問。いちばん新しい質問から ↓ を押すと空に戻る。
   *
   * @param ev - キーの入力(扱ったときは既定の動き(カーソルの移動)を止める)
   */
  private browseHistory(ev: KeyboardEvent): void {
    const browsing = this.historyIndex !== null && this.input === this.historyText;
    if (!browsing && this.input !== '') return;
    const past = this.messages()
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    let index: number;
    if (ev.key === 'ArrowUp') {
      index = browsing ? this.historyIndex! - 1 : past.length - 1;
      if (index < 0) {
        // いちばん古い質問を出しているときは、そのままにする(カーソルも動かさない)
        if (browsing) ev.preventDefault();
        return;
      }
    } else {
      if (!browsing) return;
      index = this.historyIndex! + 1;
    }
    ev.preventDefault();
    if (index >= past.length) {
      this.historyIndex = null;
      this.input = '';
      return;
    }
    this.historyIndex = index;
    this.historyText = past[index];
    this.input = past[index];
    // 入力欄の値が変わった後に、カーソルを末尾へ置く
    const target = ev.target;
    if (target instanceof HTMLTextAreaElement) {
      setTimeout(() => target.setSelectionRange(target.value.length, target.value.length));
    }
  }

  async send(): Promise<void> {
    const content = this.input.trim();
    if (!content || this.uploading() || this.elsewhere()) return;
    if (this.busy()) {
      this.enqueue(content);
      return;
    }
    this.input = '';
    let ok = await this.submit(content);
    // 回答が終わったら、送信待ちを先頭から順に送る(止まる条件は takeQueued)
    while (ok) {
      const next = this.takeQueued();
      if (next === null) break;
      ok = await this.submit(next);
    }
  }

  /**
   * 生成中に入力した質問を送信待ちに加え、入力欄を空にする。
   *
   * @param content - 質問(前後の空白を除いたもの)
   */
  private enqueue(content: string): void {
    if (this.queueFull()) return;
    this.queue.update((q) => ({ ...q, sessionId: q.sessionId ?? this.streamingId ?? this.currentId(), items: [...q.items, content] }));
    this.input = '';
    this.speak(`送信待ちに加えました(${this.queue().items.length} 件)`);
  }

  /**
   * 送信待ちの先頭を取り出す。止めているとき・別のセッションを表示しているときは取り出さない(止めて残す)。
   *
   * @returns 次に送る質問。送らないときは null
   */
  private takeQueued(): string | null {
    const q = this.queue();
    if (!q.items.length || q.stopped) return null;
    if (q.sessionId !== null && q.sessionId !== this.currentId()) {
      this.queue.set({ ...q, stopped: true });
      return null;
    }
    this.queue.set({ ...q, items: q.items.slice(1) });
    return q.items[0];
  }

  /**
   * 送信待ちの質問を取り消す。入力欄が空なら、本文を入力欄に戻す(書き直して送れる)。
   *
   * @param index - 一覧の位置
   */
  cancelQueued(index: number): void {
    const text = this.queue().items[index];
    if (text === undefined) return;
    this.queue.update((q) => ({ ...q, items: q.items.filter((_, i) => i !== index) }));
    if (!this.input.trim()) this.input = text;
    this.speak('送信待ちから取り消しました');
  }

  /** 止めていた送信待ちの送信を再開する */
  async resumeQueue(): Promise<void> {
    this.queue.update((q) => ({ ...q, stopped: false }));
    if (this.busy()) return;
    const next = this.takeQueued();
    if (next === null) return;
    let ok = await this.submit(next);
    while (ok) {
      const n = this.takeQueued();
      if (n === null) break;
      ok = await this.submit(n);
    }
  }

  /**
   * 質問を 1 件送り、回答が終わるまで待つ。
   *
   * @param content - 質問(前後の空白を除いたもの)
   * @returns エラー・送れなかったことがなく終わったか(送信待ちを続けてよいか)
   */
  private async submit(content: string): Promise<boolean> {
    this.busy.set(true);
    this.answerFailed = false;
    this.answerStopped = false;
    this.clearFocus();
    this.error.set('');
    this.pendingAgents.set([]);
    this.liveThoughts.set([]);
    this.research.set([]);
    this.progress.set('送信しています…');
    clearTimeout(this.pollTimer);
    const files = this.pendingFiles();
    this.pendingFiles.set([]);
    let id: string | null = null;
    let accepted = false;
    let failed = false;
    try {
      // 保存中のモデル・対象システムの変更を、この質問に反映させる
      await this.settingSave;
      id = await this.ensureSession();
      this.streamingId = id;
      this.liveSession.set(id);
      this.queue.update((q) => (q.sessionId === null && q.items.length ? { ...q, sessionId: id } : q));
      const sid = id;
      await this.chat.ask(
        sid,
        content,
        files.map((f) => f.id),
        (e) => {
          if (e.type === 'user_message') {
            accepted = true;
            this.answering.set(sid);
          }
          this.onEvent(e, sid);
        },
      );
    } catch (e) {
      failed = true;
      // 質問が受け付けられる前に失敗したら(生成中・通信エラーなど)、質問と添付を戻して送り直せるようにする
      if (!accepted && (id === null || this.currentId() === id)) {
        // 待っている間に入力した文があれば、送れなかった質問の後ろに残す(添付は生成中に加えられない)
        this.input = this.input.trim() ? `${content}\n${this.input}` : content;
        this.pendingFiles.set(files);
      }
      this.error.set(errorMessage(e));
    } finally {
      this.streamingId = null;
      this.liveSession.set(null);
      this.answering.set(null);
      this.liveThoughts.set([]);
      this.research.set([]);
      this.busy.set(false);
      if (id === null || this.currentId() === id) this.progress.set('');
    }
    // 送れなかったときは履歴を取り直す(別の画面で生成中なら、終わるまでの取り直しを再開する)
    if (failed && !accepted && id !== null && this.currentId() === id) {
      const message = this.error();
      await this.refreshMessages(id);
      this.error.set(message);
    }
    if (failed || this.answerFailed || this.answerStopped) {
      // エラーと中止のときは送信待ちの送信を止める(残りは一覧に残る)
      if (this.queue().items.length) {
        this.queue.update((q) => ({ ...q, stopped: true }));
        this.speak(this.answerStopped ? '中止したため、送信待ちの送信を止めました' : 'エラーのため、送信待ちの送信を止めました');
      }
      return false;
    }
    return true;
  }

  /**
   * 回答の SSE イベントを画面に反映する。
   *
   * @param e - 受け取ったイベント
   * @param sessionId - 質問を送ったセッションの ID。表示中のセッションと違えば
   *   (生成中に「チャット」やブラウザの戻るで移ったとき)一覧の更新だけ行い、メッセージ・進捗は入れない
   */
  onEvent(e: ChatEvent, sessionId: string | null = this.currentId()): void {
    const visible = sessionId === this.currentId();
    const append = (m: Message): void => {
      // 戻ったときの履歴の取り直しで既に入っているメッセージは重ねない
      this.messages.update((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
    };
    switch (e.type) {
      case 'user_message':
        if (visible) append(e.message);
        this.sessions.update((list) => {
          const rest = list.filter((s) => s.id !== e.session.id);
          const cur = list.find((s) => s.id === e.session.id);
          // 一覧にまだない(読み込み前・失敗)セッションは、設定なし・ピン留めなしとして加える
          const base: ChatSession = cur ?? { id: e.session.id, title: '', model: null, system: null, pinnedAt: null, createdAt: '', updatedAt: '' };
          return [{ ...base, title: e.session.title }, ...rest];
        });
        break;
      case 'progress':
        // ナレッジごとの進捗は、そのナレッジの行に出す(戻ったときのために、画面を離れている間も集める)
        if (e.knowledge && this.research().some((r) => r.knowledge === e.knowledge)) {
          this.research.update((l) => l.map((r) => (r.knowledge === e.knowledge ? { ...r, text: e.text } : r)));
        } else if (visible) this.progress.set(e.text);
        break;
      case 'research': {
        const next: ResearchStatus = { knowledge: e.knowledge, state: e.state, added: e.added, text: '' };
        this.research.update((l) => (l.some((r) => r.knowledge === e.knowledge) ? l.map((r) => (r.knowledge === e.knowledge ? next : r)) : [...l, next]));
        if (visible) this.progress.set(e.added ? '追加で調べています…' : 'ナレッジごとに調べています…');
        break;
      }
      case 'route':
        if (visible && !this.pendingAgents().includes(e.agent)) {
          this.pendingAgents.update((l) => [...l, e.agent]);
          this.speak(`${e.agent} を選びました`);
        }
        break;
      case 'thought':
        // 生成中のセッションを離れている間も集める(戻ったときに続きから出す。表示は生成中のセッションだけ)
        this.liveThoughts.update((l) => [...l, e.step]);
        break;
      case 'assistant_message':
        if (e.message.status === 'error') this.answerFailed = true;
        if (e.message.stopped) this.answerStopped = true;
        this.liveThoughts.set([]);
        if (!visible) break;
        append(e.message);
        this.progress.set('');
        this.pendingAgents.set([]);
        if (e.message.clarify) this.speak(`確認があります: ${e.message.clarify.question}`);
        else if (e.message.routes?.length) this.speak(`${e.message.routes.map(routeLabel).join('、')}を選びました`);
        break;
      default:
        break;
    }
  }

  /**
   * 確認の選択肢を質問として送る。
   *
   * @param option - 選んだ選択肢
   */
  async chooseOption(option: string): Promise<void> {
    this.input = option;
    await this.send();
  }

  /**
   * スクリーンリーダーに読み上げさせる(同じ文言でも読み上げられるよう、いったん空にしてから入れる)。
   *
   * @param text - 読み上げる文言
   */
  private speak(text: string): void {
    this.announce.set('');
    setTimeout(() => this.announce.set(text), 0);
  }

  private scrollToBottom(): void {
    const el = this.scroller()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }
}

/**
 * 経路を読み上げ用の表記にする(例: system1・本番・運用手順)。
 *
 * @param r - 経路の 1 段
 * @returns システム・環境・エージェントを「・」でつないだ文字列
 */
export function routeLabel(r: RouteStep): string {
  return [r.system, r.environment, r.agent].filter(Boolean).join('・');
}
