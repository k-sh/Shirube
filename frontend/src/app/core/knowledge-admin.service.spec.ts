import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminService } from './admin.service';
import { KnowledgeService } from './knowledge.service';

describe('KnowledgeService', () => {
  let svc: KnowledgeService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(KnowledgeService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('tree / file / rawUrl', async () => {
    let p: Promise<unknown> = svc.tree();
    http.expectOne((r) => r.url === '/api/knowledge/tree' && r.params.get('path') === '').flush({ entries: [{ name: 'a' }] });
    expect(await p).toEqual([{ name: 'a' }]);
    p = svc.file('originals', 'x/y.xlsx');
    http.expectOne((r) => r.url === '/api/knowledge/file' && r.params.get('root') === 'originals' && r.params.get('path') === 'x/y.xlsx').flush({ file: { name: 'y' } });
    expect(await p).toEqual({ name: 'y' });
    expect(svc.rawUrl('knowledge', 'a b/あ.md')).toBe('/api/knowledge/raw?root=knowledge&path=a%20b%2F%E3%81%82.md');
    expect(svc.rawUrl('originals', 'a', true)).toBe('/api/knowledge/raw?root=originals&path=a&download=1');
  });
});

describe('AdminService', () => {
  let svc: AdminService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(AdminService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function call<T>(p: Promise<T>, method: string, url: string, flush: object, check?: (body: unknown, params: URLSearchParams) => void): Promise<T> {
    const req = http.expectOne((r) => r.method === method && r.url === url);
    check?.(req.request.body, new URLSearchParams(req.request.params.toString()));
    req.flush(flush);
    return p;
  }

  it('ユーザ管理', async () => {
    expect(await call(svc.users(), 'GET', '/api/admin/users', { users: [1] })).toEqual([1]);
    const body = { username: 'a', displayName: 'A', password: 'p', role: 'user' as const };
    expect(await call(svc.createUser(body), 'POST', '/api/admin/users', { user: 2 }, (b) => expect(b).toEqual(body))).toBe(2);
    expect(await call(svc.updateUser(3, { role: 'admin' }), 'PATCH', '/api/admin/users/3', { user: 3 }, (b) => expect(b).toEqual({ role: 'admin' }))).toBe(3);
    await call(svc.resetPassword(3, 'pw'), 'POST', '/api/admin/users/3/password', {}, (b) => expect(b).toEqual({ password: 'pw' }));
    await call(svc.deleteUser(3), 'DELETE', '/api/admin/users/3', {});
  });

  it('設定・接続テスト・AGENTS.md', async () => {
    expect(await call(svc.settings(), 'GET', '/api/admin/settings', { settings: 1, allowMockAgent: true })).toEqual({ settings: 1, allowMockAgent: true });
    expect(await call(svc.saveSettings({}), 'PUT', '/api/admin/settings', { settings: 2 })).toBe(2);
    expect(await call(svc.testConnection('llm'), 'POST', '/api/admin/settings/test', { ok: true, message: 'm' }, (b) => expect(b).toEqual({ target: 'llm' }))).toEqual({
      ok: true,
      message: 'm',
    });
    expect(await call(svc.agentsMd(), 'GET', '/api/admin/agents-md', { content: 'c' })).toBe('c');
    await call(svc.saveAgentsMd('x'), 'PUT', '/api/admin/agents-md', {}, (b) => expect(b).toEqual({ content: 'x' }));
  });

  it('SKILL', async () => {
    expect(await call(svc.skills(), 'GET', '/api/admin/skills', { skills: [1] })).toEqual([1]);
    expect(await call(svc.createSkill('n', 'd'), 'POST', '/api/admin/skills', { skills: [2] }, (b) => expect(b).toEqual({ name: 'n', description: 'd' }))).toEqual([2]);
    await call(svc.deleteSkill('n'), 'DELETE', '/api/admin/skills/n', {});
    expect(await call(svc.skillFile('n', 'SKILL.md'), 'GET', '/api/admin/skills/n/files', { content: 'c' }, (_b, p) => expect(p.get('path')).toBe('SKILL.md'))).toBe('c');
    await call(svc.saveSkillFile('n', 'a.md', 'x'), 'PUT', '/api/admin/skills/n/files', {}, (b, p) => {
      expect(b).toEqual({ content: 'x' });
      expect(p.get('path')).toBe('a.md');
    });
    await call(svc.deleteSkillFile('n', 'a.md'), 'DELETE', '/api/admin/skills/n/files', {}, (_b, p) => expect(p.get('path')).toBe('a.md'));
  });

  it('監査ログ・システム・クリーンアップ', async () => {
    expect(await call(svc.auditLogs(), 'GET', '/api/admin/audit-logs', { logs: [1] }, (_b, p) => expect(p.get('limit')).toBe('200'))).toEqual([1]);
    expect(await call(svc.system(), 'GET', '/api/admin/system', { knowledgeDir: 'k' })).toEqual({ knowledgeDir: 'k' });
    expect(await call(svc.cleanup(), 'POST', '/api/admin/cleanup', { files: 1, runs: 0 })).toEqual({ files: 1, runs: 0 });
  });
});
