import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { appUrl } from './base-path';
import { readSse } from './sse';
import { readCookie } from './util';
import type { FetchFn } from './chat.service';
import { STRICT_CODEC } from './knowledge.service';
import type {
  AgentVersionComparison,
  AgentVersionFileComparison,
  AgentConfigTree,
  KnowledgeConfigInfo,
  AgentPreview,
  AgentLint,
  AgentTrialEvent,
  AgentTrialRequest,
  ArchiveSkill,
  ArchiveSkipped,
  ConfigChange,
  AgentVersionSummary,
  AgentsMd,
  AppSettings,
  AuditFilter,
  AuditSearchResult,
  AutoProposal,
  NewProposalRejection,
  ProposalRejection,
  AutoProposalSummary,
  FeedbackDetail,
  FeedbackFilter,
  FeedbackStatus,
  FeedbackSummary,
  ProposalResult,
  ProviderModels,
  Role,
  Skill,
  StatsDays,
  RunnerInfo,
  SystemInfo,
  UsageStats,
  User,
  EvalCase,
  EvalCaseInput,
  EvalRun,
  EvalRunSummary,
} from './models';

/** 接続テストで送る、編集中の設定(関係するセクションだけ) */
export interface ConnectionDraft {
  agent?: Partial<AppSettings['agent']>;
  llm?: Partial<AppSettings['llm']>;
  lightModel?: Partial<AppSettings['lightModel']>;
}

