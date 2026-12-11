import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import type { AppSettings } from '../../core/models';
import { errorMessage } from '../../core/util';

type ListField = 'blockedPatterns' | 'blockedExamples' | 'allowedExtensions';

export function toLines(list: string[]): string {
  return list.join('\n');
}
export function fromLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

@Component({
  selector: 'app-admin-settings',
  imports: [FormsModule],
  templateUrl: './admin-settings.component.html',
})
export class AdminSettingsComponent {
  private readonly admin = inject(AdminService);
  readonly form = signal<AppSettings | null>(null);
  readonly allowMock = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly testResult = signal<Record<string, string>>({});
  lists: Record<ListField, string> = { blockedPatterns: '', blockedExamples: '', allowedExtensions: '' };

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      const res = await this.admin.settings();
      this.form.set(res.settings);
      this.allowMock.set(res.allowMockAgent);
      this.lists = {
        blockedPatterns: toLines(res.settings.guardrail.blockedPatterns),
        blockedExamples: toLines(res.settings.guardrail.blockedExamples),
        allowedExtensions: toLines(res.settings.files.allowedExtensions),
      };
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async save(): Promise<void> {
    const f = this.form() as AppSettings;
    this.error.set('');
    this.message.set('');
    const patch: AppSettings = {
      ...f,
      guardrail: { ...f.guardrail, blockedPatterns: fromLines(this.lists.blockedPatterns), blockedExamples: fromLines(this.lists.blockedExamples) },
      files: { ...f.files, allowedExtensions: fromLines(this.lists.allowedExtensions) },
    };
    try {
      this.form.set(await this.admin.saveSettings(patch));
      this.message.set('設定を保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async test(target: 'llm' | 'embedding' | 'summary'): Promise<void> {
    this.testResult.update((r) => ({ ...r, [target]: '確認中…' }));
    try {
      const res = await this.admin.testConnection(target);
      this.testResult.update((r) => ({ ...r, [target]: `${res.ok ? '✅' : '❌'} ${res.message}` }));
    } catch (e) {
      this.testResult.update((r) => ({ ...r, [target]: `❌ ${errorMessage(e)}` }));
    }
  }
}
