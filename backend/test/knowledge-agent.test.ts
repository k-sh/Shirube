import fs from 'node:fs';
import path from 'node:path';
import type request from 'supertest';
import { KnowledgeSelector, parseSelection } from '../src/services/knowledge-selector.service';
import { PromptCommands } from '../src/services/prompt-command';
import { login, setup, tmpDir } from './helpers';

/** alpha・beta の 2 つのナレッジで組み立てる */
async function two(): ReturnType<typeof setup> {
  const root = tmpDir();
  const bases = ['alpha', 'beta'].map((name, i) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    return { index: i + 1, name, dir };
  });
  return setup({ knowledgeBases: bases });
}

/** 起点の下にファイルを書く */
function put(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

describe('parseSelection', () => {
  it('知っている名前だけを登録順に読み、読めなければ空', () => {
    expect(parseSelection('結果: {"knowledge":["b","x","a"],"reason":" r "}', ['a', 'b'])).toEqual({ names: ['a', 'b'], reason: 'r' });
    expect(parseSelection('{"knowledge":"a"}', ['a'])).toEqual({ names: [], reason: '' });
    expect(parseSelection('なし', ['a'])).toEqual({ names: [], reason: '' });
  });
});

describe('ナレッジの AGENT 設定', () => {
  it('選んだナレッジの指示・SKILL・サブエージェントだけを実行ディレクトリに置く', async () => {
    const t = await two();
    const ws = t.c.workspace;
    const alpha = t.c.knowledge.bases.get('alpha')!.dir;
    const beta = t.c.knowledge.bases.get('beta')!.dir;
    put(alpha, {
      'CLAUDE.md': 'alpha の指示',
      '.claude/skills/find/SKILL.md': '---\nname: find\ndescription: 探す\nallowed-tools: Bash\n---\n手順',
      '.claude/skills/find/run.sh': 'echo',
      '.claude/agents/checker.md': '---\nname: checker\ndescription: 確認\n---\n確認する',
      '.claude/commands/report.md': '---\ndescription: 報告\n---\n$ARGUMENTS を報告して',
    });
    put(beta, { 'CLAUDE.md': 'beta の指示', '.claude/commands/memo.md': 'メモして' });

    const run = path.join(t.base, 'run');
    const r = ws.prepareRun(run, 'codex', 'codex', ['alpha']);
    await r.ready;
    const md = fs.readFileSync(path.join(run, 'AGENTS.md'), 'utf8');
    expect(md).toContain('alpha の指示');
    expect(md).not.toContain('beta');
    expect(fs.readdirSync(path.join(run, 'knowledge'))).toEqual(['alpha']);
    expect(r.skills).toContain('find');
    expect(r.noScripts).toEqual(['find']);
    expect(r.subagents).toEqual(['checker']);
    expect(fs.existsSync(path.join(run, '.codex', 'agents', 'checker.toml'))).toBe(true);
    const skill = fs.readFileSync(path.join(run, '.agents', 'skills', 'find', 'SKILL.md'), 'utf8');
    expect(skill).toContain('knowledge/alpha/');
    expect(skill).not.toContain('allowed-tools');
    expect(ws.knowledgeSummaries('claude-code').map((k) => k.name)).toEqual(['alpha', 'beta']);
    expect(ws.knowledgeCandidates('A')).toEqual([]);

    // original-agent はサブエージェントを内容で受け取る
    const own = ws.prepareRun(path.join(t.base, 'run2'), 'codex', 'original-agent', ['alpha']);
    await own.ready;
    expect(own.harness?.subagents.map((a) => a.name)).toEqual(['checker']);

    const prompts = new PromptCommands(
      () => t.c.settings.get(),
      ws,
      () => ['alpha', 'beta'],
    );
    expect(prompts.list(null).map((p) => p.command)).toEqual(['/alpha-report', '/beta-memo']);
    expect(prompts.expand('/report 障害')).toEqual({ content: '障害 を報告して', knowledge: 'alpha' });
    expect(prompts.expand('/beta-memo 追記')).toEqual({ content: 'メモして\n\n追記', knowledge: 'beta' });
    expect(prompts.expand('/unknown x')).toEqual({ content: '/unknown x', knowledge: null });
    expect(prompts.expand('ふつうの質問')).toEqual({ content: 'ふつうの質問', knowledge: null });
  });

  it('共通の指示を渡して選ばせ、どれも選ばないこともある。独自の設定があるナレッジは、候補が 1 つでも選ばせる', async () => {
    const t = await two();
    const w = t.c.workspace;
    w.setAgentsMd('# 選び方\nあいさつはナレッジを調べないでください');
    let reply = '{"knowledge":[],"reason":"調べない指示です"}';
    const systems: string[] = [];
    const llm = { chat: (_ep: unknown, messages: { content: string }[]) => (systems.push(messages[0].content), Promise.resolve(reply)) } as never;
    const s = t.c.settings.get();
    s.agent.runner = 'codex';
    const selector = new KnowledgeSelector(() => s, w, llm);
    const ask = { question: 'こんにちは', system: null, model: 'm' };
    await expect(selector.select(ask)).resolves.toEqual({ names: [], source: 'ai', reason: '調べない指示です' });
    expect(systems[0]).toContain('あいさつはナレッジを調べないでください');

    s.app.systems = ['A'];
    s.app.systemKnowledge = { unspecified: [], systems: { A: ['beta'] } };
    t.c.settings.update({ app: { systems: s.app.systems, systemKnowledge: s.app.systemKnowledge } });
    const own = jest.spyOn(w, 'hasOwnHarness').mockReturnValue(true);
    await expect(selector.select({ ...ask, system: 'A' })).resolves.toMatchObject({ names: [] });
    for (reply of ['{"knowledge":["beta"]}', '読めない']) {
      await expect(selector.select({ ...ask, system: 'A' })).resolves.toEqual({ names: ['beta'], source: 'system', reason: '対象システム「A」の設定' });
    }
    own.mockReturnValue(false);
    const before = systems.length;
    await selector.select({ ...ask, system: 'A' });
    expect(systems).toHaveLength(before);
    own.mockRestore();
  });

  it('独自の設定は、置く中身があるものだけを数える', async () => {
    const t = await two();
    const w = t.c.workspace;
    const dir = path.join(w.knowledgeConfigDir, 'alpha');
    const own = (): boolean => w.hasOwnHarness('alpha', 'codex');
    const before = own();
    fs.mkdirSync(path.join(dir, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'description.txt'), '説明');
    fs.writeFileSync(path.join(dir, 'instructions.md'), '---\napplyTo: x\n---\n');
    expect(own()).toBe(before);
    fs.writeFileSync(path.join(dir, 'instructions.md'), '指示');
    expect(own()).toBe(true);
  });

  it('管理画面の候補(なければすべて)から AI が選び、候補が 1 つならそれを使う', async () => {
    const t = await two();
    let reply: () => Promise<string> = () => Promise.resolve('{"knowledge":["beta"],"reason":"関係する"}');
    const calls: unknown[] = [];
    const llm = { chat: (ep: unknown) => (calls.push(ep), reply()) } as never;
    const s = t.c.settings.get();
    s.agent.runner = 'codex';
    const selector = new KnowledgeSelector(() => s, t.c.workspace, llm);
    const ask = { question: 'q', system: null, model: 'm', previous: ['alpha'], summary: '要約' };
    await expect(selector.select(ask)).resolves.toEqual({ names: ['beta'], source: 'ai', reason: '関係する' });
    s.lightModel = { ...s.lightModel, baseUrl: 'http://light/v1', summaryModel: 'small' };
    await selector.select(ask);
    expect(calls.at(-1)).toMatchObject({ model: 'small' });
    reply = () => Promise.reject(new Error('x'));
    await expect(selector.select(ask)).resolves.toMatchObject({ names: ['alpha', 'beta'], source: 'all' });
    reply = () => Promise.resolve('{}');
    await expect(selector.select(ask)).resolves.toMatchObject({ source: 'all' });

    s.agent.runner = 'mock';
    await expect(selector.select({ ...ask, question: 'beta について' })).resolves.toMatchObject({ names: ['beta'], source: 'ai' });
    await expect(selector.select(ask)).resolves.toMatchObject({ source: 'all' });

    // 候補を決めたシステムは、候補の中から選ぶ。指定なしの候補も同じ
    s.app.systems = ['A', 'B', 'constructor'];
    s.app.systemKnowledge = { unspecified: ['alpha', 'gone'], systems: { A: ['beta'], B: ['beta', 'alpha'], 外した: ['beta'] } };
    t.c.settings.update({ app: { systems: s.app.systems, systemKnowledge: s.app.systemKnowledge } });
    await expect(selector.select({ ...ask, system: 'A' })).resolves.toEqual({ names: ['beta'], source: 'system', reason: '対象システム「A」の設定' });
    await expect(selector.select(ask)).resolves.toEqual({ names: ['alpha'], source: 'system', reason: '対象システムの指定がないときの設定' });
    await expect(selector.select({ ...ask, system: 'B', question: 'beta と alpha' })).resolves.toMatchObject({ names: ['alpha', 'beta'], source: 'ai' });
    await expect(selector.select({ ...ask, system: 'constructor' })).resolves.toMatchObject({ names: ['alpha', 'beta'], source: 'all' });
    expect(t.c.workspace.knowledgeCandidates('外した')).toEqual([]);
    // 追加の調査に使える一覧も、候補に限る
    expect(t.c.workspace.candidateSummaries('codex', 'A').map((k) => k.name)).toEqual(['beta']);
    expect(t.c.workspace.candidateSummaries('codex', 'constructor').map((k) => k.name)).toEqual(['alpha', 'beta']);
    // 候補にない名前を返されたら、候補のすべてを調べる
    s.agent.runner = 'codex';
    t.c.settings.update({ app: { systemKnowledge: { unspecified: [], systems: {} } } });
    reply = () => Promise.resolve('{"knowledge":["gamma"]}');
    await expect(selector.select(ask)).resolves.toMatchObject({ names: ['alpha', 'beta'], source: 'all' });
  });
});

describe('ナレッジの設定の管理 API', () => {
  it('フォルダのものは一覧と読み取り、登録は版に残り、戻せる', async () => {
    const t = await two();
    const alpha = t.c.knowledge.bases.get('alpha')!.dir;
    put(alpha, {
      '.claude/skills/find/SKILL.md': '---\nname: find\ndescription: 探す\n---\n手順',
      '.claude/agents/checker.md': '確認する',
      '.claude/rules/BadName x.md': 'x',
    });
    const { agent, xsrf } = await login(t.app);
    const api = '/api/admin';
    const info = (await agent.get(`${api}/knowledge-config/alpha`)).body;
    expect(info.instructions).toBe('knowledge/alpha/AGENTS.md');
    expect(info.folderFiles).toEqual(['knowledge/alpha/.codex/agents/checker.md', 'knowledge/alpha/.agents/skills/find/SKILL.md']);
    expect(info.autoDescription).toBe('探す');
    expect(info.description).toBeNull();
    expect(info.problems).toHaveLength(1);
    await agent.get(`${api}/knowledge-config/none`).expect(404);

    const commit = async (changes: unknown[]): Promise<number> => {
      const base = (await agent.get(`${api}/agent-history`)).body.items[0].id;
      const res = await agent.post(`${api}/agent-config/commit`).set('x-xsrf-token', xsrf).send({ base, changes });
      expect(res.status).toBe(200);
      return res.body.version;
    };
    const first = (await agent.get(`${api}/agent-history`)).body.items[0].id;
    const added = [
      'knowledge/alpha/AGENTS.md',
      'knowledge/alpha/.codex/instructions/db.md',
      'knowledge/alpha/.codex/prompts/ask.md',
      'knowledge/alpha/description.txt',
    ];
    const version = await commit(added.map((path) => ({ path, content: '中身' })));
    const tree = (await agent.get(`${api}/agent-config/tree`)).body;
    expect(tree.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(added));
    expect(tree.knowledge).toEqual(['alpha', 'beta']);
    const file = async (path: string): Promise<request.Response> => agent.get(`${api}/agent-config/file`).query({ path });
    expect((await file(added[1])).body.content).toBe('中身');
    expect((await file('knowledge/alpha/.agents/skills/find/SKILL.md')).body.content).toContain('手順');
    expect((await file('knowledge/alpha/.codex/prompts/none.md')).status).toBe(404);
    expect((await file('knowledge/alpha/other.md')).status).toBe(400);
    expect((await agent.get(`${api}/knowledge-config/alpha`)).body.description).toBe('中身');
    await agent.post(`${api}/agent-config/preview`).set('x-xsrf-token', xsrf).send({ path: added[0], content: 'x' }).expect(200);
    await agent.post(`${api}/agent-config/lint`).set('x-xsrf-token', xsrf).send({ path: added[0], content: 'x' }).expect(200);
    await agent.put(`${api}/agent-config/file`).query({ path: added[0] }).set('x-xsrf-token', xsrf).send({ content: 'x' }).expect(400);
    await agent
      .post(`${api}/agent-config/commit`)
      .set('x-xsrf-token', xsrf)
      .send({ base: version, changes: [{ path: 'knowledge/none/AGENTS.md', content: 'x' }] })
      .expect(400);

    await commit([{ path: added[1], deleted: true }]);
    expect(fs.existsSync(path.join(t.c.workspace.knowledgeConfigDir, 'alpha', 'rules'))).toBe(false);
    const restore = async (id: number): Promise<void> => {
      const base = (await agent.get(`${api}/agent-history`)).body.items[0].id;
      await agent.post(`${api}/agent-history/${id}/restore`).set('x-xsrf-token', xsrf).send({ base }).expect(200);
    };
    await restore(version);
    expect((await file(added[1])).body.content).toBe('中身');
    await restore(first);
    expect(t.c.workspace.listKnowledgeFiles()).toEqual([]);
  });
});
