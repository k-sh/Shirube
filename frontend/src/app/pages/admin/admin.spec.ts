import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { AppConfig, AppSettings, KnowledgeBaseInfo, Skill, User } from '../../core/models';
import { AdminAgentsComponent } from './admin-agents.component';
import { AdminAuditComponent } from './admin-audit.component';
import { AdminSettingsComponent, fromLines, PROVIDER_DEFAULTS, toLines } from './admin-settings.component';
import { AdminSkillsComponent } from './admin-skills.component';
import { AdminUsersComponent } from './admin-users.component';
import { FormatRulesComponent, ruleErrors } from './format-rules.component';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminPage } from './admin.page';
import { AdminHarnessComponent } from './admin-harness.component';
import { HISTORY_PAGE } from './admin-history.component';
import { FileHistoryComponent } from './file-history.component';
import { By } from '@angular/platform-browser';
import { MAX_SELECTABLE_MODELS, MODEL_NAME_MAX_LENGTH, ProviderModelsComponent } from './provider-models.component';

const user = (id: number, username: string, extra: Partial<User> = {}): User => ({
  id,
  username,
  displayName: username.toUpperCase(),
  role: 'user',
  isActive: true,
  createdAt: '',
  ...extra,
});

const settings = (): AppSettings => ({
  llm: { provider: 'ollama', baseUrl: 'http://x/v1', apiKey: '', model: 'm', models: ['m2'], wireApi: 'responses', maxConcurrent: 2, timeoutSec: 300 },
  lightModel: { baseUrl: 'http://x/v1', apiKey: '', embeddingModel: 'e', summaryModel: '' },
  agent: { runner: 'codex', configLayout: 'codex', codexPath: 'codex', sandbox: 'workspace-write', extraConfigToml: '' },
  history: { compressThreshold: 10, keepRecent: 4, maxSummaryChars: 1500, maxCharsPerMessage: 4000 },
  guardrail: {
    enabled: true,
    maxQuestionChars: 4000,
    blockedPatterns: ['a', 'b'],
    useEmbedding: true,
    blockedExamples: ['ex'],
    similarityThreshold: 0.85,
    failMode: 'open',
    blockMessage: 'no',
  },
  files: { retentionDays: 7, maxUploadMb: 20, allowedExtensions: ['.txt'], cleanupIntervalMin: 60 },
  app: { title: 'T', welcomeMessage: 'W', systems: ['sys1', 'sys2'], formatRules: [{ type: 'ext', value: '.ddl', format: 'sql' }] },
});

const skill = (name: string, extra: Partial<Skill> = {}): Skill => ({
  name,
  description: 'd',
  files: ['SKILL.md', 'ref.md'],
  knowledge: [],
  missingVars: [],
  ...extra,
});

const kbInfo = (index: number, name: string | null, originalsDir: string | null): KnowledgeBaseInfo => ({
  index,
  name,
  nameVar: name ? `KNOWLEDGE_NAME${index}` : null,
  dir: `/k${index}`,
  dirVar: name ? `KNOWLEDGE_DIR${index}` : 'KNOWLEDGE_DIR',
  originalsDir,
  originalsVar: name ? `ORIGINALS_DIR${index}` : 'ORIGINALS_DIR',
  placeholder: `{{KNOWLEDGE_DIR${index}}}`,
  workspacePath: name ? `knowledge/${name}/` : 'knowledge/',
});

const systemInfo = (knowledgeBases: KnowledgeBaseInfo[]) => ({ knowledgeBases, codexHome: '/c', runningAgents: 0, waitingAgents: 0, nodeVersion: 'v22' });

