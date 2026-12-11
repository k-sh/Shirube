import { Component, computed, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { ChatEvent, ChatSession, FileInfo, Message, ModelChoices } from '../../core/models';
import { errorMessage, formatBytes, knowledgeQuery } from '../../core/util';
import { MarkdownComponent } from '../../shared/markdown.component';

@Component({
  selector: 'app-chat-page',
  imports: [FormsModule, RouterLink, MarkdownComponent],
  templateUrl: './chat.page.html',
})
export class ChatPage {
  readonly auth = inject(AuthService);
  private readonly chat = inject(ChatService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly sessions = signal<ChatSession[]>([]);
  readonly currentId = signal<string | null>(null);
  readonly messages = signal<Message[]>([]);
  readonly pendingFiles = signal<FileInfo[]>([]);
  readonly busy = signal(false);
  readonly uploading = signal(false);
  readonly progress = signal('');
  readonly error = signal('');
  readonly editingId = signal<string | null>(null);
  readonly modelChoices = signal<ModelChoices | null>(null);
  /** セッション作成前(新しいチャット)に選んだモデル。null は既定のモデル */
  readonly draftModel = signal<string | null>(null);
  /** 選択欄に表示する値(''=既定のモデル。管理者が選択肢から外したモデルも既定扱い) */
  readonly selectedModel = computed(() => {
    const id = this.currentId();
    const model = id ? (this.sessions().find((s) => s.id === id)?.model ?? null) : this.draftModel();
    const choices = this.modelChoices();
    return model && choices?.models.includes(model) && model !== choices.defaultModel ? model : '';
  });
  /** 既定以外の選択肢 */
  readonly otherModels = computed(() => {
    const c = this.modelChoices();
    return c ? c.models.filter((m) => m !== c.defaultModel) : [];
  });
  readonly currentTitle = computed(() => this.sessions().find((s) => s.id === this.currentId())?.title ?? '新しいチャット');
  input = '';
  editTitle = '';
  /** 送信時に作成したセッションへの遷移では履歴を再読込しない */
  private skipLoadFor: string | null = null;
  readonly formatBytes = formatBytes;
  readonly knowledgeQuery = knowledgeQuery;

  constructor() {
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
      // Markdown・図の描画で高さが変わるため、描画後にも再度スクロールする
      untracked(() => {
        setTimeout(() => this.scrollToBottom(), 0);
        setTimeout(() => this.scrollToBottom(), 400);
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

  /** モデルを切り替える(セッションがあれば保存し、次の質問から使う) */
  async changeModel(value: string): Promise<void> {
    const model = value || null;
    const id = this.currentId();
    if (!id) {
      this.draftModel.set(model);
      return;
    }
    try {
      const updated = await this.chat.setModel(id, model);
      this.sessions.update((list) => list.map((x) => (x.id === id ? updated : x)));
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async loadMessages(id: string | null): Promise<void> {
    this.messages.set([]);
    this.pendingFiles.set([]);
    this.error.set('');
    if (!id) return;
    try {
      const res = await this.chat.messages(id);
      if (this.currentId() !== id) return;
      this.messages.set(res.messages);
      if (res.busy) this.progress.set('別の画面で回答を生成中です…');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async newChat(): Promise<void> {
    if (this.busy()) return;
    await this.router.navigate(['/chat']);
  }

  async select(id: string): Promise<void> {
    if (this.busy()) return;
    await this.router.navigate(['/chat', id]);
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

  /** 現在のセッション ID(未作成なら作成する) */
  private async ensureSession(): Promise<string> {
    const id = this.currentId();
    if (id) return id;
    const s = await this.chat.create(this.draftModel());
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

  onKeydown(ev: KeyboardEvent): void {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      void this.send();
    }
  }

  async send(): Promise<void> {
    const content = this.input.trim();
    if (!content || this.busy() || this.uploading()) return;
    this.busy.set(true);
    this.error.set('');
    this.progress.set('送信しています…');
    try {
      const id = await this.ensureSession();
      const fileIds = this.pendingFiles().map((f) => f.id);
      this.input = '';
      this.pendingFiles.set([]);
      await this.chat.ask(id, content, fileIds, (e) => this.onEvent(e));
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
      this.progress.set('');
    }
  }

  onEvent(e: ChatEvent): void {
    switch (e.type) {
      case 'user_message':
        this.messages.update((l) => [...l, e.message]);
        this.sessions.update((list) => {
          const rest = list.filter((s) => s.id !== e.session.id);
          const cur = list.find((s) => s.id === e.session.id);
          return [{ ...(cur as ChatSession), id: e.session.id, title: e.session.title }, ...rest];
        });
        break;
      case 'progress':
        this.progress.set(e.text);
        break;
      case 'assistant_message':
        this.messages.update((l) => [...l, e.message]);
        this.progress.set('');
        break;
      default:
        break;
    }
  }

  private scrollToBottom(): void {
    const el = this.scroller()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }
}
