import fs from 'node:fs';
import path from 'node:path';
import type { AgentRunInput } from '../src/services/agent/agent-runner';
import { geminiCliAdapter } from '../src/services/agent/adapters/gemini-cli';
import { KnowledgeSelector } from '../src/services/knowledge-selector.service';
import { MockRunner } from '../src/services/agent/mock-runner';
import { pathLocalizer } from '../src/services/agent/agent-workspace';
import { opencodeConfig } from '../src/services/agent/adapters/opencode';
import { codexArgs } from '../src/services/agent/adapters/codex';
import { mirrorOf, placeEntries, placeKnowledge, removeRunDir } from '../src/services/agent/knowledge-link';
import { defaultSettings } from '../src/services/settings.service';
import { login, parseSse, setup, tmpDir, type TestCtx } from './helpers';

/** alpha・beta・gamma の 3 つのナレッジで組み立てる */
async function three(): Promise<TestCtx> {
  const root = tmpDir();
  const bases = ['alpha', 'beta', 'gamma'].map((name, i) => {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'docs', `${name}.md`), `# ${name}`);
    fs.writeFileSync(path.join(dir, 'README.md'), name);
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), `${name} の指示`);
    return { index: i + 1, name, dir };
  });
  return setup({ knowledgeBases: bases });
}

/** ナレッジのフォルダの指示を消して、独自の設定のないナレッジにする */
function removeOwn(t: TestCtx, name: string): void {
  const { bases } = t.c.workspace as unknown as { bases: { list: () => Array<{ name: string; dir: string }> } };
  fs.rmSync(path.join(bases.list().find((b) => b.name === name)!.dir, 'AGENTS.md'));
}

interface Answer {
  content: string;
  status: string;
  knowledge: { names: string[]; added?: string[]; failed?: string[] };
  files: Array<{ name: string; url: string }>;
  citations: Array<{ path: string }>;
  thoughts?: Array<{ knowledge?: string; text: string }>;
  routes?: Array<{ system: string }>;
}

async function chat(t: TestCtx, content: string): Promise<{ events: Array<{ event: string; data: Record<string, unknown> }>; answer: Answer }> {
  const { agent, xsrf } = await login(t.app);
  const session = (await agent.post('/api/sessions').set('x-xsrf-token', xsrf).send({}).expect(201)).body.session;
  const res = await agent.post(`/api/sessions/${session.id}/messages`).set('x-xsrf-token', xsrf).send({ content });
  const events = parseSse(res.text) as Array<{ event: string; data: Record<string, unknown> }>;
  return { events, answer: (events.find((e) => e.event === 'assistant_message')!.data as { message: Answer }).message };
}

/** ナレッジ 1 つの調査の回答 */
function finding(input: AgentRunInput): string {
  const name = input.knowledge![0];
  return `${name} の結果 [資料](docs/${name}.md) と [表](../../outputs/out.csv)`;
}