describe('管理画面', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  let config: ReturnType<typeof signal<AppConfig>>;
  beforeEach(() => {
    config = signal<AppConfig>({ title: 'T', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [], knowledge: { names: ['sys1', 'sys2'], nested: true } });
    admin = {
      users: vi.fn().mockResolvedValue([user(1, 'admin', { role: 'admin' }), user(2, 'bob')]),
      createUser: vi.fn().mockResolvedValue({}),
      updateUser: vi.fn().mockResolvedValue({}),
      resetPassword: vi.fn().mockResolvedValue(undefined),
      deleteUser: vi.fn().mockResolvedValue(undefined),
      settings: vi.fn().mockResolvedValue({ settings: settings(), allowMockAgent: true }),
      saveSettings: vi.fn(async (s: AppSettings) => s),
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: '接続成功' }),
      providerModels: vi.fn().mockResolvedValue({ ok: true, models: ['m', 'm2', 'llama3', 'Qwen2'], truncated: false }),
      agentsMd: vi.fn().mockResolvedValue({ content: '# AGENTS', missingVars: [] }),
      saveAgentsMd: vi.fn().mockResolvedValue(undefined),
      generatedAgentsMd: vi.fn().mockResolvedValue('# 生成'),
      skills: vi.fn().mockResolvedValue([skill('ks')]),
      createSkill: vi.fn().mockResolvedValue([]),
      deleteSkill: vi.fn().mockResolvedValue(undefined),
      skillFile: vi.fn().mockResolvedValue('content'),
      saveSkillFile: vi.fn().mockResolvedValue(undefined),
      createSkillFile: vi.fn().mockResolvedValue(undefined),
      deleteSkillFile: vi.fn().mockResolvedValue(undefined),
      auditLogs: vi.fn().mockResolvedValue([
        { id: 1, user_id: 1, username: 'admin', action: 'login', detail: null, created_at: '2026-01-01T00:00:00Z' },
        { id: 2, user_id: null, username: null, action: 'cleanup', detail: '{}', created_at: '2026-01-01T00:00:00Z' },
      ]),
      system: vi.fn().mockResolvedValue(systemInfo([kbInfo(1, 'sys1', '/o1'), kbInfo(3, 'sys2', null)])),
      cleanup: vi.fn().mockResolvedValue({ files: 2, runs: 1 }),
      feedback: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      stats: vi.fn().mockResolvedValue(null),
      agentHistory: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: AuthService, useValue: { user: signal(user(1, 'admin', { role: 'admin' })), config } },
        { provide: ChatService, useValue: { models: vi.fn().mockResolvedValue({ models: ['m'], defaultModel: 'm' }) } },
      ],
    });
  });

  async function create<T>(cls: Type<T>) {
    const f = TestBed.createComponent(cls);
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  it('AdminPage: タブ切替', async () => {
    const { c, f, el } = await create(AdminPage);
    expect(el.querySelector('app-admin-users')).not.toBeNull();
    for (const t of ['settings', 'harness', 'stats', 'audit'] as const) {
      c.tab.set(t);
      await f.whenStable();
      expect(el.querySelector(`app-admin-${t}`)).not.toBeNull();
    }
    expect([...el.querySelectorAll('.tabs [role=tab]')].map((b) => b.textContent?.trim())).toEqual([
      'アカウント',
      '設定',
      'ハーネス設計',
      '統計',
      '監査ログ / システム',
    ]);
    (el.querySelector('[data-testid=tab-users]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(c.tab()).toBe('users');
  });

  it('AdminHarnessComponent: サブタブで AGENTS.md・SKILL・変更履歴・フィードバックを切り替える', async () => {
    const { c, f, el } = await create(AdminHarnessComponent);
    expect([...el.querySelectorAll('.subtabs [role=tab]')].map((b) => b.textContent?.trim())).toEqual([
      'AGENTS.md',
      'SKILL',
      '変更履歴',
      'フィードバック・改善案',
    ]);
    expect(el.querySelector('app-admin-agents')).not.toBeNull();
    for (const t of ['skills', 'history', 'feedback'] as const) {
      (el.querySelector(`[data-testid=tab-${t}]`) as HTMLButtonElement).click();
      await f.whenStable();
      expect(el.querySelector(`app-admin-${t}`)).not.toBeNull();
      expect(el.querySelector(`[data-testid=tab-${t}]`)?.getAttribute('aria-selected')).toBe('true');
    }
    c.tab.set('agents');
    await f.whenStable();
    expect(el.querySelector('app-admin-agents')).not.toBeNull();
  });

  describe('AdminUsersComponent', () => {
    it('一覧(自分は操作不可)・追加・更新・失敗', async () => {
      const { c, f, el } = await create(AdminUsersComponent);
      expect(el.querySelectorAll('tbody tr').length).toBe(2);
      expect((el.querySelector('tr[data-username=admin] [data-testid=user-delete]') as HTMLButtonElement).disabled).toBe(true);
      c.form = { username: 'new', displayName: 'N', password: 'password1', role: 'admin' };
      await c.create();
      expect(admin['createUser']).toHaveBeenCalledWith({ username: 'new', displayName: 'N', password: 'password1', role: 'admin' });
      expect(c.form.username).toBe('');
      expect(c.message()).toBe('アカウントを追加しました');
      await c.update(c.users()[1], { role: 'admin' });
      expect(admin['updateUser']).toHaveBeenCalledWith(2, { role: 'admin' });
      admin['createUser'].mockRejectedValue(new Error('重複'));
      await c.create();
      expect(c.error()).toBe('重複');
      await f.whenStable();
      expect(el.querySelector('[data-testid=admin-error]')?.textContent).toContain('重複');
    });

    it('パスワード再設定・削除(キャンセル含む)', async () => {
      const { c, f, el } = await create(AdminUsersComponent);
      // 再設定は伏せ字の入力欄と確認入力で行う(キャンセルでは送らない)
      c.resetPassword(c.users()[1]);
      await f.whenStable();
      const form = el.querySelector('[data-testid=reset-form]') as HTMLElement;
      expect(form.textContent).toContain('bob のパスワード再設定');
      expect((el.querySelector('[data-testid=reset-password]') as HTMLInputElement).type).toBe('password');
      (el.querySelector('[data-testid=reset-cancel]') as HTMLButtonElement).click();
      await f.whenStable();
      expect(el.querySelector('[data-testid=reset-form]')).toBeNull();
      c.resetPassword(c.users()[1]);
      c.resetPw = 'newpass12';
      c.resetConfirm = 'newpass13';
      await c.submitReset(c.users()[1]);
      expect(c.error()).toBe('新しいパスワードが一致しません');
      expect(admin['resetPassword']).not.toHaveBeenCalled();
      admin['resetPassword'].mockRejectedValueOnce(new Error('8文字以上'));
      c.resetConfirm = 'newpass12';
      await c.submitReset(c.users()[1]);
      expect(c.error()).toBe('8文字以上');
      expect(c.resetTarget()).not.toBeNull();
      await c.submitReset(c.users()[1]);
      expect(admin['resetPassword']).toHaveBeenLastCalledWith(2, 'newpass12');
      expect(c.message()).toBe('bob のパスワードを再設定しました');
      expect(c.resetTarget()).toBeNull();
      expect(c.resetPw).toBe('');
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await c.remove(c.users()[1]);
      expect(admin['deleteUser']).not.toHaveBeenCalled();
      confirmSpy.mockReturnValue(true);
      await c.remove(c.users()[1]);
      expect(admin['deleteUser']).toHaveBeenCalledWith(2);
      confirmSpy.mockRestore();
    });

    it('一覧取得失敗', async () => {
      admin['users'].mockRejectedValue(new Error('403'));
      const { c } = await create(AdminUsersComponent);
      expect(c.error()).toBe('403');
    });
  });

  describe('ProviderModelsComponent(設定タブの AI 接続先のモデルの表)', () => {
    const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid=${id}]`) as HTMLElement;
    const rows = (el: HTMLElement) => [...el.querySelectorAll('[data-testid=provider-model]')] as HTMLElement[];
    const names = (el: HTMLElement) => rows(el).map((r) => r.querySelector('code')!.textContent);
    const statuses = (el: HTMLElement) => rows(el).map((r) => `${r.querySelector('code')!.textContent}:${r.dataset['status']}`);
    const row = (el: HTMLElement, m: string) => rows(el).find((r) => r.querySelector('code')!.textContent === m)!;
    const def = (el: HTMLElement, m: string) => row(el, m).querySelector('[data-testid=provider-model-default]') as HTMLInputElement;
    const sel = (el: HTMLElement, m: string) => row(el, m).querySelector('[data-testid=provider-model-selectable]') as HTMLInputElement;
    const del = (el: HTMLElement, m: string) => row(el, m).querySelector('[data-testid=provider-model-remove]') as HTMLButtonElement | null;
    const statusText = (el: HTMLElement, m: string) => row(el, m).querySelector('[data-testid=provider-model-status]')!.textContent;
    async function opened() {
      const r = await create(AdminSettingsComponent);
      const pm = r.f.debugElement.query(By.directive(ProviderModelsComponent)).componentInstance as ProviderModelsComponent;
      return { ...r, pm };
    }
    async function fetched() {
      const r = await opened();
      q(r.el, 'provider-models-fetch').click();
      await r.f.whenStable();
      return r;
    }
    async function addModel(r: { f: { whenStable(): Promise<unknown> }; el: HTMLElement }, name: string) {
      const input = q(r.el, 'provider-model-new') as HTMLInputElement;
      input.value = name;
      input.dispatchEvent(new Event('input'));
      await r.f.whenStable();
      q(r.el, 'provider-model-add').click();
      await r.f.whenStable();
    }

    it('入力欄はなく、保存済みの既定・選択可能モデルの行を未確認で出す(取得は押したときだけ)', async () => {
      const { el } = await opened();
      expect(q(el, 'llm-model')).toBeNull();
      expect(q(el, 'llm-models')).toBeNull();
      expect(admin['providerModels']).not.toHaveBeenCalled();
      expect(q(el, 'provider-models').textContent).toContain('保存済みの接続先から取得します');
      expect(statuses(el)).toEqual(['m:unknown', 'm2:unknown']);
      expect(def(el, 'm').checked).toBe(true);
      expect(sel(el, 'm').disabled).toBe(true);
      expect(sel(el, 'm2').checked).toBe(true);
      expect(statusText(el, 'm2')).toContain('未確認');
      // 既定の行は削除できず、未確認の行は削除できる
      expect(del(el, 'm')).toBeNull();
      expect(del(el, 'm2')).not.toBeNull();
      expect(q(el, 'provider-models-count').textContent!.trim()).toBe('2 件中 2 件を表示。選択可能 1 / 50 件(既定のモデルを除く)');
    });

    it('取得した行を加え、接続先にある行に印を付ける', async () => {
      const { el } = await fetched();
      expect(admin['providerModels']).toHaveBeenCalledTimes(1);
      expect(statuses(el)).toEqual(['m:found', 'm2:found', 'llama3:found', 'Qwen2:found']);
      expect(row(el, 'm').querySelector('app-icon')).not.toBeNull();
      expect(statusText(el, 'm')).toContain('接続先にあります');
      expect(sel(el, 'llama3').checked).toBe(false);
      // 接続先にある行は削除しない(選択可能を外すだけ)
      expect(del(el, 'llama3')).toBeNull();
      expect(q(el, 'provider-models-missing')).toBeNull();
    });

    it('表で選ぶと設定に反映し、保存で設定に入る(既定は選択可能に重ねない)', async () => {
      const { c, f, el } = await fetched();
      sel(el, 'llama3').click();
      await f.whenStable();
      expect(c.form()!.llm.models).toEqual(['m2', 'llama3']);
      sel(el, 'llama3').click();
      await f.whenStable();
      expect(c.form()!.llm.models).toEqual(['m2']);
      sel(el, 'Qwen2').click();
      def(el, 'm2').click();
      await f.whenStable();
      expect(c.form()!.llm.model).toBe('m2');
      expect(c.form()!.llm.models).toEqual(['Qwen2']);
      // 前の既定 m は接続先にあるので行は残り、選択可能ではない
      expect(sel(el, 'm').checked).toBe(false);
      def(el, 'llama3').click();
      await f.whenStable();
      await c.save();
      const patch = admin['saveSettings'].mock.calls[0][0] as AppSettings;
      expect(patch.llm.model).toBe('llama3');
      expect(patch.llm.models).toEqual(['Qwen2']);
    });

    it('押したあとはチェックの表示を一覧の状態にそろえる', async () => {
      const { pm, f, el } = await fetched();
      const box = sel(el, 'llama3');
      pm.selected.set(['m2', 'llama3']);
      await f.whenStable();
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      expect(pm.selected()).toEqual(['m2', 'llama3']);
      expect(box.checked).toBe(true);
      pm.selected.set(['m2']);
      await f.whenStable();
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      expect(pm.selected()).toEqual(['m2']);
      expect(box.checked).toBe(false);
    });

    it('取得した一覧にない既定・選択可能モデルを見つからない印と警告で示す', async () => {
      admin['providerModels'].mockResolvedValueOnce({ ok: true, models: ['m2', 'zeta'], truncated: false });
      const { pm, f, el } = await fetched();
      expect(statuses(el)).toEqual(['m:missing', 'm2:found', 'zeta:found']);
      expect(statusText(el, 'm')).toContain('接続先に見つかりません');
      expect(q(el, 'provider-models-missing').textContent).toBe('接続先に見つからないモデル: m');
      pm.selected.set(['m2', 'old']);
      await f.whenStable();
      expect(q(el, 'provider-models-missing').textContent).toBe('接続先に見つからないモデル: m、old');
      // 見つからない行は削除できる(既定の行は除く)
      expect(del(el, 'm')).toBeNull();
      del(el, 'old')!.click();
      await f.whenStable();
      expect(pm.selected()).toEqual(['m2']);
      expect(names(el)).toEqual(['m', 'm2', 'zeta']);
      // 既定を変えても、前の既定の行は選択可能でない行として残り、削除できる
      def(el, 'zeta').click();
      await f.whenStable();
      expect(statuses(el)).toEqual(['m:missing', 'm2:found', 'zeta:found']);
      expect(sel(el, 'm').checked).toBe(false);
      expect(q(el, 'provider-models-missing')).toBeNull();
      def(el, 'm').click();
      def(el, 'zeta').click();
      await f.whenStable();
      // 接続先にある前の既定(zeta)は手で追加した行として持たない
      expect(pm.extra()).toEqual(['m']);
      del(el, 'm')!.click();
      await f.whenStable();
      expect(names(el)).toEqual(['m2', 'zeta']);
    });

    it('モデル名を入力して行を追加でき、選択可能になる。削除するまで行は残る', async () => {
      const r = await opened();
      const { c, pm, f, el } = r;
      expect((q(el, 'provider-model-add') as HTMLButtonElement).disabled).toBe(true);
      await addModel(r, '  manual-1  ');
      expect(names(el)).toEqual(['m', 'm2', 'manual-1']);
      expect(c.form()!.llm.models).toEqual(['m2', 'manual-1']);
      expect((q(el, 'provider-model-new') as HTMLInputElement).value).toBe('');
      // 選択可能を外しても行は残り、削除すると消える
      sel(el, 'manual-1').click();
      await f.whenStable();
      expect(c.form()!.llm.models).toEqual(['m2']);
      expect(names(el)).toEqual(['m', 'm2', 'manual-1']);
      del(el, 'manual-1')!.click();
      await f.whenStable();
      expect(names(el)).toEqual(['m', 'm2']);
      // 既にある行は選択可能にするだけ。既定の名前は重ねない
      pm.selected.set([]);
      await f.whenStable();
      await addModel(r, 'm2');
      expect(pm.selected()).toEqual(['m2']);
      await addModel(r, 'm');
      expect(pm.selected()).toEqual(['m2']);
      expect(names(el)).toEqual(['m', 'm2']);
      // Enter でも追加し、設定のフォームは保存しない
      const input = q(el, 'provider-model-new') as HTMLInputElement;
      input.value = 'by-enter';
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
      const ev = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true });
      input.dispatchEvent(ev);
      await f.whenStable();
      expect(ev.defaultPrevented).toBe(true);
      expect(pm.selected()).toEqual(['m2', 'by-enter']);
      expect(admin['saveSettings']).not.toHaveBeenCalled();
      // 空白だけ・長すぎる名前は追加しない
      pm.newName.set('   ');
      pm.add();
      pm.newName.set('x'.repeat(MODEL_NAME_MAX_LENGTH + 1));
      pm.add();
      expect(pm.selected()).toEqual(['m2', 'by-enter']);
      // 削除の操作は、既定の行には効かない
      pm.remove('m');
      expect(pm.defaultModel()).toBe('m');
      await c.save();
      expect((admin['saveSettings'].mock.calls[0][0] as AppSettings).llm.models).toEqual(['m2', 'by-enter']);
    });

    it('追加した行も、取得すると接続先での状態が付く。接続先にある行は削除の操作が効かない', async () => {
      admin['providerModels'].mockResolvedValueOnce({ ok: true, models: ['m', 'm2', 'listed'], truncated: false });
      const r = await opened();
      await addModel(r, 'listed');
      await addModel(r, 'gone');
      q(r.el, 'provider-models-fetch').click();
      await r.f.whenStable();
      expect(statuses(r.el)).toEqual(['gone:missing', 'm:found', 'm2:found', 'listed:found']);
      r.pm.remove('listed');
      expect(r.pm.selected()).toContain('listed');
    });

    it('選択可能モデルは上限まで。件数と上限を示し、上限ではそれ以上選べない', async () => {
      const r = await fetched();
      const { pm, f, el } = r;
      pm.selected.set(Array.from({ length: MAX_SELECTABLE_MODELS }, (_, i) => `s${i}`));
      await f.whenStable();
      expect(q(el, 'provider-models-count').textContent).toContain(`選択可能 ${MAX_SELECTABLE_MODELS} / ${MAX_SELECTABLE_MODELS} 件`);
      expect(q(el, 'provider-models-full').textContent).toContain('50 件まで');
      const box = sel(el, 'llama3');
      expect(box.disabled).toBe(true);
      expect(sel(el, 's0').disabled).toBe(false);
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      expect(pm.selected()).not.toContain('llama3');
      expect(box.checked).toBe(false);
      const input = q(el, 'provider-model-new') as HTMLInputElement;
      input.value = 'over';
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect((q(el, 'provider-model-add') as HTMLButtonElement).disabled).toBe(true);
      pm.add();
      expect(pm.selected()).not.toContain('over');
      // 1 件外すと、また選べる
      sel(el, 's0').click();
      await f.whenStable();
      expect(q(el, 'provider-models-full')).toBeNull();
      expect(sel(el, 'llama3').disabled).toBe(false);
    });

    it('追加すると絞り込みを消して追加した行を見せる。IME の確定の Enter では追加しない', async () => {
      const r = await opened();
      const { pm, f, el } = r;
      const filter = q(el, 'provider-models-filter') as HTMLInputElement;
      filter.value = 'm2';
      filter.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect(names(el)).toEqual(['m2']);
      await addModel(r, 'other');
      expect(pm.filter()).toBe('');
      expect(names(el)).toEqual(['m', 'm2', 'other']);
      const input = q(el, 'provider-model-new') as HTMLInputElement;
      input.value = 'へんかん';
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
      const ev = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true, isComposing: true });
      input.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
      expect(pm.selected()).toEqual(['m2', 'other']);
      expect(pm.newName()).toBe('へんかん');
    });

    it('既定のモデルの前後の空白は無視して比べる', async () => {
      const { pm, f, el } = await opened();
      pm.defaultModel.set(' m ');
      await f.whenStable();
      expect(names(el)).toEqual(['m', 'm2']);
      expect(def(el, 'm').checked).toBe(true);
      expect(sel(el, 'm').disabled).toBe(true);
      expect(del(el, 'm')).toBeNull();
      // 取得前に既定を変えると、前の既定(未確認)は行として残る。前の既定が空なら残すものはない
      pm.setDefault('m2');
      expect(pm.extra()).toEqual(['m']);
      pm.defaultModel.set('');
      pm.setDefault('m');
      expect(pm.extra()).toEqual(['m']);
    });

    it('絞り込み欄の Enter で設定を保存しない', async () => {
      const { el } = await fetched();
      const ev = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true });
      q(el, 'provider-models-filter').dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
      expect(admin['saveSettings']).not.toHaveBeenCalled();
    });

    it('一覧が一部だけ(上限・長すぎる名前)なら知らせ、一覧にない行は未確認にする', async () => {
      admin['providerModels'].mockResolvedValueOnce({ ok: true, models: ['m2'], truncated: true });
      const { f, el } = await fetched();
      expect(q(el, 'provider-models-truncated').textContent).toContain('一部を表示していません');
      expect(statuses(el)).toEqual(['m:unknown', 'm2:found']);
      expect(q(el, 'provider-models-missing')).toBeNull();
      admin['providerModels'].mockResolvedValueOnce({ ok: false, message: 'x' });
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      expect(q(el, 'provider-models-truncated')).toBeNull();
      admin['providerModels'].mockResolvedValueOnce({ ok: true, models: ['m2'], truncated: true });
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      admin['providerModels'].mockRejectedValueOnce(new Error('y'));
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      expect(q(el, 'provider-models-truncated')).toBeNull();
    });

    it('名前の部分一致(大文字・小文字を区別しない)で絞り込む', async () => {
      const { f, el } = await fetched();
      const input = q(el, 'provider-models-filter') as HTMLInputElement;
      input.value = 'QW';
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect(names(el)).toEqual(['Qwen2']);
      expect(q(el, 'provider-models-count').textContent).toContain('4 件中 1 件を表示');
      input.value = 'zzz';
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect(rows(el)).toHaveLength(0);
      expect(el.querySelector('.provider-models-list')).toBeNull();
    });

    it('取得に失敗したら理由を出し、行は未確認に戻る。行の追加で設定を続けられる', async () => {
      const r = await fetched();
      const { c, f, el } = r;
      admin['providerModels'].mockResolvedValueOnce({ ok: false, message: 'HTTP 401' });
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      expect(q(el, 'provider-models-error').textContent).toContain('HTTP 401');
      expect(statuses(el)).toEqual(['m:unknown', 'm2:unknown']);
      admin['providerModels'].mockRejectedValueOnce(new Error('network'));
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      expect(q(el, 'provider-models-error').textContent).toContain('network');
      expect((q(el, 'provider-models-fetch') as HTMLButtonElement).disabled).toBe(false);
      await addModel(r, 'manual');
      await c.save();
      expect((admin['saveSettings'].mock.calls[0][0] as AppSettings).llm.models).toEqual(['m2', 'manual']);
      // 次に成功したらエラーを消す
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      expect(q(el, 'provider-models-error')).toBeNull();
    });

    it('取得中はボタンを無効にする', async () => {
      const { f, el } = await opened();
      let resolve!: (v: unknown) => void;
      admin['providerModels'].mockImplementationOnce(() => new Promise((r) => (resolve = r)));
      q(el, 'provider-models-fetch').click();
      await f.whenStable();
      expect((q(el, 'provider-models-fetch') as HTMLButtonElement).disabled).toBe(true);
      expect(el.textContent).toContain('取得中…');
      resolve({ ok: true, models: [], truncated: false });
      await new Promise((r) => setTimeout(r, 0));
      await f.whenStable();
      expect((q(el, 'provider-models-fetch') as HTMLButtonElement).disabled).toBe(false);
      expect(statuses(el)).toEqual(['m:missing', 'm2:missing']);
    });
  });

  describe('AdminSettingsComponent', () => {
    it('toLines / fromLines', () => {
      expect(toLines(['a', 'b'])).toBe('a\nb');
      expect(fromLines(' a \n\n b\n')).toEqual(['a', 'b']);
    });

    it('読込・保存(リストは行単位)・mock 選択肢', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      expect(c.lists.blockedPatterns).toBe('a\nb');
      expect(el.querySelector('option[value=mock]')).not.toBeNull();
      c.lists.blockedPatterns = 'x\n\ny';
      c.lists.allowedExtensions = '.md';
      expect(c.lists.systems).toBe('sys1\nsys2');
      c.lists.systems = ' system1 \n\nsystem2\n';
      expect(el.querySelector('[data-testid=app-systems]')).not.toBeNull();
      c.form()!.history.compressThreshold = 20;
      await c.save();
      const patch = admin['saveSettings'].mock.calls[0][0] as AppSettings;
      expect(patch.guardrail.blockedPatterns).toEqual(['x', 'y']);
      expect(patch.guardrail.blockedExamples).toEqual(['ex']);
      expect(patch.files.allowedExtensions).toEqual(['.md']);
      expect(patch.llm.models).toEqual(['m2']);
      expect(patch.app.systems).toEqual(['system1', 'system2']);
      expect(patch.history.compressThreshold).toBe(20);
      expect(c.message()).toBe('設定を保存しました');
      await f.whenStable();
      expect(el.querySelector('[data-testid=settings-saved]')).not.toBeNull();
    });

    it('保存失敗・読込失敗・mock 非許可', async () => {
      admin['settings'].mockResolvedValue({ settings: settings(), allowMockAgent: false });
      const { c, f, el } = await create(AdminSettingsComponent);
      expect(el.querySelector('option[value=mock]')).toBeNull();
      admin['saveSettings'].mockRejectedValue(new Error('設定値が不正です'));
      await c.save();
      expect(c.error()).toBe('設定値が不正です');
      await f.whenStable();
      expect(el.querySelector('[data-testid=settings-error]')).not.toBeNull();
      admin['settings'].mockRejectedValue(new Error('x'));
      await c.load();
      expect(c.error()).toBe('x');
    });

    it('表示形式の規則: 追加・削除・並べ替え・保存・行ごとのエラー', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const rows = () => Array.from(el.querySelectorAll('[data-testid=format-rule]'));
      expect(rows()).toHaveLength(1);
      expect((rows()[0].querySelector('[data-testid=rule-value]') as HTMLInputElement).value).toBe('.ddl');
      const btn = (id: string, i = 0) => rows()[i].querySelector(`[data-testid=${id}]`) as HTMLButtonElement;
      expect(btn('rule-up').disabled).toBe(true);
      expect(btn('rule-down').disabled).toBe(true);
      (el.querySelector('[data-testid=rule-add]') as HTMLButtonElement).click();
      await f.whenStable();
      expect(rows()).toHaveLength(2);
      const value = rows()[1].querySelector('[data-testid=rule-value]') as HTMLInputElement;
      expect(value.placeholder).toBe('.ddl');
      const type = rows()[1].querySelector('[data-testid=rule-type]') as HTMLSelectElement;
      type.value = 'dir';
      type.dispatchEvent(new Event('change'));
      value.value = ' system1/sql ';
      value.dispatchEvent(new Event('input'));
      const format = rows()[1].querySelector('[data-testid=rule-format]') as HTMLSelectElement;
      format.value = 'json';
      format.dispatchEvent(new Event('change'));
      await f.whenStable();
      expect(value.placeholder).toBe('system1/sql');
      btn('rule-up', 1).click();
      await f.whenStable();
      expect(c.formatRules().map((r) => r.type)).toEqual(['dir', 'ext']);
      btn('rule-down', 0).click();
      await f.whenStable();
      expect(c.formatRules().map((r) => r.type)).toEqual(['ext', 'dir']);
      await c.save();
      const patch = admin['saveSettings'].mock.calls[0][0] as AppSettings;
      expect(patch.app.formatRules).toEqual([
        { type: 'ext', value: '.ddl', format: 'sql' },
        { type: 'dir', value: 'system1/sql', format: 'json' },
      ]);
      // 検証エラーは該当する行に出す
      admin['saveSettings'].mockRejectedValue(
        new HttpErrorResponse({
          status: 400,
          error: {
            error: {
              message: '設定値が不正です',
              details: [
                { path: 'app.formatRules.1.value', message: '相対パスで指定してください' },
                { path: 'app.title', message: 'x' },
              ],
            },
          },
        }),
      );
      await c.save();
      await f.whenStable();
      expect(c.ruleErrors()).toEqual({ 1: '相対パスで指定してください' });
      expect(rows()[1].querySelector('[data-testid=rule-error]')?.textContent).toContain('相対パス');
      expect(rows()[1].querySelector('[data-testid=rule-value]')?.getAttribute('aria-invalid')).toBe('true');
      expect(rows()[0].querySelector('[data-testid=rule-error]')).toBeNull();
      btn('rule-remove', 0).click();
      btn('rule-remove', 0).click();
      await f.whenStable();
      expect(el.querySelector('[data-testid=format-rules-empty]')).not.toBeNull();
      // HTTP 以外の失敗では行のエラーを出さない
      admin['saveSettings'].mockRejectedValue(new Error('x'));
      await c.save();
      expect(c.ruleErrors()).toEqual({});
    });

    it('表示形式の規則は 100 件まで追加でき、ruleErrors は最初のメッセージを使う', async () => {
      const f = TestBed.createComponent(FormatRulesComponent);
      f.componentRef.setInput(
        'rules',
        Array.from({ length: 99 }, () => ({ type: 'name', value: 'a', format: 'plain' })),
      );
      await f.whenStable();
      const add = f.nativeElement.querySelector('[data-testid=rule-add]') as HTMLButtonElement;
      expect(add.disabled).toBe(false);
      add.click();
      await f.whenStable();
      expect(f.componentInstance.rules()).toHaveLength(100);
      expect(add.disabled).toBe(true);
      expect(ruleErrors(undefined)).toEqual({});
      expect(
        ruleErrors([
          { path: 'app.formatRules.0.value', message: 'a' },
          { path: 'app.formatRules.0.format', message: 'b' },
          { path: 'app.formatRules', message: 'c' },
        ]),
      ).toEqual({ 0: 'a' });
    });

    it('接続先種別の変更で API 形式とベース URL(空・既定値のとき)を自動入力する', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const form = c.form()!;
      expect((el.querySelector('[data-testid=llm-wireapi]') as HTMLInputElement).value).toBe('Responses API');
      expect(c.wireApiLabel('other')).toBe('other');
      // 独自の URL は維持
      c.onProviderChange(form, 'litellm');
      expect(form.llm).toMatchObject({ provider: 'litellm', wireApi: 'responses', baseUrl: 'http://x/v1' });
      // 既定値なら置き換え
      form.llm.baseUrl = PROVIDER_DEFAULTS.litellm.baseUrl;
      c.onProviderChange(form, 'openai');
      expect(form.llm.baseUrl).toBe('https://api.openai.com/v1');
      // 空なら設定
      form.llm.baseUrl = ' ';
      const select = el.querySelector('[data-testid=llm-provider]') as HTMLSelectElement;
      select.value = 'ollama';
      select.dispatchEvent(new Event('change'));
      await f.whenStable();
      expect(form.llm).toMatchObject({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' });
      expect(c.defaultBaseUrl('litellm')).toBe('http://127.0.0.1:4000/v1');
    });

    it('接続テスト(成功・失敗応答・例外)', async () => {
      const { c } = await create(AdminSettingsComponent);
      await c.test('llm');
      expect(c.testResult()['llm']).toBe('✅ 接続成功');
      admin['testConnection'].mockResolvedValue({ ok: false, message: 'refused' });
      await c.test('embedding');
      expect(c.testResult()['embedding']).toBe('❌ refused');
      admin['testConnection'].mockRejectedValue(new Error('500'));
      await c.test('summary');
      expect(c.testResult()['summary']).toBe('❌ 500');
    });
  });

  describe('AdminAgentsComponent', () => {
    it('プレースホルダの説明と、ナレッジのプレースホルダの表を出す', async () => {
      const { el } = await create(AdminAgentsComponent);
      expect(el.textContent).toContain('{{KNOWLEDGE_LIST}}');
      expect(el.textContent).toContain('{{KNOWLEDGE_DIR<番号>}}');
      expect(el.textContent).toContain('{{KNOWLEDGE_ROOT}} はすべてのナレッジ');
      expect(el.textContent).toContain('ナレッジの一覧と、それぞれを参照するスキル');
      const rows = [...el.querySelectorAll('[data-testid=knowledge-vars] tbody tr')].map((tr) =>
        [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
      );
      expect(rows).toEqual([
        ['{{KNOWLEDGE_DIR1}}({{KNOWLEDGE_DIR}} も同じ)', 'KNOWLEDGE_DIR1', 'sys1', 'knowledge/sys1/'],
        ['{{KNOWLEDGE_DIR3}}', 'KNOWLEDGE_DIR3', 'sys2', 'knowledge/sys2/'],
        ['{{KNOWLEDGE_ROOT}}', '—', 'すべてのナレッジ', 'knowledge/'],
      ]);
      expect([...el.querySelectorAll('[data-testid=knowledge-vars] th')].map((th) => th.textContent)).toEqual([
        'プレースホルダ',
        '環境変数',
        'ナレッジの名前',
        '置き換え後',
      ]);
      expect(el.querySelector('[data-testid=agents-md-missing]')).toBeNull();
    });

    it('単一構成の表は名前の列を出さず、システム情報が読めなければ表を出さない', async () => {
      admin['system'].mockResolvedValueOnce(systemInfo([kbInfo(1, null, null)]));
      const { el } = await create(AdminAgentsComponent);
      expect([...el.querySelectorAll('[data-testid=knowledge-vars] th')].map((th) => th.textContent)).toEqual(['プレースホルダ', '環境変数', '置き換え後']);
      expect([...el.querySelectorAll('[data-testid=knowledge-vars] td')].map((td) => td.textContent?.trim())).toEqual([
        '{{KNOWLEDGE_DIR1}}({{KNOWLEDGE_DIR}} も同じ)',
        'KNOWLEDGE_DIR',
        'knowledge/',
        '{{KNOWLEDGE_ROOT}}',
        '—',
        'knowledge/',
      ]);
      admin['system'].mockRejectedValueOnce(new Error('x'));
      const other = await create(AdminAgentsComponent);
      expect(other.el.querySelector('[data-testid=knowledge-vars]')).toBeNull();
      expect(other.c.error()).toBe('');
    });

    it('保存済みの AGENTS.md に設定されていない番号があれば警告し、保存できたら消す', async () => {
      admin['agentsMd'].mockResolvedValueOnce({ content: '{{KNOWLEDGE_DIR2}}', missingVars: ['KNOWLEDGE_DIR2'] });
      const { c, f, el } = await create(AdminAgentsComponent);
      expect(el.querySelector('[data-testid=agents-md-missing]')?.textContent).toContain(
        '環境変数 KNOWLEDGE_DIR2 が設定されていないため、このままでは質問に回答できません',
      );
      // 設定されていない番号のままの保存はサーバが拒む(内容は残す)
      admin['saveAgentsMd'].mockRejectedValueOnce(new Error('設定されていない環境変数のプレースホルダがあります: KNOWLEDGE_DIR2'));
      await c.save();
      expect(c.error()).toContain('KNOWLEDGE_DIR2');
      expect(c.content()).toBe('{{KNOWLEDGE_DIR2}}');
      expect(c.missingVars()).toEqual(['KNOWLEDGE_DIR2']);
      c.content.set('{{KNOWLEDGE_DIR1}}');
      await c.save();
      await f.whenStable();
      expect(el.querySelector('[data-testid=agents-md-missing]')).toBeNull();
    });

    it('読込・保存・失敗', async () => {
      const { c } = await create(AdminAgentsComponent);
      expect(c.content()).toBe('# AGENTS');
      c.content.set('# new');
      await c.save();
      expect(admin['saveAgentsMd']).toHaveBeenCalledWith('# new');
      expect(c.message()).toBe('保存しました');
      admin['saveAgentsMd'].mockRejectedValue(new Error('大きすぎ'));
      await c.save();
      expect(c.error()).toBe('大きすぎ');
      admin['agentsMd'].mockRejectedValue(new Error('x'));
      await c.load();
      expect(c.error()).toBe('x');
    });

    it('編集欄の横にファイルの履歴を出し、保存したら読み直し、戻したら編集欄を読み直す', async () => {
      const { c, f, el } = await create(AdminAgentsComponent);
      const hist = f.debugElement.query(By.directive(FileHistoryComponent)).componentInstance as FileHistoryComponent;
      expect(el.querySelector('.editor-with-history app-file-history')).not.toBeNull();
      expect(hist.path()).toBe('AGENTS.md');
      expect(admin['agentHistory']).toHaveBeenCalledWith(HISTORY_PAGE, 0, 'AGENTS.md');
      expect(hist.dirty()).toBe(false);
      c.content.set('# 編集中');
      await f.whenStable();
      expect(hist.dirty()).toBe(true);
      admin['agentHistory'].mockClear();
      await c.save();
      await f.whenStable();
      expect(c.dirty()).toBe(false);
      expect(admin['agentHistory']).toHaveBeenCalledWith(HISTORY_PAGE, 0, 'AGENTS.md');
      admin['agentHistory'].mockClear();
      c.content.set('# 失敗');
      admin['saveAgentsMd'].mockRejectedValueOnce(new Error('大きすぎ'));
      await c.save();
      expect(admin['agentHistory']).not.toHaveBeenCalled();
      expect(c.dirty()).toBe(true);
      admin['agentsMd'].mockResolvedValueOnce({ content: '# 戻した', missingVars: [] });
      hist.restored.emit();
      await new Promise((r) => setTimeout(r, 0));
      expect(c.content()).toBe('# 戻した');
      expect(c.dirty()).toBe(false);
    });

    it('設定から自動生成: 確認して編集欄に入れ、保存はしない。取り消し・失敗では編集欄を変えない', async () => {
      const { c, f, el } = await create(AdminAgentsComponent);
      const button = el.querySelector('[data-testid=agents-md-generate]') as HTMLButtonElement;
      expect(button.textContent).toContain('設定から自動生成');
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      button.click();
      await f.whenStable();
      expect(confirmSpy).toHaveBeenCalledWith('編集欄の内容を、設定から自動生成した内容に置き換えますか?保存するまで反映されません。');
      expect(admin['generatedAgentsMd']).not.toHaveBeenCalled();
      expect(c.content()).toBe('# AGENTS');
      confirmSpy.mockReturnValue(true);
      button.click();
      await vi.waitFor(() => expect(c.content()).toBe('# 生成'));
      await f.whenStable();
      expect((el.querySelector('[data-testid=agents-md]') as HTMLTextAreaElement).value).toBe('# 生成');
      expect(el.textContent).toContain('自動生成した内容を編集欄に入れました。確認して保存してください');
      expect(admin['saveAgentsMd']).not.toHaveBeenCalled();
      expect(c.generating()).toBe(false);
      // 失敗: エラーを出し、編集欄は変えない
      admin['generatedAgentsMd'].mockRejectedValueOnce(new Error('生成できません'));
      c.content.set('# 手で直した');
      await c.generate();
      expect(c.error()).toBe('生成できません');
      expect(c.content()).toBe('# 手で直した');
      // 空の編集欄は確認しない
      confirmSpy.mockClear();
      c.content.set('  ');
      await c.generate();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(c.content()).toBe('# 生成');
      expect(c.error()).toBe('');
      confirmSpy.mockRestore();
    });

    it('自動生成は読み込み前・取得中には動かない', async () => {
      admin['agentsMd'].mockRejectedValueOnce(new Error('通信エラー'));
      const { c, f, el } = await create(AdminAgentsComponent);
      expect((el.querySelector('[data-testid=agents-md-generate]') as HTMLButtonElement).disabled).toBe(true);
      await c.generate();
      expect(admin['generatedAgentsMd']).not.toHaveBeenCalled();
      c.loaded.set(true);
      c.content.set('');
      c.generating.set(true);
      await c.generate();
      expect(admin['generatedAgentsMd']).not.toHaveBeenCalled();
      // 取得中は編集・保存を受け付けない(生成した内容で置き換わるため)
      await f.whenStable();
      expect((el.querySelector('[data-testid=agents-md]') as HTMLTextAreaElement).disabled).toBe(true);
      expect((el.querySelector('[data-testid=save-agents-md]') as HTMLButtonElement).disabled).toBe(true);
      await c.save();
      expect(admin['saveAgentsMd']).not.toHaveBeenCalled();
    });

    it('読み込みに失敗したら、空の内容で上書きできない(再読み込みで回復する)', async () => {
      admin['agentsMd'].mockRejectedValueOnce(new Error('通信エラー'));
      const { c, f, el } = await create(AdminAgentsComponent);
      expect(c.loaded()).toBe(false);
      expect((el.querySelector('[data-testid=save-agents-md]') as HTMLButtonElement).disabled).toBe(true);
      await c.save();
      expect(admin['saveAgentsMd']).not.toHaveBeenCalled();
      (el.querySelector('[data-testid=reload-agents-md]') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(c.loaded()).toBe(true));
      await f.whenStable();
      expect(c.content()).toBe('# AGENTS');
      expect(c.error()).toBe('');
      expect(el.querySelector('[data-testid=reload-agents-md]')).toBeNull();
    });
  });

  describe('AdminSkillsComponent', () => {
    it('作成→SKILL.md を開く・編集保存・ファイル追加/削除・スキル削除', async () => {
      const { c, f, el } = await create(AdminSkillsComponent);
      expect(el.querySelectorAll('[data-testid=skill-file]').length).toBe(2);
      c.newName = ' faq ';
      c.newDesc = 'FAQ';
      await c.create();
      expect(admin['createSkill']).toHaveBeenCalledWith('faq', 'FAQ');
      expect(admin['skillFile']).toHaveBeenCalledWith('faq', 'SKILL.md');
      expect(c.selected()).toEqual({ skill: 'faq', path: 'SKILL.md' });
      expect(c.newName).toBe('');
      await f.whenStable();
      expect(el.querySelector('[data-testid=delete-skill-file]')).toBeNull();

      await c.open('ks', 'ref.md');
      await f.whenStable();
      expect(el.querySelector('[data-testid=delete-skill-file]')).not.toBeNull();
      c.content.set('edited');
      await c.save();
      expect(admin['saveSkillFile']).toHaveBeenCalledWith('ks', 'ref.md', 'edited');

      const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue(null);
      await c.newFile(c.skills()[0]);
      promptSpy.mockReturnValue('scripts/a.sh');
      await c.newFile(c.skills()[0]);
      // 新しいファイルは作成 API(既存のパスは上書きしない)で作る
      expect(admin['createSkillFile']).toHaveBeenCalledWith('ks', 'scripts/a.sh');
      expect(admin['saveSkillFile']).not.toHaveBeenCalledWith('ks', 'scripts/a.sh', '');
      expect(c.selected()).toEqual({ skill: 'ks', path: 'scripts/a.sh' });
      admin['createSkillFile'].mockRejectedValueOnce(new Error('同じパスのファイルが既にあります'));
      await c.newFile(c.skills()[0]);
      expect(c.error()).toBe('同じパスのファイルが既にあります');
      expect(c.selected()).toEqual({ skill: 'ks', path: 'scripts/a.sh' });

      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await c.removeFile();
      expect(admin['deleteSkillFile']).not.toHaveBeenCalled();
      confirmSpy.mockReturnValue(true);
      await c.removeFile();
      expect(admin['deleteSkillFile']).toHaveBeenCalledWith('ks', 'scripts/a.sh');
      expect(c.selected()).toBeNull();

      confirmSpy.mockReturnValue(false);
      await c.removeSkill(c.skills()[0]);
      expect(admin['deleteSkill']).not.toHaveBeenCalled();
      confirmSpy.mockReturnValue(true);
      await c.open('ks', 'SKILL.md');
      await c.removeSkill(c.skills()[0]);
      expect(admin['deleteSkill']).toHaveBeenCalledWith('ks');
      expect(c.selected()).toBeNull();
      // 別スキル選択中の削除は選択を維持
      await c.open('other', 'SKILL.md');
      await c.removeSkill(c.skills()[0]);
      expect(c.selected()).toEqual({ skill: 'other', path: 'SKILL.md' });
      // 削除失敗
      admin['deleteSkill'].mockRejectedValueOnce(new Error('x'));
      await c.removeSkill(c.skills()[0]);
      expect(c.error()).toBe('x');
      admin['deleteSkillFile'].mockRejectedValueOnce(new Error('y'));
      await c.removeFile();
      expect(c.error()).toBe('y');
      expect(c.selected()).not.toBeNull();
      promptSpy.mockRestore();
      confirmSpy.mockRestore();
    });

    it('開いたファイルの横に履歴を出し、保存したら読み直し、戻したらファイルを読み直す', async () => {
      const { c, f, el } = await create(AdminSkillsComponent);
      expect(el.querySelector('app-file-history')).toBeNull();
      await c.open('ks', 'references/a.md');
      await f.whenStable();
      const hist = () => f.debugElement.query(By.directive(FileHistoryComponent)).componentInstance as FileHistoryComponent;
      expect(hist().path()).toBe('skills/ks/references/a.md');
      expect(c.dirty()).toBe(false);
      c.content.set('changed');
      await f.whenStable();
      expect(hist().dirty()).toBe(true);
      admin['agentHistory'].mockClear();
      await c.save();
      expect(c.dirty()).toBe(false);
      expect(admin['agentHistory']).toHaveBeenCalledWith(HISTORY_PAGE, 0, 'skills/ks/references/a.md');
      admin['agentHistory'].mockClear();
      admin['saveSkillFile'].mockRejectedValueOnce(new Error('保存できません'));
      c.content.set('again');
      await c.save();
      expect(admin['agentHistory']).not.toHaveBeenCalled();
      expect(c.dirty()).toBe(true);
      admin['skillFile'].mockResolvedValueOnce('restored');
      admin['skills'].mockClear();
      hist().restored.emit();
      await new Promise((r) => setTimeout(r, 0));
      expect(admin['skills']).toHaveBeenCalled();
      expect(admin['skillFile']).toHaveBeenLastCalledWith('ks', 'references/a.md');
      expect(c.content()).toBe('restored');
      expect(c.dirty()).toBe(false);
      // 追加したばかりの空のファイルは、保存していない変更がない
      vi.spyOn(window, 'prompt').mockReturnValueOnce('new.md');
      await c.newFile(skill('ks'));
      expect(c.content()).toBe('');
      expect(c.dirty()).toBe(false);
    });

    it('続けて開いたとき、遅れて返った前のファイルの内容は使わない', async () => {
      const { c } = await create(AdminSkillsComponent);
      let resolveFirst!: (v: string) => void;
      admin['skillFile'].mockImplementationOnce(() => new Promise<string>((r) => (resolveFirst = r))).mockResolvedValueOnce('B の内容');
      const first = c.open('ks', 'SKILL.md');
      await c.open('ks', 'ref.md');
      resolveFirst('A の内容');
      await first;
      expect(c.selected()).toEqual({ skill: 'ks', path: 'ref.md' });
      expect(c.content()).toBe('B の内容');
    });

    it('参照するナレッジ・設定されていない番号の警告・プレースホルダの表を出す', async () => {
      admin['skills'].mockResolvedValue([
        skill('ks', {
          knowledge: [
            { variable: 'KNOWLEDGE_DIR1', name: 'sys1' },
            { variable: 'KNOWLEDGE_DIR3', name: 'sys2' },
          ],
        }),
        skill('none'),
        skill('old', { missingVars: ['KNOWLEDGE_DIR2', 'KNOWLEDGE_DIR4'] }),
        skill('single', { knowledge: [{ variable: 'KNOWLEDGE_DIR1', name: null }] }),
      ]);
      const { el } = await create(AdminSkillsComponent);
      expect([...el.querySelectorAll('[data-testid=skill-knowledge]')].map((d) => d.textContent?.trim())).toEqual([
        '参照するナレッジ: sys1(KNOWLEDGE_DIR1)、sys2(KNOWLEDGE_DIR3)',
        '参照するナレッジ: なし',
        '参照するナレッジ: なし',
        '参照するナレッジ: KNOWLEDGE_DIR1',
      ]);
      const warnings = el.querySelectorAll('[data-testid=skill-knowledge-missing]');
      expect(warnings.length).toBe(1);
      expect(warnings[0].textContent).toContain('環境変数 KNOWLEDGE_DIR2、KNOWLEDGE_DIR4 が設定されていないため、このスキルは AI に渡されません');
      expect(el.querySelectorAll('[data-testid=knowledge-vars] tbody tr').length).toBe(3);
      expect(el.querySelector('select')).toBeNull();
    });

    it('設定されていない番号で保存できないときはエラーを出し、内容を残す。システム情報が読めなければ表を出さない', async () => {
      admin['system'].mockRejectedValueOnce(new Error('x'));
      const { c, el } = await create(AdminSkillsComponent);
      expect(el.querySelector('[data-testid=knowledge-vars]')).toBeNull();
      await c.open('ks', 'SKILL.md');
      c.content.set('{{KNOWLEDGE_DIR9}}');
      admin['saveSkillFile'].mockRejectedValueOnce(new Error('設定されていない環境変数のプレースホルダがあります: KNOWLEDGE_DIR9'));
      await c.save();
      expect(c.error()).toContain('KNOWLEDGE_DIR9');
      expect(c.content()).toBe('{{KNOWLEDGE_DIR9}}');
      expect(c.selected()).toEqual({ skill: 'ks', path: 'SKILL.md' });
    });

    it('作成失敗・一覧失敗', async () => {
      const { c, f, el } = await create(AdminSkillsComponent);
      admin['createSkill'].mockRejectedValue(new Error('スキル名は英小文字'));
      c.newName = 'Bad';
      await c.create();
      expect(c.error()).toBe('スキル名は英小文字');
      expect(c.newName).toBe('Bad');
      await f.whenStable();
      expect(el.querySelector('[data-testid=skills-error]')).not.toBeNull();
      admin['skills'].mockRejectedValue(new Error('z'));
      await c.load();
      expect(c.error()).toBe('z');
    });
  });

  describe('AdminAuditComponent', () => {
    it('単一構成ではナレッジの名前の列を出さず、変数名は番号なし', async () => {
      admin['system'].mockResolvedValue(systemInfo([kbInfo(1, null, null)]));
      const { el } = await create(AdminAuditComponent);
      expect([...el.querySelectorAll('[data-testid=sys-knowledge-bases] th')].map((th) => th.textContent)).toEqual([
        '番号',
        'ナレッジディレクトリ',
        '原本ディレクトリ',
      ]);
      expect([...el.querySelectorAll('[data-testid=sys-knowledge-bases] td')].map((td) => td.textContent?.trim())).toEqual([
        '1',
        'KNOWLEDGE_DIR /k1',
        'ORIGINALS_DIR なし(未設定)',
      ]);
    });

    it('監査ログ・システム情報・クリーンアップ', async () => {
      const { c, f, el } = await create(AdminAuditComponent);
      expect(el.querySelectorAll('[data-testid=audit-table] tbody tr').length).toBe(2);
      // ナレッジごとの番号と、環境変数の名前と値(原本がなければ「なし」)
      const rows = [...el.querySelectorAll('[data-testid=sys-knowledge-bases] tbody tr')].map((tr) =>
        [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
      );
      expect(rows).toEqual([
        ['1', 'KNOWLEDGE_NAME1 sys1', 'KNOWLEDGE_DIR1 /k1', 'ORIGINALS_DIR1 /o1'],
        ['3', 'KNOWLEDGE_NAME3 sys2', 'KNOWLEDGE_DIR3 /k3', 'ORIGINALS_DIR3 なし(未設定)'],
      ]);
      expect(el.querySelectorAll('[data-testid=sys-knowledge-bases] th')[1].textContent).toBe('名前');
      expect(el.textContent).toContain('KNOWLEDGE_DIR<番号>');
      await c.cleanup();
      expect(c.message()).toBe('ファイル 2 件、作業ディレクトリ 1 件を削除しました');
      await f.whenStable();
      admin['cleanup'].mockRejectedValue(new Error('x'));
      await c.cleanup();
      expect(c.error()).toBe('x');
      // 成功すれば前のエラーは消える
      await c.load();
      expect(c.error()).toBe('');
      admin['cleanup'].mockResolvedValue({ files: 0, runs: 0 });
      admin['auditLogs'].mockRejectedValueOnce(new Error('z'));
      await c.load();
      await c.cleanup();
      expect(c.error()).toBe('');
      admin['auditLogs'].mockRejectedValue(new Error('y'));
      await c.load();
      expect(c.error()).toBe('y');
    });
  });
});
