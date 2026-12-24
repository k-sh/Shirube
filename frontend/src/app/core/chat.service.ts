import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { appUrl } from './base-path';
import type { ChatEvent, ChatSession, Feedback, FileInfo, HistorySearchResult, Message, ModelChoices, PromptInfo } from './models';
import { readSse } from './sse';
import { readCookie } from './util';

export type FetchFn = typeof fetch;

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /**
   * 質問の送信に使う fetch(テストで差し替える)。
   *
   * @param args - fetch の引数
   * @returns fetch の応答
   */
  fetchFn: FetchFn = (...args) => fetch(...args);

  async list(): Promise<ChatSession[]> {
    return (await firstValueFrom(this.http.get<{ sessions: ChatSession[] }>('/api/sessions'))).sessions;
  }

  /**
   * 利用者が選択できるモデルを取得する。
   *
   * @returns 選択できるモデルの一覧と既定のモデル
   */
  async models(): Promise<ModelChoices> {
    return firstValueFrom(this.http.get<ModelChoices>('/api/models'));
  }

  /**
   * セッションを作成する。
   *
   * @param model - セッションで使うモデル。null なら既定のモデル
   * @param system - セッションの対象システム。null なら指定なし
   * @returns 作成したセッション
   */
  async create(model: string | null = null, system: string | null = null): Promise<ChatSession> {
    const body = { ...(model ? { model } : {}), ...(system ? { system } : {}) };
    return (await firstValueFrom(this.http.post<{ session: ChatSession }>('/api/sessions', body))).session;
  }

  /**
   * セッションの対象システムを保存する。
   *
   * @param id - セッションの ID
   * @param system - 対象システム。null なら指定なし
   * @returns 保存後のセッション
   */
  async setSystem(id: string, system: string | null): Promise<ChatSession> {
    return (await firstValueFrom(this.http.patch<{ session: ChatSession }>(`/api/sessions/${id}`, { system }))).session;
  }

  /**
   * 呼び出せるプロンプト。
   *
   * @param system - 対象システム(指定すると、そのシステムのものだけ)
   * @returns プロンプト
   */
  async prompts(system: string | null): Promise<PromptInfo[]> {
    const q = system ? `?system=${encodeURIComponent(system)}` : '';
    return (await firstValueFrom(this.http.get<{ prompts: PromptInfo[] }>(`/api/prompts${q}`))).prompts;
  }

  async setModel(id: string, model: string | null): Promise<ChatSession> {
    return (await firstValueFrom(this.http.patch<{ session: ChatSession }>(`/api/sessions/${id}`, { model }))).session;
  }

  /**
   * 自分の質問履歴とセッション名を検索する。
   *
   * @param q - 検索語(空白で区切った語のすべてを含むものが一致する)
   * @returns セッションごとの結果
   */
  async searchHistory(q: string): Promise<HistorySearchResult> {
    return firstValueFrom(this.http.get<HistorySearchResult>('/api/sessions/search', { params: { q } }));
  }

  /**
   * セッションのピン留めを指定・解除する。
   *
   * @param id - セッションの ID
   * @param pinned - ピン留めするなら true
   * @returns 保存後のセッション
   */
  async setPinned(id: string, pinned: boolean): Promise<ChatSession> {
    return (await firstValueFrom(this.http.patch<{ session: ChatSession }>(`/api/sessions/${id}`, { pinned }))).session;
  }

  /**
   * 回答へのフィードバックを保存する(すでにあれば評価とメモを更新する)。
   *
   * @param sessionId - セッションの ID
   * @param messageId - 回答のメッセージの ID
   * @param feedback - 評価と任意のメモ
   * @returns 保存した評価とメモ
   */
  async setFeedback(sessionId: string, messageId: number, feedback: Feedback): Promise<Feedback> {
    return (await firstValueFrom(this.http.put<{ feedback: Feedback }>(`/api/sessions/${sessionId}/messages/${messageId}/feedback`, feedback))).feedback;
  }

  async deleteFeedback(sessionId: string, messageId: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/sessions/${sessionId}/messages/${messageId}/feedback`));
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

  /**
   * 生成中の回答を中止する(中止した回答は、質問の応答か履歴の取り直しで届く)。
   *
   * @param id - セッションの ID
   * @param messageId - 回答を止める質問のメッセージの ID
   */
  async stop(id: string, messageId: number): Promise<void> {
    await firstValueFrom(this.http.post(`/api/sessions/${id}/stop`, { messageId }));
  }

  /**
   * 質問を送信し、回答の SSE イベントを受け取る。
   *
   * @param id - セッションの ID
   * @param content - 質問の本文
   * @param fileIds - 添付するファイルの ID
   * @param onEvent - イベントを受け取るたびに呼ばれる関数
   */
  async ask(id: string, content: string, fileIds: string[], onEvent: (e: ChatEvent) => void): Promise<void> {
    const res = await this.fetchFn(appUrl(`/api/sessions/${id}/messages`), {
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
