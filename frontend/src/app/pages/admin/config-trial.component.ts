import { Component, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { AgentTrialEvent, AgentTrialResult, ThoughtStep } from '../../core/models';
import { errorMessage } from '../../core/util';
import { MarkdownComponent } from '../../shared/markdown.component';
import { RouteTrailComponent } from '../chat/route-trail.component';
import { ThoughtListComponent } from '../chat/thought-list.component';

/**
 * AGENT 設定の試し実行の欄。保存済みの設定に編集中のファイルを重ねて 1 回だけ質問し、経過と回答を出す。
 * 結果は保存しない。破棄されたら実行中の試し実行を止める。
 */
@Component({
  selector: 'app-config-trial',
  imports: [FormsModule, MarkdownComponent, RouteTrailComponent, ThoughtListComponent],
  template: `
    <div class="config-trial" data-testid="config-trial">
      <p class="muted small">
        保存済みの設定に編集中のファイルを重ねて 1 回だけ質問します。履歴・添付は使わず、結果は会話・統計・フィードバックに残りません。
      </p>
      <label class="config-trial-question">
        <span class="sr-only">試し実行の質問</span>
        <textarea
          rows="3"
          placeholder="試す質問(Ctrl+Enter で実行)"
          [ngModel]="question()"
          (ngModelChange)="question.set($event)"
          (keydown)="onKey($event)"
          data-testid="trial-question"
        ></textarea>
      </label>
      <div class="config-trial-fields">
        <label
          >モデル
          <select [ngModel]="model()" (ngModelChange)="model.set($event)" data-testid="trial-model">
            @for (m of models(); track m) {
              <option [value]="m">{{ m }}</option>
            }
          </select>
        </label>
        @if (systems().length) {
          <label
            >対象システム
            <select [ngModel]="system()" (ngModelChange)="system.set($event)" data-testid="trial-system">
              <option value="">指定なし</option>
              @for (s of systems(); track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
        }
      </div>
      <label class="checkbox">
        <input type="checkbox" [ngModel]="useDraft()" (ngModelChange)="useDraft.set($event)" [disabled]="!draftAvailable()" data-testid="trial-use-draft" />
        編集中の内容で試す
      </label>
      <div class="config-trial-actions">
        <button class="primary" type="button" (click)="run()" [disabled]="running() || !question().trim()" data-testid="trial-run">実行</button>
        <button type="button" (click)="stop()" [disabled]="!running()" data-testid="trial-stop">止める</button>
      </div>
      @if (used(); as u) {
        <p class="muted small" data-testid="trial-used">{{ u }}</p>
      }
      @if (running()) {
        @if (agents().length) {
          <app-route-trail [pending]="agents()" />
        }
        <div class="progress" role="status" data-testid="trial-progress">
          <span class="progress-dots" aria-hidden="true"><i></i><i></i><i></i></span>{{ progress() }}
        </div>
      }
      @if (thoughts().length) {
        <details class="config-trial-thoughts" [open]="running()">
          <summary>思考の過程({{ thoughts().length }})</summary>
          <app-thought-list [steps]="thoughts()" [follow]="running()" />
        </details>
      }
      @if (error()) {
        <p class="error" role="alert" data-testid="trial-error">{{ error() }}</p>
      }
      @if (stopped()) {
        <p class="muted small" role="status" data-testid="trial-stopped">止めました</p>
      }
      @if (result(); as r) {
        <div class="config-trial-result" data-testid="trial-result">
          @if (r.routes.length) {
            <app-route-trail [routes]="r.routes" />
          }
          @if (r.clarify; as c) {
            <div class="config-trial-clarify" data-testid="trial-clarify">
              <strong>確認: {{ c.question }}</strong>
              <ul>
                @for (o of c.options; track o) {
                  <li>{{ o }}</li>
                }
              </ul>
            </div>
          }
          @if (r.content) {
            <app-markdown [content]="r.content" />
          }
          @if (r.outputs.length) {
            <p class="small" data-testid="trial-outputs">作られたファイル(保存しません): {{ r.outputs.join('、') }}</p>
          }
          <p class="muted small" data-testid="trial-meta">{{ seconds(r.durationMs) }} 秒・{{ r.model }}</p>
        </div>
      }
    </div>
  `,
})
export class ConfigTrialComponent implements OnDestroy {
  private readonly admin = inject(AdminService);
  private readonly chat = inject(ChatService);
  private readonly auth = inject(AuthService);
  /** 開いているファイル(構成のパス)。開いていなければ null */
  readonly file = input<string | null>(null);
  /** 開いているファイルの編集欄の内容 */
  readonly content = input('');
  /** 編集欄に保存していない変更があるか */
  readonly dirty = input(false);

  readonly question = signal('');
  readonly models = signal<string[]>([]);
  readonly model = signal('');
  readonly system = signal('');
  readonly useDraft = signal(false);
  readonly running = signal(false);
  readonly progress = signal('');
  readonly agents = signal<string[]>([]);
  readonly thoughts = signal<ThoughtStep[]>([]);
  readonly result = signal<AgentTrialResult | null>(null);
  readonly error = signal('');
  readonly stopped = signal(false);
  /** 実行に使った内容の説明 */
  readonly used = signal('');
  private controller: AbortController | null = null;

  /**
   * 「編集中の内容で試す」を選べるか(ファイルを開いていて、保存していない変更があるとき)。
   *
   * @returns 選べるなら true
   */
  draftAvailable(): boolean {
    return this.file() !== null && this.dirty();
  }

  /**
   * 案内できるシステム。
   *
   * @returns システムの名前
   */
  systems(): string[] {
    return this.auth.config().systems ?? [];
  }

  constructor() {
    // 保存していない変更ができたら「編集中の内容で試す」を選び、なくなったら外す
    effect(() => {
      const available = this.draftAvailable();
      untracked(() => this.useDraft.set(available));
    });
    void this.loadModels();
  }

  private async loadModels(): Promise<void> {
    try {
      const m = await this.chat.models();
      this.models.set(m.models);
      this.model.set(m.defaultModel);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 質問の入力欄で Ctrl+Enter・⌘+Enter を押したら実行する。
   *
   * @param e - キーボードのイベント
   */
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void this.run();
    }
  }

  /**
   * 試し実行する。開始時の編集欄の内容を写して送る。
   *
   * @returns 実行の完了
   */
  async run(): Promise<void> {
    const question = this.question().trim();
    if (this.running() || !question) return;
    const path = this.file();
    const file = this.useDraft() && this.draftAvailable() && path !== null ? { path, content: this.content() } : null;
    this.running.set(true);
    this.progress.set('送信しています…');
    this.agents.set([]);
    this.thoughts.set([]);
    this.result.set(null);
    this.error.set('');
    this.stopped.set(false);
    this.used.set(file ? `${file.path} の編集中の内容で実行` : '保存済みの設定で実行');
    const controller = new AbortController();
    this.controller = controller;
    try {
      await this.admin.agentTrial(
        { question, model: this.model() || null, system: this.system() || null, changes: file ? [file] : [] },
        (e) => this.onEvent(e),
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted) this.error.set(errorMessage(e));
    } finally {
      if (this.controller === controller) this.controller = null;
      this.running.set(false);
    }
  }

  private onEvent(e: AgentTrialEvent): void {
    switch (e.type) {
      case 'progress':
        this.progress.set(e.text);
        break;
      case 'route':
        if (!this.agents().includes(e.agent)) this.agents.update((l) => [...l, e.agent]);
        break;
      case 'thought':
        this.thoughts.update((l) => [...l, e.step]);
        break;
      case 'trial_result': {
        const { type: _type, ...result } = e;
        this.result.set(result);
        break;
      }
      case 'error':
        this.error.set(e.message);
        break;
    }
  }

  /** 実行中の試し実行を止める */
  stop(): void {
    if (!this.controller) return;
    this.controller.abort();
    this.controller = null;
    this.stopped.set(true);
  }

  /**
   * かかった時間を秒で表す。
   *
   * @param ms - ミリ秒
   * @returns 小数 1 桁の秒
   */
  seconds(ms: number): string {
    return (ms / 1000).toFixed(1);
  }

  ngOnDestroy(): void {
    this.controller?.abort();
  }
}
