import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import type { AppSettings, FormatRule, LlmProvider } from '../../core/models';
import { errorMessage } from '../../core/util';
import { FormatRulesComponent, ruleErrors } from './format-rules.component';

type ListField = 'blockedPatterns' | 'blockedExamples' | 'allowedExtensions' | 'models' | 'systems';

/** 接続先種別ごとの既定値(バックエンドの WIRE_API_BY_PROVIDER と一致させる) */
export const PROVIDER_DEFAULTS: Record<LlmProvider, { baseUrl: string; wireApi: AppSettings['llm']['wireApi'] }> = {
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', wireApi: 'responses' },
  litellm: { baseUrl: 'http://127.0.0.1:4000/v1', wireApi: 'responses' },
  openai: { baseUrl: 'https://api.openai.com/v1', wireApi: 'responses' },
};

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
  imports: [FormsModule, FormatRulesComponent],
  templateUrl: './admin-settings.component.html',
})
export class AdminSettingsComponent {
  private readonly admin = inject(AdminService);
  readonly form = signal<AppSettings | null>(null);
  readonly allowMock = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly testResult = signal<Record<string, string>>({});
  /** 表示形式の規則(行の並べ替えのため form とは別に持つ) */
  readonly formatRules = signal<FormatRule[]>([]);
  readonly ruleErrors = signal<Record<number, string>>({});
  lists: Record<ListField, string> = { blockedPatterns: '', blockedExamples: '', allowedExtensions: '', models: '', systems: '' };

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      const res = await this.admin.settings();
      this.form.set(res.settings);
      this.allowMock.set(res.allowMockAgent);
      this.formatRules.set(structuredClone(res.settings.app.formatRules));
      this.lists = {
        blockedPatterns: toLines(res.settings.guardrail.blockedPatterns),
        blockedExamples: toLines(res.settings.guardrail.blockedExamples),
        allowedExtensions: toLines(res.settings.files.allowedExtensions),
        models: toLines(res.settings.llm.models),
        systems: toLines(res.settings.app.systems),
      };
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async save(): Promise<void> {
    const f = this.form() as AppSettings;
    this.error.set('');
    this.message.set('');
    this.ruleErrors.set({});
    const patch: AppSettings = {
      ...f,
      llm: { ...f.llm, models: fromLines(this.lists.models) },
      guardrail: { ...f.guardrail, blockedPatterns: fromLines(this.lists.blockedPatterns), blockedExamples: fromLines(this.lists.blockedExamples) },
      files: { ...f.files, allowedExtensions: fromLines(this.lists.allowedExtensions) },
      app: { ...f.app, systems: fromLines(this.lists.systems), formatRules: this.formatRules().map((r) => ({ ...r, value: r.value.trim() })) },
    };
    try {
      const saved = await this.admin.saveSettings(patch);
      this.form.set(saved);
      this.formatRules.set(structuredClone(saved.app.formatRules));
      this.message.set('設定を保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
      if (e instanceof HttpErrorResponse) this.ruleErrors.set(ruleErrors((e.error as { error?: { details?: [] } } | null)?.error?.details));
    }
  }

  defaultBaseUrl(provider: LlmProvider): string {
    return PROVIDER_DEFAULTS[provider].baseUrl;
  }

  wireApiLabel(wireApi: string): string {
    return wireApi === 'responses' ? 'Responses API' : wireApi;
  }

  /**
   * 接続先種別を変えたら API 形式を自動で設定し、ベース URL が空か他の種別の既定値なら置き換える。
   *
   * @param f - 編集中の設定(この関数が書き換える)
   * @param provider - 選んだ接続先種別
   */
  onProviderChange(f: AppSettings, provider: LlmProvider): void {
    const known = Object.values(PROVIDER_DEFAULTS).map((d) => d.baseUrl);
    f.llm.provider = provider;
    f.llm.wireApi = PROVIDER_DEFAULTS[provider].wireApi;
    if (!f.llm.baseUrl.trim() || known.includes(f.llm.baseUrl.trim())) f.llm.baseUrl = PROVIDER_DEFAULTS[provider].baseUrl;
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
