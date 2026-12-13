import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import type { AppConfig, AppSettings, Skill, User } from '../../core/models';
import { AdminAgentsComponent } from './admin-agents.component';
import { AdminAuditComponent } from './admin-audit.component';
import { AdminSettingsComponent, fromLines, PROVIDER_DEFAULTS, toLines } from './admin-settings.component';
import { AdminSkillsComponent } from './admin-skills.component';
import { AdminUsersComponent } from './admin-users.component';
import { FormatRulesComponent, ruleErrors } from './format-rules.component';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminPage } from './admin.page';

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
  agent: { runner: 'codex', codexPath: 'codex', sandbox: 'workspace-write', extraConfigToml: '', skillKnowledge: {} },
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
  knowledge: null,
  knowledgeMissing: false,
  ...extra,
});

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
      agentsMd: vi.fn().mockResolvedValue('# AGENTS'),
      saveAgentsMd: vi.fn().mockResolvedValue(undefined),
      skills: vi.fn().mockResolvedValue([skill('ks')]),
      setSkillKnowledge: vi.fn().mockResolvedValue([skill('ks', { knowledge: 'sys2' })]),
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
      system: vi.fn().mockResolvedValue({
        knowledgeDir: '/k',
        originalsDir: null,
        knowledgeBases: [
          { name: 'sys1', dir: '/k', originalsDir: '/o1' },
          { name: 'sys2', dir: '/k2', originalsDir: null },
        ],
        codexHome: '/c',
        runningAgents: 0,
        waitingAgents: 0,
        nodeVersion: 'v22',
      }),
      cleanup: vi.fn().mockResolvedValue({ files: 2, runs: 1 }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: AuthService, useValue: { user: signal(user(1, 'admin', { role: 'admin' })), config } },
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
    for (const t of ['settings', 'agents', 'skills', 'audit'] as const) {
      c.tab.set(t);
      await f.whenStable();
      expect(el.querySelector(`app-admin-${t}`)).not.toBeNull();
    }
    (el.querySelector('[data-testid=tab-users]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(c.tab()).toBe('users');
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
      expect(c.lists.models).toBe('m2');
      c.lists.models = ' m2 \n\nm3';
      expect(c.lists.systems).toBe('sys1\nsys2');
      c.lists.systems = ' system1 \n\nsystem2\n';
      expect(el.querySelector('[data-testid=app-systems]')).not.toBeNull();
      c.form()!.history.compressThreshold = 20;
      await c.save();
      const patch = admin['saveSettings'].mock.calls[0][0] as AppSettings;
      expect(patch.guardrail.blockedPatterns).toEqual(['x', 'y']);
      expect(patch.guardrail.blockedExamples).toEqual(['ex']);
      expect(patch.files.allowedExtensions).toEqual(['.md']);
      expect(patch.llm.models).toEqual(['m2', 'm3']);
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
    it('プレースホルダの説明に {{KNOWLEDGE_LIST}} を出す', async () => {
      const { el } = await create(AdminAgentsComponent);
      expect(el.textContent).toContain('{{KNOWLEDGE_LIST}}');
      expect(el.textContent).toContain('ナレッジの一覧と、それぞれを参照するスキル');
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

    it('参照するナレッジを選ぶとその場で保存し、失敗したら選択を戻す', async () => {
      admin['skills'].mockResolvedValue([skill('ks'), skill('old', { knowledgeMissing: true })]);
      const { c, f, el } = await create(AdminSkillsComponent);
      const selects = el.querySelectorAll<HTMLSelectElement>('[data-testid=skill-knowledge]');
      expect([...selects[0].options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
        ['', 'すべてのナレッジ'],
        ['sys1', 'sys1'],
        ['sys2', 'sys2'],
      ]);
      expect(selects[0].disabled).toBe(false);
      expect(selects[0].value).toBe('');
      expect(el.querySelector('label[for="skill-knowledge-ks"]')?.textContent).toContain('参照するナレッジ');
      // 見つからないナレッジのスキルには警告
      const warnings = el.querySelectorAll('[data-testid=skill-knowledge-missing]');
      expect(warnings.length).toBe(1);
      expect(warnings[0].textContent).toContain('設定されたナレッジが見つからないため、すべてのナレッジとして扱っています');
      expect(el.textContent).toContain('knowledge/system1/');

      admin['setSkillKnowledge'].mockRejectedValueOnce(new Error('通信エラー'));
      selects[0].value = 'sys1';
      selects[0].dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(c.error()).toBe('通信エラー'));
      expect(selects[0].value).toBe('');
      selects[0].value = 'sys2';
      selects[0].dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(c.message()).toBe('スキル ks の参照するナレッジを「sys2」にしました'));
      expect(admin['setSkillKnowledge']).toHaveBeenCalledWith('ks', 'sys2');
      await f.whenStable();
      expect(c.skills()[0].knowledge).toBe('sys2');
      expect(el.querySelector<HTMLSelectElement>('[data-testid=skill-knowledge]')?.value).toBe('sys2');

      // 「すべてのナレッジ」は null で解除する。失敗したらエラーを出し、選択を元に戻す
      admin['setSkillKnowledge'].mockRejectedValueOnce(new Error('登録されていないナレッジです'));
      const sel = el.querySelector<HTMLSelectElement>('[data-testid=skill-knowledge]') as HTMLSelectElement;
      sel.value = '';
      sel.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(c.error()).toBe('登録されていないナレッジです'));
      expect(admin['setSkillKnowledge']).toHaveBeenLastCalledWith('ks', null);
      expect(sel.value).toBe('sys2');
      admin['setSkillKnowledge'].mockResolvedValueOnce([skill('ks')]);
      sel.value = '';
      sel.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(c.message()).toBe('スキル ks の参照するナレッジを「すべてのナレッジ」にしました'));
    });

    it('単一構成では参照するナレッジを選べない(「すべてのナレッジ」だけ)', async () => {
      config.set({ title: 'T', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [], knowledge: { names: ['default'], nested: false } });
      const { el } = await create(AdminSkillsComponent);
      const sel = el.querySelector<HTMLSelectElement>('[data-testid=skill-knowledge]') as HTMLSelectElement;
      expect(sel.disabled).toBe(true);
      expect([...sel.options].map((o) => o.value)).toEqual(['']);
      // 設定が届く前(ログイン直後)も単一構成と同じに扱う
      config.set({ title: 'T', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [] });
      const other = await create(AdminSkillsComponent);
      expect(other.c.nested()).toBe(false);
      expect(other.c.kbNames()).toEqual([]);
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
    it('単一構成ではナレッジの名前の列を出さない', async () => {
      config.set({ title: 'T', welcomeMessage: '', maxUploadMb: 1, allowedExtensions: [], knowledge: { names: ['default'], nested: false } });
      admin['system'].mockResolvedValue({
        knowledgeDir: '/k',
        originalsDir: null,
        knowledgeBases: [{ name: 'default', dir: '/k', originalsDir: null }],
        codexHome: '/c',
        runningAgents: 0,
        waitingAgents: 0,
        nodeVersion: 'v22',
      });
      const { el } = await create(AdminAuditComponent);
      expect([...el.querySelectorAll('[data-testid=sys-knowledge-bases] th')].map((th) => th.textContent)).toEqual([
        'ナレッジディレクトリ',
        '原本ディレクトリ',
      ]);
      expect([...el.querySelectorAll('[data-testid=sys-knowledge-bases] td')].map((td) => td.textContent?.trim())).toEqual(['/k', 'なし']);
    });

    it('監査ログ・システム情報・クリーンアップ', async () => {
      const { c, f, el } = await create(AdminAuditComponent);
      expect(el.querySelectorAll('[data-testid=audit-table] tbody tr').length).toBe(2);
      // ナレッジごとの名前・ナレッジディレクトリ・原本ディレクトリ(なければ「なし」)
      const rows = [...el.querySelectorAll('[data-testid=sys-knowledge-bases] tbody tr')].map((tr) =>
        [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
      );
      expect(rows).toEqual([
        ['sys1', '/k', '/o1'],
        ['sys2', '/k2', 'なし'],
      ]);
      expect(el.querySelectorAll('[data-testid=sys-knowledge-bases] th')[0].textContent).toBe('名前');
      expect(el.textContent).toContain('KNOWLEDGE_DIRS');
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
