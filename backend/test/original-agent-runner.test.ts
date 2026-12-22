import fs from 'node:fs';
import path from 'node:path';
import { AgentError, type ThoughtStep } from '../src/services/agent/agent-runner';
import { MAX_BAD_CALLS, MAX_TOTAL_TOOL_CHARS, MAX_TURNS, OriginalAgentRunner } from '../src/services/agent/original-agent/original-agent-runner';
import { readOnlyTools } from '../src/services/agent/original-agent/tools';
import type { ChatMessage, LlmClient, ToolChatResult, ToolDef } from '../src/services/llm-client';
import { KnowledgeService } from '../src/services/knowledge.service';
import { SearchService } from '../src/services/search/search.service';
import { defaultSettings } from '../src/services/settings.service';
import { single, tmpDir, write } from './helpers';

type Script = (messages: ChatMessage[], tools: ToolDef[], opts: { timeoutMs?: number; signal?: AbortSignal }) => ToolChatResult | Promise<ToolChatResult>;

const text = (content: string, reasoning?: string): ToolChatResult => ({ content, toolCalls: [], finish: 'stop', ...(reasoning ? { reasoning } : {}) });
const calls = (...cs: Array<[string, unknown] | [string, unknown, string]>): ToolChatResult => ({
  content: '',
  finish: 'tool_calls',
  toolCalls: cs.map((c, i) => ({ id: c[2] ?? `c${i}`, name: c[0], arguments: typeof c[1] === 'string' ? c[1] : JSON.stringify(c[1]) })),
});

