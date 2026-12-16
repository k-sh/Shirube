import { Component, signal } from '@angular/core';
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
        </button>
      }
    </nav>
    @switch (tab()) {
      @case ('config') {
        <app-agent-config />
      }
      @case ('feedback') {
        <app-admin-feedback (openInConfig)="tab.set('config')" />
      }
      @case ('eval') {
        <app-admin-eval />
      }
    }
  `,
})
export class AdminHarnessComponent {
  readonly tab = signal<HarnessTab>('config');
  readonly tabs: Array<{ id: HarnessTab; label: string }> = [
    { id: 'config', label: 'AGENT 設定' },
    { id: 'feedback', label: 'フィードバック・改善案' },
    { id: 'eval', label: '確認用の質問集' },
  ];
}