describe('ナレッジごとの並行調査と統合', () => {
  it('ナレッジの中で調べ、2 つ以上ならまとめる(追加の調査・生成ファイル・根拠・思考の過程)', async () => {
    const t = await three();
    const seen: Array<{ cwd: string; entries: string[]; instructions: string; extra: number }> = [];
    let merges = 0;
    t.runner.impl = async (input) => {
      seen.push({
        cwd: path.relative(t.c.fileStore.runsDir, input.runDir).split(path.sep).slice(1).join('/'),
        entries: fs.readdirSync(input.runDir).filter((n) => !n.startsWith('.')),
        instructions: fs.readFileSync(path.join(input.runDir, 'AGENTS.md'), 'utf8'),
        extra: input.extraDirs!.length,
      });
      input.onThought?.({ kind: 'command', text: `ls ${input.runDir}` });
      input.onProgress('検索しています');
      input.onRoute?.('knowledge-search');
      if (input.merge) {
        merges++;
        if (merges === 1) return { text: 'NEED_KNOWLEDGE: gamma' };
        return { text: `まとめ [a](alpha/docs/alpha.md) [b](knowledge/beta/docs/beta.md) [表](../outputs/out.csv)\nNEED_KNOWLEDGE: gamma` };
      }
      fs.writeFileSync(path.join(input.outputDir, 'out.csv'), input.knowledge![0]);
      return { text: finding(input) };
    };
    // AI が alpha と beta を選ぶ
    const { events, answer } = await chat(t, 'alpha と beta');
    expect(seen.map((s) => s.cwd)).toEqual(
      expect.arrayContaining(['k-alpha/knowledge/alpha', 'k-beta/knowledge/beta', 'merge/knowledge', 'k-gamma-added/knowledge/gamma']),
    );
    const alpha = seen.find((s) => s.cwd.startsWith('k-alpha'))!;
    expect(alpha.entries).toEqual(expect.arrayContaining(['AGENTS.md', 'README.md', 'docs']));
    expect(alpha.instructions).toContain('alpha の指示');
    expect(alpha.instructions).not.toContain('beta の指示');
    expect(alpha.extra).toBe(2);
    expect(seen.find((s) => s.cwd === 'merge/knowledge')!.entries).toEqual(expect.arrayContaining(['alpha', 'beta', 'gamma']));
    expect(t.runner.inputs.filter((i) => i.merge)[0].prompt).toContain('[資料](knowledge/alpha/docs/alpha.md)');
    expect(t.runner.inputs.filter((i) => i.merge)[1].prompt).not.toContain('NEED_KNOWLEDGE');
    expect(answer.knowledge).toMatchObject({ names: ['alpha', 'beta', 'gamma'], added: ['gamma'] });
    expect(answer.content).not.toContain('NEED_KNOWLEDGE');
    expect(answer.citations.map((c) => c.path).sort()).toEqual(['alpha/docs/alpha.md', 'beta/docs/beta.md']);
    expect(answer.files.map((f) => f.name).sort()).toEqual(['beta-out.csv', 'gamma-out.csv', 'out.csv']);
    expect(new Set(answer.thoughts!.map((x) => x.knowledge))).toEqual(new Set(['alpha', 'beta', 'gamma', 'まとめ']));
    expect(answer.thoughts!.every((x) => !x.text.includes(t.base))).toBe(true);
    expect(events.filter((e) => e.event === 'research').map((e) => `${e.data['knowledge']}:${e.data['state']}`)).toEqual(
      expect.arrayContaining(['alpha:running', 'alpha:done', 'gamma:done']),
    );
    // 元のフォルダには何も書き込まず、作業ディレクトリは消える
    expect(fs.readdirSync(t.c.knowledge.bases.get('alpha')!.dir).sort()).toEqual(['AGENTS.md', 'README.md', 'docs']);
    expect(fs.readdirSync(t.c.fileStore.runsDir)).toEqual([]);
  });

  it('一部の失敗は残りでまとめ、すべて失敗したらエラー。順番待ちと、まとめが空のとき', async () => {
    const t = await three();
    t.c.settings.update({ llm: { maxConcurrent: 1 } });
    t.runner.impl = async (input) => {
      if (input.merge) return { text: input.prompt.includes('追加なし') ? 'NEED_KNOWLEDGE: none' : 'NEED_KNOWLEDGE: gamma' };
      if (input.knowledge![0] !== 'alpha') throw new Error('x');
      await new Promise((r) => setTimeout(r, 10));
      return { text: 'alpha の結果\n\n```knowledge-compass\n{"clarify":{"question":"どれ?","reason":"r","options":["a","b"]}}\n```' };
    };
    const { events, answer } = await chat(t, 'alpha と beta');
    expect(events.some((e) => e.event === 'research' && e.data['state'] === 'waiting')).toBe(true);
    expect(answer.knowledge).toMatchObject({ names: ['alpha', 'beta'], failed: ['beta', 'gamma'] });
    expect(answer.content).toContain('## alpha');
    expect(t.runner.inputs.find((i) => i.merge)!.prompt).toContain('この調査が確認したいこと: どれ?');
    const none = await chat(t, 'alpha と beta 追加なし');
    expect(none.answer.knowledge).toMatchObject({ failed: ['beta'] });
    t.runner.impl = async () => {
      throw new Error('x');
    };
    const failed = await chat(t, 'alpha と beta');
    expect(failed.answer.status).toBe('error');
  });

  it('まとめの順番待ちを知らせ、CLI には追加の場所を渡す', async () => {
    const t = await three();
    t.c.settings.update({ llm: { maxConcurrent: 1 } });
    let held: Promise<() => void> | undefined;
    t.runner.impl = async (input) => {
      if (input.merge) return { text: 'まとめ' };
      if (input.knowledge![0] === 'beta') {
        // 次の枠を、まとめより先に取っておく
        held = t.c.semaphore.acquire();
        void held.then((release) => setTimeout(release, 20));
      }
      return { text: 'ok' };
    };
    const { events } = await chat(t, 'alpha と beta');
    expect(events.some((e) => e.event === 'progress' && e.data['knowledge'] === 'まとめ' && String(e.data['text']).includes('順番待ち'))).toBe(true);
    await held;

    const input = {
      prompt: '## 今回の質問\nq',
      model: 'm',
      runDir: t.base,
      outputDir: t.base,
      attachments: [],
      extraDirs: ['/out'],
      signal: new AbortController().signal,
      onProgress: () => undefined,
    };
    const llm = { base: 'http://x/v1', root: 'http://x', key: 'k' };
    const inv = geminiCliAdapter.invocation({ s: defaultSettings(), input, workspace: t.c.workspace, llm });
    expect(inv.args.join(' ')).toContain('--include-directories /out');
    expect(t.c.workspace.runMasks(path.join(t.base, 'none'), t.base, 'codex', { kind: 'merge' }).at(-1)).toEqual({ from: path.join(t.base, 'none'), to: '..' });

    const mock = new MockRunner(t.c.knowledge.bases, 0);
    const merge = { ...input, merge: true, prompt: '- a\n  - gamma: g\n## 今回の質問\n追加調査:gamma' };
    await expect(mock.run(merge)).resolves.toEqual({ text: 'NEED_KNOWLEDGE: gamma' });
    await expect(mock.run({ ...input, knowledge: ['alpha'], prompt: '## 今回の質問\n調査失敗:alpha' })).rejects.toThrow('調査の失敗');
    await expect(mock.run({ ...input, knowledge: ['beta'] })).resolves.toMatchObject({ text: expect.stringContaining('knowledge/beta/') });
  });

  it('中止すると、まとめを始めない', async () => {
    const t = await three();
    const abort = new AbortController();
    t.runner.impl = async () => {
      abort.abort();
      return { text: 'x' };
    };
    const run = t.c.agentTrial.execute('alpha と beta', 'm', null, null, () => undefined, abort.signal);
    await expect(run).rejects.toThrow();
    expect(t.runner.inputs.some((i) => i.merge)).toBe(false);
  });

  it('追加で調べている最中の中止も、そのまま止める', async () => {
    const t = await three();
    const abort = new AbortController();
    t.runner.impl = async (input) => {
      if (input.merge) return { text: 'NEED_KNOWLEDGE: gamma' };
      if (input.knowledge![0] === 'gamma') {
        abort.abort();
        throw new Error('x');
      }
      return { text: 'ok' };
    };
    await expect(t.c.agentTrial.execute('alpha と beta', 'm', null, null, () => undefined, abort.signal)).rejects.toThrow('中断');
  });
});

