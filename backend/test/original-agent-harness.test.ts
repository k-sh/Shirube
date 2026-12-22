import fs from 'node:fs';
import path from 'node:path';
import { agentInstructions, lintExtra, type HookEvent } from '../src/services/agent/agent-extras';
import { AgentError, type AgentHarness, type ThoughtStep } from '../src/services/agent/agent-runner';
import { AgentWorkspace } from '../src/services/agent/agent-workspace';
import { fireHooks, MAX_HOOK_MS, normalizeHooks, type HookDef } from '../src/services/agent/original-agent/hooks';
import { MAX_SUBAGENT_CALLS, MAX_SUBAGENT_TURNS, MAX_TURNS, OriginalAgentRunner } from '../src/services/agent/original-agent/original-agent-runner';
import { runScript } from '../src/services/agent/original-agent/script-runner';
import type { ChatMessage, LlmClient, ToolChatResult, ToolDef } from '../src/services/llm-client';
import { KnowledgeService } from '../src/services/knowledge.service';
import { SearchService } from '../src/services/search/search.service';
import { defaultSettings } from '../src/services/settings.service';
import { single, tmpDir, write } from './helpers';

const text = (content: string): ToolChatResult => ({ content, toolCalls: [], finish: 'stop' });
const call = (name: string, args: unknown): ToolChatResult => ({
  content: '',
  finish: 'tool_calls',
  toolCalls: [{ id: 'c0', name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }],
});
const hook = (event: HookEvent, command: string, matcher = ''): HookDef => ({ event, command, matcher, timeoutMs: 5000 });
const last = (messages: ChatMessage[]): string => String(messages[messages.length - 1].content);

describe('agentInstructions', () => {
  it('Markdown はフロントマターより後、TOML は developer_instructions の文字列', () => {
    expect(agentInstructions('a.md', '---\nname: a\n---\n\n本文\n')).toBe('本文');
    expect(agentInstructions('a.md', '---\nname: a\n---')).toBe('');
    expect(agentInstructions('a.md', 'フロントマターなし')).toBe('フロントマターなし');
    expect(agentInstructions('a.toml', 'developer_instructions = """\n1 行目\n\\"引用\\"\n"""')).toBe('1 行目\n"引用"');
    expect(agentInstructions('a.toml', "developer_instructions = '''\n\\n そのまま\n'''")).toBe('\\n そのまま');
    expect(agentInstructions('a.toml', 'developer_instructions = "a\\nb\\tc\\\\d"')).toBe('a\nb\tc\\d');
    expect(agentInstructions('a.toml', "developer_instructions = 'x\\n'")).toBe('x\\n');
    expect(agentInstructions('a.toml', 'name = "a"')).toBe('');
  });
});

describe('normalizeHooks', () => {
  it('Claude Code・Codex の形と Copilot の形を同じにする。対応しないものは除く', () => {
    const claude = JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'read_file', hooks: [{ type: 'command', command: 'a', timeout: 2 }, { type: 'prompt', command: 'x' }, 'bad'] }],
        Stop: [{ hooks: [{ type: 'command', command: ' ' }, { type: 'command' }] }, null],
        Notification: [{ hooks: [{ type: 'command', command: 'n' }] }],
        SubagentStop: 'bad',
      },
    });
    const copilot = JSON.stringify({
      version: 1,
      hooks: { userPromptSubmitted: [{ type: 'command', bash: 'b', timeoutSec: 999 }], agentStop: [{ bash: 'c' }], sessionStart: [{ command: 'd' }] },
    });
    expect(normalizeHooks([claude, '{', copilot])).toEqual([
      { event: 'PreToolUse', matcher: 'read_file', command: 'a', timeoutMs: 2000 },
      { event: 'UserPromptSubmit', matcher: '', command: 'b', timeoutMs: MAX_HOOK_MS },
      { event: 'Stop', matcher: '', command: 'c', timeoutMs: MAX_HOOK_MS },
      { event: 'SessionStart', matcher: '', command: 'd', timeoutMs: MAX_HOOK_MS },
    ]);
  });
});

