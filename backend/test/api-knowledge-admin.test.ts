import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app';
import { login, setup, tmpDir, write, type TestCtx } from './helpers';

const enc = encodeURIComponent;

describe('ナレッジ API', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  beforeAll(async () => {
    t = await setup();
    a = await login(t.app);
  });

  it('未ログインは 401', async () => {
    expect((await request(t.app).get('/api/knowledge/tree')).status).toBe(401);
  });

  it('tree: ルート・サブディレクトリ', async () => {
    const top = await a.agent.get('/api/knowledge/tree');
    expect(top.body.entries).toEqual([{ name: 'default', path: 'default', type: 'dir' }]);
    const r = await a.agent.get('/api/knowledge/tree?path=default');
    expect(r.body.path).toBe('default');
    expect(r.body.entries.map((e: { name: string }) => e.name)).not.toContain('.secret');
    const sub = await a.agent.get('/api/knowledge/tree?path=default/sys');
    expect(sub.body.entries).toHaveLength(3);
  });

  it('file: markdown・原本 Excel', async () => {
    const r = await a.agent.get(`/api/knowledge/file?path=${enc('default/sys/手順.md')}`);
    expect(r.body.file).toMatchObject({ kind: 'markdown', original: 'default/sys/手順書.xlsx', originalSheet: '2' });
    const o = await a.agent.get(`/api/knowledge/file?root=originals&path=${enc('default/sys/手順書.xlsx')}`);
    expect(o.body.file.sheets[0].rows[0]).toEqual(['原本', '1']);
  });

  it.each([
    ['default/../package.json', 400],
    ['default/%2e%2e/x', 400],
    ['default//etc/passwd', 400],
    ['default/.secret/s.md', 400],
    ['default/escape/leak.md', 404],
    ['default/leak-link.md', 404],
    ['default/none.md', 404],
    ['other/x.md', 404],
  ])('不正・ルート外パス %s → %d', async (p, status) => {
    const q = p.includes('%') ? p : enc(p);
    expect((await a.agent.get(`/api/knowledge/file?path=${q}`)).status).toBe(status);
    expect((await a.agent.get(`/api/knowledge/raw?path=${q}`)).status).toBe(status);
  });

  it('不正な root は 400', async () => {
    expect((await a.agent.get('/api/knowledge/file?root=data&path=x')).status).toBe(400);
    expect((await a.agent.get('/api/knowledge/file')).status).toBe(400);
  });

  it('raw: 画像は inline、それ以外は添付、download=1 で添付', async () => {
    const img = await a.agent.get(`/api/knowledge/raw?path=${enc('default/sys/img.png')}`);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['content-disposition']).toMatch(/^inline/);
    expect(img.headers['content-security-policy']).toContain('sandbox');
    const dl = await a.agent.get(`/api/knowledge/raw?path=${enc('default/sys/img.png')}&download=1`);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    const xlsx = await a.agent.get(`/api/knowledge/raw?root=originals&path=${enc('default/sys/手順書.xlsx')}`);
    expect(xlsx.headers['content-type']).toBe('application/octet-stream');
    expect(xlsx.headers['content-disposition']).toContain('filename="___.xlsx"');
  });

  it('raw: リンクのファイルはリンクそのものの名前で Content-Type・ファイル名を決める', async () => {
    const kd = t.c.env.knowledgeBases[0].dir;
    write(kd, 'sys/real.bin', 'x');
    fs.symlinkSync(path.join(kd, 'sys/real.bin'), path.join(kd, 'sys/alias.png'));
    const r = await a.agent.get(`/api/knowledge/raw?path=${enc('default/sys/alias.png')}`);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['content-disposition']).toContain('alias.png');
  });
});

