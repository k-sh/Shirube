import { Component, signal } from '@angular/core';
import { AdminAuditComponent } from './admin-audit.component';
import { AdminHarnessComponent } from './admin-harness.component';
import { AdminSettingsComponent } from './admin-settings.component';
import { AdminStatsComponent } from './admin-stats.component';
import { AdminUsersComponent } from './admin-users.component';

export type AdminTab = 'users' | 'settings' | 'harness' | 'stats' | 'audit';

@Component({
  selector: 'app-admin-page',
  imports: [AdminUsersComponent, AdminSettingsComponent, AdminHarnessComponent, AdminStatsComponent, AdminAuditComponent],
  template: `
    <div class="page admin">
      <h2 class="page-title">管理</h2>
      <nav class="tabs" role="tablist">
        @for (t of tabs; track t.id) {
          <button type="button" role="tab" [class.active]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)" [attr.data-testid]="'tab-' + t.id">
            {{ t.label }}
          </button>
        }
      </nav>
      @switch (tab()) {
        @case ('users') {
          <app-admin-users />
        }
        @case ('settings') {
          <app-admin-settings />
        }
        @case ('harness') {
          <app-admin-harness />
        }
        @case ('stats') {
          <app-admin-stats />
        }
        @case ('audit') {
          <app-admin-audit />
        }
      }
    </div>
  `,
})
export class AdminPage {
  readonly tab = signal<AdminTab>('users');
  readonly tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'users', label: 'アカウント' },
    { id: 'settings', label: '設定' },
    { id: 'harness', label: 'ハーネス設計' },
    { id: 'stats', label: '統計' },
    { id: 'audit', label: '監査ログ / システム' },
  ];
}
