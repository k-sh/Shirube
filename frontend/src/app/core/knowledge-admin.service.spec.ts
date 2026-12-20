import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminService } from './admin.service';
import { KnowledgeService, STRICT_CODEC } from './knowledge.service';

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
    http
      .expectOne((r) => r.url === '/api/knowledge/file' && r.params.get('root') === 'originals' && r.params.get('path') === 'x/y.xlsx')
      .flush({ file: { name: 'y' } });
    expect(await p).toEqual({ name: 'y' });
    // `+` を含むパスも空白にならないよう送る
    p = svc.tree('a+b');
    let req = http.expectOne((r) => r.url === '/api/knowledge/tree');
    expect(req.request.params.toString()).toBe('path=a%2Bb');
    req.flush({ entries: [] });
    await p;
    p = svc.file('knowledge', 'manual/C++.md');
    req = http.expectOne((r) => r.url === '/api/knowledge/file');
    expect(req.request.params.toString()).toBe('root=knowledge&path=manual%2FC%2B%2B.md');
    req.flush({ file: {} });
    await p;
    expect(svc.rawUrl('knowledge', 'a b/あ.md')).toBe('/api/knowledge/raw?root=knowledge&path=a%20b%2F%E3%81%82.md');
    expect(svc.rawUrl('originals', 'a', true)).toBe('/api/knowledge/raw?root=originals&path=a&download=1');
  });

  it('rawBuffer: バイト列で取得する', async () => {
    const p = svc.rawBuffer('/api/knowledge/raw?path=a.docx');
    const req = http.expectOne('/api/knowledge/raw?path=a.docx');
    expect(req.request.responseType).toBe('arraybuffer');
    const buf = new ArrayBuffer(2);
    req.flush(buf);
    expect(await p).toBe(buf);
  });

  it('search: 指定を 0 / 1 で送り、ディレクトリは指定時だけ送る', async () => {
    const base = { q: 'E1+', mode: 'content' as const, regex: true, caseSensitive: false, dir: '', dirRegex: false };
    let p = svc.search(base);
    let req = http.expectOne((r) => r.url === '/api/knowledge/search');
    expect(req.request.params.toString()).toBe('q=E1%2B&mode=content&regex=1&case=0&dirRegex=0');
    req.flush({ files: [] });
    expect(await p).toEqual({ files: [] });
    p = svc.search({ ...base, mode: 'name', regex: false, caseSensitive: true, dir: '本番$', dirRegex: true });
    req = http.expectOne((r) => r.url === '/api/knowledge/search');
    expect(req.request.params.get('dir')).toBe('本番$');
    expect(req.request.params.get('case')).toBe('1');
    expect(req.request.params.get('dirRegex')).toBe('1');
    expect(req.request.params.has('kb')).toBe(false);
    req.flush({ files: [1] });
    await p;
    // 複数構成では検索するナレッジを kb で送る
    p = svc.search({ ...base, kb: 'sys-1' });
    req = http.expectOne((r) => r.url === '/api/knowledge/search');
    expect(req.request.params.get('kb')).toBe('sys-1');
    req.flush({ files: [] });
    await p;
    // 中止すると要求を切断し、AbortError で終える
    const ac = new AbortController();
    p = svc.search(base, ac.signal);
    req = http.expectOne((r) => r.url === '/api/knowledge/search');
    ac.abort();
    expect(req.cancelled).toBe(true);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('STRICT_CODEC: 予約文字をすべてエンコードし、デコードできる', () => {
    expect(STRICT_CODEC.encodeKey('a+b')).toBe('a%2Bb');
    expect(STRICT_CODEC.encodeValue('$=?/')).toBe('%24%3D%3F%2F');
    expect(STRICT_CODEC.decodeKey('a%2Bb')).toBe('a+b');
    expect(STRICT_CODEC.decodeValue('%24')).toBe('$');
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
    expect(await call(svc.providerModels(), 'GET', '/api/admin/llm/models', { ok: true, models: ['a'], truncated: false })).toEqual({
      ok: true,
      models: ['a'],
      truncated: false,
    });
    expect(await call(svc.settings(), 'GET', '/api/admin/settings', { settings: 1, allowMockAgent: true })).toEqual({ settings: 1, allowMockAgent: true });
    expect(await call(svc.saveSettings({}), 'PUT', '/api/admin/settings', { settings: 2 })).toBe(2);
    expect(
      await call(svc.testConnection('llm'), 'POST', '/api/admin/settings/test', { ok: true, message: 'm' }, (b) => expect(b).toEqual({ target: 'llm' })),
    ).toEqual({ ok: true, message: 'm' });
    expect(
      await call(svc.testConnection('summary', { lightModel: { summaryModel: 's' } }), 'POST', '/api/admin/settings/test', { ok: true, message: 'm' }, (b) =>
        expect(b).toEqual({ target: 'summary', settings: { lightModel: { summaryModel: 's' } } }),
      ),
    ).toEqual({
      ok: true,
      message: 'm',
    });
    expect(await call(svc.agentsMd(), 'GET', '/api/admin/agents-md', { content: 'c', missingVars: [] })).toEqual({ content: 'c', missingVars: [] });
    await call(svc.saveAgentsMd('x'), 'PUT', '/api/admin/agents-md', {}, (b) => expect(b).toEqual({ content: 'x' }));
    expect(await call(svc.generatedAgentsMd(), 'GET', '/api/admin/agents-md/generated', { content: 'g' })).toBe('g');
  });

  it('SKILL', async () => {
    expect(await call(svc.skills(), 'GET', '/api/admin/skills', { skills: [1] })).toEqual([1]);
    expect(
      await call(svc.createSkill('n', 'd'), 'POST', '/api/admin/skills', { skills: [2] }, (b) => expect(b).toEqual({ name: 'n', description: 'd' })),
    ).toEqual([2]);
    await call(svc.deleteSkill('n'), 'DELETE', '/api/admin/skills/n', {});
    expect(
      await call(svc.skillFile('n', 'SKILL.md'), 'GET', '/api/admin/skills/n/files', { content: 'c' }, (_b, p) => expect(p.toString()).toBe('path=SKILL.md')),
    ).toBe('c');
    await call(svc.saveSkillFile('n', 'a.md', 'x'), 'PUT', '/api/admin/skills/n/files', {}, (b, p) => {
      expect(b).toEqual({ content: 'x' });
      expect(p.get('path')).toBe('a.md');
    });
    // 新しいファイルの作成(既にあればサーバが 409)
    await call(svc.createSkillFile('n', 'refs/a+b.md'), 'POST', '/api/admin/skills/n/files', {}, (b, p) => {
      expect(b).toEqual({});
      expect(p.toString()).toBe('path=refs%2Fa%2Bb.md');
    });
    await call(svc.deleteSkillFile('n', 'a+b.md'), 'DELETE', '/api/admin/skills/n/files', {}, (_b, p) => expect(p.toString()).toBe('path=a%2Bb.md'));
  });

  it('フィードバック', async () => {
    const page = { items: [], total: 0 };
    expect(await call(svc.feedback(), 'GET', '/api/admin/feedback', page, (_b, p) => expect(p.toString()).toBe(''))).toEqual(page);
    await call(svc.feedback({ rating: 'bad', status: 'open', hasMemo: true, limit: 50, offset: 100 }), 'GET', '/api/admin/feedback', page, (_b, p) =>
      expect(p.toString()).toBe('rating=bad&status=open&hasMemo=true&limit=50&offset=100'),
    );
    expect(await call(svc.feedbackDetail(3), 'GET', '/api/admin/feedback/3', { feedback: { id: 3 } })).toEqual({ id: 3 });
    expect(
      await call(svc.setFeedbackStatus([1, 2], 'done'), 'PATCH', '/api/admin/feedback', { updated: 2 }, (b) =>
        expect(b).toEqual({ ids: [1, 2], status: 'done' }),
      ),
    ).toBe(2);
    await call(svc.deleteFeedback(3), 'DELETE', '/api/admin/feedback/3', { ok: true });
    const proposal = { summary: 's', changes: [], ignored: 0 };
    expect(
      await call(svc.proposals([1, 2], 'big'), 'POST', '/api/admin/feedback/proposals', { proposal }, (b) => expect(b).toEqual({ ids: [1, 2], model: 'big' })),
    ).toEqual(proposal);
  });

  it('SKILL の zip: ダウンロードのリンクと、zip の読み込み(multipart で file を送る)', async () => {
    expect(svc.agentConfigExportUrl()).toBe('/api/admin/agent-config/export');
    expect(svc.agentConfigExportUrl('a b')).toBe('/api/admin/agent-config/export?skill=a%20b');
    const file = new File(['zip'], 'skills.zip');
    const r = { skills: [{ name: 'a', files: [] }], skipped: [] };
    expect(
      await call(svc.importSkills(file), 'POST', '/api/admin/agent-config/import', r, (b) => {
        expect(b).toBeInstanceOf(FormData);
        expect((b as FormData).get('file')).toBeInstanceOf(File);
      }),
    ).toEqual(r);
  });

  it('溜めた変更をまとめて保存する(メモは空なら送らない)・版のメモを保存する', async () => {
    const changes = [
      { path: 'AGENTS.md', content: 'x' },
      { path: 'a/b.md', from: 'a/c.md' },
      { path: 'a/c.md', deleted: true as const },
    ];
    expect(
      await call(svc.commitAgentConfig(9, changes, '  メモ '), 'POST', '/api/admin/agent-config/commit', { version: 10 }, (b) =>
        expect(b).toEqual({ base: 9, changes, note: '  メモ ' }),
      ),
    ).toBe(10);
    expect(
      await call(svc.commitAgentConfig(9, changes, '   '), 'POST', '/api/admin/agent-config/commit', { version: null }, (b) =>
        expect(b).toEqual({ base: 9, changes }),
      ),
    ).toBeNull();
    expect(
      await call(svc.setAgentVersionNote(3, '直した'), 'PUT', '/api/admin/agent-history/3/note', { note: '直した' }, (b) =>
        expect(b).toEqual({ note: '直した' }),
      ),
    ).toBe('直した');
    expect(await call(svc.setAgentVersionNote(3, ''), 'PUT', '/api/admin/agent-history/3/note', { note: null })).toBeNull();
  });
  it('AGENT 設定の版の一覧・ファイル・戻す', async () => {
    const page = { items: [], total: 0 };
    expect(
      await call(svc.agentHistory(50, 100), 'GET', '/api/admin/agent-history', page, (_b, p) => {
        expect(p.get('limit')).toBe('50');
        expect(p.get('offset')).toBe('100');
        expect(p.has('path')).toBe(false);
      }),
    ).toEqual(page);
    expect(
      await call(svc.agentHistory(50, 0, 'skills/a/b+c.md'), 'GET', '/api/admin/agent-history', page, (_b, p) =>
        expect(p.toString()).toBe('limit=50&offset=0&path=skills%2Fa%2Fb%2Bc.md'),
      ),
    ).toEqual(page);
    const cmp = { from: 2, to: 4, changes: [{ path: 'AGENTS.md', kind: 'modified' }] };
    expect(await call(svc.agentHistoryCompare(4, 2), 'GET', '/api/admin/agent-history/compare', cmp, (_b, p) => expect(p.toString()).toBe('a=4&b=2'))).toEqual(
      cmp,
    );
    const cmpFile = { path: 'x', from: 2, to: 4, before: 'A', after: null };
    expect(
      await call(svc.agentHistoryCompareFile(4, 2, 'skills/a/b+c.md'), 'GET', '/api/admin/agent-history/compare/file', cmpFile, (_b, p) =>
        expect(p.toString()).toBe('a=4&b=2&path=skills%2Fa%2Fb%2Bc.md'),
      ),
    ).toEqual(cmpFile);
    expect(
      await call(svc.agentHistoryFile(3, 'skills/a/b+c.md'), 'GET', '/api/admin/agent-history/3/file', { path: 'x', before: null, after: 'A' }, (_b, p) =>
        expect(p.toString()).toBe('path=skills%2Fa%2Fb%2Bc.md'),
      ),
    ).toEqual({ path: 'x', before: null, after: 'A' });
    expect(
      await call(svc.restoreAgentVersion(3, 9), 'POST', '/api/admin/agent-history/3/restore', { version: 10 }, (b) => expect(b).toEqual({ base: 9 })),
    ).toBe(10);
    expect(
      await call(svc.restoreAgentVersion(3, 9, { path: 'AGENTS.md' }), 'POST', '/api/admin/agent-history/3/restore', { version: null }, (b) =>
        expect(b).toEqual({ base: 9, path: 'AGENTS.md' }),
      ),
    ).toBeNull();
    await call(svc.restoreAgentVersion(3, 9, { skill: 'a' }), 'POST', '/api/admin/agent-history/3/restore', { version: 11 }, (b) =>
      expect(b).toEqual({ base: 9, skill: 'a' }),
    );
  });

  it('確認用の質問の一覧・登録・変更・削除と、実行', async () => {
    const c = { id: 3, question: 'q', system: null, skills: [], phrases: ['p'], memo: '', createdAt: 't', updatedAt: 't' };
    const input = { question: 'q', system: null, skills: [], phrases: ['p'], memo: '' };
    expect(await call(svc.evalCases(), 'GET', '/api/admin/eval/cases', { cases: [c] })).toEqual([c]);
    expect(await call(svc.createEvalCase(input), 'POST', '/api/admin/eval/cases', { case: c }, (b) => expect(b).toEqual(input))).toEqual(c);
    expect(await call(svc.updateEvalCase(3, input), 'PUT', '/api/admin/eval/cases/3', { case: c }, (b) => expect(b).toEqual(input))).toEqual(c);
    await call(svc.deleteEvalCase(3), 'DELETE', '/api/admin/eval/cases/3', {});
    const run = { id: 5, status: 'running' };
    expect(await call(svc.evalRuns(), 'GET', '/api/admin/eval/runs', { runs: [run] })).toEqual([run]);
    expect(await call(svc.evalRun(5), 'GET', '/api/admin/eval/runs/5', { run })).toEqual(run);
    expect(await call(svc.startEvalRun('fast'), 'POST', '/api/admin/eval/runs', { run }, (b) => expect(b).toEqual({ model: 'fast' }))).toEqual(run);
    expect(await call(svc.stopEvalRun(5), 'POST', '/api/admin/eval/runs/5/stop', { run })).toEqual(run);
  });

  it('AGENT 設定のファイルの一覧・読み書き・名前の変更', async () => {
    const tree = { layout: 'codex', instructions: 'AGENTS.md', skillsDir: '.agents/skills', files: [], skills: [], instructionsMissingVars: [] };
    expect(await call(svc.agentConfigTree(), 'GET', '/api/admin/agent-config/tree', tree)).toEqual(tree);
    const pv = { content: 'C', missingVars: [] };
    expect(
      await call(svc.agentPreview('AGENTS.md', '{{X}}'), 'POST', '/api/admin/agent-config/preview', pv, (b) =>
        expect(b).toEqual({ path: 'AGENTS.md', content: '{{X}}' }),
      ),
    ).toEqual(pv);
    const lint = { findings: [{ level: 'error', rule: 'missing-var', message: 'M', line: 1 }] };
    expect(
      await call(svc.agentLint('AGENTS.md', '{{X}}'), 'POST', '/api/admin/agent-config/lint', lint, (b) =>
        expect(b).toEqual({ path: 'AGENTS.md', content: '{{X}}' }),
      ),
    ).toEqual(lint);
    const q = (_b: unknown, p: URLSearchParams) => expect(p.toString()).toBe('path=.agents%2Fskills%2Fa%2Bb.md');
    expect(await call(svc.agentConfigFile('.agents/skills/a+b.md'), 'GET', '/api/admin/agent-config/file', { content: 'X' }, q)).toEqual({ content: 'X' });
    await call(svc.saveAgentConfigFile('.agents/skills/a+b.md', 'Y'), 'PUT', '/api/admin/agent-config/file', {}, (b, p) => {
      expect(b).toEqual({ content: 'Y' });
      q(b, p);
    });
    await call(svc.createAgentConfigFile('.agents/skills/a+b.md'), 'POST', '/api/admin/agent-config/file', {}, q);
    await call(svc.deleteAgentConfigFile('.agents/skills/a+b.md'), 'DELETE', '/api/admin/agent-config/file', {}, q);
    await call(svc.renameAgentConfig('a', 'b'), 'POST', '/api/admin/agent-config/rename', {}, (b) => expect(b).toEqual({ from: 'a', to: 'b' }));
  });

  it('統計は期間と時差を送る', async () => {
    const stats = { daily: [] };
    expect(
      await call(svc.stats(7, -540), 'GET', '/api/admin/stats', { stats }, (_b, p) => {
        expect(p.get('days')).toBe('7');
        expect(p.get('tz')).toBe('-540');
      }),
    ).toEqual(stats);
  });

  it('監査ログ・システム・クリーンアップ', async () => {
    const res = { logs: [], total: 0, actions: [] };
    expect(
      await call(svc.auditLogs(), 'GET', '/api/admin/audit-logs', res, (_b, p) => {
        expect(p.get('limit')).toBe('200');
        expect(p.has('q')).toBe(false);
      }),
    ).toEqual(res);
    // 条件は、指定したものだけをクエリに載せる
    await call(svc.auditLogs({ q: 'a b', action: 'login', from: '2026-01-01T00:00:00.000Z', to: '' }, 50), 'GET', '/api/admin/audit-logs', res, (_b, p) => {
      expect(p.get('limit')).toBe('50');
      expect(p.get('q')).toBe('a b');
      expect(p.get('action')).toBe('login');
      expect(p.get('from')).toBe('2026-01-01T00:00:00.000Z');
      expect(p.has('to')).toBe(false);
    });
    expect(await call(svc.system(), 'GET', '/api/admin/system', { knowledgeBases: [] })).toEqual({ knowledgeBases: [] });
    expect(await call(svc.cleanup(), 'POST', '/api/admin/cleanup', { files: 1, runs: 0 })).toEqual({ files: 1, runs: 0 });
  });
});

