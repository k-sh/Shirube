import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { ApiFormat, AppConfig, AuditFilter, AppSettings, KnowledgeBaseInfo, RunnerInfo, Skill, User } from '../../core/models';
import { AdminAuditComponent } from './admin-audit.component';
import { AdminSettingsComponent, fromLines, PROVIDER_DEFAULTS, toLines } from './admin-settings.component';
import { AdminUsersComponent } from './admin-users.component';
import { FormatRulesComponent, ruleErrors } from './format-rules.component';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminPage } from './admin.page';
import { AdminHarnessComponent } from './admin-harness.component';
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
  lightModel: { provider: 'ollama', baseUrl: 'http://x/v1', apiKey: '', embeddingModel: 'e', summaryModel: '' },
  agent: {
    runner: 'codex',
    configLayout: 'codex',
    codexPath: 'codex',
    opencodePath: 'opencode',
    claudePath: 'claude',
    geminiPath: 'gemini',
    copilotPath: 'copilot',
    sandbox: 'workspace-write',
    extraConfigToml: '',
    fileOutput: false,
    scripts: false,
  },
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
  app: {
    title: 'T',
    welcomeMessage: 'W',
    systems: ['sys1', 'sys2'],
    systemKnowledge: { unspecified: [], systems: {} },
    glossary: [],
    formatRules: [{ type: 'ext', value: '.ddl', format: 'sql' }],
  },
  improvement: { autoEnabled: false, autoTime: '03:00', autoModel: null },
});

const skill = (name: string, extra: Partial<Skill> = {}): Skill => ({
  name,
  description: 'd',
  files: ['SKILL.md', 'ref.md'],
  knowledge: [],
  ...extra,
});

const kbInfo = (index: number, name: string, originalsDir: string | null): KnowledgeBaseInfo => ({
  index,
  name,
  nameVar: `KNOWLEDGE_NAME${index}`,
  dir: `/k${index}`,
  dirVar: `KNOWLEDGE_DIR${index}`,
  originalsDir,
  originalsVar: `ORIGINALS_DIR${index}`,
  workspacePath: `knowledge/${name}/`,
});

const systemInfo = (knowledgeBases: KnowledgeBaseInfo[]) => ({
  knowledgeBases,
  configHome: { name: 'CODEX_HOME', path: '/c' },
  runningAgents: 0,
  waitingAgents: 0,
  nodeVersion: 'v22',
});

const allProviders = (format: ApiFormat): RunnerInfo['providers'] => ({
  ollama: format,
  litellm: format,
  vllm: format,
  llamacpp: format,
  'openai-compatible': format,
  openai: format,
});
/** バックエンドの対応表(`GET /api/admin/settings` の `runners`)の写し */
const RUNNERS: RunnerInfo[] = [
  {
    id: 'codex',
    label: 'Codex CLI',
    instructions: 'AGENTS.md',
    skillsDir: '.agents/skills',
    osSandbox: true,
    extras: 'same-layout',
    pathKey: 'codexPath',
    configEnv: 'CODEX_HOME',
    providers: allProviders('responses'),
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    instructions: 'AGENTS.md',
    skillsDir: '.opencode/skills',
    osSandbox: false,
    extras: 'none',
    pathKey: 'opencodePath',
    configEnv: 'OPENCODE_CONFIG_DIR',
    providers: allProviders('chat-completions'),
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    instructions: 'CLAUDE.md',
    skillsDir: '.claude/skills',
    osSandbox: false,
    extras: 'same-layout',
    pathKey: 'claudePath',
    configEnv: 'CLAUDE_CONFIG_DIR',
    providers: { ollama: 'anthropic-messages', litellm: 'anthropic-messages', vllm: 'anthropic-messages', llamacpp: 'anthropic-messages' },
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    instructions: 'GEMINI.md',
    skillsDir: '.gemini/skills',
    osSandbox: false,
    extras: 'none',
    pathKey: 'geminiPath',
    configEnv: 'GEMINI_CLI_HOME',
    providers: { litellm: 'gemini' },
  },
  {
    id: 'copilot-cli',
    label: 'GitHub Copilot CLI',
    instructions: 'AGENTS.md',
    skillsDir: '.github/skills',
    osSandbox: false,
    extras: 'same-layout',
    pathKey: 'copilotPath',
    configEnv: 'COPILOT_HOME',
    providers: {
      ollama: 'chat-completions',
      litellm: 'chat-completions',
      vllm: 'chat-completions',
      llamacpp: 'chat-completions',
      'openai-compatible': 'chat-completions',
      openai: 'responses',
    },
  },
  {
    id: 'original-agent',
    label: 'original-agent',
    instructions: 'AGENTS.md',
    skillsDir: '.agents/skills',
    osSandbox: null,
    extras: 'any-layout',
    pathKey: null,
    configEnv: null,
    providers: allProviders('chat-completions'),
  },
  {
    id: 'mock',
    label: 'モック',
    instructions: null,
    skillsDir: null,
    osSandbox: null,
    extras: 'none',
    pathKey: null,
    configEnv: null,
    providers: allProviders('responses'),
  },
];

