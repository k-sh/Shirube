import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import type { ApiFormat, AppSettings, FormatRule, LlmProvider, AgentConfigLayout, RunnerInfo } from '../../core/models';
import { errorMessage, fromLines, toLines } from '../../core/util';
import { LAYOUT_INFO, LAYOUT_ORDER } from './agent-labels';
import { FormatRulesComponent, ruleErrors } from './format-rules.component';
import { ProviderModelsComponent } from './provider-models.component';

type ListField = 'blockedPatterns' | 'blockedExamples' | 'allowedExtensions' | 'systems';

import { guideUrl } from '../../shared/help-button.component';
/** 接続先種別ごとの既定のベース URL */
export const PROVIDER_DEFAULTS: Record<LlmProvider, { baseUrl: string }> = {
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1' },
  litellm: { baseUrl: 'http://127.0.0.1:4000/v1' },
  vllm: { baseUrl: 'http://127.0.0.1:8000/v1' },
  llamacpp: { baseUrl: 'http://127.0.0.1:8080/v1' },
  'openai-compatible': { baseUrl: 'http://127.0.0.1:8000/v1' },
  openai: { baseUrl: 'https://api.openai.com/v1' },
};

/** 接続先種別の表示名(選択肢の並び順も兼ねる) */
export const PROVIDER_LABELS: Record<LlmProvider, string> = {
  ollama: 'Ollama',
  litellm: 'LiteLLM',
  vllm: 'vLLM',
  llamacpp: 'llama.cpp',
  'openai-compatible': 'OpenAI 互換',
  openai: 'OpenAI',
};

/** API 形式の表示名 */
export const API_FORMAT_LABELS: Record<ApiFormat, string> = {
  responses: 'Responses API(/v1/responses)',
  'chat-completions': 'Chat Completions API(/v1/chat/completions)',
  'anthropic-messages': 'Anthropic Messages API(/v1/messages)',
  gemini: 'Gemini API(/v1beta/models/…)',
};

/** 設定の検証の誤り(欄ごと) */
export interface FormErrors {
  provider?: string;
  apiKey?: string;
  /** 軽量モデル(ガードレール・要約)の API キー */
  lightApiKey?: string;
}

export { fromLines, toLines } from '../../core/util';