describe('AdminService.agentTrial', () => {
  let svc: AdminService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(AdminService);
  });
  const req = { question: 'q', model: null, system: 'sys1', changes: [{ path: 'AGENTS.md', content: 'draft' }] };

  it('CSRF ヘッダ付きで送り、done 以外のイベントを渡す', async () => {
    document.cookie = 'XSRF-TOKEN=abc';
    const text =
      'event: progress\ndata: {"type":"progress","text":"p"}\n\n' +
      'event: trial_result\ndata: {"type":"trial_result","content":"A"}\n\nevent: done\ndata: {}\n\n';
    const fetchFn = vi.fn().mockImplementation(async () => new Response(text, { status: 200 }));
    svc.fetchFn = fetchFn;
    const events: unknown[] = [];
    const ac = new AbortController();
    await svc.agentTrial(req, (e) => events.push(e), ac.signal);
    expect(events).toEqual([
      { type: 'progress', text: 'p' },
      { type: 'trial_result', content: 'A' },
    ]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('/api/admin/agent-config/trial');
    expect(init.method).toBe('POST');
    expect(init.signal).toBe(ac.signal);
    expect(init.headers['X-XSRF-TOKEN']).toBe('abc');
    expect(JSON.parse(init.body)).toEqual(req);
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    await svc.agentTrial(req, () => undefined, ac.signal);
    expect(fetchFn.mock.calls[1][1].headers['X-XSRF-TOKEN']).toBe('');
  });

  it('実行前の拒否はサーバの文言で例外にする', async () => {
    const signal = new AbortController().signal;
    svc.fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: '試し実行の実行中です' } }), { status: 409 }));
    await expect(svc.agentTrial(req, () => undefined, signal)).rejects.toThrow('試し実行の実行中です');
    svc.fetchFn = vi.fn().mockResolvedValue(new Response('x', { status: 500 }));
    await expect(svc.agentTrial(req, () => undefined, signal)).rejects.toThrow('試し実行に失敗しました (500)');
    svc.fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 400 }));
    await expect(svc.agentTrial(req, () => undefined, signal)).rejects.toThrow('試し実行に失敗しました (400)');
  });
});