describe('管理 API: 設定・AGENTS.md・SKILL・監査ログ', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });

  it('設定の取得(マスク)・更新・検証エラー・config.toml 再生成', async () => {
    const put = (body: unknown) =>
      a.agent
        .put('/api/admin/settings')
        .set('x-xsrf-token', a.xsrf)
        .send(body as object);
    const r = await put({ llm: { apiKey: 'sk-secret', model: 'qwen3' } });
    expect(r.status).toBe(200);
    expect(r.body.settings.llm.apiKey).toBe('********');
    const g = await a.agent.get('/api/admin/settings');
    expect(g.body.settings.llm.model).toBe('qwen3');
    expect(g.body.allowMockAgent).toBe(true);
    expect(JSON.stringify(g.body)).not.toContain('sk-secret');
    expect(fs.readFileSync(path.join(t.c.workspace.codexHome, 'config.toml'), 'utf8')).toContain('model = "qwen3"');
    const bad = await put({ history: { compressThreshold: 0 } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('history.compressThreshold');
    const noBody = await a.agent.put('/api/admin/settings').set('x-xsrf-token', a.xsrf).set('content-type', 'application/json').send('null');
    expect(noBody.status).toBe(400);
    expect(t.c.repos.audit.list(5).some((l) => l.action === 'settings_updated')).toBe(true);
  });

  it('公開設定 /api/config は未ログインでも取得可', async () => {
    t.c.settings.update({ app: { title: 'My QA' } });
    const r = await request(t.app).get('/api/config');
    expect(r.body).toMatchObject({ title: 'My QA', maxUploadMb: 20 });
  });

  it('接続テスト: llm / embedding / summary', async () => {
    const test = (target: string) => a.agent.post('/api/admin/settings/test').set('x-xsrf-token', a.xsrf).send({ target });
    const llmOk = await test('llm');
    expect(llmOk.body).toEqual({ ok: true, message: `接続成功(Responses API・モデル ${t.c.settings.get().llm.model})` });
    expect(t.llm.probeCalls.at(-1)).toMatchObject({ format: 'responses', ep: { model: t.c.settings.get().llm.model } });
    expect((await test('embedding')).body).toEqual({ ok: true, message: '接続成功(nomic-embed-text・次元数 4)' });
    expect((await test('summary')).body.ok).toBe(false);
    t.c.settings.update({ lightModel: { summaryModel: 'tiny' } });
    expect((await test('summary')).body).toEqual({ ok: true, message: '接続成功(tiny): chat-response' });
    t.c.settings.update({ lightModel: { embeddingModel: '' } });
    expect((await test('embedding')).body).toEqual({ ok: false, message: 'Embedding モデルが設定されていません' });
    t.llm.probeImpl = () => {
      throw new Error('ECONNREFUSED');
    };
    expect((await test('llm')).body).toEqual({ ok: false, message: 'ECONNREFUSED' });
    t.llm.probeImpl = () => undefined;
    // 実行方式の API 形式で確かめる。保存済みの設定が使えない組み合わせなら理由を返す
    t.c.settings.update({ agent: { runner: 'claude-code' }, llm: { provider: 'ollama' } });
    expect((await test('llm')).body.message).toMatch(/^接続成功\(Anthropic Messages API・/);
    expect(t.llm.probeCalls.at(-1)?.format).toBe('anthropic-messages');
    // original-agentは、ツール呼び出しに対応しているかまで確かめる
    t.c.settings.update({ agent: { runner: 'original-agent' }, llm: { provider: 'ollama' } });
    expect((await test('llm')).body.message).toMatch(/^接続成功\(Chat Completions API・.*ツール呼び出し対応\)$/);
    expect(t.llm.probeCalls.at(-1)).toMatchObject({ format: 'chat-completions', opts: { tools: true } });
    t.c.settings.update({ agent: { runner: 'claude-code' }, llm: { provider: 'ollama' } });
    expect(t.llm.probeCalls.length).toBeGreaterThan(0);
    const cur = t.c.settings.get();
    const spy = jest.spyOn(t.c.settings, 'get').mockReturnValue({ ...cur, llm: { ...cur.llm, provider: 'openai' } });
    expect((await test('llm')).body).toEqual({ ok: false, message: 'Claude Code では openai を使えません' });
    spy.mockRestore();
    expect((await test('bogus')).status).toBe(400);
  });

  it('接続テスト: 画面で編集中の値(保存前)で確かめる。伏せ字の API キーは、保存済みと同じベース URL のときだけ使う', async () => {
    t.c.settings.update({ agent: { runner: 'original-agent' }, llm: { provider: 'ollama', baseUrl: 'http://saved/v1', apiKey: 'saved-key', model: 'old' } });
    const test = (target: string, settings: unknown) => a.agent.post('/api/admin/settings/test').set('x-xsrf-token', a.xsrf).send({ target, settings });
    // 保存していないモデル・URL で確かめ、保存済みの設定は変えない
    const r = await test('llm', { llm: { model: 'new', apiKey: '********' } });
    expect(r.body.message).toContain('モデル new');
    expect(t.llm.probeCalls.at(-1)?.ep).toEqual({ baseUrl: 'http://saved/v1', apiKey: 'saved-key', model: 'new' });
    expect(t.c.settings.get().llm.model).toBe('old');
    // 保存していない URL へは、保存済みのキーを送らない
    await test('llm', { llm: { baseUrl: 'http://other/v1', apiKey: '********' } });
    expect(t.llm.probeCalls.at(-1)?.ep).toEqual({ baseUrl: 'http://other/v1', apiKey: '', model: 'old' });
    // 入力したキーはそのまま使う
    await test('llm', { llm: { baseUrl: 'http://other/v1', apiKey: 'typed' } });
    expect(t.llm.probeCalls.at(-1)?.ep.apiKey).toBe('typed');
    // 既定のモデルが空ならエラー
    expect((await test('llm', { llm: { model: '' } })).body).toEqual({ ok: false, message: '既定のモデルが設定されていません' });
    // 値が不正なら、項目と理由を返す
    const bad = await test('llm', { llm: { baseUrl: 'not a url' } });
    expect(bad.body.ok).toBe(false);
    expect(bad.body.message).toMatch(/^設定値が不正です: llm\.baseUrl /);
    expect((await test('llm', { nope: {} })).body).toEqual({ ok: false, message: '不明な設定セクション: nope' });
    // 軽量モデルも編集中の値で確かめる
    t.c.settings.update({ lightModel: { baseUrl: 'http://lm/v1', apiKey: 'lm-key', summaryModel: '' } });
    expect((await test('summary', { lightModel: { summaryModel: 'draft-sum', apiKey: '********' } })).body).toEqual({
      ok: true,
      message: '接続成功(draft-sum): chat-response',
    });
    expect(t.c.settings.get().lightModel.summaryModel).toBe('');
  });

  it('接続先のモデル一覧: 保存済みの接続先から取得し、失敗は ok: false', async () => {
    t.llm.listModelsImpl = () => ['a', 'b'];
    expect((await a.agent.get('/api/admin/llm/models')).body).toEqual({ ok: true, models: ['a', 'b'], truncated: false });
    t.llm.listModelsImpl = () => {
      throw new Error('HTTP 401');
    };
    const before = t.c.settings.get();
    expect((await a.agent.get('/api/admin/llm/models')).body).toEqual({ ok: false, message: 'HTTP 401' });
    expect(t.c.settings.get()).toEqual(before);
  });

  it('AGENTS.md の取得・保存', async () => {
    expect((await a.agent.get('/api/admin/agents-md')).body.content).toContain('Knowledge Compass ナレッジ検索エージェント');
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# new' }).expect(200);
    expect((await a.agent.get('/api/admin/agents-md')).body.content).toBe('# new');
    expect((await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({})).status).toBe(400);
  });

  it('AGENTS.md の自動生成: 保存せずに返し、そのまま保存できる(単一構成)', async () => {
    const before = (await a.agent.get('/api/admin/agents-md')).body.content;
    t.c.settings.update({ app: { systems: ['販売'] } });
    const { content } = (await a.agent.get('/api/admin/agents-md/generated').expect(200)).body;
    expect(content).toContain('- `knowledge-search`: ');
    expect(content).toContain('(調べるナレッジ: `knowledge/default/`)');
    expect(content).toContain('[運用手順.md](knowledge/default/運用手順.md)');
    expect(content).toContain('"system":"販売","environment":"本番","agent":"knowledge-search"');
    expect((await a.agent.get('/api/admin/agents-md')).body.content).toBe(before);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content }).expect(200);
    expect((await a.agent.get('/api/admin/agents-md')).body).toEqual({ content });
  });

  it('SKILL の作成・ファイル編集・削除と同期', async () => {
    const x = a.xsrf;
    const created = await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'faq', description: 'FAQ 検索' });
    expect(created.status).toBe(201);
    expect(created.body.skills.map((s: { name: string }) => s.name)).toEqual(['faq', 'knowledge-search']);
    expect((await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'Bad Name' })).status).toBe(400);
    expect((await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'faq' })).status).toBe(409);

    await a.agent.put('/api/admin/skills/faq/files?path=scripts/run.md').set('x-xsrf-token', x).send({ content: 'step' }).expect(200);
    expect((await a.agent.get('/api/admin/skills/faq/files?path=scripts/run.md')).body).toEqual({ path: 'scripts/run.md', content: 'step' });
    expect(fs.existsSync(path.join(t.c.workspace.codexHome, 'skills/faq/scripts/run.md'))).toBe(true);
    expect((await a.agent.put('/api/admin/skills/faq/files?path=../x').set('x-xsrf-token', x).send({ content: '' })).status).toBe(400);
    expect((await a.agent.get('/api/admin/skills/faq/files')).status).toBe(400);
    // 新しいファイルの作成: 既存のパス(SKILL.md・作成済みのファイル)は上書きせず 409
    await a.agent.post('/api/admin/skills/faq/files?path=refs/new.md').set('x-xsrf-token', x).expect(201);
    expect((await a.agent.get('/api/admin/skills/faq/files?path=refs/new.md')).body.content).toBe('');
    const dup = await a.agent.post('/api/admin/skills/faq/files?path=SKILL.md').set('x-xsrf-token', x);
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toContain('既にあります');
    expect((await a.agent.get('/api/admin/skills/faq/files?path=SKILL.md')).body.content).not.toBe('');
    await a.agent.delete('/api/admin/skills/faq/files?path=refs/new.md').set('x-xsrf-token', x).expect(200);
    expect((await a.agent.get('/api/admin/skills/none/files?path=SKILL.md')).status).toBe(404);

    await a.agent.delete('/api/admin/skills/faq/files?path=scripts/run.md').set('x-xsrf-token', x).expect(200);
    expect((await a.agent.delete('/api/admin/skills/faq/files?path=SKILL.md').set('x-xsrf-token', x)).status).toBe(400);
    await a.agent.delete('/api/admin/skills/faq').set('x-xsrf-token', x).expect(200);
    expect((await a.agent.delete('/api/admin/skills/faq').set('x-xsrf-token', x)).status).toBe(404);
    expect(fs.existsSync(path.join(t.c.workspace.codexHome, 'skills/faq'))).toBe(false);
    expect((await a.agent.get('/api/admin/skills')).body.skills).toHaveLength(1);
    const actions = t.c.repos.audit.list(20).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['skill_created', 'skill_file_saved', 'skill_file_deleted', 'skill_deleted']));
  });

  it('実行方式の情報: /settings に runners、/system に選んだ方式の configHome', async () => {
    const s = await a.agent.get('/api/admin/settings');
    expect(s.body.runners.map((r: { id: string }) => r.id)).toEqual([
      'original-agent',
      'claude-code',
      'codex',
      'gemini-cli',
      'copilot-cli',
      'opencode',
      'mock',
    ]);
    expect(s.body.runners[1]).toMatchObject({
      id: 'claude-code',
      osSandbox: false,
      providers: { ollama: 'anthropic-messages', litellm: 'anthropic-messages', vllm: 'anthropic-messages', llamacpp: 'anthropic-messages' },
    });
    const home = async () => (await a.agent.get('/api/admin/system')).body;
    t.c.settings.update({ agent: { runner: 'codex' } });
    expect(await home()).toMatchObject({ configHome: { name: 'CODEX_HOME', path: t.c.workspace.codexHome } });
    expect(await home()).not.toHaveProperty('codexHome');
    t.c.settings.update({ agent: { runner: 'opencode' } });
    expect((await home()).configHome).toEqual({ name: 'OPENCODE_CONFIG_DIR', path: t.c.workspace.runnerHome('opencode') });
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    expect((await home()).configHome).toBeNull();
  });

  it('5 つの CLI と original-agent のランナーが登録され、設定を保存すると設定のひな形が書かれる', async () => {
    const runners = (t.c.chat as unknown as { d: { runners: Record<string, unknown> } }).d.runners;
    expect(Object.keys(runners).sort()).toEqual(['claude-code', 'codex', 'copilot-cli', 'gemini-cli', 'mock', 'opencode', 'original-agent']);
    await a.agent
      .put('/api/admin/settings')
      .set('x-xsrf-token', a.xsrf)
      .send({ agent: { runner: 'gemini-cli' }, llm: { provider: 'litellm' } })
      .expect(200);
    expect(fs.readFileSync(path.join(t.c.workspace.runnerHome('gemini-cli'), '.gemini/settings.json'), 'utf8')).toContain('gemini-api-key');
    expect(fs.readFileSync(path.join(t.c.workspace.runnerHome('claude-code'), 'settings.json'), 'utf8')).toContain('WebFetch');
    const bad = await a.agent
      .put('/api/admin/settings')
      .set('x-xsrf-token', a.xsrf)
      .send({ llm: { provider: 'ollama' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('llm.provider');
  });

  it('監査ログ・システム情報・手動クリーンアップ', async () => {
    const logs = await a.agent.get('/api/admin/audit-logs?limit=1');
    expect(logs.body.logs).toHaveLength(1);
    expect(logs.body.logs[0]).toMatchObject({ action: 'login', username: 'admin' });
    expect((await a.agent.get('/api/admin/audit-logs?limit=abc')).body.logs.length).toBeGreaterThan(0);
    const sys = await a.agent.get('/api/admin/system');
    expect(sys.body).toMatchObject({ runningAgents: 0 });
    expect(sys.body).not.toHaveProperty('knowledgeDir');
    expect(sys.body.knowledgeBases).toEqual([
      {
        index: 1,
        name: 'default',
        nameVar: 'KNOWLEDGE_NAME1',
        dir: t.c.env.knowledgeBases[0].dir,
        dirVar: 'KNOWLEDGE_DIR1',
        originalsDir: t.c.env.knowledgeBases[0].originalsDir,
        originalsVar: 'ORIGINALS_DIR1',
        workspacePath: 'knowledge/default/',
      },
    ]);
    expect((await a.agent.post('/api/admin/cleanup').set('x-xsrf-token', a.xsrf)).body).toEqual({ files: 0, runs: 0 });
  });

  it('原本ディレクトリ未設定時は null', async () => {
    const t2 = await setup({ originalsDir: undefined });
    const a2 = await login(t2.app);
    expect((await a2.agent.get('/api/admin/system')).body.knowledgeBases[0].originalsDir).toBeNull();
  });
});

describe('アプリ全般', () => {
  it('セキュリティヘッダ・未定義 API は 404・JSON 不正は 400・巨大 JSON は 413', async () => {
    const t = await setup();
    const a = await login(t.app);
    const r = await request(t.app).get('/api/health');
    expect(r.headers['content-security-policy']).toContain("script-src 'self'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect((await request(t.app).get('/api/nope')).status).toBe(404);
    expect((await request(t.app).get('/not-api')).status).toBe(404);
    const bad = await a.agent.post('/api/auth/login').set('x-xsrf-token', a.xsrf).set('content-type', 'application/json').send('{bad');
    expect(bad.status).toBe(400);
    const huge = await a.agent
      .post('/api/auth/login')
      .set('x-xsrf-token', a.xsrf)
      .send({ username: 'x'.repeat(3 * 1024 * 1024) });
    expect(huge.status).toBe(413);
  });

  it('SPA の静的配信はビルド成果物のみ、その他のファイルは配信しない', async () => {
    const dist = tmpDir();
    write(dist, 'index.html', '<html>APP</html>');
    write(dist, 'main.js', 'js');
    write(dist, '.env', 'SECRET');
    const t = await setup({ frontendDist: dist });
    const app = createApp(t.c);
    expect((await request(app).get('/main.js')).text).toBe('js');
    expect((await request(app).get('/chat/abc')).text).toContain('APP');
    expect((await request(app).get('/.env')).text).not.toContain('SECRET');
    expect((await request(app).get('/../package.json')).text).not.toContain('knowledge-compass-backend');
    expect((await request(app).get('/api/unknown')).status).toBe(404);
  });

  it('想定外エラーは 500 で詳細を隠す・multer の他エラーは 400', async () => {
    const t = await setup();
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(t.c.repos.sessions, 'listByUser').mockImplementation(() => {
      throw new Error('db broken');
    });
    const a = await login(t.app);
    const r = await a.agent.get('/api/sessions');
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: { code: 'INTERNAL', message: '内部エラーが発生しました' } });
    const sid = t.c.repos.sessions.create(1, 's').id;
    const m = await a.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', a.xsrf).attach('other', Buffer.from('x'), 'a.txt');
    expect(m.status).toBe(400);
    expect(m.body.error.message).toContain('LIMIT_UNEXPECTED_FILE');
    spy.mockRestore();
  });
});