@Component({
  selector: 'app-admin-settings',
  imports: [FormsModule, FormatRulesComponent, ProviderModelsComponent],
  templateUrl: './admin-settings.component.html',
  styleUrl: './admin-settings.component.css',
})
export class AdminSettingsComponent {
  readonly adminGuide = guideUrl('admin');
  private readonly admin = inject(AdminService);
  readonly form = signal<AppSettings | null>(null);
  readonly layouts = LAYOUT_ORDER;
  readonly layoutInfo = LAYOUT_INFO;
  readonly allowMock = signal(false);
  /** 実行方式の情報(バックエンドの対応表) */
  readonly runners = signal<RunnerInfo[]>([]);
  /** 実行方式の選択肢(モックは許可されているときだけ) */
  readonly runnerOptions = computed(() => this.runners().filter((r) => r.id !== 'mock' || this.allowMock()));
  readonly providers = Object.keys(PROVIDER_LABELS) as LlmProvider[];
  readonly providerLabel = (p: LlmProvider): string => PROVIDER_LABELS[p];
  readonly error = signal('');
  readonly message = signal('');
  readonly testResult = signal<Record<string, string>>({});
  /** 表示形式の規則(行の並べ替えのため form とは別に持つ) */
  readonly formatRules = signal<FormatRule[]>([]);
  readonly ruleErrors = signal<Record<number, string>>({});
  lists: Record<ListField, string> = { blockedPatterns: '', blockedExamples: '', allowedExtensions: '', systems: '' };

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      const res = await this.admin.settings();
      this.form.set(res.settings);
      this.allowMock.set(res.allowMockAgent);
      this.runners.set(res.runners);
      this.formatRules.set(structuredClone(res.settings.app.formatRules));
      this.lists = {
        blockedPatterns: toLines(res.settings.guardrail.blockedPatterns),
        blockedExamples: toLines(res.settings.guardrail.blockedExamples),
        allowedExtensions: toLines(res.settings.files.allowedExtensions),
        systems: toLines(res.settings.app.systems),
      };
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async save(): Promise<void> {
    const f = this.form() as AppSettings;
    if (!this.canSave(f)) return;
    this.error.set('');
    this.message.set('');
    this.ruleErrors.set({});
    try {
      const saved = await this.admin.saveSettings(this.payload(f));
      this.form.set(saved);
      this.formatRules.set(structuredClone(saved.app.formatRules));
      this.message.set('設定を保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
      if (e instanceof HttpErrorResponse) this.ruleErrors.set(ruleErrors((e.error as { error?: { details?: [] } } | null)?.error?.details));
    }
  }

  /**
   * 送る形の設定(行ごとの欄を配列に戻したもの)を作る。保存と接続テストで使う。
   *
   * @param f - 編集中の設定
   * @returns 送る設定
   */
  private payload(f: AppSettings): AppSettings {
    // この画面で編集しない項目は送らない(開いている間にほかの画面で保存した内容を、古い値で上書きしない)
    const app: Partial<AppSettings['app']> = {
      ...f.app,
      systems: fromLines(this.lists.systems),
      formatRules: this.formatRules().map((r) => ({ ...r, value: r.value.trim() })),
    };
    delete app.glossary;
    delete app.systemKnowledge;
    return {
      ...f,
      guardrail: { ...f.guardrail, blockedPatterns: fromLines(this.lists.blockedPatterns), blockedExamples: fromLines(this.lists.blockedExamples) },
      files: { ...f.files, allowedExtensions: fromLines(this.lists.allowedExtensions) },
      app: app as AppSettings['app'],
    };
  }

  defaultBaseUrl(provider: LlmProvider): string {
    return PROVIDER_DEFAULTS[provider].baseUrl;
  }

  /**
   * 選んだ実行方式の情報を返す。
   *
   * @param f - 編集中の設定
   * @returns 実行方式の情報(対応表がまだないときは undefined)
   */
  runnerInfo(f: AppSettings): RunnerInfo | undefined {
    return this.runners().find((r) => r.id === f.agent.runner);
  }

  /**
   * 実行方式の選択肢の文言を返す。
   *
   * @param r - 実行方式の情報
   * @returns 文言(例: `original-agent(CLI 不要)`)
   */
  runnerOptionLabel(r: RunnerInfo): string {
    if (r.id === 'mock') return 'モック(テスト用)';
    return r.pathKey ? r.label : `${r.label}(CLI 不要)`;
  }

  /**
   * 選んだ実行方式とディレクトリ構成で、何がどこに置かれ、使われるかを返す。
   *
   * @param info - 実行方式の情報
   * @param layout - ディレクトリ構成
   * @returns 表の行と、サブエージェント・フックが使われないときの説明
   */
  harnessUse(info: RunnerInfo, layout: AgentConfigLayout): { rows: { kind: string; dir: string; used: boolean }[]; note: string } {
    const l = this.layoutInfo[layout];
    const used = info.extras === 'any-layout' || (info.extras === 'same-layout' && l.runner === info.id);
    const rows = [
      { kind: '指示ファイル', dir: info.instructions ?? '', used: true },
      { kind: 'SKILL', dir: `${info.skillsDir}/`, used: true },
      { kind: 'サブエージェント', dir: info.extras === 'none' ? '' : `${l.agentsDir}/`, used },
      { kind: 'フック', dir: info.extras === 'none' ? '' : `${l.hooksDir}/`, used },
    ];
    let note = '';
    if (info.extras === 'none') note = `${info.label} では、サブエージェントとフックを使いません。`;
    else if (!used) {
      const match = this.layouts.find((x) => this.layoutInfo[x].runner === info.id) as AgentConfigLayout;
      note = `サブエージェントとフックは、ディレクトリ構成を「${this.layoutInfo[match].label}」にすると使われます。`;
    }
    return { rows, note };
  }

  /**
   * 実行方式で使える接続先種別かを返す。
   *
   * @param f - 編集中の設定
   * @param provider - 接続先種別
   * @returns 使えるとき true(対応表がまだないときも true)
   */
  providerUsable(f: AppSettings, provider: LlmProvider): boolean {
    const info = this.runnerInfo(f);
    return !info || provider in info.providers;
  }

  /**
   * 選んだ実行方式と接続先種別から決まる API 形式の表示名を返す。
   *
   * @param f - 編集中の設定
   * @returns 表示名(使えない組み合わせのときは空)
   */
  apiFormatLabel(f: AppSettings): string {
    const format = this.runnerInfo(f)?.providers[f.llm.provider];
    return format ? API_FORMAT_LABELS[format] : '';
  }

  /**
   * 設定の誤りを欄ごとに返す(サーバも同じ検証をする)。
   *
   * @param f - 編集中の設定
   * @returns 誤りのある欄とその文言
   */
  formErrors(f: AppSettings): FormErrors {
    const errors: FormErrors = {};
    const info = this.runnerInfo(f);
    if (info && !(f.llm.provider in info.providers)) {
      const usable = (Object.keys(info.providers) as LlmProvider[]).map((p) => PROVIDER_LABELS[p]).join('・');
      errors.provider = `${info.label} で使える接続先種別は ${usable} です`;
    }
    // 保存済みのキーは伏せ字のまま入っているため、空でなければ通る
    if (f.llm.provider === 'openai' && !f.llm.apiKey.trim()) errors.apiKey = 'OpenAI では API キーが必要です';
    if (f.lightModel.provider === 'openai' && !f.lightModel.apiKey.trim()) errors.lightApiKey = 'OpenAI では API キーが必要です';
    return errors;
  }

  /**
   * 保存できるかを返す。
   *
   * @param f - 編集中の設定
   * @returns 誤りがなければ true
   */
  canSave(f: AppSettings): boolean {
    return Object.keys(this.formErrors(f)).length === 0;
  }

  /**
   * 接続先種別を変えたら、ベース URL が空か他の種別の既定値なら置き換える(API 形式は実行方式と接続先種別からサーバが決める)。
   *
   * @param f - 編集中の設定(この関数が書き換える)
   * @param provider - 選んだ接続先種別
   */
  onProviderChange(f: AppSettings, provider: LlmProvider): void {
    const known = Object.values(PROVIDER_DEFAULTS).map((d) => d.baseUrl);
    f.llm.provider = provider;
    if (!f.llm.baseUrl.trim() || known.includes(f.llm.baseUrl.trim())) f.llm.baseUrl = PROVIDER_DEFAULTS[provider].baseUrl;
  }

  /**
   * 軽量モデルの接続先種別を変えたら、ベース URL が空か他の種別の既定値なら置き換える。
   *
   * @param f - 編集中の設定(この関数が書き換える)
   * @param provider - 選んだ接続先種別
   */
  onLightProviderChange(f: AppSettings, provider: LlmProvider): void {
    const known = Object.values(PROVIDER_DEFAULTS).map((d) => d.baseUrl);
    f.lightModel.provider = provider;
    if (!f.lightModel.baseUrl.trim() || known.includes(f.lightModel.baseUrl.trim())) f.lightModel.baseUrl = PROVIDER_DEFAULTS[provider].baseUrl;
  }

  /**
   * 接続テストをする。保存していない編集中の値(接続先・モデル・API キー)で確かめる。
   *
   * @param target - 確かめる対象
   */
  async test(target: 'llm' | 'embedding' | 'summary'): Promise<void> {
    const f = this.form() as AppSettings;
    this.testResult.update((r) => ({ ...r, [target]: '確認中…' }));
    try {
      const { agent, llm, lightModel } = this.payload(f);
      const res = await this.admin.testConnection(target, { agent: { runner: agent.runner }, llm, lightModel });
      this.testResult.update((r) => ({ ...r, [target]: `${res.ok ? '✅' : '❌'} ${res.message}` }));
    } catch (e) {
      this.testResult.update((r) => ({ ...r, [target]: `❌ ${errorMessage(e)}` }));
    }
  }
}