describe('OriginalAgentRunner', () => {
  let dir: string;
  let runDir: string;
  let seen: Array<{ messages: ChatMessage[]; tools: ToolDef[]; opts: { timeoutMs?: number; signal?: AbortSignal } }>;
  let script: Script;
  let progress: string[];
  let thoughts: ThoughtStep[];
  let routes: string[];
  let ac: AbortController;

  const llm = {
    chatWithTools: async (_ep: unknown, messages: ChatMessage[], tools: ToolDef[], opts: { timeoutMs?: number; signal?: AbortSignal }) => {
      seen.push({ messages: JSON.parse(JSON.stringify(messages)), tools, opts });
      return script(messages, tools, opts);
    },
  } as unknown as LlmClient;

  const make = (timeoutSec = 600) => {
    const bases = single(path.join(dir, 'k'));
    const s = defaultSettings();
    s.llm.timeoutSec = timeoutSec;
    return new OriginalAgentRunner(() => s, llm, new KnowledgeService(bases), new SearchService(bases, () => []));
  };
  const run = (r = make(), extra: Record<string, unknown> = {}) =>
    r.run({
      prompt: '質問',
      model: 'm',
      runDir,
      outputDir: path.join(runDir, 'outputs'),
      attachments: [],
      signal: ac.signal,
      skills: ['doc'],
      onProgress: (t) => progress.push(t),
      onThought: (t) => thoughts.push(t),
      onRoute: (a) => routes.push(a),
      ...extra,
    });

  beforeEach(() => {
    dir = tmpDir();
    runDir = path.join(dir, 'run');
    write(path.join(dir, 'k'), 'a.md', '# A\n再起動する\n');
    write(runDir, 'AGENTS.md', 'あなたは Knowledge Compass です');
    write(runDir, '.agents/skills/doc/SKILL.md', '# doc');
    write(runDir, '.agents/skills/doc/ref.md', 'ref');
    seen = [];
    progress = [];
    thoughts = [];
    routes = [];
    ac = new AbortController();
    script = () => text('回答');
  });

  it('ツールを使わずに答えたら、その回答を返す。system は AGENTS.md とツールの注記', async () => {
    script = () => text('そのまま回答', '考えた');
    expect(await run()).toEqual({ text: 'そのまま回答' });
    expect(seen).toHaveLength(1);
    expect(seen[0].messages[0].content).toContain('あなたは Knowledge Compass です');
    expect(seen[0].messages[0].content).toContain('`rg`');
    expect(seen[0].messages[1]).toEqual({ role: 'user', content: '質問' });
    expect(seen[0].tools.map((t) => t.function.name)).toEqual(readOnlyTools().map((t) => t.def.function.name));
    expect(progress[0]).toBe('AI に問い合わせています…');
    expect(thoughts).toEqual([{ kind: 'reasoning', text: '考えた' }]);
  });

  it('AGENTS.md がなくても動く', async () => {
    const { unlinkSync } = await import('node:fs');
    unlinkSync(path.join(runDir, 'AGENTS.md'));
    await run();
    expect(seen[0].messages[0].content).toMatch(/^\n\n## この実行環境のツール/);
  });

  it('ツールを呼ぶ → 結果を tool で返す → 回答。進捗・思考・SKILL の通知(初回だけ)が出る', async () => {
    let n = 0;
    script = () =>
      [
        calls(['read_skill', { name: 'doc' }], ['search_knowledge', { q: '再起動', kb: 'default' }]),
        calls(['read_skill', { name: 'doc' }], ['read_skill', { name: 'doc', path: 'ref.md' }], ['read_skill', { name: 'zzz' }]),
        text('回答[A](default/a.md)'),
      ][n++];
    const r = await run();
    expect(r.text).toBe('回答[A](default/a.md)');
    const third = seen[2].messages;
    expect(third.filter((m) => m.role === 'tool')).toHaveLength(5);
    expect(third[2]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'c0', type: 'function', function: { name: 'read_skill' } }, { id: 'c1' }] });
    expect(third[3]).toMatchObject({ role: 'tool', tool_call_id: 'c0' });
    expect(third[3].content).toContain('# doc');
    expect(third[4].content).toContain('default/a.md');
    expect(routes).toEqual(['doc']);
    expect(progress).toEqual(expect.arrayContaining(['SKILL を読んでいます…', 'ナレッジを検索しています…']));
    expect(thoughts.filter((t) => t.kind === 'command').map((t) => t.text)).toContain('search_knowledge({"q":"再起動","kb":"default"})');
  });

  it('SKILL の通知: SKILL.md 以外を読んだだけ・登録外の名前・失敗した呼び出しでは出さない。onRoute・onThought がなくても動く', async () => {
    let n = 0;
    script = () => [calls(['read_skill', { name: 'doc', path: 'ref.md' }], ['read_skill', { name: 'doc', path: 'nope.md' }]), text('done')][n++];
    await run(make(), { onRoute: undefined, onThought: undefined, skills: ['doc'] });
    expect(routes).toEqual([]);
    n = 0;
    await run(make(), { skills: [] });
    expect(routes).toEqual([]);
    n = 0;
    script = () => [calls(['read_skill', { name: 'doc', path: 'SKILL.md' }]), text('done')][n++];
    await run();
    expect(routes).toEqual(['doc']);
    // skills を渡さなければ SKILL なし
    n = 0;
    routes = [];
    await run(make(), { skills: undefined });
    expect(routes).toEqual([]);
  });

  it('知らないツール名はエラーの結果として返し、進捗は汎用の文を出す', async () => {
    let n = 0;
    script = () => [calls(['unknown_tool', {}]), text('ok')][n++];
    await run();
    expect(progress).toContain('ツールを実行しています…');
    expect(seen[1].messages.at(-1)?.content).toContain('ツール「unknown_tool」はありません');
  });

  it('呼び出しの引数が長いときは、思考の過程には先頭だけ残す', async () => {
    let n = 0;
    script = () => [calls(['search_knowledge', { q: 'あ'.repeat(500), kb: 'default' }]), text('ok')][n++];
    await run();
    const cmd = thoughts.find((t) => t.kind === 'command')!.text;
    expect(cmd.length).toBeLessThan(260);
    expect(cmd).toContain('以降を省略');
  });

  it('形の誤った呼び出しが連続して MAX_BAD_CALLS 回続いたらエラー。正しい呼び出しが挟まれば数え直す', async () => {
    script = () => calls(['nope', {}]);
    await expect(run()).rejects.toThrow('正しい形のツール呼び出しを返せませんでした');
    expect(seen).toHaveLength(MAX_BAD_CALLS);

    seen = [];
    let n = 0;
    script = () => [calls(['nope', {}], ['nope', {}], ['list_files', {}], ['nope', {}], ['read_file', { kb: 'default' }]), text('ok')][n++] ?? text('ok');
    expect((await run()).text).toBe('ok');
  });

  it('手番の上限に達したら、ツールなしで最後の回答を求める', async () => {
    script = (_m, tools) => (tools.length ? calls(['list_files', {}]) : text('まとめ'));
    const r = await run();
    expect(r.text).toBe('まとめ');
    expect(seen).toHaveLength(MAX_TURNS + 1);
    const last = seen.at(-1)!;
    expect(last.tools).toEqual([]);
    expect(last.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('上限に達しました') });
    expect(progress).toContain('回答をまとめています…');
  });

  it('ツールの結果の合計が上限を超えたら、手番が残っていてもツールなしで最後の回答を求める', async () => {
    write(path.join(dir, 'k'), 'big.md', 'あ'.repeat(19_000));
    script = (_m, tools) => (tools.length ? calls(['read_file', { kb: 'default', path: 'big.md' }]) : text('まとめ'));
    expect((await run()).text).toBe('まとめ');
    expect(seen.length).toBeLessThan(MAX_TURNS);
    expect(seen.length).toBe(Math.floor(MAX_TOTAL_TOOL_CHARS / 19_000) + 1 + 1);
    expect(seen.at(-1)!.tools).toEqual([]);
  });

  it('回答が空ならエラー', async () => {
    script = () => text('  ');
    await expect(run()).rejects.toThrow('AI から回答が返りませんでした');
  });

  it('中止: 始める前・呼び出し中のどちらでも「処理が中断されました」', async () => {
    ac.abort();
    await expect(run()).rejects.toThrow('処理が中断されました');
    expect(seen).toHaveLength(0);
    ac = new AbortController();
    script = () => {
      ac.abort();
      throw new Error('fetch aborted');
    };
    const e = await run().catch((x: Error) => x);
    expect(e).toBeInstanceOf(AgentError);
    expect((e as Error).message).toBe('処理が中断されました');
  });

  it('時間切れ: 呼び出しが TimeoutError なら、全体の時間を使い切っていたら始める前に、タイムアウトのエラー', async () => {
    script = () => {
      throw Object.assign(new Error('t'), { name: 'TimeoutError' });
    };
    await expect(run(make(5))).rejects.toThrow('AI の応答がタイムアウトしました(5 秒)');
    // 残り時間を 1 回の呼び出しの上限として渡す
    script = () => text('ok');
    await run(make(5));
    expect(seen.at(-1)!.opts.timeoutMs).toBeLessThanOrEqual(5000);
    expect(seen.at(-1)!.opts.timeoutMs).toBeGreaterThan(0);
    // 時間を使い切った状態
    jest.useFakeTimers({ now: 0 });
    let n = 0;
    script = () => {
      jest.setSystemTime(10_000);
      return n++ === 0 ? calls(['list_files', {}]) : text('ok');
    };
    await expect(run(make(5))).rejects.toThrow('タイムアウト');
    jest.useRealTimers();
  });

  it('API のエラーはそのまま伝える', async () => {
    script = () => {
      throw new AgentError('このモデルはツール呼び出しに対応していない可能性があります: HTTP 400');
    };
    await expect(run()).rejects.toThrow('ツール呼び出しに対応していない');
  });

  it('既定のツールは、ファイル出力の設定が無効なら読み取り専用、有効ならファイルを作るツールを加える。システムの注記も変わる', async () => {
    const bases = single(path.join(dir, 'k'));
    for (const fileOutput of [false, true]) {
      const st = defaultSettings();
      st.agent.fileOutput = fileOutput;
      seen = [];
      await run(new OriginalAgentRunner(() => st, llm, new KnowledgeService(bases), new SearchService(bases, () => [])));
      const names = seen[0].tools.map((t) => t.function.name);
      expect(names.includes('write_file') && names.includes('create_excel')).toBe(fileOutput);
      expect(seen[0].messages[0].content).toContain(fileOutput ? '`write_file`' : 'ファイルを作成できません');
    }
  });

  it('スクリプトの設定が有効なときだけ run_script を渡し、ファイル出力と独立している', async () => {
    const bases = single(path.join(dir, 'k'));
    for (const [scripts, fileOutput] of [
      [false, false],
      [true, false],
      [true, true],
    ] as const) {
      const st = defaultSettings();
      st.agent.scripts = scripts;
      st.agent.fileOutput = fileOutput;
      seen = [];
      await run(new OriginalAgentRunner(() => st, llm, new KnowledgeService(bases), new SearchService(bases, () => [])));
      const names = seen[0].tools.map((t) => t.function.name);
      expect(names.includes('run_script')).toBe(scripts);
      expect(names.includes('write_file')).toBe(fileOutput);
      expect(seen[0].messages[0].content.includes('`run_script`')).toBe(scripts);
    }
  });

  it('run_script を呼ぶと、スクリプトが動き、audit に残る', async () => {
    const bases = single(path.join(dir, 'k'));
    const st = defaultSettings();
    st.agent.scripts = true;
    write(runDir, '.agents/skills/doc/a.sh', 'echo from-script');
    const audits: unknown[] = [];
    let n = 0;
    script = () => [calls(['run_script', { skill: 'doc', script: 'a.sh' }]), text('done')][n++];
    await run(new OriginalAgentRunner(() => st, llm, new KnowledgeService(bases), new SearchService(bases, () => [])), {
      audit: (a: string) => audits.push(a),
    });
    expect(seen[1].messages.at(-1)?.content).toContain('from-script');
    expect(audits).toEqual(['script_run']);
    expect(progress).toContain('スクリプトを実行しています…');
  });

  it('write_file を呼ぶと、出力先にファイルができる', async () => {
    const bases = single(path.join(dir, 'k'));
    const st = defaultSettings();
    st.agent.fileOutput = true;
    let n = 0;
    script = () =>
      [calls(['write_file', { name: 'a.md', content: 'x' }], ['create_excel', { name: 'b', sheets: [{ name: 's', rows: [['a']] }] }]), text('作りました')][n++];
    await run(new OriginalAgentRunner(() => st, llm, new KnowledgeService(bases), new SearchService(bases, () => [])));
    expect(fs.readdirSync(path.join(runDir, 'outputs')).sort()).toEqual(['a.md', 'b.xlsx']);
    expect(progress).toEqual(expect.arrayContaining(['ファイルを作成しています…', 'Excel ファイルを作成しています…']));
  });

  it('使えるツールは設定から決められる', async () => {
    const bases = single(path.join(dir, 'k'));
    const only = readOnlyTools().filter((t) => t.def.function.name === 'list_files');
    const r = new OriginalAgentRunner(
      () => defaultSettings(),
      llm,
      new KnowledgeService(bases),
      new SearchService(bases, () => []),
      () => only,
    );
    await run(r);
    expect(seen[0].tools.map((t) => t.function.name)).toEqual(['list_files']);
  });
});
