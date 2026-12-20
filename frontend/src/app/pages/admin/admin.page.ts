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
  templateUrl: './admin.page.html',
  styleUrl: './admin.page.css',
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
