import fs from 'node:fs';
import path from 'node:path';
import { fromLayoutPath, toLayoutPath } from '../src/services/agent/agent-layout';
import { login, setup, type TestCtx, instructionsBody } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

describe('AGENT 設定のファイルの構成', () => {
  it('構成ごとに内部のパスと構成のパスを変換し、AGENT 設定でないパスは拒否する', () => {
    expect(toLayoutPath('codex', 'AGENTS.md')).toBe('AGENTS.md');
    expect(toLayoutPath('claude-code', 'AGENTS.md')).toBe('CLAUDE.md');
    expect(toLayoutPath('copilot', 'AGENTS.md')).toBe('.github/copilot-instructions.md');
    expect(toLayoutPath('codex', 'skills/a/SKILL.md')).toBe('.agents/skills/a/SKILL.md');
    expect(toLayoutPath('claude-code', 'skills/a/r/x.md')).toBe('.claude/skills/a/r/x.md');
    expect(toLayoutPath('copilot', 'skills/a')).toBe('.github/skills/a');
    expect(toLayoutPath('codex', 'other')).toBe('other');
    expect(fromLayoutPath('claude-code', 'CLAUDE.md')).toBe('AGENTS.md');
    expect(fromLayoutPath('copilot', '.github/skills/a/SKILL.md')).toBe('skills/a/SKILL.md');
    for (const bad of ['AGENTS.md', '.agents/skills/', '.claude/skills', 'x.md']) {
      expect(() => fromLayoutPath('claude-code', bad)).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    }
  });
});

