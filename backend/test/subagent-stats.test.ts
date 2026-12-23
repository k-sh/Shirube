import fs from 'node:fs';
import path from 'node:path';
import { claudeCodeAdapter } from '../src/services/agent/adapters/claude-code';
import { codexAdapter, codexArgs } from '../src/services/agent/adapters/codex';
import { copilotCliAdapter } from '../src/services/agent/adapters/copilot-cli';
import type { AgentRunInput } from '../src/services/agent/agent-runner';
import { AgentWorkspace } from '../src/services/agent/agent-workspace';
import { MockRunner } from '../src/services/agent/mock-runner';
import { subagentLogPath, subagentRecorder, takeSubagentLog } from '../src/services/agent/codex-subagent-log';
import { defaultSettings } from '../src/services/settings.service';
import { SubagentCalls } from '../src/services/subagent-calls';
import { login, parseSse, setup, single, tmpDir, type TestCtx } from './helpers';

const input = (runDir: string, extra: Partial<AgentRunInput> = {}): AgentRunInput => ({
  prompt: 'P',
  model: 'm',
  runDir,
  outputDir: runDir,
  attachments: [],
  signal: new AbortController().signal,
  onProgress: () => undefined,
  ...extra,
});
const workspace = { homeDir: '/h', codexHome: '/c', knowledgeDirs: () => [] } as never;
const llm = { base: 'b', root: 'r', key: 'k' };

describe('サブエージェントの呼び出しの読み取り', () => {
  it('Claude Code: Agent / Task の呼び出し。名前の省略は general-purpose', () => {
    const line = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 't1', name: 'Agent', input: { subagent_type: 'reviewer' } },
          { type: 'tool_use', id: 't2', name: 'Task', input: {} },
          { type: 'tool_use', id: 't3' },
        ],
      },
    });
    expect(claudeCodeAdapter.parse(line, []).filter((e) => e.kind === 'subagent')).toEqual([
      { kind: 'subagent', id: 't1', name: 'reviewer' },
      { kind: 'subagent', id: 't2', name: 'general-purpose' },
    ]);
  });

  it('Copilot CLI: subagent.started', () => {
    const line = JSON.stringify({ type: 'subagent.started', data: { toolCallId: 'c1', agentName: 'reviewer' } });
    expect(copilotCliAdapter.parse(line, [])).toEqual([{ kind: 'subagent', id: 'c1', name: 'reviewer' }]);
    expect(copilotCliAdapter.parse(JSON.stringify({ type: 'subagent.started', data: {} }), [])).toEqual([]);
  });

  it('Codex: フックが実行ディレクトリの隣に追記した記録を読んで消す。読めない行・ファイルでないもの・大きすぎるものは除く', () => {
    const run = path.join(tmpDir(), 'run');
    fs.mkdirSync(run);
    const log = subagentLogPath(run);
    expect(path.dirname(log)).toBe(path.dirname(run));
    expect(takeSubagentLog(run)).toEqual([]);
    fs.writeFileSync(log, '{"id":"a","name":"reviewer"}\nbroken\n{"id":1}\n');
    expect(codexAdapter.collect!(input(run))).toEqual([{ kind: 'subagent', id: 'a', name: 'reviewer' }]);
    expect(fs.existsSync(log)).toBe(false);
    fs.mkdirSync(log);
    expect(takeSubagentLog(run)).toEqual([]);
    fs.writeFileSync(log, '{"id":"a","name":"r"}\n'.repeat(100_000));
    expect(takeSubagentLog(run)).toEqual([]);
  });

  it('Codex: 記録するフックは、実行ディレクトリにスクリプトを置かず、フックの入力の名前と ID を追記する', () => {
    const run = path.join(tmpDir(), 'run');
    fs.mkdirSync(run);
    const hooks = JSON.parse(subagentRecorder(run)) as { hooks: { SubagentStart: Array<{ hooks: Array<{ command: string }> }> } };
    expect(fs.readdirSync(run)).toEqual([]);
    const { execSync } = jest.requireActual<typeof import('node:child_process')>('node:child_process');
    execSync(hooks.hooks.SubagentStart[0].hooks[0].command, { input: JSON.stringify({ agent_id: 'x', agent_type: 'reviewer' }) });
    expect(takeSubagentLog(run)).toEqual([{ id: 'x', name: 'reviewer' }]);
  });
});