/** 設定の更新。セクションごとに、変えるキーだけを送れる */
export type SettingsPatch = { [K in keyof AppSettings]?: Partial<AppSettings[K]> };

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);
  // 試し実行の SSE を読むための fetch(テストで差し替える)
  fetchFn: FetchFn = (...args) => fetch(...args);

  async users(): Promise<User[]> {
    return (await firstValueFrom(this.http.get<{ users: User[] }>('/api/admin/users'))).users;
  }
  async createUser(body: { username: string; displayName: string; password: string; role: Role }): Promise<User> {
    return (await firstValueFrom(this.http.post<{ user: User }>('/api/admin/users', body))).user;
  }
  async updateUser(id: number, patch: { displayName?: string; role?: Role; isActive?: boolean }): Promise<User> {
    return (await firstValueFrom(this.http.patch<{ user: User }>(`/api/admin/users/${id}`, patch))).user;
  }
  async resetPassword(id: number, password: string): Promise<void> {
    await firstValueFrom(this.http.post(`/api/admin/users/${id}/password`, { password }));
  }
  async deleteUser(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/users/${id}`));
  }

  async settings(): Promise<{ settings: AppSettings; allowMockAgent: boolean; runners: RunnerInfo[] }> {
    return firstValueFrom(this.http.get<{ settings: AppSettings; allowMockAgent: boolean; runners: RunnerInfo[] }>('/api/admin/settings'));
  }
  async saveSettings(patch: SettingsPatch): Promise<AppSettings> {
    return (await firstValueFrom(this.http.put<{ settings: AppSettings }>('/api/admin/settings', patch))).settings;
  }
  /**
   * 接続テストをする。settings を渡すと、保存していない編集中の値で確かめる。
   *
   * @param target - 確かめる対象
   * @param settings - 編集中の設定(省略すると保存済みの設定)
   * @returns 結果
   */
  async testConnection(target: 'llm' | 'embedding' | 'summary', settings?: ConnectionDraft): Promise<{ ok: boolean; message: string }> {
    return firstValueFrom(this.http.post<{ ok: boolean; message: string }>('/api/admin/settings/test', settings ? { target, settings } : { target }));
  }

  /**
   * 保存済みの AI 接続先からモデルの一覧を取得する。
   *
   * @returns 成功ならモデル ID の一覧、失敗なら理由
   */
  async providerModels(): Promise<ProviderModels> {
    return firstValueFrom(this.http.get<ProviderModels>('/api/admin/llm/models'));
  }
  async agentsMd(): Promise<AgentsMd> {
    return firstValueFrom(this.http.get<AgentsMd>('/api/admin/agents-md'));
  }
  /**
   * 設定から組み立てた AGENTS.md を取得する。保存はしない。
   *
   * @returns 自動生成した AGENTS.md の内容
   */
  async generatedAgentsMd(): Promise<string> {
    return (await firstValueFrom(this.http.get<{ content: string }>('/api/admin/agents-md/generated'))).content;
  }
  async saveAgentsMd(content: string): Promise<void> {
    await firstValueFrom(this.http.put('/api/admin/agents-md', { content }));
  }

  async skills(): Promise<Skill[]> {
    return (await firstValueFrom(this.http.get<{ skills: Skill[] }>('/api/admin/skills'))).skills;
  }
  async createSkill(name: string, description: string): Promise<Skill[]> {
    return (await firstValueFrom(this.http.post<{ skills: Skill[] }>('/api/admin/skills', { name, description }))).skills;
  }
  async deleteSkill(name: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/skills/${name}`));
  }
  async skillFile(name: string, path: string): Promise<string> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    return (await firstValueFrom(this.http.get<{ content: string }>(`/api/admin/skills/${name}/files`, { params }))).content;
  }
  async saveSkillFile(name: string, path: string, content: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.put(`/api/admin/skills/${name}/files`, { content }, { params }));
  }
  /**
   * SKILL に新しいファイルを空で作る(既にあれば、サーバが 409 で拒否する)。
   *
   * @param name - SKILL の名前
   * @param path - SKILL のディレクトリからの相対パス
   */
  async createSkillFile(name: string, path: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.post(`/api/admin/skills/${name}/files`, {}, { params }));
  }
  async deleteSkillFile(name: string, path: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.delete(`/api/admin/skills/${name}/files`, { params }));
  }

  /**
   * フィードバックを新しい順に取得する。
   *
   * @param f - 絞り込みとページ(指定のない項目は送らない)
   * @returns 該当するフィードバックと、絞り込みに該当する件数
   */
  async feedback(f: FeedbackFilter = {}): Promise<{ items: FeedbackSummary[]; total: number }> {
    let params = new HttpParams();
    if (f.rating) params = params.set('rating', f.rating);
    if (f.status) params = params.set('status', f.status);
    if (f.hasMemo) params = params.set('hasMemo', 'true');
    if (f.limit !== undefined) params = params.set('limit', f.limit);
    if (f.offset !== undefined) params = params.set('offset', f.offset);
    return firstValueFrom(this.http.get<{ items: FeedbackSummary[]; total: number }>('/api/admin/feedback', { params }));
  }
  async feedbackDetail(id: number): Promise<FeedbackDetail> {
    return (await firstValueFrom(this.http.get<{ feedback: FeedbackDetail }>(`/api/admin/feedback/${id}`))).feedback;
  }
  async setFeedbackStatus(ids: number[], status: FeedbackStatus): Promise<number> {
    return (await firstValueFrom(this.http.patch<{ updated: number }>('/api/admin/feedback', { ids, status }))).updated;
  }
  /**
   * AGENT 設定の版を新しい順に取得する。
   *
   * @param limit - 件数
   * @param offset - 飛ばす件数
   * @param path - 指定すると、このファイルを変えた版だけにする
   * @returns 版と版の総数(絞ったときは絞った数)
   */
  async agentHistory(limit: number, offset: number, path?: string): Promise<{ items: AgentVersionSummary[]; total: number }> {
    let params = new HttpParams({ encoder: STRICT_CODEC }).set('limit', limit).set('offset', offset);
    if (path !== undefined) params = params.set('path', path);
    return firstValueFrom(this.http.get<{ items: AgentVersionSummary[]; total: number }>('/api/admin/agent-history', { params }));
  }
  /**
   * 版のファイルと、直前の版の同じファイルの内容を取得する。
   *
   * @param id - 版の ID
   * @param path - ファイルのパス
   * @returns 直前の版の内容とこの版の内容(ないほうは null)
   */
  async agentHistoryFile(id: number, path: string): Promise<{ before: string | null; after: string | null }> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    return firstValueFrom(this.http.get<{ path: string; before: string | null; after: string | null }>(`/api/admin/agent-history/${id}/file`, { params }));
  }
  /**
   * 2 つの版の間に変わったファイルを取得する(ID の小さい版から大きい版への違い)。
   *
   * @param a - 版の ID
   * @param b - もう 1 つの版の ID
   * @returns 古い版・新しい版の ID と、追加・変更・削除されたファイル
   */
  async agentHistoryCompare(a: number, b: number): Promise<AgentVersionComparison> {
    const params = new HttpParams().set('a', a).set('b', b);
    return firstValueFrom(this.http.get<AgentVersionComparison>('/api/admin/agent-history/compare', { params }));
  }
  /**
   * 2 つの版のファイルの内容を取得する。
   *
   * @param a - 版の ID
   * @param b - もう 1 つの版の ID
   * @param path - ファイルのパス
   * @returns 古い版・新しい版の ID と、それぞれの内容(ないほうは null)
   */
  async agentHistoryCompareFile(a: number, b: number, path: string): Promise<AgentVersionFileComparison> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('a', a).set('b', b).set('path', path);
    return firstValueFrom(this.http.get<AgentVersionFileComparison>('/api/admin/agent-history/compare/file', { params }));
  }
  /**
   * AGENT 設定の全体、1 つのファイル、または 1 つの SKILL を版の内容に戻す。
   *
   * @param id - 戻す版の ID
   * @param base - 前提にしている最新の版の ID
   * @param scope - 戻す範囲(省略時は全体)
   * @param scope.path - 戻すファイル(構成のパス)
   * @param scope.skill - 戻す SKILL の名前
   * @returns 戻したことを残した版の ID(何も変わらなければ null)
   */
  async restoreAgentVersion(id: number, base: number, scope: { path?: string; skill?: string } = {}): Promise<number | null> {
    const body = { base, ...scope };
    return (await firstValueFrom(this.http.post<{ version: number | null }>(`/api/admin/agent-history/${id}/restore`, body))).version;
  }
  /**
   * 溜めた変更(編集・新しいファイル・名前の変更・削除)をまとめて 1 つの版として保存する。
   *
   * @param base - 前提にしている最新の版の ID
   * @param changes - 変更(構成のパス)
   * @param note - 版のメモ(空なら付けない)
   * @returns 残した版の ID(何も変わらなければ null)
   */
  async commitAgentConfig(base: number, changes: ConfigChange[], note: string): Promise<number | null> {
    const body = { base, changes, ...(note.trim() ? { note } : {}) };
    return (await firstValueFrom(this.http.post<{ version: number | null }>('/api/admin/agent-config/commit', body))).version;
  }
  /**
   * SKILL の zip をダウンロードするリンク(保存済みの内容)。
   *
   * @param skill - SKILL の名前(省略ですべて)
   * @returns リンク
   */
  agentConfigExportUrl(skill?: string): string {
    return appUrl(skill ? `/api/admin/agent-config/export?skill=${encodeURIComponent(skill)}` : '/api/admin/agent-config/export');
  }
  /**
   * zip の SKILL を読む(何も保存しない)。
   *
   * @param file - zip のファイル
   * @returns 取り込む SKILL と、取り込まないもの
   */
  async importSkills(file: File): Promise<{ skills: ArchiveSkill[]; skipped: ArchiveSkipped[] }> {
    const form = new FormData();
    form.append('file', file, file.name);
    return firstValueFrom(this.http.post<{ skills: ArchiveSkill[]; skipped: ArchiveSkipped[] }>('/api/admin/agent-config/import', form));
  }
  /**
   * 版のメモを保存する(空なら消す)。
   *
   * @param id - 版の ID
   * @param note - メモ
   * @returns 保存したメモ(消したら null)
   */
  async setAgentVersionNote(id: number, note: string): Promise<string | null> {
    return (await firstValueFrom(this.http.put<{ note: string | null }>(`/api/admin/agent-history/${id}/note`, { note }))).note;
  }
  /**
   * AGENT 設定の試し実行を送り、経過と結果の SSE イベントを受け取る。
   *
   * @param req - 質問・モデル・対象システム・重ねる編集中の変更
   * @param onEvent - イベントを受け取るたびに呼ばれる関数
   * @param signal - 中止の合図
   * @throws Error 実行を始める前に拒否されたとき(入力の誤り・実行中の重複など。サーバのエラーの文言)
   */
  async agentTrial(req: AgentTrialRequest, onEvent: (e: AgentTrialEvent) => void, signal: AbortSignal): Promise<void> {
    const res = await this.fetchFn(appUrl('/api/admin/agent-config/trial'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': readCookie('XSRF-TOKEN') ?? '' },
      body: JSON.stringify(req),
      signal,
    });
    if (!res.ok || !res.body) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(body?.error?.message ?? `試し実行に失敗しました (${res.status})`);
    }
    await readSse(res.body, (event, data) => {
      if (event !== 'done') onEvent(data as AgentTrialEvent);
    });
  }

  /**
   * 編集中の AGENT 設定のファイルを、AI に渡るときの姿(プレースホルダを置き換えたもの)にする。保存はしない。
   *
   * @param path - 構成のパス
   * @param content - 編集欄の内容
   * @returns 置き換えた内容と、置き換えられなかった番号・渡す / 渡さない SKILL
   */
  async agentPreview(path: string, content: string): Promise<AgentPreview> {
    return firstValueFrom(this.http.post<AgentPreview>('/api/admin/agent-config/preview', { path, content }));
  }

  async agentLint(path: string, content: string): Promise<AgentLint> {
    return firstValueFrom(this.http.post<AgentLint>('/api/admin/agent-config/lint', { path, content }));
  }

  async agentConfigTree(): Promise<AgentConfigTree> {
    return firstValueFrom(this.http.get<AgentConfigTree>('/api/admin/agent-config/tree'));
  }
  /**
   * 1 つのナレッジの設定の一覧。
   *
   * @param name - ナレッジの名前
   * @returns 設定の一覧
   */
  async knowledgeConfig(name: string): Promise<KnowledgeConfigInfo> {
    return firstValueFrom(this.http.get<KnowledgeConfigInfo>(`/api/admin/knowledge-config/${encodeURIComponent(name)}`));
  }

  /**
   * AGENT 設定のファイルを読む。
   *
   * @param path - 構成のパス
   * @returns 内容と、指示ファイルなら設定されていない番号のプレースホルダの環境変数の名前
   */
  async agentConfigFile(path: string): Promise<{ content: string }> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    return firstValueFrom(this.http.get<{ content: string }>('/api/admin/agent-config/file', { params }));
  }
  /**
   * AGENT 設定のファイルを保存する。
   *
   * @param path - 構成のパス
   * @param content - 内容
   */
  async saveAgentConfigFile(path: string, content: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.put('/api/admin/agent-config/file', { content }, { params }));
  }
  /**
   * SKILL の中に新しいファイルを空で作る(既にあれば、サーバが 409 で拒否する)。
   *
   * @param path - 構成のパス
   */
  async createAgentConfigFile(path: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.post('/api/admin/agent-config/file', {}, { params }));
  }
  /**
   * SKILL の中のファイルを削除する。
   *
   * @param path - 構成のパス
   */
  async deleteAgentConfigFile(path: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.delete('/api/admin/agent-config/file', { params }));
  }
  /**
   * SKILL・SKILL の中のフォルダ・ファイルの名前を変える。
   *
   * @param from - 今の構成のパス
   * @param to - 新しい構成のパス
   */
  async renameAgentConfig(from: string, to: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/admin/agent-config/rename', { from, to }));
  }

  async evalCases(): Promise<EvalCase[]> {
    return (await firstValueFrom(this.http.get<{ cases: EvalCase[] }>('/api/admin/eval/cases'))).cases;
  }

  async createEvalCase(input: EvalCaseInput): Promise<EvalCase> {
    return (await firstValueFrom(this.http.post<{ case: EvalCase }>('/api/admin/eval/cases', input))).case;
  }

  async updateEvalCase(id: number, input: EvalCaseInput): Promise<EvalCase> {
    return (await firstValueFrom(this.http.put<{ case: EvalCase }>(`/api/admin/eval/cases/${id}`, input))).case;
  }

  async deleteEvalCase(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/eval/cases/${id}`));
  }

  async evalRuns(): Promise<EvalRunSummary[]> {
    return (await firstValueFrom(this.http.get<{ runs: EvalRunSummary[] }>('/api/admin/eval/runs'))).runs;
  }

  async evalRun(id: number): Promise<EvalRun> {
    return (await firstValueFrom(this.http.get<{ run: EvalRun }>(`/api/admin/eval/runs/${id}`))).run;
  }

  /**
   * 確認用の質問をまとめて実行し始める(実行は応答の後も続く)。
   *
   * @param model - 選択可能なモデル。null は既定
   * @returns 作った実行の概要
   */
  async startEvalRun(model: string | null): Promise<EvalRunSummary> {
    return (await firstValueFrom(this.http.post<{ run: EvalRunSummary }>('/api/admin/eval/runs', { model }))).run;
  }

  async stopEvalRun(id: number): Promise<EvalRunSummary> {
    return (await firstValueFrom(this.http.post<{ run: EvalRunSummary }>(`/api/admin/eval/runs/${id}/stop`, {}))).run;
  }
  /**
   * 利用状況の統計を取得する。
   *
   * @param days - 期間(直近の日数)
   * @param tz - 時差(分。`Date#getTimezoneOffset()` の値)
   * @returns 統計
   */
  async stats(days: StatsDays, tz: number): Promise<UsageStats> {
    const params = new HttpParams().set('days', days).set('tz', tz);
    return (await firstValueFrom(this.http.get<{ stats: UsageStats }>('/api/admin/stats', { params }))).stats;
  }
  async deleteFeedback(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/feedback/${id}`));
  }
  /**
   * 選んだフィードバックから AGENTS.md・SKILL の改善案を作る(保存はしない)。
   *
   * @param ids - フィードバックの ID(1〜20 件)
   * @param model - 使うモデル(null は既定のモデル)
   * @returns 改善案
   */
  async proposals(ids: number[], model: string | null): Promise<ProposalResult> {
    return (await firstValueFrom(this.http.post<{ proposal: ProposalResult }>('/api/admin/feedback/proposals', { ids, model }))).proposal;
  }

  /**
   * 自動で作った改善案を新しい順に取得する。
   *
   * @returns 一覧
   */
  async autoProposals(): Promise<AutoProposalSummary[]> {
    return (await firstValueFrom(this.http.get<{ items: AutoProposalSummary[] }>('/api/admin/feedback/auto-proposals'))).items;
  }

  /**
   * 自動で作った改善案を 1 件取得する。
   *
   * @param id - 改善案の ID
   * @returns 改善案
   */
  async autoProposal(id: number): Promise<AutoProposal> {
    return (await firstValueFrom(this.http.get<{ item: AutoProposal }>(`/api/admin/feedback/auto-proposals/${id}`))).item;
  }

  /**
   * 理由を付けて採用しなかった改善案を新しい順に取得する。
   *
   * @returns 一覧
   */
  async rejections(): Promise<ProposalRejection[]> {
    return (await firstValueFrom(this.http.get<{ items: ProposalRejection[] }>('/api/admin/feedback/rejections'))).items;
  }

  /**
   * 改善案を採用しない理由を記録する。
   *
   * @param input - 理由と、改善案の要約・変更
   */
  async addRejection(input: NewProposalRejection): Promise<void> {
    await firstValueFrom(this.http.post('/api/admin/feedback/rejections', input));
  }

  /**
   * 記録を削除する(以後の改善案に使わない)。
   *
   * @param id - 記録の ID
   */
  async deleteRejection(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/feedback/rejections/${id}`));
  }

  async auditLogs(filter: AuditFilter = {}, limit = 200): Promise<AuditSearchResult> {
    let params = new HttpParams().set('limit', limit);
    for (const [k, v] of Object.entries(filter)) if (v) params = params.set(k, v);
    return firstValueFrom(this.http.get<AuditSearchResult>('/api/admin/audit-logs', { params }));
  }
  async system(): Promise<SystemInfo> {
    return firstValueFrom(this.http.get<SystemInfo>('/api/admin/system'));
  }
  async cleanup(): Promise<{ files: number; runs: number }> {
    return firstValueFrom(this.http.post<{ files: number; runs: number }>('/api/admin/cleanup', {}));
  }

  /**
   * 管理者向けのガイド(Markdown)を読む。
   *
   * @param id - ガイドの種類
   * @returns 本文
   */
  async guide(id: 'harness' | 'admin'): Promise<string> {
    return (await firstValueFrom(this.http.get<{ content: string }>(`/api/admin/docs/${id}`))).content;
  }
}