describe('original-agent のときのフックの点検', () => {
  it('実行されないイベントと、どのツール名にも合わない matcher を知らせる', () => {
    const json = JSON.stringify({
      hooks: { Notification: [], PreToolUse: [{ matcher: 'Bash', hooks: [] }, { matcher: 'read_.*' }, null], Stop: [{ matcher: 'x' }], PostToolUse: 'bad' },
    });
    expect(lintExtra('hook', 'h.json', json, 'codex', 'original-agent').map((f) => f.rule)).toEqual(['hook-unsupported', 'hook-matcher']);
    expect(lintExtra('hook', 'h.json', json, 'codex', 'codex')).toEqual([]);
  });
});

describe('fireHooks', () => {
  let runDir: string;
  let logs: Array<Record<string, unknown>>;
  const opts = (extra: Partial<Parameters<typeof fireHooks>[3]> = {}) => ({
    runDir,
    outputDir: path.join(runDir, 'outputs'),
    fileOutput: false,
    signal: new AbortController().signal,
    deadline: Date.now() + 30_000,
    audit: (_a: string, d: Record<string, unknown>) => logs.push(d),
    ...extra,
  });
  beforeEach(() => {
    runDir = tmpDir();
    logs = [];
  });

  it('標準入力にイベントの内容を渡し、終了コード 0 の出力を集める。合わない matcher・ほかのイベントは実行しない', async () => {
    const hooks = [
      hook('PreToolUse', 'cat', 'read_.*'),
      hook('PreToolUse', 'echo 2', '*'),
      hook('PreToolUse', 'echo no', 'write_file'),
      hook('PreToolUse', 'echo literal', '('),
      hook('PostToolUse', 'echo no'),
      hook('PreToolUse', 'exit 1'),
      hook('PreToolUse', 'echo "K=$JWT_SECRET"'),
    ];
    const r = await fireHooks(hooks, 'PreToolUse', { tool_name: 'read_file' }, opts());
    expect(r.blocked).toBeUndefined();
    const [first, ...rest] = r.output.split('\n');
    expect(JSON.parse(first)).toEqual({ hook_event_name: 'PreToolUse', cwd: runDir, tool_name: 'read_file' });
    expect(rest).toEqual(['2', 'K=']);
    expect(logs.map((l) => l.exitCode)).toEqual([0, 0, 1, 0]);
    expect((await fireHooks([hook('PreToolUse', 'echo x', '(')], 'PreToolUse', { tool_name: '(' }, opts({ audit: undefined }))).output).toBe('x');
  });

  it('終了コード 2 で止め、理由から実行ディレクトリの場所を除く。後のフックは実行しない', async () => {
    const r = await fireHooks([hook('Stop', 'echo "$PWD/x はだめ" >&2; exit 2'), hook('Stop', 'echo after')], 'Stop', {}, opts());
    expect(r).toEqual({ blocked: './x はだめ', output: '' });
    expect((await fireHooks([hook('Stop', 'exit 2')], 'Stop', {}, opts())).blocked).toBe('(理由の出力はありません)');
  });

  it('SubagentStop の matcher はサブエージェントの名前に合わせる。CLAUDE_PROJECT_DIR を渡す', async () => {
    const hooks = [hook('SubagentStop', 'echo "$CLAUDE_PROJECT_DIR"', 'reviewer')];
    expect((await fireHooks(hooks, 'SubagentStop', { agent_type: 'r' }, opts())).output).toBe('');
    expect((await fireHooks(hooks, 'SubagentStop', { agent_type: 'reviewer' }, opts())).output).toBe(runDir);
  });

  it('時間切れは止めずに記録する。締め切りを過ぎた・中止されたときは実行しない', async () => {
    const r = await fireHooks([{ ...hook('Stop', 'sleep 5; exit 2'), timeoutMs: 100 }], 'Stop', {}, opts());
    expect(r.blocked).toBeUndefined();
    expect(logs[0]).toMatchObject({ stopped: 'timeout' });
    await fireHooks([hook('Stop', 'echo x')], 'Stop', {}, opts({ deadline: Date.now() - 1 }));
    await fireHooks([hook('Stop', 'echo x')], 'Stop', {}, opts({ signal: AbortSignal.abort() }));
    expect(logs).toHaveLength(1);
  });

  it('標準入力を読まないコマンドに大きな入力を渡しても失敗しない', async () => {
    const r = await runScript({
      command: 'bash',
      args: ['-c', 'exit 0'],
      cwd: runDir,
      env: { PATH: process.env['PATH'] ?? '' },
      input: 'x'.repeat(5_000_000),
      timeoutMs: 5000,
      signal: new AbortController().signal,
    });
    expect(r.exitCode).toBe(0);
  });
});

