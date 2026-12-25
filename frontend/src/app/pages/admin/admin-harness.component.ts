import { Component, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import { guideUrl } from '../../shared/help-button.component';
import { AdminEvalComponent } from './admin-eval.component';
import { AdminFeedbackComponent } from './admin-feedback.component';
import { AgentConfigComponent } from './agent-config.component';
import { GlossaryComponent } from './glossary.component';
import { SystemHarnessComponent } from './system-harness.component';

/** ハーネス設計タブの中の切り替え */
export type HarnessTab = 'config' | 'systems' | 'glossary' | 'feedback' | 'eval';

/** AI への指示(AGENT 設定)と、利用者のフィードバック・改善案をまとめたタブ */
@Component({
  selector: 'app-admin-harness',
  imports: [AgentConfigComponent, SystemHarnessComponent, GlossaryComponent, AdminFeedbackComponent, AdminEvalComponent],
  templateUrl: './admin-harness.component.html',
  styleUrl: './admin-harness.component.css',
})
export class AdminHarnessComponent {
  private readonly admin = inject(AdminService);
  readonly tab = signal<HarnessTab>('config');
  readonly harnessGuide = guideUrl('harness');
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
    { id: 'systems', label: 'システムごとの構成' },
    { id: 'glossary', label: '用語辞書' },
    { id: 'feedback', label: 'フィードバック・改善案' },
    { id: 'eval', label: '確認用の質問集' },
  ];
}
