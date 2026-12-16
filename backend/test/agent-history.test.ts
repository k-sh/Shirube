import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { AGENT_HISTORY_MAX, diffManifests } from '../src/services/agent-history.service';
import { login, setup, type TestCtx } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

const versions = (t: TestCtx) => t.c.agentHistory.list(100, 0).items;
const latest = (t: TestCtx) => versions(t)[0];

describe('AGENT 設定の版を残す', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });

  it('起動時に最初の版を残す(AGENTS.md と SKILL のファイル)', () => {
    const v = versions(t);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ action: 'initial', userName: null, userDeleted: false, detail: null, latest: true });
    expect(v[0].changes).toEqual([
      { path: 'AGENTS.md', kind: 'added' },
      { path: 'skills/knowledge-search/SKILL.md', kind: 'added' },
    ]);
  });

  it('保存・作成・削除ごとに操作と対象を残し、同じ内容なら残さない', async () => {
    const x = a.xsrf;
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x).send({ content: '# v2' }).expect(200);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x).send({ content: '# v2' }).expect(200);
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'faq' }).expect(201);
    await a.agent.post('/api/admin/skills/faq/files?path=references/a.md').set('x-xsrf-token', x).expect(201);
    await a.agent.put('/api/admin/skills/faq/files?path=references/a.md').set('x-xsrf-token', x).send({ content: 'A' }).expect(200);
    await a.agent.delete('/api/admin/skills/faq/files?path=references/a.md').set('x-xsrf-token', x).expect(200);
    await a.agent.delete('/api/admin/skills/faq').set('x-xsrf-token', x).expect(200);
    const v = versions(t);
    expect(v.map((x) => [x.action, x.detail])).toEqual([
      ['skill_deleted', { name: 'faq' }],
      ['skill_file_deleted', { name: 'faq', path: 'references/a.md' }],
      ['skill_file_saved', { name: 'faq', path: 'references/a.md' }],
      ['skill_file_saved', { name: 'faq', path: 'references/a.md' }],
      ['skill_created', { name: 'faq' }],
      ['agents_md_saved', null],
      ['initial', null],
    ]);
    expect(v[0].userName).toBe('管理者');
    expect(v[0].changes).toEqual([{ path: 'skills/faq/SKILL.md', kind: 'deleted' }]);
    expect(v[3].changes).toEqual([{ path: 'skills/faq/references/a.md', kind: 'added' }]);
    expect(v[2].changes).toEqual([{ path: 'skills/faq/references/a.md', kind: 'modified' }]);
    expect(v[5].changes).toEqual([{ path: 'AGENTS.md', kind: 'modified' }]);
    expect(v.map((x) => x.latest)).toEqual([true, false, false, false, false, false, false]);
  });

  it('起動時に画面の外での変更を残し、変わっていなければ残さない', () => {
    fs.writeFileSync(t.c.workspace.agentsMdPath, '# 手で編集');
    t.c.agentHistory.recordStartup();
    t.c.agentHistory.recordStartup();
    const v = versions(t);
    expect(v.map((x) => x.action)).toEqual(['external', 'initial']);
    expect(v[0].changes).toEqual([{ path: 'AGENTS.md', kind: 'modified' }]);
  });

  it('画面で編集できないファイル(1MB 超・NUL を含む)と、ない AGENTS.md は版に含めない', () => {
    const dir = path.join(t.c.workspace.skillsDir, 'knowledge-search');
    fs.writeFileSync(path.join(dir, 'bin.dat'), Buffer.from([0x41, 0, 0x42]));
    fs.writeFileSync(path.join(dir, 'big.md'), 'x'.repeat(1024 * 1024 + 1));
    fs.writeFileSync(path.join(dir, 'ok.md'), 'ok');
    fs.rmSync(t.c.workspace.agentsMdPath);
    expect([...t.c.workspace.readConfigFiles().keys()]).toEqual(['skills/knowledge-search/SKILL.md', 'skills/knowledge-search/ok.md']);
  });

  it(`最新の ${AGENT_HISTORY_MAX} 個だけ残し、使われない内容を消す`, () => {
    for (let i = 0; i < AGENT_HISTORY_MAX + 2; i++) {
      t.c.workspace.setAgentsMd(`# ${i}`);
      t.c.agentHistory.record(1, 'agents_md_saved');
    }
    const { items, total } = t.c.agentHistory.list(100, 0);
    expect(total).toBe(AGENT_HISTORY_MAX);
    expect(items.at(-1)!.action).toBe('agents_md_saved');
    const blobs = t.c.db.prepare('SELECT COUNT(*) AS n FROM agent_blobs').get() as { n: number };
    // AGENTS.md の 100 通りと、変わらない SKILL.md の 1 つ
    expect(blobs.n).toBe(AGENT_HISTORY_MAX + 1);
    // 最も古い版は、直前の版を消したため何が変わったか分からず、変更なしとする(ファイルで絞った一覧にも出さない)
    const oldest = items.at(-1)!;
    expect(oldest.changes).toEqual([]);
    expect(t.c.agentHistory.fileDiff(oldest.id, 'AGENTS.md')).toEqual({ before: '# 2', after: '# 2' });
    expect(t.c.agentHistory.list(100, 0, 'AGENTS.md').total).toBe(AGENT_HISTORY_MAX - 1);
  });

  it('版の違いの比べ方', () => {
    expect(diffManifests({ a: '1', b: '2', c: '3' }, { b: '2', c: '4', d: '5' })).toEqual([
      { path: 'a', kind: 'deleted' },
      { path: 'c', kind: 'modified' },
      { path: 'd', kind: 'added' },
    ]);
  });
});

