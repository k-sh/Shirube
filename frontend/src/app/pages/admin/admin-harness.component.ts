import { Component, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import { AdminEvalComponent } from './admin-eval.component';
import { AdminFeedbackComponent } from './admin-feedback.component';
import { AgentConfigComponent } from './agent-config.component';

/** ハーネス設計タブの中の切り替え */
export type HarnessTab = 'config' | 'feedback' | 'eval';

/** AI への指示(AGENT 設定)と、利用者のフィードバック・改善案をまとめたタブ */
@Component({
  selector: 'app-admin-harness',
  imports: [AgentConfigComponent, AdminFeedbackComponent, AdminEvalComponent],
  template: `
    <nav class="subtabs" role="tablist" aria-label="ハーネス設計">
      @for (t of tabs; track t.id) {
        <button type="button" role="tab" [class.active]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)" [attr.data-testid]="'tab-' + t.id">
          {{ t.label }}
          @if (t.id === 'feedback' && autoOpenCount() > 0) {
            <span class="chip brand subtab-count" title="確かめていない自動の改善案" data-testid="auto-count">{{ autoOpenCount() }}</span>
          }
        </button>
      }
    </nav>
    @switch (tab()) {
      @case ('config') {
        <app-agent-config (feedbackDone)="refreshAuto()" />
      }
      @case ('feedback') {
        <app-admin-feedback (openInConfig)="tab.set('config')" (autoChanged)="refreshAuto()" />
      }
      @case ('eval') {
        <app-admin-eval />
      }
    }
  `,
})
export class AdminHarnessComponent {
  private readonly admin = inject(AdminService);
  readonly tab = signal<HarnessTab>('config');
  /** 確かめていない自動の改善案の数(読めなければ 0) */
  readonly autoOpenCount = signal(0);

  constructor() {
    void this.refreshAuto();
  }

  /** 確かめていない自動の改善案の数を読み直す */
  async refreshAuto(): Promise<void> {
    try {
      this.autoOpenCount.set((await this.admin.autoProposals()).filter((a) => a.status === 'open').length);
    } catch {
      this.autoOpenCount.set(0);
    }
  }

  readonly tabs: Array<{ id: HarnessTab; label: string }> = [
    { id: 'config', label: 'AGENT 設定' },
    { id: 'feedback', label: 'フィードバック・改善案' },
    { id: 'eval', label: '確認用の質問集' },
  ];
}