describe('モックのサブエージェント呼び出し', () => {
  it('質問に書いた回数だけ呼び出したことにする', async () => {
    const dir = tmpDir();
    const names: string[] = [];
    await new MockRunner(single(dir), 0).run(input(dir, { prompt: 'サブエージェント呼び出し:a サブエージェント呼び出し:a', onSubagent: (n) => names.push(n) }));
    expect(names).toEqual(['a', 'a']);
  });
});

describe('サブエージェント・フックを読み込ませる起動の指定', () => {
  it('Codex: サブエージェント・フックがある実行だけ、実行ディレクトリを信頼し、フックがあれば確認を省く', () => {
    const s = defaultSettings('codex');
    const dir = tmpDir();
    const none = codexArgs(s, dir, '/last', 'm');
    expect(none.join(' ')).not.toMatch(/trust/);
    const agents = codexArgs(s, dir, '/last', 'm', { subagents: true });
    expect(agents).toContain(`projects={${JSON.stringify(fs.realpathSync(dir))}={trust_level="trusted"}}`);
    expect(agents).not.toContain('--dangerously-bypass-hook-trust');
    const hooks = codexAdapter.invocation({ s, input: input(path.join(dir, 'none'), { hooks: true }), workspace, llm }).args;
    expect(hooks).toContain('--dangerously-bypass-hook-trust');
    expect(hooks.at(-1)).toBe('-');
  });

  it('Copilot CLI: サブエージェントがあれば呼び出すツールと --trust-folder、フックだけなら --trust-folder', () => {
    const s = defaultSettings('copilot-cli');
    const args = (extra: Partial<AgentRunInput>) => copilotCliAdapter.invocation({ s, input: input(tmpDir(), extra), workspace, llm }).args;
    expect(args({})).not.toContain('--trust-folder');
    expect(args({})).not.toContain('task');
    expect(args({ subagents: ['a'] })).toEqual(expect.arrayContaining(['task', 'read_agent', '--trust-folder']));
    expect(args({ hooks: true })).toContain('--trust-folder');
    expect(args({ hooks: true })).not.toContain('task');
  });

  it('Codex の実行ディレクトリ: サブエージェントがあれば、記録するフックを管理者のフックとまとめる', () => {
    const base = tmpDir();
    const w = new AgentWorkspace(path.join(base, 'data'), single(base));
    w.seedDefaults();
    const plan = w.planConfigChanges(
      [{ path: 'agents/reviewer.toml', content: 'name = "reviewer"\ndescription = "d"\ndeveloper_instructions = "i"\n' }],
      w.readConfigFiles(),
    );
    w.writeConfigFiles(plan.writes, plan.removes);
    const run = path.join(base, 'run');
    expect(w.prepareRun(run, 'codex', 'codex').hooks).toBe(true);
    expect(fs.readFileSync(path.join(run, '.codex/hooks.json'), 'utf8')).toContain('SubagentStart');
  });
});