describe('OriginalAgentRunner のサブエージェントとフック', () => {
  let runDir: string;
  let dir: string;
  let seen: Array<{ messages: ChatMessage[]; tools: string[] }>;
  let replies: ToolChatResult[];
  let subagents: string[];
  let thoughts: ThoughtStep[];
  let progress: string[];

  const llm = {
    chatWithTools: async (_ep: unknown, messages: ChatMessage[], tools: ToolDef[]) => {
      seen.push({ messages: JSON.parse(JSON.stringify(messages)), tools: tools.map((t) => t.function.name) });
      if (seen.length === abortAt) {
        ac.abort();
        throw new Error('aborted');
      }
      if (replies[0] === undefined) throw new Error('通信の失敗');
      return replies.length > 1 ? (replies.shift() as ToolChatResult) : replies[0];
    },
  } as unknown as LlmClient;

  let abortAt: number;
  let ac: AbortController;

  const run = (harness: AgentHarness) => {
    const bases = single(path.join(dir, 'k'));
    return new OriginalAgentRunner(() => defaultSettings(), llm, new KnowledgeService(bases), new SearchService(bases, () => [])).run({
      prompt: '質問',
      model: 'm',
      runDir,
      outputDir: path.join(runDir, 'outputs'),
      attachments: [],
      signal: ac.signal,
      skills: [],
      harness,
      onProgress: (t) => progress.push(t),
      onThought: (t) => thoughts.push(t),
      onSubagent: (n) => subagents.push(n),
    });
  };
  const agent = { name: 'r', description: '調べる', instructions: 'あなたは調査係です' };

  beforeEach(() => {
    dir = tmpDir();
    runDir = path.join(dir, 'run');
    write(path.join(dir, 'k'), 'a.md', 'a');
    write(runDir, 'AGENTS.md', '指示');
    seen = [];
    subagents = [];
    thoughts = [];
    progress = [];
    abortAt = 0;
    ac = new AbortController();
  });

  it('サブエージェントは指示と依頼だけの会話で調べて回答を返す。呼び出し元の一覧に出し、呼べるのは呼び出し元だけ', async () => {
    replies = [call('call_subagent', { name: 'r', task: '手順を調べて' }), call('list_files', {}), text('調べた'), text('回答')];
    expect(await run({ subagents: [agent], hooks: [] })).toEqual({ text: '回答' });
    expect(seen[0].messages[0].content).toContain('- r: 調べる');
    expect(seen[0].tools).toContain('call_subagent');
    expect(seen[1].messages.map((m) => m.content)).toEqual([expect.stringContaining('あなたは調査係です'), '手順を調べて']);
    expect(seen[1].tools).not.toContain('call_subagent');
    expect(last(seen[3].messages)).toBe('調べた');
    expect(subagents).toEqual(['r']);
    expect(progress).toContain('サブエージェント「r」が調べています…');
    expect(thoughts.map((t) => t.text)).toContain('[r] list_files({})');
  });

  it('引数の誤り・ないサブエージェント・回数の超過・サブエージェントの失敗は、ツールの結果として返す', async () => {
    replies = [call('call_subagent', { name: 'r' }), call('call_subagent', { name: 'x', task: 't' }), text('回答')];
    await run({ subagents: [agent], hooks: [] });
    expect(last(seen[1].messages)).toContain('name と task が必要');
    expect(last(seen[2].messages)).toContain('使えるサブエージェント: r');

    seen = [];
    const one = [call('call_subagent', { name: 'r', task: 't' }), text('調べた')];
    replies = [...Array.from({ length: MAX_SUBAGENT_CALLS }, () => one).flat(), one[0], text('回答')];
    await run({ subagents: [agent], hooks: [] });
    expect(last(seen[seen.length - 1].messages)).toContain(`${MAX_SUBAGENT_CALLS} 回まで`);

    seen = [];
    replies = [call('call_subagent', { name: 'r', task: 't' }), text(' '), text('回答')];
    await run({ subagents: [agent], hooks: [] });
    expect(last(seen[2].messages)).toBe('エラー: AI から回答が返りませんでした');
  });

  it('サブエージェントの中で中止されたら、呼び出し元も中止のエラーにする。通信の失敗はツールの失敗にする', async () => {
    replies = [call('call_subagent', { name: 'r', task: 't' })];
    abortAt = 2;
    await expect(run({ subagents: [agent], hooks: [] })).rejects.toThrow('処理が中断されました');

    abortAt = 0;
    ac = new AbortController();
    seen = [];
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    replies = [call('call_subagent', { name: 'r', task: 't' }), undefined as unknown as ToolChatResult];
    await expect(run({ subagents: [agent], hooks: [] })).rejects.toThrow('通信の失敗');
    log.mockRestore();
  });

  it('サブエージェントは手番の上限でツールなしの回答を求める', async () => {
    replies = [
      call('call_subagent', { name: 'r', task: 't' }),
      ...Array.from({ length: MAX_SUBAGENT_TURNS }, () => call('list_files', {})),
      text('まとめ'),
      text('回答'),
    ];
    await run({ subagents: [agent], hooks: [] });
    expect(seen[MAX_SUBAGENT_TURNS + 1].tools).toEqual([]);
  });

  it('SessionStart・UserPromptSubmit の出力を指示に加え、UserPromptSubmit の終了コード 2 は回答しない', async () => {
    replies = [text('回答')];
    await run({ subagents: [], hooks: [hook('SessionStart', 'echo 今日は祝日'), hook('UserPromptSubmit', 'echo 追加の情報')] });
    expect(seen[0].messages[0].content).toContain('## フックからの情報\n今日は祝日\n追加の情報');
    await expect(run({ subagents: [], hooks: [hook('UserPromptSubmit', 'echo だめ >&2; exit 2')] })).rejects.toThrow(
      new AgentError('フックが質問の処理を止めました: だめ'),
    );
  });

  it('PreToolUse はツールを止め、PostToolUse の指摘は結果に添える', async () => {
    replies = [call('list_files', {}), call('read_file', 'こわれた'), text('回答')];
    await run({ subagents: [], hooks: [hook('PreToolUse', 'echo 禁止 >&2; exit 2', 'list_files'), hook('PostToolUse', 'echo 注意 >&2; exit 2', 'read_file')] });
    expect(last(seen[1].messages)).toBe('エラー: フックがこの操作を止めました: 禁止');
    expect(last(seen[2].messages)).toContain('フックからの指摘: 注意');
  });

  it('長い結果でも PostToolUse の指摘が残り、時間切れならツールを動かさない', async () => {
    write(path.join(dir, 'k'), 'long.md', `${'あ'.repeat(30_000)}\n`);
    replies = [call('read_file', { path: 'knowledge/default/long.md' }), text('回答')];
    await run({ subagents: [], hooks: [hook('PostToolUse', 'echo 引用しないこと >&2; exit 2')] });
    expect(last(seen[1].messages)).toContain('フックからの指摘: 引用しないこと');

    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const failing = run({ subagents: [], hooks: [] });
    replies = [call('list_files', {})];
    clock
      .mockReturnValueOnce(now)
      .mockReturnValueOnce(now)
      .mockReturnValue(now + 10_000_000);
    await expect(failing).rejects.toThrow('タイムアウト');
    clock.mockRestore();
  });

  it('回数の上限で出した回答にも Stop のフックをかける', async () => {
    replies = [...Array.from({ length: MAX_TURNS }, () => call('list_files', {})), text('下書き'), text('直した')];
    expect(await run({ subagents: [], hooks: [hook('Stop', 'grep -q 下書き && { echo だめ >&2; exit 2; }; exit 0')] })).toEqual({ text: '直した' });
    replies = [...Array.from({ length: MAX_TURNS }, () => call('list_files', {})), text('そのまま')];
    expect(await run({ subagents: [], hooks: [] })).toEqual({ text: 'そのまま' });
  });

  it('指摘の後に上限へ達した回答は、もうやり直させない。PreToolUse の実行中の中止はツールを動かさない', async () => {
    replies = [text('下書き'), ...Array.from({ length: MAX_TURNS - 1 }, () => call('list_files', {})), text('まとめ')];
    expect(await run({ subagents: [], hooks: [hook('Stop', 'exit 2')] })).toEqual({ text: 'まとめ' });

    replies = [call('list_files', {})];
    setTimeout(() => ac.abort(), 200);
    await expect(run({ subagents: [], hooks: [hook('PreToolUse', 'sleep 5')] })).rejects.toThrow('処理が中断されました');
  });

  it('Stop・SubagentStop の終了コード 2 は、1 回だけ回答し直させる', async () => {
    replies = [call('call_subagent', { name: 'r', task: 't' }), text('下書き'), text('直した'), text('回答 1'), text('回答 2')];
    const hooks = [hook('SubagentStop', 'echo 根拠がない >&2; exit 2'), hook('Stop', 'echo 短い >&2; exit 2')];
    expect(await run({ subagents: [agent], hooks })).toEqual({ text: '回答 2' });
    expect(last(seen[2].messages)).toContain('根拠がない');
    expect(last(seen[4].messages)).toContain('短い');
    expect(seen).toHaveLength(5);
  });
});

