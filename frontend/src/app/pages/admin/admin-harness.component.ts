import { Component, signal } from '@angular/core';
import { AdminAgentsComponent } from './admin-agents.component';
import { AdminFeedbackComponent } from './admin-feedback.component';
import { AdminHistoryComponent } from './admin-history.component';
import { AdminSkillsComponent } from './admin-skills.component';

/** ハーネス設計タブの中の切り替え */
export type HarnessTab = 'agents' | 'skills' | 'history' | 'feedback';

/** AI への指示(AGENTS.md・SKILL)と、その変更履歴・利用者のフィードバックをまとめたタブ */
@Component({
  selector: 'app-admin-harness',
  imports: [AdminAgentsComponent, AdminSkillsComponent, AdminHistoryComponent, AdminFeedbackComponent],
  template: `
    <nav class="subtabs" role="tablist" aria-label="ハーネス設計">
      @for (t of tabs; track t.id) {
        <button type="button" role="tab" [class.active]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)" [attr.data-testid]="'tab-' + t.id">
          {{ t.label }}
        </button>
      }
    </nav>
    @switch (tab()) {
      @case ('agents') {
        <app-admin-agents />
      }
      @case ('skills') {
        <app-admin-skills />
      }
      @case ('history') {
        <app-admin-history />
      }
      @case ('feedback') {
        <app-admin-feedback />
      }
    }
  `,
})
export class AdminHarnessComponent {
  readonly tab = signal<HarnessTab>('agents');
  readonly tabs: Array<{ id: HarnessTab; label: string }> = [
    { id: 'agents', label: 'AGENTS.md' },
    { id: 'skills', label: 'SKILL' },
    { id: 'history', label: '変更履歴' },
    { id: 'feedback', label: 'フィードバック・改善案' },
  ];
}