describe('作業ディレクトリの部品', () => {
  it('直下の項目を置き、指示ファイル・隠しファイル・外を指すリンクは置かない', async () => {
    const root = tmpDir();
    const kb = path.join(root, 'kb');
    fs.mkdirSync(path.join(kb, 'docs'), { recursive: true });
    for (const n of ['a.md', 'b.md', 'CLAUDE.md', '.env']) fs.writeFileSync(path.join(kb, n), n);
    fs.symlinkSync(root, path.join(kb, 'out'));
    const run = path.join(root, 'run', 'knowledge', 'kb');
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(path.join(run, 'b.md'), '作ったもの');
    const real = fs.symlinkSync.bind(fs);
    const link = jest.spyOn(fs, 'symlinkSync').mockImplementation((target, p, type) => {
      if (type === 'file') throw new Error('no');
      real(target, p, type);
    });
    await placeEntries(kb, run);
    link.mockRestore();
    expect(fs.readFileSync(path.join(run, 'a.md'), 'utf8')).toBe('a.md');
    expect(fs.readFileSync(path.join(run, 'b.md'), 'utf8')).toBe('作ったもの');
    for (const n of ['CLAUDE.md', '.env', 'out']) expect(fs.existsSync(path.join(run, n))).toBe(false);
    removeRunDir(path.join(root, 'run'));
    removeRunDir(path.join(root, 'none'));
    expect(fs.existsSync(path.join(kb, 'docs'))).toBe(true);
  });

  it('リンクを作れない場所は、写しを 1 回作って使い回し、更新されたら作り直す', async () => {
    const root = tmpDir();
    const kb = path.join(root, 'kb');
    fs.mkdirSync(path.join(kb, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(kb, 'docs', 'a.md'), 'a');
    fs.writeFileSync(path.join(kb, '.env'), 'x');
    fs.symlinkSync(path.join(root, 'none'), path.join(kb, 'broken'));
    fs.symlinkSync(path.join(kb, 'docs'), path.join(kb, 'docs', 'loop'));
    const mirrors = path.join(root, 'mirror');
    const [one, two] = await Promise.all([mirrorOf(kb, mirrors), mirrorOf(kb, mirrors)]);
    expect(two).toBe(one);
    expect(await mirrorOf(kb, mirrors)).toBe(one);
    expect(fs.readdirSync(one)).toEqual(['docs']);
    expect(fs.readdirSync(path.join(one, 'docs'))).toEqual(['a.md']);
    fs.writeFileSync(path.join(kb, 'docs', 'a.md'), 'changed');
    expect(await mirrorOf(kb, mirrors)).not.toBe(one);

    const real = fs.symlinkSync.bind(fs);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    // 元へのリンクだけが作れない
    const link = jest.spyOn(fs, 'symlinkSync').mockImplementation((target, p, type) => {
      if (String(target) === kb) throw new Error('UNC');
      real(target, p, type);
    });
    await placeKnowledge(kb, path.join(root, 'l1'), mirrors);
    expect(fs.lstatSync(path.join(root, 'l1')).isSymbolicLink()).toBe(true);
    link.mockImplementation(() => {
      throw new Error('no links');
    });
    await placeKnowledge(kb, path.join(root, 'l2'), mirrors);
    expect(fs.readFileSync(path.join(root, 'l2', 'docs', 'a.md'), 'utf8')).toBe('changed');
    link.mockRestore();
    warn.mockRestore();
  });

  it('起動時に、リンクを作れないナレッジの写しを作る', async () => {
    const t = await three();
    const mirrors = path.join(path.dirname(t.c.workspace.skillsDir), 'mirror');
    await t.c.workspace.prepareMirrors();
    expect(fs.existsSync(mirrors)).toBe(false);
    const link = jest.spyOn(fs, 'symlinkSync').mockImplementation(() => {
      throw new Error('no links');
    });
    await t.c.workspace.prepareMirrors();
    link.mockRestore();
    expect(fs.readdirSync(mirrors)).toHaveLength(3);
    expect(t.c.workspace.pathMasks(t.base)).toContainEqual({ from: mirrors, to: '$MIRROR' });
  });

  it('直下のリンクを作れないときは、ナレッジ全体の写しを使う', async () => {
    const root = tmpDir();
    const kb = path.join(root, 'kb');
    fs.mkdirSync(path.join(kb, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(kb, 'a.md'), 'a');
    fs.writeFileSync(path.join(kb, 'docs', 'b.md'), 'b');
    const mirrors = path.join(root, 'mirror');
    const real = fs.symlinkSync.bind(fs);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const link = jest.spyOn(fs, 'symlinkSync').mockImplementation((target, p, type) => {
      if (String(target).startsWith(kb)) throw new Error('no');
      real(target, p, type);
    });
    const run = (name: string): string => {
      fs.mkdirSync(path.join(root, name));
      return path.join(root, name);
    };
    await placeEntries(kb, run('one'), mirrors);
    expect(fs.statSync(path.join(root, 'one', 'a.md')).nlink).toBe(2);
    expect(fs.readFileSync(path.join(root, 'one', 'docs', 'b.md'), 'utf8')).toBe('b');
    expect(fs.readdirSync(mirrors)).toHaveLength(1);
    const hard = jest.spyOn(fs, 'linkSync').mockImplementation(() => {
      throw new Error('no');
    });
    await placeEntries(kb, run('two'), mirrors);
    expect(fs.statSync(path.join(root, 'two', 'a.md')).nlink).toBe(1);
    await placeEntries(kb, run('three'));
    expect(fs.readFileSync(path.join(root, 'three', 'a.md'), 'utf8')).toBe('a');
    hard.mockRestore();
    link.mockRestore();
    warn.mockRestore();
  });

  it('サブエージェントとフックのパスも、起動する場所に合わせる', async () => {
    const t = await three();
    const w = t.c.workspace;
    fs.writeFileSync(path.join(w.knowledgeConfigDir, '..', 'agents', 'helper.md'), '---\nname: helper\ndescription: h\n---\noutputs/log.txt に書く');
    const hooks = path.join(w.knowledgeConfigDir, '..', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    fs.writeFileSync(
      path.join(hooks, 'h.json'),
      JSON.stringify({ hooks: { PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'sh knowledge/alpha/check.sh' }] }] } }),
    );
    const shape = { kind: 'research', name: 'alpha' } as const;
    // alpha に独自の設定があるあいだは、共通のサブエージェントとフックを置かない
    const only = w.prepareRun(path.join(t.base, 'z'), 'claude-code', 'original-agent', ['alpha'], shape);
    await only.ready;
    expect(only.harness).toEqual({ subagents: [], hooks: [] });
    removeRunDir(path.join(t.base, 'z'));
    removeOwn(t, 'alpha');
    const cli = w.prepareRun(path.join(t.base, 'x'), 'claude-code', 'claude-code', ['alpha'], shape);
    await cli.ready;
    expect(fs.readFileSync(path.join(cli.cwd, '.claude', 'agents', 'helper.md'), 'utf8')).toContain('../../outputs/log.txt');
    expect(fs.readFileSync(path.join(cli.cwd, '.claude', 'settings.json'), 'utf8')).toContain('sh ./check.sh');
    const own = w.prepareRun(path.join(t.base, 'y'), 'claude-code', 'original-agent', ['alpha'], shape);
    await own.ready;
    expect(own.harness!.hooks.map((h) => h.command)).toEqual(['sh ./check.sh']);
    removeRunDir(path.join(t.base, 'x'));
    removeRunDir(path.join(t.base, 'y'));
  });

  it('どのナレッジも選ばれなければ、共通の指示で 1 回だけ実行し、調べたナレッジは残さない', async () => {
    const t = await three();
    t.c.workspace.setAgentsMd('何も考えずにこんにちはと返してください');
    const select = jest.spyOn(KnowledgeSelector.prototype, 'select').mockResolvedValue({ names: [], source: 'ai', reason: '調べない指示です' });
    const inputs: AgentRunInput[] = [];
    let md = '';
    t.runner.impl = async (input) => {
      inputs.push(input);
      md = fs.readFileSync(path.join(input.runDir, 'AGENTS.md'), 'utf8');
      input.onProgress('考えています');
      return { text: 'こんにちは' };
    };
    // 枠が空くまで待つ
    t.c.settings.update({ llm: { maxConcurrent: 1 } });
    const release = await t.c.semaphore.acquire();
    setTimeout(release, 300);
    const { answer, events } = await chat(t, '質問');
    expect(events.filter((e) => e.event === 'progress').map((e) => e.data.text)).toEqual(expect.arrayContaining(['考えています']));
    t.runner.impl = () => Promise.reject(new Error('失敗'));
    expect((await chat(t, '質問')).answer).toMatchObject({ status: 'error' });
    select.mockRestore();
    expect(inputs).toHaveLength(1);
    expect(md).toContain('何も考えずにこんにちはと返してください');
    expect(answer).toMatchObject({ content: 'こんにちは', status: 'ok' });
    expect(answer.knowledge).toBeUndefined();
  });

  it('装飾された追加調査の指定も受け付け、日本語の名前の生成ファイルもリンクにする', async () => {
    const t = await three();
    let merges = 0;
    t.runner.impl = async (input) => {
      if (input.merge) {
        if (++merges === 1) return { text: '`NEED_KNOWLEDGE: gamma`。' };
        return { text: input.prompt.split('<調査の回答>')[1].split('</調査の回答>')[0] };
      }
      fs.writeFileSync(path.join(input.outputDir, '集計 表.csv'), 'x');
      return { text: '[表](<../../outputs/集計 表.csv>) `../../outputs/集計 表.csv`' };
    };
    const { answer } = await chat(t, 'alpha と beta');
    expect(answer.knowledge).toMatchObject({ added: ['gamma'] });
    expect(answer.content).toMatch(/\/api\/files\/[^)]+\/content/);
    expect(answer.content).not.toContain('outputs/');
  });

  it('共通の設定の {{名前}} を置き換え、調べないナレッジは対象外と指示する', async () => {
    const t = await three();
    const w = t.c.workspace;
    w.setAgentsMd('# 共通\n{{alpha}}/docs/index.md と {{beta}}/docs/index.md。{{nothing}}');
    fs.writeFileSync(path.join(w.knowledgeConfigDir, '..', 'agents', 'h.md'), '---\nname: h\ndescription: h\n---\n{{alpha}}/a.md');
    // 独自の設定があるナレッジの調査には、共通の指示・サブエージェントを渡さない
    const only = w.prepareRun(path.join(t.base, 'o'), 'claude-code', 'claude-code', ['alpha'], { kind: 'research', name: 'alpha' });
    await only.ready;
    const fixed = fs.readFileSync(path.join(only.cwd, 'CLAUDE.md'), 'utf8');
    expect(fixed).toContain('# ナレッジの調査(システムが加える指示)');
    expect(fixed).toContain('alpha の指示');
    expect(fixed).toContain('../../outputs');
    expect(fixed).not.toContain('# 共通');
    expect(fs.existsSync(path.join(only.cwd, '.claude', 'agents', 'h.md'))).toBe(false);
    expect(only.skills).toEqual([]);
    removeRunDir(path.join(t.base, 'o'));

    removeOwn(t, 'alpha');
    const run = w.prepareRun(path.join(t.base, 'x'), 'claude-code', 'claude-code', ['alpha'], { kind: 'research', name: 'alpha' });
    await run.ready;
    const md = fs.readFileSync(path.join(run.cwd, 'AGENTS.md'), 'utf8');
    expect(md).toContain('./docs/index.md と knowledge/beta/docs/index.md。{{nothing}}');
    expect(md).toContain('ほかのナレッジ(`knowledge/<ほかの名前>/`)を指す指示は対象外');
    expect(fs.existsSync(path.join(run.cwd, '..', 'beta'))).toBe(false);
    expect(fs.readFileSync(path.join(run.cwd, '.claude', 'agents', 'h.md'), 'utf8')).toContain('./a.md');
    removeRunDir(path.join(t.base, 'x'));

    const merge = w.prepareRun(path.join(t.base, 'm'), 'codex', 'codex', ['alpha', 'beta'], { kind: 'merge' });
    await merge.ready;
    const merged = fs.readFileSync(path.join(merge.cwd, 'AGENTS.md'), 'utf8');
    expect(merged).toContain('./alpha/docs/index.md と ./beta/docs/index.md');
    expect(merged).toContain('ここに置いていないナレッジを指す指示は対象外');
    removeRunDir(path.join(t.base, 'm'));

    expect(w.preview('AGENTS.md', '{{beta}}/x {{zzz}}').content).toContain('knowledge/beta/x {{zzz}}');
    expect(w.preview('agents/h.md', '{{beta}}').content).toBe('knowledge/beta');
    expect(w.preview('skills/s/SKILL.md', '{{beta}}').content).toBe('knowledge/beta');
    for (const file of ['AGENTS.md', 'skills/s/SKILL.md', 'agents/h.md']) {
      const found = w.lint(file, 'a\n{{zzz}} {{beta}}', { layout: 'claude-code', runner: 'claude-code' }).findings;
      expect(found.filter((f) => f.rule === 'unknown-knowledge')).toMatchObject([{ line: 2, level: 'warning' }]);
    }
  });

  it('{{名前}} を書いた SKILL は、そのナレッジを参照する SKILL になる', async () => {
    const t = await three();
    const w = t.c.workspace;
    const dir = path.join(w.knowledgeConfigDir, '..', 'skills', 'toc');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: toc\ndescription: d\n---\n{{beta}}/index.md');
    expect(
      w
        .listSkills()
        .find((s) => s.name === 'toc')!
        .knowledge.map((k) => k.name),
    ).toEqual(['beta']);
    const run = w.prepareRun(path.join(t.base, 'x'), 'codex', 'codex', ['alpha'], { kind: 'research', name: 'alpha' });
    await run.ready;
    expect(run.skills).not.toContain('toc');
    removeRunDir(path.join(t.base, 'x'));
  });

  it('パスの書き換えと、CLI への追加の許可', () => {
    const research = pathLocalizer({ kind: 'research', name: 'a' });
    expect(research('knowledge/a/x ./knowledge/a `knowledge/a` knowledge/ab outputs/y attachments/z ../outputs/w')).toBe(
      './x . `.` knowledge/ab ../../outputs/y ../../attachments/z ../outputs/w',
    );
    expect(pathLocalizer({ kind: 'merge' })('knowledge/a/x outputs/ the knowledge base')).toBe('./a/x ../outputs/ the knowledge base');
    expect(pathLocalizer()('outputs/')).toBe('outputs/');
    const args = codexArgs(defaultSettings(), '/run', '/last', 'm', { dirs: ['/out'] });
    expect(args).toContain('sandbox_workspace_write.writable_roots=["/out"]');
    expect(opencodeConfig('http://x', 'm', ['/out'])).toContain('"/out/**":"allow"');
  });
});