describe('AgentWorkspace: original-agent に渡すサブエージェントとフック', () => {
  it('どの構成でもファイルを置かずに読み取り、フックは対象システムで選ぶ', () => {
    const dir = tmpDir();
    const ws = new AgentWorkspace(
      path.join(dir, 'home'),
      single(path.join(dir, 'k')),
      () => ['s1'],
      () => ({ s1: { skills: [], subagents: [], hooks: ['b'] } }),
    );
    fs.mkdirSync(path.join(dir, 'k'), { recursive: true });
    ws.writeConfigFiles(
      new Map([
        ['agents/r.md', '---\nname: r\ndescription: 調べる\n---\n本文'],
        ['agents/empty.md', '---\nname: empty\n---\n'],
        ['hooks/a.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'a' }] }] } })],
        ['hooks/b.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'b' }] }] } })],
      ]),
      [],
    );
    const runDir = path.join(dir, 'run');
    const r = ws.prepareRun(runDir, 'claude-code', 'original-agent', 's1');
    expect(r.subagents).toEqual(['r']);
    expect(r.hooks).toBe(true);
    expect(r.harness?.subagents).toEqual([{ name: 'r', description: '調べる', instructions: '本文' }]);
    expect(r.harness?.hooks.map((h) => h.command)).toEqual(['b']);
    expect(fs.existsSync(path.join(runDir, '.claude', 'agents'))).toBe(false);
    expect(fs.existsSync(path.join(runDir, '.claude', 'settings.json'))).toBe(false);
  });
});
