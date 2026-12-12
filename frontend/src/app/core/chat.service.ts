import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import type { ChatEvent, ChatSession, FileInfo, Message, ModelChoices } from './models';
import { readSse } from './sse';
import { readCookie } from './util';

export type FetchFn = typeof fetch;

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** テストで差し替え可能 */
  fetchFn: FetchFn = (...args) => fetch(...args);

  async list(): Promise<ChatSession[]> {
    return (await firstValueFrom(this.http.get<{ sessions: ChatSession[] }>('/api/sessions'))).sessions;
  }

  /** 利用者が選択できるモデル */
  async models(): Promise<ModelChoices> {
    return firstValueFrom(this.http.get<ModelChoices>('/api/models'));
  }

  /** セッションを作成する(model が null なら既定のモデル) */
  async create(model: string | null = null): Promise<ChatSession> {
    return (await firstValueFrom(this.http.post<{ session: ChatSession }>('/api/sessions', model ? { model } : {}))).session;
  }

  async setModel(id: string, model: string | null): Promise<ChatSession> {
    return (await firstValueFrom(this.http.patch<{ session: ChatSession }>(`/api/sessions/${id}`, { model }))).session;
  }

  async rename(id: string, title: string): Promise<ChatSession> {
    return (await firstValueFrom(this.http.patch<{ session: ChatSession }>(`/api/sessions/${id}`, { title }))).session;
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/sessions/${id}`));
  }

  async messages(id: string): Promise<{ messages: Message[]; busy: boolean }> {
    return firstValueFrom(this.http.get<{ messages: Message[]; busy: boolean }>(`/api/sessions/${id}/messages`));
  }

  async upload(id: string, file: File): Promise<FileInfo> {
    const form = new FormData();
    form.append('file', file, file.name);
    return (await firstValueFrom(this.http.post<{ file: FileInfo }>(`/api/sessions/${id}/files`, form))).file;
  }

  /** 質問を送信し、SSE イベントを受け取る */
  async ask(id: string, content: string, fileIds: string[], onEvent: (e: ChatEvent) => void): Promise<void> {
    const res = await this.fetchFn(`/api/sessions/${id}/messages`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': readCookie('XSRF-TOKEN') ?? '' },
      body: JSON.stringify({ content, fileIds }),
    });
    if (res.status === 401) {
      // fetch は HttpClient のインターセプタを通らないため、ログイン切れはここでログイン画面へ戻す
      this.auth.clear();
      void this.router.navigate(['/login']);
    }
    if (!res.ok || !res.body) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(body?.error?.message ?? `送信に失敗しました (${res.status})`);
    }
    await readSse(res.body, (_event, data) => onEvent(data as ChatEvent));
  }
}
