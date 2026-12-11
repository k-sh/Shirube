import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import type { AppSettings, User } from '../../core/models';
import { AdminAgentsComponent } from './admin-agents.component';
import { AdminAuditComponent } from './admin-audit.component';
import { AdminSettingsComponent, fromLines, PROVIDER_DEFAULTS, toLines } from './admin-settings.component';
import { AdminSkillsComponent } from './admin-skills.component';
import { AdminUsersComponent } from './admin-users.component';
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
  agent: { runner: 'codex', codexPath: 'codex', sandbox: 'workspace-write', extraConfigToml: '' },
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
  app: { title: 'T', welcomeMessage: 'W' },
});

describe('管理画面', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  beforeEach(() => {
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
      skills: vi.fn().mockResolvedValue([{ name: 'ks', description: 'd', files: ['SKILL.md', 'ref.md'] }]),
      createSkill: vi.fn().mockResolvedValue([]),
      deleteSkill: vi.fn().mockResolvedValue(undefined),
      skillFile: vi.fn().mockResolvedValue('content'),
      saveSkillFile: vi.fn().mockResolvedValue(undefined),
      deleteSkillFile: vi.fn().mockResolvedValue(undefined),
      auditLogs: vi.fn().mockResolvedValue([{ id: 1, user_id: 1, username: 'admin', action: 'login', detail: null, created_at: '2026-01-01T00:00:00Z' }, { id: 2, user_id: null, username: null, action: 'cleanup', detail: '{}', created_at: '2026-01-01T00:00:00Z' }]),
      system: vi.fn().mockResolvedValue({ knowledgeDir: '/k', originalsDir: null, codexHome: '/c', runningAgents: 0, waitingAgents: 0, nodeVersion: 'v22' }),
      cleanup: vi.fn().mockResolvedValue({ files: 2, runs: 1 }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: AuthService, useValue: { user: signal(user(1, 'admin', { role: 'admin' })) } },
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
      const { c } = await create(AdminUsersComponent);
      const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue(null);
      await c.resetPassword(c.users()[1]);
      expect(admin['resetPassword']).not.toHaveBeenCalled();
      promptSpy.mockReturnValue('newpass12');
      await c.resetPassword(c.users()[1]);
      expect(admin['resetPassword']).toHaveBeenCalledWith(2, 'newpass12');
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await c.remove(c.users()[1]);
      expect(admin['deleteUser']).not.toHaveBeenCalled();
      confirmSpy.mockReturnValue(true);
      await c.remove(c.users()[1]);
      expect(admin['deleteUser']).toHaveBeenCalledWith(2);
      promptSpy.mockRestore();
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
      c.form()!.history.compressThreshold = 20;
      await c.save();
      const patch = admin['saveSettings'].mock.calls[0][0] as AppSettings;
      expect(patch.guardrail.blockedPatterns).toEqual(['x', 'y']);
      expect(patch.guardrail.blockedExamples).toEqual(['ex']);
      expect(patch.files.allowedExtensions).toEqual(['.md']);
      expect(patch.llm.models).toEqual(['m2', 'm3']);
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
      expect(admin['saveSkillFile']).toHaveBeenCalledWith('ks', 'scripts/a.sh', '');
      expect(c.selected()).toEqual({ skill: 'ks', path: 'scripts/a.sh' });
      admin['saveSkillFile'].mockRejectedValueOnce(new Error('不正なパス'));
      await c.newFile(c.skills()[0]);
      expect(c.error()).toBe('不正なパス');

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
    it('監査ログ・システム情報・クリーンアップ', async () => {
      const { c, f, el } = await create(AdminAuditComponent);
      expect(el.querySelectorAll('[data-testid=audit-table] tbody tr').length).toBe(2);
      expect(el.querySelector('[data-testid=sys-knowledge]')?.textContent).toBe('/k');
      expect(el.textContent).toContain('(未設定)');
      await c.cleanup();
      expect(c.message()).toBe('ファイル 2 件、作業ディレクトリ 1 件を削除しました');
      await f.whenStable();
      admin['cleanup'].mockRejectedValue(new Error('x'));
      await c.cleanup();
      expect(c.error()).toBe('x');
      admin['auditLogs'].mockRejectedValue(new Error('y'));
      await c.load();
      expect(c.error()).toBe('y');
    });
  });
});