describe('呼び出しの数え方と記録', () => {
  it('定義内の name がファイル名と違うサブエージェントは、ファイル名で数える', () => {
    const base = tmpDir();
    const w = new AgentWorkspace(path.join(base, 'data'), single(base));
    w.seedDefaults();
    const file = (n: string, body: string) => fs.writeFileSync(path.join(w.agentsDir, n), body);
    file('a.toml', 'name = "a_agent"\n');
    file('b.md', '---\nname: "b-agent"\n---\nx\n');
    file('c.toml', "name = 'a'\n");
    file('d.md', 'x\n');
    file('e.md', '---\ndescription: d\n---\nx\n');
    file('f.toml', 'description = "d"\n');
    expect([...w.agentAliases()]).toEqual([
      ['a_agent', 'a'],
      ['b-agent', 'b'],
    ]);
  });

  it('名前ごとに数え、長い名前は切り詰め、種類は 100 まで', () => {
    const c = new SubagentCalls();
    expect(c.toJson()).toBeNull();
    c.add('a');
    c.add('a');
    c.add('__proto__');
    expect(c.toJson()).toBe('{"a":2,"__proto__":1}');
    for (let i = 0; i < 200; i++) c.add(`x${i}`);
    c.add('a');
    c.add('y'.repeat(100));
    const v = JSON.parse(c.toJson()!) as Record<string, number>;
    expect(Object.keys(v)).toHaveLength(100);
    expect(v.a).toBe(3);
    const long = new SubagentCalls();
    long.add('y'.repeat(100));
    expect(long.toJson()).toBe(`{"${'y'.repeat(64)}":1}`);
  });

  it('回答(エラーを含む)の呼び出しを記録し、評価へ写して、統計で呼び出し回数の多い順に返す', async () => {
    const t: TestCtx = await setup();
    const a = await login(t.app);
    const put = (req: ReturnType<typeof a.agent.post>) => req.set('x-xsrf-token', a.xsrf);
    const plan = t.c.workspace.planConfigChanges(
      ['reviewer', 'idle'].map((n) => ({ path: `agents/${n}.md`, content: `---\nname: ${n}\ndescription: d\n---\n\nx\n` })),
      t.c.workspace.readConfigFiles(),
    );
    t.c.workspace.writeConfigFiles(plan.writes, plan.removes);
    const sid = (await put(a.agent.post('/api/sessions')).send({})).body.session.id as string;
    const ask = async (content: string) => {
      const r = await put(a.agent.post(`/api/sessions/${sid}/messages`)).send({ content });
      return (parseSse(r.text).find((e) => e.event === 'assistant_message')!.data.message as { id: number }).id;
    };
    t.runner.impl = async (i) => {
      i.onSubagent!('reviewer');
      i.onSubagent!('reviewer');
      i.onSubagent!('builtin');
      return { text: '答え' };
    };
    const m1 = await ask('q1');
    t.runner.impl = async (i) => {
      i.onSubagent!('reviewer');
      throw new Error('失敗');
    };
    await ask('q2');
    await put(a.agent.put(`/api/sessions/${sid}/messages/${m1}/feedback`))
      .send({ rating: 'good' })
      .expect(200);
    const stats = (await a.agent.get('/api/admin/stats?days=7&tz=0')).body.stats as { subagents: Array<Record<string, unknown>> };
    expect(stats.subagents.map((s) => [s.name, s.registered, s.calls, s.answers, s.good, s.bad])).toEqual([
      ['reviewer', true, 3, 2, 1, 0],
      ['builtin', false, 1, 1, 1, 0],
      ['idle', true, 0, 0, 0, 0],
    ]);
    // 時間の記録がない回答は、平均に含めない
    t.c.db.prepare('UPDATE answer_stats SET duration_ms = NULL').run();
    const noTime = (await a.agent.get('/api/admin/stats?days=7&tz=0')).body.stats as { subagents: Array<{ avgDurationMs: number | null }> };
    expect(noTime.subagents.every((x) => x.avgDurationMs === null)).toBe(true);
    // 読めない記録は数えない
    for (const bad of ['{', 'null', '{"z":"1"}']) {
      t.c.db.prepare('UPDATE answer_stats SET subagents = ?').run(bad);
      const s = (await a.agent.get('/api/admin/stats?days=7&tz=0')).body.stats as { subagents: Array<{ name: string }> };
      expect(s.subagents.some((x) => x.name === 'z')).toBe(false);
    }
  });
});
