import fs from 'node:fs';
import path from 'node:path';
import { AgentError, Semaphore } from '../src/services/agent/agent-runner';
import { AgentTrialService, type AgentTrialEvent } from '../src/services/agent-trial.service';
import { defaultSettings } from '../src/services/settings.service';
import { pathLocalizer } from '../src/services/agent/agent-workspace';
import { login, parseSse, setup, type TestCtx, instructionsBody } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;
const block = (o: unknown) => '```knowledge-compass\n' + JSON.stringify(o) + '\n```';

describe('AGENT 設定の試し実行 API', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const trial = async (body: object) => {
    const r = await a.agent.post('/api/admin/agent-config/trial').set('x-xsrf-token', a.xsrf).send(body);
    return { status: r.status, body: r.body, events: r.status === 200 ? parseSse(r.text) : [] };
  };
  const audits = () =>
    t.c.repos.audit
      .list(50)
      .filter((l) => l.action === 'agent_trial')
      .map((l) => JSON.parse(l.detail!));

  it('編集中の指示ファイルを重ねて実行し、経過と結果を返す。設定・版・会話・統計は変えない', async () => {
    t.c.workspace.sync(t.c.settings.get());
    const savedMd = t.c.workspace.getAgentsMd();
    const versions = t.c.agentHistory.list(100, 0).total;
    const sharedSkill = fs.readFileSync(path.join(t.c.workspace.codexHome, 'skills/knowledge-search/SKILL.md'), 'utf8');
    let seen: { md: string; codexHome: string; prompt: string; runDir: string } | undefined;
    t.runner.impl = async (input) => {
      seen = {
        md: instructionsBody(fs.readFileSync(path.join(input.runDir, 'AGENTS.md'), 'utf8')),
        codexHome: input.configHome!,
        prompt: input.prompt,
        runDir: input.runDir,
      };
      input.onProgress('検索中');
      input.onRoute!('knowledge-search');
      input.onThought!({ kind: 'reasoning', text: `考え中 ${input.runDir}/x` });
      input.onThought!({ kind: 'reasoning', text: '   ' });
      fs.writeFileSync(path.join(input.outputDir, 'b.csv'), 'b');
      fs.writeFileSync(path.join(input.outputDir, 'a.txt'), 'a');
      fs.writeFileSync(path.join(input.outputDir, '.hidden'), 'h');
      fs.mkdirSync(path.join(input.outputDir, 'dir'));
      return { text: `答え [手順](knowledge/default/sys/手順.md)\n${block({ routes: [{ system: 'sys', agent: 'knowledge-search' }] })}` };
    };
    const r = await trial({ question: ' サーバでシェルコマンドを実行して ', changes: [{ path: 'AGENTS.md', content: 'DRAFT {{OUTPUT_DIR}}' }] });
    expect(r.status).toBe(200);
    expect(seen!.md).toBe('DRAFT ../../outputs/');
    expect(seen!.codexHome).not.toBe(t.c.workspace.codexHome);
    expect(seen!.prompt).toBe('## 今回の質問\nサーバでシェルコマンドを実行して');
    expect(r.events.map((e) => e.event)).toEqual(['progress', 'progress', 'route', 'thought', 'trial_result', 'done']);
    expect(r.events[3].data.step).toEqual({ kind: 'reasoning', text: '考え中 ./x' });
    const result = r.events[4].data;
    expect(result).toMatchObject({
      routes: [{ system: 'sys', agent: 'knowledge-search' }],
      clarify: null,
      model: t.c.settings.get().llm.model,
      outputs: ['a.txt', 'b.csv'],
      changes: 1,
      durationMs: expect.any(Number),
    });
    expect(result.content).toContain('(knowledge://default/sys/');
    // 後片付けと、本番に何も残さないこと
    expect(fs.existsSync(seen!.runDir)).toBe(false);
    expect(fs.existsSync(seen!.codexHome)).toBe(false);
    expect(t.c.workspace.getAgentsMd()).toBe(savedMd);
    expect(t.c.agentHistory.list(100, 0).total).toBe(versions);
    expect(fs.readFileSync(path.join(t.c.workspace.codexHome, 'skills/knowledge-search/SKILL.md'), 'utf8')).toBe(sharedSkill);
    expect((await a.agent.get('/api/sessions')).body.sessions).toEqual([]);
    expect(t.c.db.prepare('SELECT COUNT(*) AS n FROM answer_stats').get()).toEqual({ n: 0 });
    expect(t.c.repos.audit.list(50).some((l) => l.action === 'guardrail_blocked')).toBe(false);
    expect(audits()).toEqual([
      { length: 'サーバでシェルコマンドを実行して'.length, changes: 1, model: result.model, system: null, result: 'ok', durationMs: expect.any(Number) },
    ]);
    expect(t.llm.embedCalls).toEqual([]);
  });

  it('複数の変更(編集・新しい SKILL・名前の変更・削除)をまとめて重ねて実行し、保存済みの設定は変えない', async () => {
    const KS = '.agents/skills/knowledge-search';
    await a.agent
      .put('/api/admin/agent-config/file')
      .query({ path: `${KS}/references/old.md` })
      .set('x-xsrf-token', a.xsrf)
      .send({ content: 'OLD' })
      .expect(200);
    const saved = t.c.workspace.readConfigFiles();
    const versions = t.c.agentHistory.list(100, 0).total;
    let seen: Record<string, string | null> = {};
    t.runner.impl = async (input) => {
      const read = (rel: string): string | null => (fs.existsSync(path.join(input.runDir, rel)) ? fs.readFileSync(path.join(input.runDir, rel), 'utf8') : null);
      seen = {
        md: instructionsBody(read('AGENTS.md') as string),
        renamed: read(`${KS}/references/new.md`),
        old: read(`${KS}/references/old.md`),
        faq: read('.agents/skills/faq/SKILL.md'),
      };
      return { text: 'ok' };
    };
    const r = await trial({
      question: 'q',
      changes: [
        { path: 'AGENTS.md', content: 'DRAFT' },
        { path: `${KS}/references/new.md`, from: `${KS}/references/old.md` },
        { path: `${KS}/references/old.md`, deleted: true },
        { path: '.agents/skills/faq/SKILL.md', content: 'FAQ' },
      ],
    });
    expect(r.status).toBe(200);
    expect(seen).toEqual({ md: 'DRAFT', renamed: 'OLD', old: null, faq: 'FAQ' });
    expect(r.events.find((e) => e.event === 'trial_result')!.data).toMatchObject({ changes: 4 });
    expect(audits()[0]).toMatchObject({ changes: 4 });
    expect(t.c.workspace.readConfigFiles()).toEqual(saved);
    expect(t.c.agentHistory.list(100, 0).total).toBe(versions);
  });

  it('確認・モデル・システムの指定、構成のパスの SKILL のファイル、保存済みのまま', async () => {
    t.c.settings.update({ llm: { model: 'base', models: ['fast'] }, app: { systems: ['sys1', 'sys2'] }, agent: { configLayout: 'claude-code' } });
    let skill = '';
    t.runner.impl = async (input) => {
      skill = fs.readFileSync(path.join(input.runDir, '.claude/skills/knowledge-search/SKILL.md'), 'utf8');
      return { text: block({ clarify: { question: 'どちら?', options: ['sys1', 'sys2'] } }) };
    };
    const r = await trial({
      question: 'q',
      model: 'fast',
      system: 'sys2',
      changes: [{ path: '.claude/skills/knowledge-search/SKILL.md', content: 'SKILL DRAFT' }],
    });
    expect(skill).toBe('SKILL DRAFT');
    expect(t.runner.inputs[0].model).toBe('fast');
    expect(t.runner.inputs[0].prompt).toContain('「sys2」を指定');
    expect(r.events.find((e) => e.event === 'trial_result')!.data).toMatchObject({
      clarify: { question: 'どちら?', options: ['sys1', 'sys2'] },
      model: 'fast',
      changes: 1,
      outputs: [],
    });
    expect(audits()[0]).toMatchObject({ result: 'clarify', system: 'sys2', changes: 1 });
    // システムに紐付けたスキルから選ぶ指示を、試し実行にも足す
    const sk = t.c.workspace.listSkills()[0].name;
    t.c.settings.update({ app: { systemHarness: { sys2: { skills: [sk] } } } });
    await trial({ question: 'q', model: null, system: 'sys2' });
    expect(t.runner.inputs.at(-1)!.prompt).toContain(`sys2 では、次のスキルの中から選んで使ってください: ${sk}。`);
    t.c.settings.update({ app: { systemHarness: {} } });
    // 重ねない場合は保存済みの内容と既定のモデル
    t.runner.impl = async (input) => {
      skill = fs.readFileSync(path.join(input.runDir, 'CLAUDE.md'), 'utf8');
      fs.rmSync(input.outputDir, { recursive: true });
      return { text: 'ok' };
    };
    const r2 = await trial({ question: 'q', model: null });
    expect(instructionsBody(skill)).toBe(pathLocalizer({ kind: 'research', name: 'default' })(t.c.workspace.renderAgentsMd()));
    expect(r2.events.find((e) => e.event === 'trial_result')!.data).toMatchObject({ model: 'base', changes: 0, outputs: [] });
  });

  it('入力の誤り・不正なパス・ない SKILL は SSE の前に 400 / 404', async () => {
    t.c.settings.update({ llm: { model: 'base', models: [] }, app: { systems: ['sys1'] } });
    expect((await trial({ question: '   ' })).status).toBe(400);
    expect((await trial({ question: '' })).status).toBe(400);
    expect((await trial({ question: 'q', extra: 1 })).status).toBe(400);
    expect((await trial({ question: 'q', model: 'none' })).body.error.code).toBe('VALIDATION');
    expect((await trial({ question: 'q', system: 'none' })).body.error.code).toBe('VALIDATION');
    expect((await trial({ question: 'q', changes: [{ path: 'CLAUDE.md', content: 'x' }] })).body.error.code).toBe('BAD_PATH');
    expect((await trial({ question: 'q', changes: [{ path: '.agents/skills/knowledge-search', content: 'x' }] })).body.error.code).toBe('VALIDATION');
    expect((await trial({ question: 'q', changes: [{ path: '.agents/skills/none/references/x.md', content: 'x' }] })).body.error.code).toBe('VALIDATION');
    expect((await trial({ question: 'q', changes: [{ path: '.agents/skills/knowledge-search/references/none.md', deleted: true }] })).status).toBe(404);
    expect((await trial({ question: 'q', changes: [{ path: 'AGENTS.md', deleted: true }] })).status).toBe(400);
    expect((await trial({ question: 'q', changes: [{ path: 'AGENTS.md' }] })).status).toBe(400);
    expect((await trial({ question: 'q', changes: Array.from({ length: 2001 }, () => ({ path: 'AGENTS.md', content: 'x' })) })).status).toBe(400);
    expect(t.runner.inputs).toHaveLength(0);
    expect(audits()).toEqual([]);
  });

  it('AI のエラー・予期しないエラーは error イベント', async () => {
    t.runner.impl = async () => {
      throw new AgentError('AI が応答しません');
    };
    const r = await trial({ question: 'q' });
    expect(r.events.map((e) => e.event)).toEqual(['progress', 'error', 'done']);
    expect(r.events[1].data).toEqual({ type: 'error', message: 'AI が応答しません' });
    expect(audits()[0]).toMatchObject({ result: 'error' });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    t.runner.impl = async () => {
      throw new Error('boom');
    };
    expect((await trial({ question: 'q' })).events[1].data.message).toBe('内部エラーが発生しました');
    spy.mockRestore();
  });

  it('同じ管理者の重複は 409、枠が埋まっていれば順番待ちを知らせる', async () => {
    t.c.settings.update({ llm: { maxConcurrent: 1 } });
    const held = await t.c.semaphore.acquire();
    let finish!: () => void;
    t.runner.impl = () => new Promise((res) => (finish = () => res({ text: 'done' })));
    const first = trial({ question: 'q1' });
    await new Promise((r) => setTimeout(r, 100));
    const dup = await trial({ question: 'q2' });
    expect(dup.status).toBe(409);
    held();
    await new Promise((r) => setTimeout(r, 50));
    finish();
    const r = await first;
    expect(r.events.some((e) => e.event === 'progress' && String(e.data.text).includes('順番待ち'))).toBe(true);
    expect(r.events.some((e) => e.event === 'trial_result')).toBe(true);
    // 終わったら次を受け付ける
    t.runner.impl = async () => ({ text: 'again' });
    expect((await trial({ question: 'q3' })).status).toBe(200);
  });

  it('切断されたら止め、error を送らず中止として記録する', async () => {
    let aborted = false;
    t.runner.impl = (input) =>
      new Promise((_res, rej) => {
        input.signal.addEventListener('abort', () => {
          aborted = true;
          // 切断の後の経過は送らない
          setTimeout(() => {
            input.onProgress('late');
            rej(new AgentError('処理が中断されました'));
          }, 50);
        });
      });
    const server = t.app.listen(0);
    const port = (server.address() as { port: number }).port;
    const cookies = (await a.agent.get('/api/health')).request.cookies;
    const ac = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/admin/agent-config/trial`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-xsrf-token': a.xsrf, cookie: cookies },
      body: JSON.stringify({ question: 'q' }),
      signal: ac.signal,
    });
    await res.body!.getReader().read();
    ac.abort();
    await new Promise((r) => setTimeout(r, 200));
    expect(aborted).toBe(true);
    expect(audits()[0]).toMatchObject({ result: 'aborted' });
    server.close();
  });

  it('管理者以外は 403', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const u = await login(t.app, 'bob', 'password1');
    await u.agent.post('/api/admin/agent-config/trial').set('x-xsrf-token', u.xsrf).send({ question: 'q' }).expect(403);
  });
});

describe('AgentTrialService', () => {
  it('エージェントが設定されていなければ error イベント', async () => {
    const t = await setup();
    const s = defaultSettings();
    s.llm.model = 'm';
    const svc = new AgentTrialService({
      getSettings: () => s,
      workspace: t.c.workspace,
      selector: {} as never,
      prompts: {} as never,
      citation: { linkify: (x: string) => ({ content: x, citations: [] }) } as never,
      runners: {},
      semaphore: new Semaphore(() => 1),
      runsDir: path.join(t.base, 'runs'),
      audit: t.c.repos.audit,
    });
    const events: AgentTrialEvent[] = [];
    await svc.run(svc.prepare(1, { question: 'q' }), (e) => events.push(e), new AbortController().signal);
    expect(events.at(-1)).toEqual({ type: 'error', message: 'エージェントが設定されていません' });
    // 実行ディレクトリを作る前に断る
    expect(fs.existsSync(path.join(t.base, 'runs'))).toBe(false);
  });
});