describe('AGENT 設定のファイルの API', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const x = () => a.xsrf;
  const file = (p: string) => `/api/admin/agent-config/file?path=${encodeURIComponent(p)}`;
  const rename = (from: string, to: string) => a.agent.post('/api/admin/agent-config/rename').set('x-xsrf-token', x()).send({ from, to });
  const latest = () => t.c.agentHistory.list(1, 0).items[0];

  it('プレビュー: 構成のパスで置き換えた内容を返し、保存・版・監査ログに残さない。不正なパスは 400、管理者以外は 403', async () => {
    const preview = (body: object) => a.agent.post('/api/admin/agent-config/preview').set('x-xsrf-token', x()).send(body);
    const versions = t.c.agentHistory.list(100, 0).total;
    const saved = t.c.workspace.getAgentsMd();
    const r = await preview({ path: 'AGENTS.md', content: 'K={{KNOWLEDGE_DIR}} {{KNOWLEDGE_LIST}}' }).expect(200);
    // 実行のときに加える「ナレッジの調べ方」も出る
    expect(r.body.content).toContain('## ナレッジの調べ方');
    expect({ content: instructionsBody(r.body.content) }).toEqual({
      content: 'K={{KNOWLEDGE_DIR}} - `knowledge/default/`(default、KNOWLEDGE_DIR1): スキル knowledge-search が参照する',
    });
    t.c.settings.update({ agent: { configLayout: 'claude-code' } });
    const s = await preview({ path: '.claude/skills/knowledge-search/SKILL.md', content: '{{OUTPUT_DIR}} {{KNOWLEDGE_DIR3}}' }).expect(200);
    expect(s.body).toEqual({ content: 'outputs/ {{KNOWLEDGE_DIR3}}' });
    expect((await preview({ path: 'AGENTS.md', content: 'x' })).body.error.code).toBe('BAD_PATH');
    expect((await preview({ path: '.claude/skills/knowledge-search', content: 'x' })).body.error.code).toBe('BAD_PATH');
    expect((await preview({ path: 'CLAUDE.md' })).status).toBe(400);
    expect(t.c.workspace.getAgentsMd()).toBe(saved);
    expect(t.c.agentHistory.list(100, 0).total).toBe(versions);
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const u = await login(t.app, 'bob', 'password1');
    await u.agent.post('/api/admin/agent-config/preview').set('x-xsrf-token', u.xsrf).send({ path: 'CLAUDE.md', content: '' }).expect(403);
  });

  it('点検: 構成のパスで指摘を返し、保存・版に残さない。ない SKILL も点検でき、不正なパスは 400、管理者以外は 403', async () => {
    const lint = (body: object) => a.agent.post('/api/admin/agent-config/lint').set('x-xsrf-token', x()).send(body);
    await a.agent.post(file('.agents/skills/knowledge-search/references/a.md')).set('x-xsrf-token', x()).expect(201);
    t.c.workspace.createSkill('other', 'ほかの説明');
    const versions = t.c.agentHistory.list(100, 0).total;
    const saved = t.c.workspace.getAgentsMd();
    expect((await lint({ path: 'AGENTS.md', content: '{{KNOWLEDGE_LIST}} {{SYSTEM}}' }).expect(200)).body).toEqual({
      findings: [{ level: 'warning', rule: 'unknown-placeholder', message: expect.stringContaining('{{SYSTEM}}'), line: 1 }],
    });
    const md = (
      await lint({
        path: '.agents/skills/knowledge-search/SKILL.md',
        content: '---\nname: knowledge-search\ndescription: ほかの説明\n---\n本文 [a](references/a.md) [b](references/b.md)\n',
      }).expect(200)
    ).body;
    expect(md.findings.map((f: { rule: string; line: number | null }) => [f.rule, f.line])).toEqual([
      ['description-duplicate', 3],
      ['broken-link', 5],
    ]);
    const none = (await lint({ path: '.agents/skills/new-one/SKILL.md', content: '---\nname: new-one\ndescription: 新しい\n---\n[x](a.md)\n' }).expect(200))
      .body;
    expect(none.findings.map((f: { rule: string }) => f.rule)).toEqual(['broken-link']);
    const ref = (await lint({ path: '.agents/skills/knowledge-search/references/a.md', content: '[s](../SKILL.md) {{KNOWLEDGE_DIR3}}' }).expect(200)).body;
    expect(ref.findings.map((f: { rule: string }) => f.rule)).toEqual(['unknown-placeholder']);
    expect((await lint({ path: '.agents/skills/knowledge-search', content: 'x' })).body.error.code).toBe('BAD_PATH');
    expect((await lint({ path: 'CLAUDE.md', content: 'x' })).body.error.code).toBe('BAD_PATH');
    expect((await lint({ path: 'AGENTS.md' })).status).toBe(400);
    expect(() => t.c.workspace.lint('other.md', '')).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    expect(t.c.workspace.getAgentsMd()).toBe(saved);
    expect(t.c.agentHistory.list(100, 0).total).toBe(versions);
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const u = await login(t.app, 'bob', 'password1');
    await u.agent.post('/api/admin/agent-config/lint').set('x-xsrf-token', u.xsrf).send({ path: 'AGENTS.md', content: '' }).expect(403);
  });

  it('ツリー: 構成のパスで指示ファイルと SKILL のファイルを返し、構成を変えてもファイルと版はそのまま', async () => {
    await a.agent.post(file('.agents/skills/knowledge-search/references/a.md')).set('x-xsrf-token', x()).expect(201);
    const codex = (await a.agent.get('/api/admin/agent-config/tree').expect(200)).body;
    expect(codex).toMatchObject({ layout: 'codex', instructions: 'AGENTS.md', skillsDir: '.agents/skills' });
    expect(codex.files).toEqual([
      { path: 'AGENTS.md', skill: null },
      { path: '.agents/skills/knowledge-search/SKILL.md', skill: 'knowledge-search' },
      { path: '.agents/skills/knowledge-search/references/a.md', skill: 'knowledge-search' },
    ]);
    expect(codex.skills.map((s: { name: string }) => s.name)).toEqual(['knowledge-search']);
    const versionsBefore = t.c.agentHistory.list(100, 0).total;

    t.c.settings.update({ agent: { configLayout: 'claude-code' } });
    const claude = (await a.agent.get('/api/admin/agent-config/tree').expect(200)).body;
    expect(claude.files.map((f: { path: string }) => f.path)).toEqual([
      'CLAUDE.md',
      '.claude/skills/knowledge-search/SKILL.md',
      '.claude/skills/knowledge-search/references/a.md',
    ]);
    expect((await a.agent.get(file('CLAUDE.md')).expect(200)).body.content).toBe(t.c.workspace.getAgentsMd());
    const h = (await a.agent.get('/api/admin/agent-history').expect(200)).body;
    expect(h.layout).toBe('claude-code');
    expect(h.total).toBe(versionsBefore);
    expect(h.items[0].changes).toEqual([{ path: '.claude/skills/knowledge-search/references/a.md', kind: 'added' }]);
    expect((await a.agent.get(file('AGENTS.md'))).status).toBe(400);

    t.c.settings.update({ agent: { configLayout: 'copilot' } });
    const copilot = (await a.agent.get('/api/admin/agent-config/tree').expect(200)).body;
    expect(copilot).toMatchObject({ instructions: '.github/copilot-instructions.md', skillsDir: '.github/skills' });
  });

  it('サブエージェント・フック: 構成のパスでツリーに出て、読み込み・点検・保存(版は「ファイルの変更」)ができ、構成を変えると場所が変わる', async () => {
    const agent = 'name = "r"\ndescription = "調べる"\ndeveloper_instructions = "指示"\n';
    const hook = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo' }] }] } });
    t.c.settings.update({ agent: { runner: 'codex' } });
    const baseId = (): number => latest().id;
    await a.agent
      .post('/api/admin/agent-config/commit')
      .set('x-xsrf-token', x())
      .send({ base: baseId(), changes: [{ path: '.codex/agents/r.toml', content: agent }] })
      .expect(200);
    expect(latest()).toMatchObject({ action: 'files_changed', detail: { count: 1 } });
    await a.agent
      .post('/api/admin/agent-config/commit')
      .set('x-xsrf-token', x())
      .send({ base: baseId(), changes: [{ path: '.codex/hooks/audit.json', content: hook }] })
      .expect(200);
    const tree = (await a.agent.get('/api/admin/agent-config/tree').expect(200)).body;
    expect(tree).toMatchObject({ agentsDir: '.codex/agents', hooksDir: '.codex/hooks', agentExt: '.toml', hooksTarget: '.codex/hooks.json', runner: 'codex' });
    expect(tree.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(['.codex/agents/r.toml', '.codex/hooks/audit.json']));
    expect(tree.agents).toEqual([{ name: 'r', file: 'r.toml', description: '調べる' }]);
    expect(tree.hooks).toEqual([{ name: 'audit', file: 'audit.json', description: '' }]);
    expect((await a.agent.get(file('.codex/agents/r.toml')).expect(200)).body).toEqual({ path: '.codex/agents/r.toml', content: agent });
    expect((await a.agent.get(file('.codex/hooks/none.json'))).status).toBe(404);
    // 個別の保存・作成・削除の API は SKILL のファイルだけ
    expect((await a.agent.put(file('.codex/agents/r.toml')).set('x-xsrf-token', x()).send({ content: 'x' })).status).toBe(400);
    const lint = (path: string, content: string) => a.agent.post('/api/admin/agent-config/lint').set('x-xsrf-token', x()).send({ path, content });
    expect((await lint('.codex/agents/r.toml', agent).expect(200)).body.findings).toEqual([]);
    expect((await lint('.codex/hooks/audit.json', '{').expect(200)).body.findings[0].rule).toBe('hook-format');
    // 実行方式が構成と合わないときは情報の指摘
    t.c.settings.update({ agent: { runner: 'opencode' } });
    expect((await lint('.codex/hooks/audit.json', hook).expect(200)).body.findings[0]).toMatchObject({ rule: 'runner-mismatch', level: 'info' });
    // 構成を変えると、同じファイルが新しい構成の場所に出る
    t.c.settings.update({ agent: { configLayout: 'claude-code' } });
    const claude = (await a.agent.get('/api/admin/agent-config/tree').expect(200)).body;
    expect(claude.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(['.claude/agents/r.toml', '.claude/hooks/audit.json']));
  });

  it('ファイルの読み込み・保存・作成・削除が版と監査ログに残り', async () => {
    const got = (await a.agent.get(file('AGENTS.md')).expect(200)).body;
    expect(got).toMatchObject({ path: 'AGENTS.md', content: expect.any(String) });
    await a.agent.put(file('AGENTS.md')).set('x-xsrf-token', x()).send({ content: '# 新' }).expect(200);
    expect(t.c.workspace.getAgentsMd()).toBe('# 新');
    expect(latest().action).toBe('agents_md_saved');

    const p = '.agents/skills/knowledge-search/references/a.md';
    await a.agent.post(file(p)).set('x-xsrf-token', x()).expect(201);
    expect((await a.agent.post(file(p)).set('x-xsrf-token', x())).status).toBe(409);
    await a.agent.put(file(p)).set('x-xsrf-token', x()).send({ content: 'A' }).expect(200);
    expect((await a.agent.get(file(p)).expect(200)).body).toEqual({ path: p, content: 'A' });
    expect(latest()).toMatchObject({ action: 'skill_file_saved', detail: { name: 'knowledge-search', path: 'references/a.md' } });
    await a.agent.delete(file(p)).set('x-xsrf-token', x()).expect(200);
    expect(latest()).toMatchObject({ action: 'skill_file_deleted' });
    expect(t.c.repos.audit.list(1)[0]).toMatchObject({ action: 'skill_file_deleted' });

    // 指示ファイル・SKILL のフォルダ・SKILL.md は作成・削除できない
    expect((await a.agent.post(file('AGENTS.md')).set('x-xsrf-token', x())).status).toBe(400);
    expect((await a.agent.delete(file('AGENTS.md')).set('x-xsrf-token', x())).status).toBe(400);
    expect((await a.agent.delete(file('.agents/skills/knowledge-search')).set('x-xsrf-token', x())).status).toBe(400);
    expect((await a.agent.delete(file('.agents/skills/knowledge-search/SKILL.md')).set('x-xsrf-token', x())).status).toBe(400);
    expect((await a.agent.get(file('.agents/skills/none/SKILL.md'))).status).toBe(404);
    expect((await a.agent.get('/api/admin/agent-config/file')).status).toBe(400);
  });

  it('名前の変更: SKILL・フォルダ・ファイル。版に残り、規則違反・先がある・SKILL.md・指示ファイル・SKILL をまたぐ移動は拒否', async () => {
    const s = '.agents/skills';
    await a.agent
      .post(file(`${s}/knowledge-search/references/a.md`))
      .set('x-xsrf-token', x())
      .expect(201);
    await a.agent
      .post(file(`${s}/knowledge-search/b.md`))
      .set('x-xsrf-token', x())
      .expect(201);
    // ファイル
    await rename(`${s}/knowledge-search/b.md`, `${s}/knowledge-search/docs/c.md`).expect(200);
    expect(t.c.workspace.listSkillFiles('knowledge-search')).toEqual(['SKILL.md', 'docs/c.md', 'references/a.md']);
    expect(latest()).toMatchObject({ action: 'renamed', detail: { from: 'skills/knowledge-search/b.md', to: 'skills/knowledge-search/docs/c.md' } });
    const shown = (await a.agent.get('/api/admin/agent-history?limit=1')).body.items[0];
    expect(shown.detail).toEqual({ from: `${s}/knowledge-search/b.md`, to: `${s}/knowledge-search/docs/c.md` });
    // フォルダ(空になったフォルダは残さない)
    await rename(`${s}/knowledge-search/docs`, `${s}/knowledge-search/guide/docs`).expect(200);
    expect(t.c.workspace.listSkillFiles('knowledge-search')).toEqual(['SKILL.md', 'guide/docs/c.md', 'references/a.md']);
    await rename(`${s}/knowledge-search/references/a.md`, `${s}/knowledge-search/a.md`).expect(200);
    expect(fs.existsSync(path.join(t.c.workspace.skillsDir, 'knowledge-search', 'references'))).toBe(false);
    // SKILL
    await rename(`${s}/knowledge-search`, `${s}/search`).expect(200);
    expect(t.c.workspace.listSkills().map((x) => x.name)).toEqual(['search']);
    expect(t.c.repos.audit.list(1)[0]).toMatchObject({ action: 'agent_config_renamed' });

    await a.agent.post('/api/admin/skills').set('x-xsrf-token', x()).send({ name: 'faq' }).expect(201);
    const bad: Array<[string, string, number]> = [
      [`${s}/search`, `${s}/faq`, 409],
      [`${s}/search`, `${s}/Bad`, 400],
      [`${s}/none`, `${s}/x`, 404],
      [`${s}/search/a.md`, `${s}/search/SKILL.md`, 400],
      [`${s}/search/SKILL.md`, `${s}/search/x.md`, 400],
      [`${s}/search/a.md`, `${s}/search/guide/docs/c.md`, 409],
      [`${s}/search/guide`, `${s}/search/guide/in`, 400],
      [`${s}/search/a.md`, `${s}/faq/a.md`, 400],
      [`${s}/search`, `${s}/faq/x`, 400],
      ['AGENTS.md', `${s}/x`, 400],
      [`${s}/search/a.md`, `${s}/search/../../x.md`, 400],
      [`${s}/search/nothing.md`, `${s}/search/x.md`, 404],
    ];
    for (const [from, to, status] of bad) expect([from, to, (await rename(from, to)).status]).toEqual([from, to, status]);
    expect((await a.agent.post('/api/admin/agent-config/rename').set('x-xsrf-token', x()).send({ from: 'a' })).status).toBe(400);
  });

  it('版に直前の版の ID を添え、SKILL だけを削除前に戻せる', async () => {
    await a.agent.post('/api/admin/skills').set('x-xsrf-token', x()).send({ name: 'faq' }).expect(201);
    await a.agent.post(file('.agents/skills/faq/r.md')).set('x-xsrf-token', x()).expect(201);
    await a.agent.put('/api/admin/agents-md').set('x-xsrf-token', x()).send({ content: '# 後' }).expect(200);
    await a.agent.delete('/api/admin/skills/faq').set('x-xsrf-token', x()).expect(200);
    const items = (await a.agent.get('/api/admin/agent-history')).body.items;
    expect(items[0]).toMatchObject({ action: 'skill_deleted', previous: items[1].id });
    expect(items.at(-1).previous).toBeNull();

    const restore = (body: object) => a.agent.post(`/api/admin/agent-history/${items[0].previous}/restore`).set('x-xsrf-token', x()).send(body);
    const r = await restore({ base: items[0].id, skill: 'faq' }).expect(200);
    expect(t.c.workspace.listSkillFiles('faq')).toEqual(['SKILL.md', 'r.md']);
    expect(t.c.workspace.getAgentsMd()).toBe('# 後');
    expect(latest()).toMatchObject({ id: r.body.version, action: 'skill_restored', detail: { from: items[1].id, name: 'faq' } });
    expect(JSON.parse((t.c.repos.audit.list(1)[0] as { detail: string }).detail)).toMatchObject({ skill: 'faq' });
    // 今あるその SKILL のファイルで、その版にないものは消す
    await a.agent.post(file('.agents/skills/faq/extra.md')).set('x-xsrf-token', x()).expect(201);
    await a.agent.post(`/api/admin/agent-history/${items[0].previous}/restore`).set('x-xsrf-token', x()).send({ base: latest().id, skill: 'faq' }).expect(200);
    expect(t.c.workspace.listSkillFiles('faq')).toEqual(['SKILL.md', 'r.md']);
    // ファイルを戻した版は、構成のパスで示す
    t.c.settings.update({ agent: { configLayout: 'claude-code' } });
    await a.agent
      .post(`/api/admin/agent-history/${items.at(-1).id}/restore`)
      .set('x-xsrf-token', x())
      .send({ base: latest().id, path: 'CLAUDE.md' })
      .expect(200);
    expect((await a.agent.get('/api/admin/agent-history?limit=1')).body.items[0].detail).toEqual({ from: items.at(-1).id, path: 'CLAUDE.md' });
    t.c.settings.update({ agent: { configLayout: 'codex' } });
    // その版にない SKILL、path との同時指定は 400
    expect((await restore({ base: latest().id, skill: 'none' })).status).toBe(400);
    expect((await restore({ base: latest().id, skill: 'faq', path: 'AGENTS.md' })).status).toBe(400);
  });
});