describe('AGENT 設定の版の API', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const restore = (id: number, body: object) => a.agent.post(`/api/admin/agent-history/${id}/restore`).set('x-xsrf-token', a.xsrf).send(body);

  it('一覧(新しい順・ページ)と、操作した管理者が削除されたことを示す', async () => {
    t.c.userAdmin.create(1, { username: 'sub', displayName: '副管理者', password: 'password1', role: 'admin' });
    const b = await login(t.app, 'sub', 'password1');
    await b.agent.put('/api/admin/agents-md').set('x-xsrf-token', b.xsrf).send({ content: '# sub' }).expect(200);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# admin' }).expect(200);
    const subId = (t.c.repos.users.findByUsername('sub') as { id: number }).id;
    t.c.userAdmin.delete(1, subId);
    const r = (await a.agent.get('/api/admin/agent-history?limit=2&offset=0').expect(200)).body;
    expect(r.total).toBe(3);
    expect(r.items.map((x: { action: string; userName: string | null; userDeleted: boolean }) => [x.action, x.userName, x.userDeleted])).toEqual([
      ['agents_md_saved', '管理者', false],
      ['agents_md_saved', null, true],
    ]);
    const rest = (await a.agent.get('/api/admin/agent-history?limit=2&offset=2').expect(200)).body;
    expect(rest.items.map((x: { action: string }) => x.action)).toEqual(['initial']);
    expect((await a.agent.get('/api/admin/agent-history?limit=0')).status).toBe(400);
  });

  it('ファイルで絞った一覧: そのファイルを追加・変更・削除した版だけを新しい順に返し、総数も絞った数', async () => {
    const x = a.xsrf;
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x).send({ content: '# one' }).expect(200);
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'hist-x' }).expect(201);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x).send({ content: '# two' }).expect(200);
    await a.agent.delete('/api/admin/skills/hist-x').set('x-xsrf-token', x).expect(200);
    const all = (await a.agent.get('/api/admin/agent-history?path=AGENTS.md').expect(200)).body;
    expect(all.total).toBe(3);
    expect(all.items.map((v: { action: string }) => v.action)).toEqual(['agents_md_saved', 'agents_md_saved', 'initial']);
    expect(all.items[0].latest).toBe(false);
    const page = (await a.agent.get('/api/admin/agent-history?path=AGENTS.md&limit=1&offset=1').expect(200)).body;
    expect(page).toMatchObject({ total: 3, items: [{ id: all.items[1].id }] });
    const skill = (await a.agent.get('/api/admin/agent-history?path=.agents/skills/hist-x/SKILL.md').expect(200)).body;
    expect(skill.items.map((v: { action: string; latest: boolean }) => [v.action, v.latest])).toEqual([
      ['skill_deleted', true],
      ['skill_created', false],
    ]);
    expect((await a.agent.get('/api/admin/agent-history?path=.agents/skills/nothing/x.md').expect(200)).body).toEqual({ items: [], total: 0, layout: 'codex' });
    expect((await a.agent.get('/api/admin/agent-history?path=nothing')).status).toBe(400);
    expect((await a.agent.get('/api/admin/agent-history?path=')).status).toBe(400);
  });

  it('ファイルの差分(直前の版の内容とこの版の内容。ないほうは null)と 404・400', async () => {
    const before = t.c.workspace.getAgentsMd();
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# new' }).expect(200);
    const [v2, v1] = versions(t);
    const get = (id: number | string, p: string) => a.agent.get(`/api/admin/agent-history/${id}/file?path=${encodeURIComponent(p)}`);
    expect((await get(v2.id, 'AGENTS.md').expect(200)).body).toEqual({ path: 'AGENTS.md', before, after: '# new' });
    expect((await get(v1.id, 'AGENTS.md')).body).toEqual({ path: 'AGENTS.md', before: null, after: before });
    await a.agent.delete('/api/admin/skills/knowledge-search').set('x-xsrf-token', a.xsrf).expect(200);
    const del = (await get(latest(t).id, '.agents/skills/knowledge-search/SKILL.md')).body;
    expect(del.after).toBeNull();
    expect(del.before).toContain('knowledge-search');
    expect((await get(9999, 'AGENTS.md')).status).toBe(404);
    expect((await get(v2.id, '.agents/skills/none/SKILL.md')).status).toBe(404);
    expect((await get('x', 'AGENTS.md')).status).toBe(400);
    expect((await a.agent.get(`/api/admin/agent-history/${v2.id}/file`)).status).toBe(400);
  });

  it('全体を戻す: AGENTS.md と SKILL をその版にし、版にない SKILL・ファイルを消し、新しい版と監査ログを残す', async () => {
    const x = a.xsrf;
    const first = latest(t);
    const original = t.c.workspace.getAgentsMd();
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x).send({ content: '# 変更' }).expect(200);
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'faq' }).expect(201);
    await a.agent.put('/api/admin/skills/knowledge-search/files?path=references/r.md').set('x-xsrf-token', x).send({ content: 'R' }).expect(200);
    await a.agent.delete('/api/admin/skills/knowledge-search/files?path=references/r.md').set('x-xsrf-token', x).expect(200);
    // 消した後に戻すと、references/r.md は戻る
    const withRef = versions(t)[1];
    await a.agent.delete('/api/admin/skills/knowledge-search').set('x-xsrf-token', x).expect(200);
    const r = await restore(withRef.id, { base: latest(t).id }).expect(200);
    expect(t.c.workspace.listSkills().map((s) => [s.name, s.files])).toEqual([
      ['faq', ['SKILL.md']],
      ['knowledge-search', ['SKILL.md', 'references/r.md']],
    ]);
    expect(latest(t)).toMatchObject({ id: r.body.version, action: 'restored', detail: { from: withRef.id }, userName: '管理者' });

    const r2 = await restore(first.id, { base: latest(t).id }).expect(200);
    expect(t.c.workspace.getAgentsMd()).toBe(original);
    expect(t.c.workspace.listSkills().map((s) => [s.name, s.files])).toEqual([['knowledge-search', ['SKILL.md']]]);
    expect(fs.existsSync(path.join(t.c.workspace.skillsDir, 'faq'))).toBe(false);
    expect(latest(t).changes.map((c) => c.path)).toEqual(['AGENTS.md', 'skills/faq/SKILL.md', 'skills/knowledge-search/references/r.md']);
    const logs = t.c.repos.audit.list(10).filter((l: { action: string }) => l.action === 'agent_config_restored');
    expect(logs).toHaveLength(2);
    expect(JSON.parse((logs[0] as { detail: string }).detail)).toEqual({ from: first.id, version: r2.body.version });

    // 今と同じ状態に戻しても版は増えない
    const count = versions(t).length;
    expect((await restore(first.id, { base: latest(t).id }).expect(200)).body).toEqual({ version: null });
    expect(versions(t)).toHaveLength(count);
  });

  it('ファイルを戻す: そのファイルだけを戻し、ほかのファイルはそのまま', async () => {
    const x = a.xsrf;
    const first = latest(t);
    const original = t.c.workspace.getAgentsMd();
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x).send({ content: '# 変更' }).expect(200);
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', x).send({ name: 'faq' }).expect(201);
    const r = await restore(first.id, { base: latest(t).id, path: 'AGENTS.md' }).expect(200);
    expect(t.c.workspace.getAgentsMd()).toBe(original);
    expect(t.c.workspace.listSkills().map((s) => s.name)).toEqual(['faq', 'knowledge-search']);
    expect(latest(t)).toMatchObject({ id: r.body.version, action: 'file_restored', detail: { from: first.id, path: 'AGENTS.md' } });
    expect(JSON.parse((t.c.repos.audit.list(1)[0] as { detail: string }).detail)).toMatchObject({ path: 'AGENTS.md' });
    // その版にないファイルは指定できない
    expect((await restore(first.id, { base: latest(t).id, path: '.agents/skills/faq/SKILL.md' })).status).toBe(400);
  });

  it('最新でない版を前提にすると 409、版がなければ 404、本文の誤りは 400', async () => {
    const first = latest(t);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# 変更' }).expect(200);
    const r = await restore(first.id, { base: first.id });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain('ほかの変更が先に保存されました');
    expect(t.c.workspace.getAgentsMd()).toBe('# 変更');
    expect((await restore(9999, { base: latest(t).id })).status).toBe(404);
    expect((await restore(first.id, {})).status).toBe(400);
    expect((await restore(first.id, { base: latest(t).id, extra: 1 })).status).toBe(400);
  });

  it('設定されていない番号のプレースホルダを戻そうとすると 400 で、ファイルを示し、何も書かない', async () => {
    const files = t.c.workspace.readConfigFiles();
    files.set('AGENTS.md', '{{KNOWLEDGE_DIR5}}');
    files.set('skills/knowledge-search/references/x.md', '{{KNOWLEDGE_DIR7}}');
    files.set('skills/knowledge-search/references/ok.md', 'ok');
    const id = t.c.repos.agentHistory.add({ createdAt: 't', userId: null, action: 'external', detail: null, files }, AGENT_HISTORY_MAX);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# now' }).expect(200);
    const r = await restore(id, { base: latest(t).id });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toContain('AGENTS.md、.agents/skills/knowledge-search/references/x.md');
    expect(r.body.error.details).toEqual([
      { path: 'AGENTS.md', message: '設定されていない環境変数のプレースホルダがあります: KNOWLEDGE_DIR5' },
      { path: '.agents/skills/knowledge-search/references/x.md', message: '設定されていない環境変数のプレースホルダがあります: KNOWLEDGE_DIR7' },
    ]);
    expect(t.c.workspace.getAgentsMd()).toBe('# now');
    expect(t.c.workspace.listSkills()[0].files).toEqual(['SKILL.md']);
    // 表示するパスの指定がなければ、内部のパスで示す
    expect(() => t.c.agentHistory.restore(id, latest(t).id, 1)).toThrow(
      expect.objectContaining({ message: expect.stringContaining('skills/knowledge-search/references/x.md') }),
    );
  });

  it('AGENT 設定でないパスの版は戻せない(400)', async () => {
    for (const bad of ['other/x.md', 'skills/Bad/x.md', 'skills/x', 'skills//x.md', 'skills/a/../../x.md']) {
      const files = new Map([[bad, 'x']]);
      const id = t.c.repos.agentHistory.add({ createdAt: 't', userId: null, action: 'external', detail: null, files }, AGENT_HISTORY_MAX);
      expect(() => t.c.agentHistory.restore(id, id, 1, { path: bad })).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    }
  });

  it('SKILL の中身がバイナリだけ残るときは、ディレクトリを残す', async () => {
    const first = latest(t);
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', a.xsrf).send({ name: 'faq' }).expect(201);
    fs.writeFileSync(path.join(t.c.workspace.skillsDir, 'faq', 'bin.dat'), Buffer.from([0]));
    await restore(first.id, { base: latest(t).id }).expect(200);
    expect(fs.readdirSync(path.join(t.c.workspace.skillsDir, 'faq'))).toEqual(['bin.dat']);
  });

  it('AGENTS.md のない版(画面の外で消したとき)に戻すと、AGENTS.md も消える', async () => {
    fs.rmSync(t.c.workspace.agentsMdPath);
    t.c.agentHistory.recordStartup();
    const gone = latest(t);
    expect(gone.changes).toEqual([{ path: 'AGENTS.md', kind: 'deleted' }]);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# back' }).expect(200);
    await restore(gone.id, { base: latest(t).id }).expect(200);
    expect(fs.existsSync(t.c.workspace.agentsMdPath)).toBe(false);
  });

  it('管理者以外は 403', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get('/api/admin/agent-history')).status).toBe(403);
    expect((await b.agent.post('/api/admin/agent-history/1/restore').set('x-xsrf-token', b.xsrf).send({ base: 1 })).status).toBe(403);
  });
});

