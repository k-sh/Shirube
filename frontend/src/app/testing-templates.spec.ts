import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AdminService } from './core/admin.service';
import { AuthService } from './core/auth.service';
import { AccountPage } from './pages/account/account.page';
import { AdminAuditComponent } from './pages/admin/admin-audit.component';
import { AdminUsersComponent } from './pages/admin/admin-users.component';
import { AgentConfigComponent } from './pages/admin/agent-config.component';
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
    auditLogs: { logs: [], total: 0, actions: [] },
    system: {
      knowledgeBases: [
        {
          index: 1,
          name: 'default',
          nameVar: 'KNOWLEDGE_NAME1',
          dir: '/k',
          dirVar: 'KNOWLEDGE_DIR1',
          originalsDir: '/o',
          originalsVar: 'ORIGINALS_DIR1',
          placeholder: '{{KNOWLEDGE_DIR1}}',
          workspacePath: 'knowledge/default/',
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
    admin['agentConfigTree'].mockImplementation(
      later({
        layout: 'codex',
        instructions: 'AGENTS.md',
        skillsDir: '.agents/skills',
        files: [{ path: 'AGENTS.md', skill: null }],
        skills: [],
        instructionsMissingVars: [],
      }),
    );
    admin['agentConfigFile'].mockImplementation(later({ content: '# a', missingVars: [] }));
    admin['agentHistory'].mockImplementation(later({ items: [], total: 0 }));
    const config = TestBed.createComponent(AgentConfigComponent);
    config.autoDetectChanges(true);
    await settle();
    (config.nativeElement.querySelector('[role=treeitem][data-path="AGENTS.md"]') as HTMLElement).click();
    await settle();
    const ta = config.nativeElement.querySelector('[data-testid=config-content]') as HTMLTextAreaElement;
    await settle();
    expect(ta.value).toBe('# a');
    ta.value = '# 編集後';
    ta.dispatchEvent(new Event('input'));
    expect(config.componentInstance.content()).toBe('# 編集後');
  });

  it('AdminAuditComponent', async () => {
    const audit = await render(AdminAuditComponent);
    await interact(audit.f, audit.el);
    expect(admin['cleanup']).toHaveBeenCalled();
    expect(admin['auditLogs']).toHaveBeenCalled();
    admin['system'].mockRejectedValueOnce(new Error('e'));
    await audit.c.load();
    await audit.f.whenStable();
    expect(audit.el.querySelector('.error')).not.toBeNull();
  });
});
