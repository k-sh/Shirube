import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AdminService } from './core/admin.service';
import { AuthService } from './core/auth.service';
import { AccountPage } from './pages/account/account.page';
import { AdminAgentsComponent } from './pages/admin/admin-agents.component';
import { AdminAuditComponent } from './pages/admin/admin-audit.component';
import { AdminSkillsComponent } from './pages/admin/admin-skills.component';
import { AdminUsersComponent } from './pages/admin/admin-users.component';
import { LoginPage } from './pages/login/login.page';
import { exerciseForm } from './testing/form-helpers';

/** テンプレート上の入力・送信・ボタン操作がコンポーネントのメソッドに結び付いていることを確認する */
describe('テンプレート操作', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  beforeEach(() => {
    admin = new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
      get: (t, k: string) => (t[k] ??= vi.fn().mockResolvedValue(defaults[k] ?? undefined)),
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AdminService, useValue: admin },
        {
          provide: AuthService,
          useValue: {
            user: signal({ id: 1, username: 'admin', displayName: 'A', role: 'admin' }),
            config: signal({ title: 'T' }),
            login: vi.fn().mockRejectedValue(new Error('x')),
            changePassword: vi.fn().mockResolvedValue(undefined),
          },
        },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      ],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(window, 'prompt').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  const defaults: Record<string, unknown> = {
    users: [
      { id: 1, username: 'admin', displayName: 'A', role: 'admin', isActive: true, createdAt: '' },
      { id: 2, username: 'bob', displayName: 'B', role: 'user', isActive: true, createdAt: '' },
    ],
    skills: [{ name: 'ks', description: 'd', files: ['SKILL.md', 'ref.md'], knowledge: [], missingVars: [] }],
    skillFile: 'c',
    agentsMd: { content: '# a', missingVars: [] },
    auditLogs: [],
    system: {
      knowledgeBases: [
        {
          index: 1,
          name: null,
          nameVar: null,
          dir: '/k',
          dirVar: 'KNOWLEDGE_DIR',
          originalsDir: '/o',
          originalsVar: 'ORIGINALS_DIR',
          placeholder: '{{KNOWLEDGE_DIR1}}',
          workspacePath: 'knowledge/',
        },
      ],
      codexHome: '/c',
      runningAgents: 0,
      waitingAgents: 0,
      nodeVersion: 'v',
    },
    cleanup: { files: 0, runs: 0 },
  };

  async function render<T>(cls: Type<T>) {
    const f = TestBed.createComponent(cls);
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  async function interact(f: { whenStable(): Promise<unknown> }, el: HTMLElement): Promise<void> {
    exerciseForm(el);
    await f.whenStable();
    el.querySelectorAll('form').forEach((form) => form.dispatchEvent(new Event('submit')));
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    el.querySelectorAll('button:not([disabled])').forEach((b) => (b as HTMLButtonElement).click());
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
  }

  it('LoginPage / AccountPage', async () => {
    const login = await render(LoginPage);
    await interact(login.f, login.el);
    expect(login.c.username).toBe('x');
    expect(login.c.error()).toBe('x');
    const account = await render(AccountPage);
    await interact(account.f, account.el);
    expect(account.c.done()).toBe(true);
  });

  it('AdminUsersComponent: 入力・送信ボタンの活性条件・行操作', async () => {
    const { c, f, el } = await render(AdminUsersComponent);
    const btn = () => el.querySelector('[data-testid=create-user]') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    c.form = { username: 'u', displayName: '', password: '', role: 'user' };
    f.componentRef.changeDetectorRef.markForCheck();
    await f.whenStable();
    expect(btn().disabled).toBe(true);
    c.form = { username: 'u', displayName: 'd', password: '', role: 'user' };
    f.componentRef.changeDetectorRef.markForCheck();
    await f.whenStable();
    expect(btn().disabled).toBe(true);
    await interact(f, el);
    expect(admin['createUser']).toHaveBeenCalled();
    expect(admin['updateUser']).toHaveBeenCalled();
    // 再設定ボタンで伏せ字の入力欄を出す(前の操作の結果表示は消す)
    expect(c.resetTarget()).not.toBeNull();
    expect(window.confirm).toHaveBeenCalled();
    expect(el.querySelector('[data-testid=reset-form]')).not.toBeNull();
    await interact(f, el);
    expect(admin['resetPassword']).toHaveBeenCalled();
  });

  /** fixture.whenStable / detectChanges を呼ばず、zoneless スケジューラによる描画だけを待つ */
  const settle = () => new Promise((r) => setTimeout(r, 50));

  it('zoneless: 非同期読込した内容がエディタに表示され、入力が signal に反映される', async () => {
    // 実際の HTTP と同様、初回描画の後に応答が届くようにする
    const later =
      <T>(v: T) =>
      () =>
        new Promise<T>((r) => setTimeout(() => r(v), 10));
    admin['agentsMd'].mockImplementation(later({ content: '# a', missingVars: [] }));
    admin['skillFile'].mockImplementation(later('c'));
    const agents = TestBed.createComponent(AdminAgentsComponent);
    agents.autoDetectChanges(true);
    await settle();
    const ta = agents.nativeElement.querySelector('[data-testid=agents-md]') as HTMLTextAreaElement;
    await settle();
    expect(ta.value).toBe('# a');
    ta.value = '# 編集後';
    ta.dispatchEvent(new Event('input'));
    expect(agents.componentInstance.content()).toBe('# 編集後');

    const skills = TestBed.createComponent(AdminSkillsComponent);
    skills.autoDetectChanges(true);
    await settle();
    (skills.nativeElement.querySelector('[data-testid=skill-file]') as HTMLButtonElement).click();
    await settle();
    const editor = skills.nativeElement.querySelector('[data-testid=skill-content]') as HTMLTextAreaElement;
    await settle();
    expect(editor.value).toBe('c');
    editor.value = 'edited';
    editor.dispatchEvent(new Event('input'));
    expect(skills.componentInstance.content()).toBe('edited');
  });

  it('AdminAgentsComponent / AdminAuditComponent', async () => {
    const agents = await render(AdminAgentsComponent);
    await interact(agents.f, agents.el);
    expect(admin['saveAgentsMd']).toHaveBeenCalledWith('# a');
    expect(agents.el.querySelector('.success')).not.toBeNull();
    admin['agentsMd'].mockRejectedValueOnce(new Error('e'));
    await agents.c.load();
    await agents.f.whenStable();
    expect(agents.el.querySelector('.error')).not.toBeNull();

    const audit = await render(AdminAuditComponent);
    await interact(audit.f, audit.el);
    expect(admin['cleanup']).toHaveBeenCalled();
    expect(admin['auditLogs']).toHaveBeenCalledTimes(3);
    admin['system'].mockRejectedValueOnce(new Error('e'));
    await audit.c.load();
    await audit.f.whenStable();
    expect(audit.el.querySelector('.error')).not.toBeNull();
  });

  it('AdminSkillsComponent: ファイル選択・編集・追加/削除ボタン', async () => {
    const { c, f, el } = await render(AdminSkillsComponent);
    (el.querySelectorAll('[data-testid=skill-file]')[1] as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(c.selected()).toEqual({ skill: 'ks', path: 'ref.md' });
    expect(el.querySelector('[data-testid=skill-file].active')).not.toBeNull();
    exerciseForm(el);
    expect(c.content()).toBe('c');
    vi.mocked(window.confirm).mockReturnValueOnce(true);
    (el.querySelector('[data-testid=delete-skill-file]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(admin['deleteSkillFile']).toHaveBeenCalledWith('ks', 'ref.md');
    expect(el.querySelector('.success')).not.toBeNull();
    await interact(f, el);
    expect(admin['saveSkillFile']).toHaveBeenCalled();
    expect(admin['createSkill']).toHaveBeenCalledWith('x', 'x');
    expect(window.confirm).toHaveBeenCalled();
  });
});