describe('2 つの版の比較', () => {
  let t: TestCtx;
  let a: Agent;
  const put = (content: string) => a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content }).expect(200);
  const cmp = (q: string) => a.agent.get(`/api/admin/agent-history/compare${q}`);
  const cmpFile = (q: string) => a.agent.get(`/api/admin/agent-history/compare/file${q}`);
  const ids = () => versions(t).map((v) => v.id);
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });

  it('間の版をまとめた違いを、指定の順によらず古い版から新しい版への違いで返す', async () => {
    await put('# 2');
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', a.xsrf).send({ name: 'faq' }).expect(201);
    await put('# 4');
    const [v4, , v2, v1] = ids();
    const r = await cmp(`?a=${v1}&b=${v4}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      from: v1,
      to: v4,
      changes: [
        { path: 'AGENTS.md', kind: 'modified' },
        { path: '.agents/skills/faq/SKILL.md', kind: 'added' },
      ],
    });
    expect((await cmp(`?a=${v4}&b=${v1}`)).body).toEqual(r.body);
    // 戻る向きは入れ替えない(古い版から新しい版へ)
    expect((await cmp(`?a=${v2}&b=${v2}`)).body).toEqual({ from: v2, to: v2, changes: [] });
    // 版を比べても何も増えない
    expect(ids()).toHaveLength(4);
    expect(t.c.repos.audit.list(50).some((l) => l.action.includes('compare'))).toBe(false);
  });

  it('ファイルの内容は、ない方を null にして返す。構成のパスで指定する', async () => {
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', a.xsrf).send({ name: 'faq' }).expect(201);
    await put('# 3');
    const [v3, v2, v1] = ids();
    expect((await cmpFile(`?a=${v3}&b=${v1}&path=AGENTS.md`)).body).toEqual({ path: 'AGENTS.md', from: v1, to: v3, before: expect.any(String), after: '# 3' });
    const added = await cmpFile(`?a=${v1}&b=${v2}&path=${encodeURIComponent('.agents/skills/faq/SKILL.md')}`);
    expect(added.body).toMatchObject({ from: v1, to: v2, before: null, after: expect.stringContaining('faq') });
    // 古い版にあって新しい版にないファイルは after が null
    await a.agent.delete('/api/admin/skills/faq').set('x-xsrf-token', a.xsrf).expect(200);
    const [v4] = ids();
    const removed = await cmpFile(`?a=${v2}&b=${v4}&path=${encodeURIComponent('.agents/skills/faq/SKILL.md')}`);
    expect(removed.body).toMatchObject({ from: v2, to: v4, before: expect.stringContaining('faq'), after: null });
  });

  it('入力の誤りは 400、ない版・ファイルは 404、管理者以外は 403', async () => {
    const [v1] = ids();
    expect((await cmp('?a=1')).status).toBe(400);
    expect((await cmp(`?a=x&b=${v1}`)).status).toBe(400);
    expect((await cmp(`?a=0&b=${v1}`)).status).toBe(400);
    expect((await cmp(`?a=${v1}&b=999`)).body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect((await cmp(`?a=999&b=${v1}`)).status).toBe(404);
    expect((await cmpFile(`?a=${v1}&b=${v1}`)).status).toBe(400);
    expect((await cmpFile(`?a=${v1}&b=999&path=AGENTS.md`)).status).toBe(404);
    expect((await cmpFile(`?a=${v1}&b=${v1}&path=${encodeURIComponent('.agents/skills/none/SKILL.md')}`)).body.error).toMatchObject({ code: 'NOT_FOUND' });
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get(`/api/admin/agent-history/compare?a=${v1}&b=${v1}`)).status).toBe(403);
    expect((await b.agent.get(`/api/admin/agent-history/compare/file?a=${v1}&b=${v1}&path=AGENTS.md`)).status).toBe(403);
  });
});

describe('版のメモ', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const putNote = (id: number, body: object) => a.agent.put(`/api/admin/agent-history/${id}/note`).set('x-xsrf-token', a.xsrf).send(body);

  it('メモは、前後の空白を除いて保存し、版の一覧に出る。空なら消す。版と AGENT 設定は変わらない', async () => {
    const id = latest(t).id;
    const before = { count: versions(t).length, agents: t.c.workspace.getAgentsMd() };
    expect(latest(t).note).toBeNull();
    const r = await putNote(id, { note: '  環境を確かめる指示を追加\n' }).expect(200);
    expect(r.body).toEqual({ note: '環境を確かめる指示を追加' });
    expect(latest(t).note).toBe('環境を確かめる指示を追加');
    const listed = (await a.agent.get('/api/admin/agent-history').expect(200)).body.items[0];
    expect(listed.note).toBe('環境を確かめる指示を追加');
    expect(versions(t).length).toBe(before.count);
    expect(t.c.workspace.getAgentsMd()).toBe(before.agents);
    expect((await putNote(id, { note: '   ' }).expect(200)).body).toEqual({ note: null });
    expect(latest(t).note).toBeNull();
    const logs = t.c.repos.audit.list(10).filter((l: { action: string }) => l.action === 'agent_version_note_updated');
    expect(logs).toHaveLength(2);
  });

  it('200 文字までで、改行は使えず、余計な項目も受け付けない(400)', async () => {
    const id = latest(t).id;
    await putNote(id, { note: 'あ'.repeat(200) }).expect(200);
    expect((await putNote(id, { note: 'あ'.repeat(201) })).status).toBe(400);
    expect((await putNote(id, { note: '1 行目\n2 行目' })).status).toBe(400);
    expect((await putNote(id, { note: 'x', extra: 1 })).status).toBe(400);
    expect((await putNote(id, {})).status).toBe(400);
    expect(latest(t).note).toBe('あ'.repeat(200));
  });

  it('版がなければ 404、管理者でなければ 403', async () => {
    expect((await putNote(9999, { note: 'x' })).status).toBe(404);
    expect(() => t.c.agentHistory.setNote(9999, null)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect(
      (
        await b.agent
          .put(`/api/admin/agent-history/${latest(t).id}/note`)
          .set('x-xsrf-token', b.xsrf)
          .send({ note: 'x' })
      ).status,
    ).toBe(403);
  });

  it('record でメモを付けて残せる。復元した版には引き継がない', async () => {
    const first = latest(t);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', a.xsrf).send({ content: '# memo' }).expect(200);
    const id = t.c.agentHistory.record(1, 'agents_md_saved', null, '一言')!;
    expect(id).toBeNull();
    t.c.workspace.setAgentsMd('# memo2');
    const id2 = t.c.agentHistory.record(1, 'agents_md_saved', null, '一言')!;
    expect(versions(t).find((v) => v.id === id2)!.note).toBe('一言');
    const r = await a.agent.post(`/api/admin/agent-history/${first.id}/restore`).set('x-xsrf-token', a.xsrf).send({ base: id2 }).expect(200);
    expect(versions(t).find((v) => v.id === r.body.version)!.note).toBeNull();
  });
});

describe('変更のまとめての保存', () => {
  let t: TestCtx;
  let a: Agent;
  const KS = '.agents/skills/knowledge-search';
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const commit = (body: object) => a.agent.post('/api/admin/agent-config/commit').set('x-xsrf-token', a.xsrf).send(body);
  const base = () => latest(t).id;
  const files = () => t.c.workspace.readConfigFiles();

  it('書き込み・新しいファイル・削除がまとめて 1 つの版になり、メモが付く。監査ログが残る', async () => {
    const before = versions(t).length;
    const r = await commit({
      base: base(),
      note: '  まとめて直した  ',
      changes: [
        { path: 'AGENTS.md', content: '# 新しい指示' },
        { path: `${KS}/references/a.md`, content: 'a' },
        { path: `${KS}/references/b.md`, content: 'b' },
      ],
    }).expect(200);
    expect(versions(t).length).toBe(before + 1);
    expect(latest(t)).toMatchObject({ id: r.body.version, action: 'files_changed', detail: { count: 3 }, note: 'まとめて直した', userName: '管理者' });
    expect(files().get('AGENTS.md')).toBe('# 新しい指示');
    expect(files().get('skills/knowledge-search/references/a.md')).toBe('a');
    const r2 = await commit({
      base: base(),
      changes: [
        { path: `${KS}/references/b.md`, deleted: true },
        { path: 'AGENTS.md', content: '# 2' },
      ],
    }).expect(200);
    expect(latest(t)).toMatchObject({ id: r2.body.version, action: 'files_changed', detail: { count: 2 }, note: null });
    expect(files().has('skills/knowledge-search/references/b.md')).toBe(false);
    const logs = t.c.repos.audit.list(10).filter((l: { action: string }) => l.action === 'agent_config_committed');
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs[0])).toContain('skills/knowledge-search/references/b.md');
    expect(JSON.stringify(logs[0])).not.toContain('# 2');
  });

  it('操作は変更の中身から決める(書き込み 1 件・削除 1 件・新しい SKILL・SKILL の削除・名前の変更)', async () => {
    const act = () => latest(t);
    await commit({ base: base(), changes: [{ path: 'AGENTS.md', content: '# x' }] }).expect(200);
    expect(act()).toMatchObject({ action: 'agents_md_saved', detail: null });
    await commit({ base: base(), changes: [{ path: `${KS}/SKILL.md`, content: '---\nname: knowledge-search\ndescription: d\n---\n' }] }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_file_saved', detail: { name: 'knowledge-search', path: 'SKILL.md' } });
    await commit({ base: base(), changes: [{ path: `${KS}/references/a.md`, content: 'a' }] }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_file_saved', detail: { name: 'knowledge-search', path: 'references/a.md' } });
    await commit({ base: base(), changes: [{ path: `${KS}/references/a.md`, deleted: true }] }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_file_deleted', detail: { name: 'knowledge-search', path: 'references/a.md' } });
    // 新しい SKILL(SKILL.md だけ・参照ファイル付き・SKILL.md 以外の 1 件はあり得ない)
    await commit({ base: base(), changes: [{ path: '.agents/skills/faq/SKILL.md', content: 's' }] }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_created', detail: { name: 'faq' } });
    await commit({ base: base(), changes: [{ path: '.agents/skills/faq/references/x.md', content: 'x' }] }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_file_saved', detail: { name: 'faq', path: 'references/x.md' } });
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/faq/SKILL.md', deleted: true },
        { path: '.agents/skills/faq/references/x.md', deleted: true },
      ],
    }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_deleted', detail: { name: 'faq' } });
    expect(t.c.workspace.listSkills().map((x: { name: string }) => x.name)).toEqual(['knowledge-search']);
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new1/SKILL.md', content: 's' },
        { path: '.agents/skills/new1/references/r.md', content: 'r' },
      ],
    }).expect(200);
    expect(act()).toMatchObject({ action: 'skill_created', detail: { name: 'new1' } });
    // 名前の変更(1 つのファイル・フォルダ・SKILL ごと)
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new1/references/q.md', from: '.agents/skills/new1/references/r.md' },
        { path: '.agents/skills/new1/references/r.md', deleted: true },
      ],
    }).expect(200);
    expect(act()).toMatchObject({ action: 'renamed', detail: { from: 'skills/new1/references/r.md', to: 'skills/new1/references/q.md' } });
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new2/SKILL.md', from: '.agents/skills/new1/SKILL.md' },
        { path: '.agents/skills/new2/references/q.md', from: '.agents/skills/new1/references/q.md' },
        { path: '.agents/skills/new1/SKILL.md', deleted: true },
        { path: '.agents/skills/new1/references/q.md', deleted: true },
      ],
    }).expect(200);
    expect(act()).toMatchObject({ action: 'renamed', detail: { from: 'skills/new1', to: 'skills/new2' } });
    expect(
      t.c.workspace
        .listSkills()
        .map((x: { name: string }) => x.name)
        .sort(),
    ).toEqual(['knowledge-search', 'new2']);
    // 別々の名前の変更は files_changed
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new2/references/y.md', content: 'y' },
        { path: '.agents/skills/new2/references/w.md', content: 'w' },
      ],
    }).expect(200);
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new2/references/p.md', from: '.agents/skills/new2/references/y.md' },
        { path: '.agents/skills/new2/references/y.md', deleted: true },
        { path: '.agents/skills/new2/references/v.md', from: '.agents/skills/new2/references/w.md' },
        { path: '.agents/skills/new2/references/w.md', deleted: true },
      ],
    }).expect(200);
    expect(act()).toMatchObject({ action: 'files_changed', detail: { count: 4 } });
    // 写しだけ・写し元と削除が合わないものも files_changed
    await commit({ base: base(), changes: [{ path: '.agents/skills/new2/references/c.md', from: '.agents/skills/new2/references/p.md' }] }).expect(200);
    expect(act()).toMatchObject({ action: 'files_changed', detail: { count: 1 } });
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new2/references/d.md', from: '.agents/skills/new2/references/c.md' },
        { path: '.agents/skills/new2/references/p.md', deleted: true },
      ],
    }).expect(200);
    expect(act()).toMatchObject({ action: 'files_changed', detail: { count: 2 } });
    // 同じフォルダのまま(名前が変わらない)写しは名前の変更にしない
    await commit({
      base: base(),
      changes: [
        { path: '.agents/skills/new2/references/d.md', from: '.agents/skills/new2/references/d.md' },
        { path: '.agents/skills/new2/references/d.md', deleted: true },
      ],
    }).expect(400);
  });

  it('base が最新の版でなければ 409 で、何も書かない。結果が今と同じなら版を作らない', async () => {
    const old = base();
    await commit({ base: old, changes: [{ path: 'AGENTS.md', content: '# 1' }] }).expect(200);
    const r = await commit({ base: old, changes: [{ path: 'AGENTS.md', content: '# 2' }] });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain('ほかの管理者の変更が先に保存されています');
    expect(files().get('AGENTS.md')).toBe('# 1');
    const count = versions(t).length;
    const same = await commit({ base: base(), note: 'm', changes: [{ path: 'AGENTS.md', content: '# 1' }] }).expect(200);
    expect(same.body).toEqual({ version: null });
    expect(versions(t).length).toBe(count);
  });

  it('検証違反が 1 つでもあれば、何も書かない', async () => {
    const snapshot = files();
    const bad = async (changes: object[], status: number, code: string, path?: string) => {
      const r = await commit({ base: base(), changes: [{ path: `${KS}/references/ok.md`, content: 'ok' }, ...changes] });
      expect([r.status, r.body.error.code]).toEqual([status, code]);
      if (path) expect([JSON.stringify(changes), r.body.error.details[0].path]).toEqual([JSON.stringify(changes), path]);
      expect(files()).toEqual(snapshot);
    };
    await bad([{ path: 'other/x.md', content: 'x' }], 400, 'BAD_PATH');
    await bad([{ path: `${KS}/../x.md`, content: 'x' }], 400, 'BAD_PATH');
    await bad([{ path: `${KS}/.hidden`, content: 'x' }], 400, 'BAD_PATH');
    await bad([{ path: 'skills/x/y.md', content: 'x' }], 400, 'BAD_PATH');
    await bad([{ path: `${KS}/references/ok.md`, content: 'dup' }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: 'AGENTS.md', deleted: true }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: 'AGENTS.md', from: `${KS}/SKILL.md` }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: `${KS}/references/n.md`, from: 'AGENTS.md' }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: KS, content: 'x' }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: `${KS}/references`, content: 'x' }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: `${KS}/references/none.md`, deleted: true }], 404, 'NOT_FOUND', 'changes.1.path');
    await bad([{ path: `${KS}/references/n.md`, from: `${KS}/references/none.md` }], 404, 'NOT_FOUND', 'changes.1.from');
    await bad([{ path: '.agents/skills/Bad Name/SKILL.md', content: 'x' }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: '.agents/skills/nomd/references/x.md', content: 'x' }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: `${KS}/SKILL.md`, deleted: true }], 400, 'VALIDATION', 'changes.1.path');
    await bad([{ path: `${KS}/references/p.md`, content: '{{KNOWLEDGE_DIR9}}' }], 400, 'VALIDATION', 'changes.1.content');
    await bad(
      [
        { path: `${KS}/references/p.md`, content: 'p' },
        { path: `${KS}/references/p.md/q.md`, content: 'q' },
      ],
      400,
      'VALIDATION',
    );
    await bad([{ path: `${KS}/references/ok.md/q.md`, content: 'q' }], 400, 'VALIDATION', 'changes.1.path');
    // ファイル数の上限
    const many = Array.from({ length: 100 }, (_, i) => ({ path: `${KS}/references/m${i}.md`, content: 'm' }));
    await bad(many, 400, 'VALIDATION');
    // 本文の形
    for (const body of [
      {},
      { base: base() },
      { base: base(), changes: [] },
      { base: base(), changes: [{ path: 'AGENTS.md' }] },
      { base: base(), note: 'x\ny', changes: [{ path: 'AGENTS.md', content: 'x' }] },
      { base: base(), changes: [{ path: 'AGENTS.md', content: 'x', deleted: true }] },
    ]) {
      expect((await commit(body)).status).toBe(400);
    }
    expect(files()).toEqual(snapshot);
  });

  it('SKILL ごとの削除の後に、同じ名前の SKILL を作り直せる。構成のパスで受け付ける', async () => {
    t.c.settings.update({ agent: { configLayout: 'claude-code' } });
    await commit({
      base: base(),
      changes: [
        { path: '.claude/skills/knowledge-search/SKILL.md', deleted: true },
        { path: '.claude/skills/knowledge-search/references/x.md', content: 'x' },
      ],
    }).expect(400);
    await commit({ base: base(), changes: [{ path: 'CLAUDE.md', content: '# c' }] }).expect(200);
    expect(files().get('AGENTS.md')).toBe('# c');
    expect((await commit({ base: base(), changes: [{ path: 'AGENTS.md', content: 'x' }] })).status).toBe(400);
  });

  it('書き込みの途中で失敗したら、元の内容に戻してエラーにする', async () => {
    await commit({ base: base(), changes: [{ path: `${KS}/references/old.md`, content: 'old' }] }).expect(200);
    const snapshot = files();
    const orig = t.c.workspace.writeConfigFiles.bind(t.c.workspace);
    const spy = jest.spyOn(t.c.workspace, 'writeConfigFiles').mockImplementationOnce((w, r) => {
      orig(w, r);
      throw new Error('disk');
    });
    const r = await commit({
      base: base(),
      changes: [
        { path: 'AGENTS.md', content: '# lost' },
        { path: `${KS}/references/new.md`, content: 'n' },
        { path: `${KS}/references/old.md`, deleted: true },
      ],
    });
    spy.mockRestore();
    expect(r.status).toBe(500);
    expect(files()).toEqual(snapshot);
    // 反映(resync)の失敗でも戻す
    const failResync = (): void => {
      throw new Error('sync');
    };
    expect(() => t.c.agentHistory.commit(1, base(), [{ path: 'AGENTS.md', content: '# lost2' }], null, failResync)).toThrow('sync');
    expect(files()).toEqual(snapshot);
  });

  it('内部のパスでも AGENT 設定のパスでなければ BAD_PATH(構成のパスの変換を通らない呼び出し)', () => {
    expect(() => t.c.workspace.planConfigChanges([{ path: 'other/x.md', content: 'x' }], files())).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
  });

  it('管理者でなければ 403', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    const r = await b.agent
      .post('/api/admin/agent-config/commit')
      .set('x-xsrf-token', b.xsrf)
      .send({ base: base(), changes: [{ path: 'AGENTS.md', content: 'x' }] });
    expect(r.status).toBe(403);
    // メモの保存・試し実行も管理者だけ。未ログインは 401
    const note = await b.agent.put('/api/admin/agent-history/1/note').set('x-xsrf-token', b.xsrf).send({ note: 'x' });
    expect(note.status).toBe(403);
    const trial = await b.agent
      .post('/api/admin/agent-config/trial')
      .set('x-xsrf-token', b.xsrf)
      .send({ question: 'q', changes: [{ path: 'AGENTS.md', content: 'x' }] });
    expect(trial.status).toBe(403);
    expect(t.c.agentHistory.list(1, 0).items.every((v) => v.note === null)).toBe(true);
    expect((await request(t.app).get('/api/admin/agent-history')).status).toBe(401);
  });
});