describe('管理画面', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  let config: ReturnType<typeof signal<AppConfig>>;
  beforeEach(() => {
    config = signal<AppConfig>({ title: 'T', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [], knowledge: { names: ['sys1', 'sys2'] } });
    admin = {
      users: vi.fn().mockResolvedValue([user(1, 'admin', { role: 'admin' }), user(2, 'bob')]),
      createUser: vi.fn().mockResolvedValue({}),
      updateUser: vi.fn().mockResolvedValue({}),
      resetPassword: vi.fn().mockResolvedValue(undefined),
      deleteUser: vi.fn().mockResolvedValue(undefined),
      settings: vi.fn().mockResolvedValue({ settings: settings(), allowMockAgent: true, runners: RUNNERS }),
      saveSettings: vi.fn(async (s: AppSettings) => s),
      autoProposals: vi.fn().mockResolvedValue([]),
      rejections: vi.fn().mockResolvedValue([]),
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: '接続成功' }),
      providerModels: vi.fn().mockResolvedValue({ ok: true, models: ['m', 'm2', 'llama3', 'Qwen2'], truncated: false }),
      agentsMd: vi.fn().mockResolvedValue({ content: '# AGENTS' }),
      saveAgentsMd: vi.fn().mockResolvedValue(undefined),
      generatedAgentsMd: vi.fn().mockResolvedValue('# 生成'),
      skills: vi.fn().mockResolvedValue([skill('ks')]),
      createSkill: vi.fn().mockResolvedValue([]),
      deleteSkill: vi.fn().mockResolvedValue(undefined),
      skillFile: vi.fn().mockResolvedValue('content'),
      saveSkillFile: vi.fn().mockResolvedValue(undefined),
      createSkillFile: vi.fn().mockResolvedValue(undefined),
      deleteSkillFile: vi.fn().mockResolvedValue(undefined),
      auditLogs: vi.fn().mockResolvedValue({
        logs: [
          { id: 1, user_id: 1, username: 'admin', action: 'login', detail: null, created_at: '2026-01-01T00:00:00Z' },
          { id: 2, user_id: null, username: null, action: 'cleanup', detail: '{}', created_at: '2026-01-01T00:00:00Z' },
        ],
        total: 2,
        actions: ['cleanup', 'login'],
      }),
      system: vi.fn().mockResolvedValue(systemInfo([kbInfo(1, 'sys1', '/o1'), kbInfo(3, 'sys2', null)])),
      cleanup: vi.fn().mockResolvedValue({ files: 2, runs: 1 }),
      feedback: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      stats: vi.fn().mockResolvedValue(null),
      agentHistory: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      evalCases: vi.fn().mockResolvedValue([]),
      evalRuns: vi.fn().mockResolvedValue([]),
      agentConfigTree: vi.fn().mockResolvedValue({
        layout: 'codex',
        instructions: 'AGENTS.md',
        skillsDir: '.agents/skills',
        files: [],
        skills: [],
      }),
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

  it('AdminHarnessComponent: サブタブで AGENT 設定・フィードバック・確認用の質問集を切り替える', async () => {
    const { c, f, el } = await create(AdminHarnessComponent);
    expect([...el.querySelectorAll('.subtabs [role=tab]')].map((b) => b.textContent?.trim())).toEqual([
      'AGENT 設定',
      'システムごとの構成',
      '用語辞書',
      'フィードバック・改善案',
      '確認用の質問集',
    ]);
    expect(el.querySelector('app-agent-config')).not.toBeNull();
    (el.querySelector('[data-testid=tab-systems]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('app-system-harness')).not.toBeNull();
    (el.querySelector('[data-testid=tab-glossary]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('app-glossary')).not.toBeNull();
    (el.querySelector('[data-testid=tab-config]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('[data-testid=auto-count]')).toBeNull();
    admin['autoProposals'].mockResolvedValue([{ status: 'open' }, { status: 'done' }, { status: 'open' }]);
    await c.refreshAuto();
    await f.whenStable();
    expect(el.querySelector('[data-testid=auto-count]')?.textContent?.trim()).toBe('2');
    admin['autoProposals'].mockRejectedValue(new Error('x'));
    await c.refreshAuto();
    await f.whenStable();
    expect(el.querySelector('[data-testid=auto-count]')).toBeNull();
    (el.querySelector('[data-testid=tab-feedback]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('app-admin-feedback')).not.toBeNull();
    expect(el.querySelector('[data-testid=tab-feedback]')?.getAttribute('aria-selected')).toBe('true');
    (el.querySelector('[data-testid=tab-eval]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(el.querySelector('app-admin-eval')).not.toBeNull();
    expect(el.querySelector('[data-testid=tab-eval]')?.getAttribute('aria-selected')).toBe('true');
    c.tab.set('config');
    await f.whenStable();
    expect(el.querySelector('app-agent-config')).not.toBeNull();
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

    describe('アカウントの検索(admin-view 24)', () => {
      const names = (el: HTMLElement): string[] => [...el.querySelectorAll('tbody tr[data-username]')].map((r) => r.getAttribute('data-username') as string);
      const type = async (f: { whenStable(): Promise<unknown> }, el: HTMLElement, q: string): Promise<void> => {
        const input = el.querySelector('[data-testid=user-search]') as HTMLInputElement;
        input.value = q;
        input.dispatchEvent(new Event('input'));
        await f.whenStable();
      };
      const count = (el: HTMLElement): string => el.querySelector('[data-testid=user-count]')?.textContent?.trim() ?? '';

      beforeEach(() => {
        admin['users'].mockResolvedValue([
          user(1, 'admin', { role: 'admin', displayName: '管理者' }),
          user(2, 'Bob', { displayName: '田中 太郎' }),
          user(3, 'carol', { displayName: '田中 花子' }),
        ]);
      });

      it('検索語がなければ全件と件数を出し、ユーザ名・表示名の部分一致(大文字・小文字を区別しない)で絞り、「該当 N 件 / 全 M 件」を出す', async () => {
        const { f, el } = await create(AdminUsersComponent);
        expect(names(el)).toEqual(['admin', 'Bob', 'carol']);
        expect(count(el)).toBe('3 件');
        expect(el.querySelector('[data-testid=user-search-clear]')).toBeNull();
        await type(f, el, 'BOB');
        expect(names(el)).toEqual(['Bob']);
        expect(count(el)).toBe('該当 1 件 / 全 3 件');
        await type(f, el, '田中');
        expect(names(el)).toEqual(['Bob', 'carol']);
        await type(f, el, '管理');
        expect(names(el)).toEqual(['admin']);
      });

      it('空白(全角を含む)で区切った複数の語はすべてを含むものに絞り、前後の空白は無視する', async () => {
        const { f, el } = await create(AdminUsersComponent);
        await type(f, el, '  田中　花子 ');
        expect(names(el)).toEqual(['carol']);
        await type(f, el, '田中 carol bob');
        expect(names(el)).toEqual([]);
        // 空白だけは検索語なしと同じ
        await type(f, el, '   ');
        expect(names(el)).toEqual(['admin', 'Bob', 'carol']);
        expect(count(el)).toBe('3 件');
      });

      it('一致がなければ案内を出し、クリアのボタン・Esc で全件に戻る', async () => {
        const { c, f, el } = await create(AdminUsersComponent);
        await type(f, el, 'zzz');
        expect(el.querySelector('[data-testid=user-empty]')?.textContent).toBe('該当するアカウントがありません');
        expect(count(el)).toBe('該当 0 件 / 全 3 件');
        (el.querySelector('[data-testid=user-search-clear]') as HTMLButtonElement).click();
        await f.whenStable();
        expect(c.query()).toBe('');
        expect(names(el)).toEqual(['admin', 'Bob', 'carol']);
        expect(el.querySelector('[data-testid=user-empty]')).toBeNull();
        await type(f, el, 'bob');
        (el.querySelector('[data-testid=user-search]') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await f.whenStable();
        expect(c.query()).toBe('');
      });

      it('絞り込んだ行でも操作でき、操作・追加の後も検索語が残って結果が反映される。HTML として解釈しない', async () => {
        const { c, f, el } = await create(AdminUsersComponent);
        await type(f, el, '田中');
        await c.update(c.filtered()[0], { role: 'admin' });
        expect(admin['updateUser']).toHaveBeenCalledWith(2, { role: 'admin' });
        expect(c.query()).toBe('田中');
        // 一覧が差し替わると、検索語に合わせて絞り直す
        admin['users'].mockResolvedValue([user(1, 'admin', { role: 'admin' }), user(4, 'dave', { displayName: '<b>田中</b>' })]);
        await c.load();
        await f.whenStable();
        expect(names(el)).toEqual(['dave']);
        expect(count(el)).toBe('該当 1 件 / 全 2 件');
        expect(el.querySelector('tr[data-username=dave] b')).toBeNull();
        expect(el.querySelector('tr[data-username=dave]')?.textContent).toContain('<b>田中</b>');
      });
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
      expect(el.querySelector('[data-testid=auto-enabled]')).not.toBeNull();
      c.form()!.improvement.autoEnabled = true;
      c.form()!.improvement.autoTime = '04:30';
      const sel = el.querySelector<HTMLSelectElement>('[data-testid=auto-model]')!;
      expect([...sel.options].map((o) => o.value)).toEqual(['', 'm2']);
      sel.value = 'm2';
      sel.dispatchEvent(new Event('change'));
      await c.save();
      const patch = admin['saveSettings'].mock.calls[0][0] as AppSettings;
      expect(patch.improvement).toEqual({ autoEnabled: true, autoTime: '04:30', autoModel: 'm2' });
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

    it('AGENT 設定のディレクトリ構成を、指示ファイルと SKILL のディレクトリの場所とともに選べる', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const sel = el.querySelector('[data-testid=agent-config-layout]') as HTMLSelectElement;
      expect([...sel.options].map((o) => o.textContent?.trim())).toEqual([
        'Codex(AGENTS.md・.agents/skills)',
        'Claude Code(CLAUDE.md・.claude/skills)',
        'GitHub Copilot(.github/copilot-instructions.md・.github/skills)',
      ]);
      sel.value = sel.options[1].value;
      sel.dispatchEvent(new Event('change'));
      await f.whenStable();
      await c.save();
      expect((admin['saveSettings'].mock.calls[0][0] as AppSettings).agent.configLayout).toBe('claude-code');
    });

    it('保存失敗・読込失敗・mock 非許可', async () => {
      admin['settings'].mockResolvedValue({ settings: settings(), allowMockAgent: false, runners: RUNNERS });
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
      expect((el.querySelector('[data-testid=llm-wireapi]') as HTMLInputElement).value).toBe('Responses API(/v1/responses)');
      // 独自の URL は維持
      c.onProviderChange(form, 'litellm');
      expect(form.llm).toMatchObject({ provider: 'litellm', baseUrl: 'http://x/v1' });
      // 既定値なら置き換え
      form.llm.baseUrl = PROVIDER_DEFAULTS.litellm.baseUrl;
      c.onProviderChange(form, 'openai');
      expect(form.llm.baseUrl).toBe('https://api.openai.com/v1');
      form.llm.baseUrl = PROVIDER_DEFAULTS.openai.baseUrl;
      c.onProviderChange(form, 'openai-compatible');
      expect(form.llm.baseUrl).toBe('http://127.0.0.1:8000/v1');
      // 空なら設定
      form.llm.baseUrl = ' ';
      const select = el.querySelector('[data-testid=llm-provider]') as HTMLSelectElement;
      select.value = 'ollama';
      select.dispatchEvent(new Event('change'));
      await f.whenStable();
      expect(form.llm).toMatchObject({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' });
      expect(c.defaultBaseUrl('litellm')).toBe('http://127.0.0.1:4000/v1');
      // vLLM・llama.cpp の既定のベース URL(既定値のときだけ置き換わる)
      form.llm.baseUrl = PROVIDER_DEFAULTS.ollama.baseUrl;
      c.onProviderChange(form, 'llamacpp');
      expect(form.llm).toMatchObject({ provider: 'llamacpp', baseUrl: 'http://127.0.0.1:8080/v1' });
      c.onProviderChange(form, 'vllm');
      expect(form.llm).toMatchObject({ provider: 'vllm', baseUrl: 'http://127.0.0.1:8000/v1' });
    });

    it('エージェントが AI 接続先より上に並び、実行方式の選択肢は対応表から作る(モックは許可時だけ)', async () => {
      const { el } = await create(AdminSettingsComponent);
      const legends = Array.from(el.querySelectorAll('legend')).map((l) => l.textContent?.trim());
      expect(legends.slice(0, 3)).toEqual(['エージェント', 'AI 接続先(エージェントが使用)', '軽量モデル(ガードレール・要約)']);
      const options = Array.from(el.querySelectorAll('[data-testid=agent-runner] option')).map((o) => o.textContent?.trim());
      expect(options).toEqual(['Codex CLI', 'OpenCode', 'Claude Code', 'Gemini CLI', 'GitHub Copilot CLI', 'original-agent(CLI 不要)', 'モック(テスト用)']);
      const providers = Array.from(el.querySelectorAll('[data-testid=llm-provider] option')).map((o) => o.textContent?.trim());
      expect(providers).toEqual(['Ollama', 'LiteLLM', 'vLLM', 'llama.cpp', 'OpenAI 互換', 'OpenAI']);
    });

    it('実行方式ごとに、実行ファイルの欄・指示ファイルと SKILL の説明・サンドボックスの注意が変わる', async () => {
      const { f, el } = await create(AdminSettingsComponent);
      const q = (id: string) => el.querySelector(`[data-testid=${id}]`);
      const pick = async (runner: string) => {
        const sel = q('agent-runner') as HTMLSelectElement;
        sel.value = runner;
        sel.dispatchEvent(new Event('change'));
        await f.whenStable();
      };
      // Codex CLI: サンドボックスの説明・サンドボックスと追加 config.toml の欄・注意なし
      expect(q('agent-runner-info')?.textContent).toContain('AGENTS.md');
      expect(q('agent-runner-info')?.textContent).toContain('.agents/skills/');
      expect(q('agent-runner-info')?.textContent).toContain('Codex CLI のサンドボックスで制限します');
      expect(q('agent-runner-warning')).toBeNull();
      expect(el.querySelector('textarea[name=extraConfigToml]')).not.toBeNull();
      expect((q('agent-runner-path') as HTMLInputElement).value).toBe('codex');
      // OpenCode・Claude Code・Gemini CLI: 注意あり・サンドボックスと追加 config.toml なし
      for (const [runner, label, path, file] of [
        ['opencode', 'OpenCode', 'opencode', 'AGENTS.md'],
        ['claude-code', 'Claude Code', 'claude', 'CLAUDE.md'],
        ['gemini-cli', 'Gemini CLI', 'gemini', 'GEMINI.md'],
        ['copilot-cli', 'GitHub Copilot CLI', 'copilot', 'AGENTS.md'],
      ] as const) {
        await pick(runner);
        expect(q('agent-runner-warning')?.textContent).toContain(`${label} はコマンドを OS のサンドボックスで制限しません`);
        expect(q('agent-runner-info')?.textContent).toContain(file);
        expect(q('agent-runner-info')?.textContent).not.toContain('サンドボックスで制限します');
        expect((q('agent-runner-path') as HTMLInputElement).value).toBe(path);
        expect(el.querySelector('textarea[name=extraConfigToml]')).toBeNull();
        expect(el.querySelector('select[name=sandbox]')).toBeNull();
      }
      // サブエージェント・フックが使われるかと、使われないときの説明(構成は Codex)
      const rows = () =>
        [...q('agent-runner-info')!.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent!.trim()));
      await pick('codex');
      expect(rows()[2]).toEqual(['サブエージェント', '.codex/agents/', '使う']);
      expect(q('agent-extras-note')).toBeNull();
      await pick('claude-code');
      expect(rows()[3]).toEqual(['フック', '.codex/hooks/', '使わない']);
      expect(q('agent-extras-note')?.textContent).toContain('構成を「Claude Code」にすると');
      await pick('gemini-cli');
      expect(rows()[2]).toEqual(['サブエージェント', '—', '使わない']);
      expect(q('agent-extras-note')?.textContent).toContain('Gemini CLI では、サブエージェントとフックを使いません');
      expect(q('agent-hooks-warning')).toBeNull();
      await pick('original-agent');
      expect(rows()[3]).toEqual(['フック', '.codex/hooks/', '使う']);
      expect(q('agent-hooks-warning')?.textContent).toContain('任意のコマンドを実行できます');
      // original-agent: 指示ファイルと SKILL の場所は出すが、実行ファイルの欄も注意も出さない(CLI を使わない)
      await pick('original-agent');
      expect(q('agent-runner-info')?.textContent).toContain('AGENTS.md');
      expect(q('agent-runner-warning')).toBeNull();
      expect(q('agent-runner-path')).toBeNull();
      // ファイル出力のチェックボックスは original-agent のときだけ。既定は無効で、説明に保持日数を示す
      const box = q('agent-file-output') as HTMLInputElement;
      expect(box.checked).toBe(false);
      expect(q('agent-file-output-note')?.textContent).toContain('保持日数');
      box.click();
      await f.whenStable();
      expect((q('agent-file-output') as HTMLInputElement).checked).toBe(true);
      // スクリプトの実行: 既定は無効で、有効にしている間だけ OS のサンドボックスがない旨の注意が出る
      const scripts = q('agent-scripts') as HTMLInputElement;
      expect(scripts.checked).toBe(false);
      expect(q('agent-scripts-warning')).toBeNull();
      scripts.click();
      await f.whenStable();
      expect(q('agent-scripts-warning')?.textContent).toContain('OS のサンドボックスで隔離されず');
      expect(q('agent-scripts-warning')?.textContent).toContain('専用の OS');
      (q('agent-scripts') as HTMLInputElement).click();
      await f.whenStable();
      expect(q('agent-scripts-warning')).toBeNull();
      await pick('codex');
      expect(q('agent-file-output')).toBeNull();
      expect(q('agent-scripts')).toBeNull();
      await pick('original-agent');
      // mock: 欄も説明も注意も出さない
      await pick('mock');
      expect(q('agent-runner-info')).toBeNull();
      expect(q('agent-runner-warning')).toBeNull();
      expect(q('agent-runner-path')).toBeNull();
    });

    it('API 形式は実行方式と接続先種別から決まり、使えない組み合わせは欄のエラーと保存の無効化・選択肢の注記になる', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const q = (id: string) => el.querySelector(`[data-testid=${id}]`);
      const save = () => q('save-settings') as HTMLButtonElement;
      const choose = async (id: string, value: string) => {
        const sel = q(id) as HTMLSelectElement;
        sel.value = value;
        sel.dispatchEvent(new Event('change'));
        await f.whenStable();
      };
      expect(save().disabled).toBe(false);
      // Claude Code + Ollama: Anthropic Messages API。OpenAI 互換は使えない
      await choose('agent-runner', 'claude-code');
      expect((q('llm-wireapi') as HTMLInputElement).value).toBe('Anthropic Messages API(/v1/messages)');
      expect(q('llm-provider-error')).toBeNull();
      const options = Array.from(el.querySelectorAll('[data-testid=llm-provider] option')).map((o) => o.textContent?.trim());
      expect(options).toEqual(['Ollama', 'LiteLLM', 'vLLM', 'llama.cpp', 'OpenAI 互換(Claude Code では使えません)', 'OpenAI(Claude Code では使えません)']);
      await choose('llm-provider', 'openai-compatible');
      expect(q('llm-provider-error')?.textContent).toContain('Claude Code で使える接続先種別は Ollama・LiteLLM・vLLM・llama.cpp です');
      expect((q('llm-provider') as HTMLSelectElement).getAttribute('aria-invalid')).toBe('true');
      expect((q('llm-wireapi') as HTMLInputElement).value).toBe('');
      expect(save().disabled).toBe(true);
      await c.save();
      expect(admin['saveSettings']).not.toHaveBeenCalled();
      // LiteLLM にすると保存できる
      await choose('llm-provider', 'litellm');
      expect(q('llm-provider-error')).toBeNull();
      expect((q('llm-provider') as HTMLSelectElement).getAttribute('aria-invalid')).toBeNull();
      expect(save().disabled).toBe(false);
      // Gemini CLI は LiteLLM だけ(Gemini API)。Ollama はエラー
      await choose('agent-runner', 'gemini-cli');
      expect((q('llm-wireapi') as HTMLInputElement).value).toBe('Gemini API(/v1beta/models/…)');
      await choose('llm-provider', 'ollama');
      expect(q('llm-provider-error')?.textContent).toContain('Gemini CLI で使える接続先種別は LiteLLM です');
      // vLLM・llama.cpp は Gemini API を提供しないので、Gemini CLI では使えない
      await choose('llm-provider', 'vllm');
      expect(q('llm-provider-error')?.textContent).toContain('Gemini CLI で使える接続先種別は LiteLLM です');
      // OpenCode は Chat Completions API
      await choose('agent-runner', 'opencode');
      expect((q('llm-wireapi') as HTMLInputElement).value).toBe('Chat Completions API(/v1/chat/completions)');
      expect(save().disabled).toBe(false);
    });

    it('OpenAI は API キーが必須: 空ならエラーで保存できず、入れると保存できる', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const q = (id: string) => el.querySelector(`[data-testid=${id}]`);
      const sel = q('llm-provider') as HTMLSelectElement;
      sel.value = 'openai';
      sel.dispatchEvent(new Event('change'));
      await f.whenStable();
      expect(q('llm-apikey-error')?.textContent).toContain('OpenAI では API キーが必要です');
      expect((q('llm-apikey') as HTMLInputElement).getAttribute('aria-invalid')).toBe('true');
      expect((q('save-settings') as HTMLButtonElement).disabled).toBe(true);
      const key = q('llm-apikey') as HTMLInputElement;
      key.value = 'sk-1';
      key.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect(q('llm-apikey-error')).toBeNull();
      expect((q('save-settings') as HTMLButtonElement).disabled).toBe(false);
      await c.save();
      expect((admin['saveSettings'].mock.calls[0][0] as AppSettings).llm).toMatchObject({ provider: 'openai', apiKey: 'sk-1' });
    });

    it('対応表を受け取る前は検証しない', () => {
      const f = TestBed.createComponent(AdminSettingsComponent).componentInstance;
      // SKILL を使わない方式(今はないが、対応表の形として受け付ける)の選択肢の文言
      expect(f.runnerOptionLabel({ id: 'codex', label: 'X', skillsDir: null, pathKey: null } as unknown as RunnerInfo)).toBe('X(CLI 不要)');
      const form = settings();
      form.llm.provider = 'openai-compatible';
      form.agent.runner = 'gemini-cli';
      expect(f.runnerInfo(form)).toBeUndefined();
      expect(f.providerUsable(form, 'openai')).toBe(true);
      expect(f.apiFormatLabel(form)).toBe('');
      expect(f.formErrors(form)).toEqual({});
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

    it('接続テストは保存前の編集中の値(接続先・モデル・API キー)を送る', async () => {
      const { c } = await create(AdminSettingsComponent);
      const form = c.form()!;
      form.llm.model = 'edited';
      form.lightModel.summaryModel = 'sum';
      await c.test('llm');
      const [target, draft] = admin['testConnection'].mock.calls.at(-1)!;
      expect(target).toBe('llm');
      expect(draft).toMatchObject({ agent: { runner: form.agent.runner }, llm: { model: 'edited' }, lightModel: { summaryModel: 'sum' } });
      expect(Object.keys(draft)).toEqual(['agent', 'llm', 'lightModel']);
    });

    it('要約モデルが空なら要約モデルテストは押せない', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const btn = () => el.querySelector('[data-testid=test-summary]') as HTMLButtonElement;
      expect(btn().disabled).toBe(true);
      const input = el.querySelector('input[name=summaryModel]') as HTMLInputElement;
      input.value = 'tiny';
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect(btn().disabled).toBe(false);
      c.form()!.lightModel.summaryModel = '  ';
      c.form.set({ ...c.form()! });
      await f.whenStable();
      expect(btn().disabled).toBe(true);
    });

    it('軽量モデルも接続先種別を選べ、ベース URL(空・既定値のとき)を自動入力し、OpenAI は API キー必須', async () => {
      const { c, f, el } = await create(AdminSettingsComponent);
      const q = (id: string) => el.querySelector(`[data-testid=${id}]`);
      const form = c.form()!;
      expect((q('lm-baseurl') as HTMLInputElement).placeholder).toBe('http://127.0.0.1:11434/v1');
      // 独自の URL は維持
      c.onLightProviderChange(form, 'vllm');
      expect(form.lightModel).toMatchObject({ provider: 'vllm', baseUrl: 'http://x/v1' });
      // 空なら設定
      form.lightModel.baseUrl = '';
      const sel = q('lm-provider') as HTMLSelectElement;
      sel.value = 'openai';
      sel.dispatchEvent(new Event('change'));
      await f.whenStable();
      expect(form.lightModel).toMatchObject({ provider: 'openai', baseUrl: 'https://api.openai.com/v1' });
      expect(q('lm-apikey-error')?.textContent).toContain('OpenAI では API キーが必要です');
      expect((q('lm-apikey') as HTMLInputElement).getAttribute('aria-invalid')).toBe('true');
      expect((q('save-settings') as HTMLButtonElement).disabled).toBe(true);
      // 既定値なら置き換え
      c.onLightProviderChange(form, 'litellm');
      expect(form.lightModel.baseUrl).toBe('http://127.0.0.1:4000/v1');
      const key = q('lm-apikey') as HTMLInputElement;
      sel.value = 'openai';
      sel.dispatchEvent(new Event('change'));
      key.value = 'sk-1';
      key.dispatchEvent(new Event('input'));
      await f.whenStable();
      expect(q('lm-apikey-error')).toBeNull();
      expect((q('save-settings') as HTMLButtonElement).disabled).toBe(false);
    });
  });

  describe('AdminAuditComponent', () => {
    it('システム情報に、選んだ方式の設定の場所を出す(direct・mock は行を出さない)', async () => {
      const dts = (el: HTMLElement) => [...el.querySelectorAll('dl.kv dt')].map((d) => d.textContent?.trim());
      let { el } = await create(AdminAuditComponent);
      expect(dts(el)).toContain('CODEX_HOME');
      expect(el.textContent).toContain('/c');
      admin['system'].mockResolvedValue({ ...systemInfo([]), configHome: { name: 'CLAUDE_CONFIG_DIR', path: '/data/agent/claude-code-home' } });
      ({ el } = await create(AdminAuditComponent));
      expect(dts(el)).toContain('CLAUDE_CONFIG_DIR');
      expect(dts(el)).not.toContain('CODEX_HOME');
      expect(el.textContent).toContain('/data/agent/claude-code-home');
      admin['system'].mockResolvedValue({ ...systemInfo([]), configHome: null });
      ({ el } = await create(AdminAuditComponent));
      expect(dts(el).filter((d) => d?.endsWith('_HOME') || d?.endsWith('_DIR'))).toEqual([]);
      expect(dts(el)).toContain('Node.js');
    });

    describe('監査ログの検索(admin-view 25)', () => {
      const q = (el: HTMLElement, id: string): HTMLInputElement => el.querySelector(`[data-testid=${id}]`) as HTMLInputElement;
      const set = (el: HTMLElement, id: string, v: string, ev = 'input'): void => {
        const e = q(el, id);
        e.value = v;
        e.dispatchEvent(new Event(ev));
      };
      const lastFilter = (): AuditFilter => admin['auditLogs'].mock.calls.at(-1)?.[0] ?? {};
      const text = (el: HTMLElement, id: string): string => el.querySelector(`[data-testid=${id}]`)?.textContent?.trim() ?? '';

      it('条件がなければ最新の記録と「該当 N 件」を出し、操作の選択肢に記録にある操作を並べる', async () => {
        const { el } = await create(AdminAuditComponent);
        expect(admin['auditLogs']).toHaveBeenCalledWith({ q: undefined, action: undefined, from: undefined, to: undefined });
        expect(text(el, 'audit-count')).toBe('該当 2 件');
        expect(el.querySelector('[data-testid=audit-count]')?.getAttribute('role')).toBe('status');
        expect([...q(el, 'audit-action').querySelectorAll('option')].map((o) => o.textContent?.trim())).toEqual(['すべて', 'cleanup', 'login']);
        expect(el.querySelector('[data-testid=audit-empty]')).toBeNull();
      });

      it('キーワードは入力が止まって 300ms 後に検索し(前後の空白は除く)、Enter では直ちに検索する', async () => {
        const { f, el } = await create(AdminAuditComponent);
        vi.useFakeTimers();
        try {
          admin['auditLogs'].mockClear();
          set(el, 'audit-q', '  login  admin ');
          vi.advanceTimersByTime(299);
          expect(admin['auditLogs']).not.toHaveBeenCalled();
          vi.advanceTimersByTime(1);
          expect(lastFilter().q).toBe('login  admin');
          admin['auditLogs'].mockClear();
          set(el, 'audit-q', 'x');
          (el.querySelector('form.audit-filter') as HTMLFormElement).dispatchEvent(new Event('submit'));
          expect(admin['auditLogs']).toHaveBeenCalledTimes(1);
          vi.advanceTimersByTime(500);
          expect(admin['auditLogs']).toHaveBeenCalledTimes(1);
          // 画面を閉じたら、待っている検索は行わない
          set(el, 'audit-q', 'y');
          admin['auditLogs'].mockClear();
          f.destroy();
          vi.advanceTimersByTime(500);
          expect(admin['auditLogs']).not.toHaveBeenCalled();
        } finally {
          vi.useRealTimers();
        }
      });

      it('操作・開始日・終了日を選ぶと、ブラウザの時刻での日の始まり〜終了日の翌日の始まりで検索する', async () => {
        const { el } = await create(AdminAuditComponent);
        set(el, 'audit-action', 'login', 'change');
        expect(lastFilter().action).toBe('login');
        set(el, 'audit-from', '2026-03-02', 'change');
        expect(lastFilter().from).toBe(new Date('2026-03-02T00:00:00').toISOString());
        set(el, 'audit-to', '2026-03-31', 'change');
        expect(lastFilter().to).toBe(new Date('2026-04-01T00:00:00').toISOString());
        // 片方だけでもよい
        set(el, 'audit-from', '', 'change');
        expect(lastFilter().from).toBeUndefined();
        expect(lastFilter().to).toBeDefined();
      });

      it('開始日が終了日より後なら検索せずメッセージを出し、直せば消える', async () => {
        const { el, f } = await create(AdminAuditComponent);
        set(el, 'audit-from', '2026-03-10', 'change');
        admin['auditLogs'].mockClear();
        set(el, 'audit-to', '2026-03-01', 'change');
        await f.whenStable();
        expect(admin['auditLogs']).not.toHaveBeenCalled();
        expect(el.querySelector('[data-testid=audit-date-error]')?.getAttribute('role')).toBe('alert');
        // 「更新」でも、誤った条件では記録を読み直さない
        (el.querySelector('[data-testid=audit-reload]') as HTMLButtonElement).click();
        await f.whenStable();
        expect(admin['auditLogs']).not.toHaveBeenCalled();
        set(el, 'audit-to', '2026-03-20', 'change');
        await f.whenStable();
        expect(admin['auditLogs']).toHaveBeenCalledTimes(1);
        expect(el.querySelector('[data-testid=audit-date-error]')).toBeNull();
      });

      it('該当が表示件数を超えるときは、件数とともに「条件を絞ってください」を出す', async () => {
        admin['auditLogs'].mockResolvedValue({
          logs: [{ id: 1, user_id: 1, username: 'a', action: 'login', detail: null, created_at: '2026-01-01T00:00:00Z' }],
          total: 350,
          actions: ['login'],
        });
        const { el } = await create(AdminAuditComponent);
        expect(text(el, 'audit-count')).toContain('該当 350 件');
        expect(text(el, 'audit-count')).toContain('条件を絞ってください');
      });

      it('該当がなければ「該当する記録がありません」を出し、「条件をクリア」で全条件を戻して検索し直す', async () => {
        const { c, el, f } = await create(AdminAuditComponent);
        admin['auditLogs'].mockResolvedValueOnce({ logs: [], total: 0, actions: ['login'] });
        set(el, 'audit-action', 'login', 'change');
        await f.whenStable();
        expect(text(el, 'audit-empty')).toBe('該当する記録がありません');
        expect(text(el, 'audit-count')).toBe('該当 0 件');
        set(el, 'audit-from', '2026-01-01', 'change');
        set(el, 'audit-q', 'zzz');
        await f.whenStable();
        (el.querySelector('[data-testid=audit-clear]') as HTMLButtonElement).click();
        await f.whenStable();
        expect([c.q(), c.action(), c.from(), c.to()]).toEqual(['', '', '', '']);
        expect(lastFilter()).toEqual({ q: undefined, action: undefined, from: undefined, to: undefined });
        expect(el.querySelector('[data-testid=audit-empty]')).toBeNull();
      });

      it('キーワード欄のクリアボタンと Esc で検索語を消す', async () => {
        const { c, el, f } = await create(AdminAuditComponent);
        set(el, 'audit-q', 'abc');
        await f.whenStable();
        (el.querySelector('[data-testid=audit-q-clear]') as HTMLButtonElement).click();
        await f.whenStable();
        expect(c.q()).toBe('');
        expect(el.querySelector('[data-testid=audit-q-clear]')).toBeNull();
        set(el, 'audit-q', 'abc');
        q(el, 'audit-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(c.q()).toBe('');
      });

      it('「更新」は、いまの条件のまま読み直す', async () => {
        const { el, f } = await create(AdminAuditComponent);
        set(el, 'audit-action', 'login', 'change');
        await f.whenStable();
        admin['auditLogs'].mockClear();
        (el.querySelector('[data-testid=audit-reload]') as HTMLButtonElement).click();
        await f.whenStable();
        expect(lastFilter().action).toBe('login');
      });

      it('失敗したらエラーを出して、それまでの表を残す。古い応答は捨てる', async () => {
        const { c, el, f } = await create(AdminAuditComponent);
        admin['auditLogs'].mockRejectedValueOnce(new Error('boom'));
        set(el, 'audit-action', 'login', 'change');
        await f.whenStable();
        expect(c.error()).toBe('boom');
        expect(el.querySelectorAll('[data-testid=audit-table] tbody tr').length).toBe(2);
        // 先に出した検索の応答が後から届いても、表を上書きしない
        let slow!: (v: unknown) => void;
        admin['auditLogs'].mockImplementationOnce(() => new Promise((r) => (slow = r)));
        const first = c.searchNow();
        admin['auditLogs'].mockResolvedValueOnce({ logs: [], total: 0, actions: [] });
        await c.searchNow();
        slow({ logs: [{ id: 9, user_id: 1, username: 'old', action: 'login', detail: null, created_at: '2026-01-01T00:00:00Z' }], total: 1, actions: [] });
        await first;
        expect(c.logs()).toEqual([]);
        // 古い応答の失敗も、エラーにしない
        c.error.set('');
        let fail!: (e: unknown) => void;
        admin['auditLogs'].mockImplementationOnce(() => new Promise((_r, j) => (fail = j)));
        const stale = c.searchNow();
        admin['auditLogs'].mockResolvedValueOnce({ logs: [], total: 0, actions: [] });
        await c.searchNow();
        fail(new Error('late'));
        await stale;
        expect(c.error()).toBe('');
      });

      it('記録は文字として表示する(HTML として解釈しない)', async () => {
        admin['auditLogs'].mockResolvedValue({
          logs: [{ id: 1, user_id: 1, username: '<b>x</b>', action: 'login', detail: '<img src=x onerror=alert(1)>', created_at: '2026-01-01T00:00:00Z' }],
          total: 1,
          actions: [],
        });
        const { el } = await create(AdminAuditComponent);
        expect(el.querySelector('[data-testid=audit-table] b, [data-testid=audit-table] img')).toBeNull();
        expect(el.textContent).toContain('<img src=x onerror=alert(1)>');
      });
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
