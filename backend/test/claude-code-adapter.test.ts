import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_SETTINGS, claudeCodeAdapter } from '../src/services/agent/adapters/claude-code';
import type { AgentRunInput } from '../src/services/agent/agent-runner';
import type { CliEvent } from '../src/services/agent/cli-runner';
import { defaultSettings } from '../src/services/settings.service';
import { tmpDir } from './helpers';
const LLM = { base: 'http://127.0.0.1:3000/internal/llm/base', root: 'http://127.0.0.1:3000/internal/llm/root', key: 'tok' };

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/agent-cli/claude-code.jsonl'), 'utf8').split('\n').filter(Boolean);

function input(runDir: string, extra: Partial<AgentRunInput> = {}): AgentRunInput {
  return {
    prompt: '質問 P',
    model: 'my-model',
    runDir,
    outputDir: runDir,
    attachments: [],
    signal: new AbortController().signal,
    onProgress: () => undefined,
    ...extra,
  };
}

describe('Claude Code アダプタ', () => {
  it('中継を使う(本物のキーを CLI に渡さない)', () => {
    expect(claudeCodeAdapter.viaProxy).toBe(true);
  });

  it('サブエージェントを置いたときだけ、呼び出すツールを許可に加える', () => {
    const dir = tmpDir();
    const run = (subagents?: string[]) =>
      claudeCodeAdapter.invocation({
        s: defaultSettings('claude-code'),
        input: input(dir, { skills: ['a'], subagents }),
        workspace: { homeDir: '/h', knowledgeDirs: () => [] } as never,
        llm: LLM,
      }).args;
    expect(run()).not.toContain('Agent');
    expect(run([])).not.toContain('Task');
    const args = run(['helper']);
    expect(args.slice(args.indexOf('Skill(a)'), args.indexOf('Skill(a)') + 3)).toEqual(['Skill(a)', 'Agent', 'Task']);
  });

  it('起動: 許可・拒否・読む場所を引数で絞り、接続先と補助のモデルを環境変数で渡す', () => {
    const dir = tmpDir();
    const s = defaultSettings('claude-code');
    s.llm.baseUrl = 'http://llm:4000/v1';
    s.llm.apiKey = 'sk-1';
    const workspace = { homeDir: '/h', knowledgeDirs: () => ['/k1', '/k2'] } as never;
    const inv = claudeCodeAdapter.invocation({ s, input: input(dir, { skills: ['a', 'b'], configHome: '/cfg' }), workspace, llm: LLM });
    expect(inv.command).toBe('claude');
    expect(inv.args).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      'my-model',
      '--settings',
      CLAUDE_SETTINGS,
      '--setting-sources',
      'project',
      '--permission-mode',
      'dontAsk',
      '--allowedTools',
      'Bash',
      'Read',
      'Glob',
      'Grep',
      'Write',
      'Edit',
      'Skill(a)',
      'Skill(b)',
      '--disallowedTools',
      'WebFetch',
      'WebSearch',
      '--add-dir',
      '/k1',
      '--add-dir',
      '/k2',
      '--no-session-persistence',
    ]);
    expect(inv.stdin).toBe('質問 P');
    expect(inv.cwd).toBe(dir);
    expect(inv.env).toMatchObject({
      HOME: '/h',
      CLAUDE_CONFIG_DIR: '/cfg',
      ANTHROPIC_BASE_URL: LLM.root,
      ANTHROPIC_AUTH_TOKEN: 'tok',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'my-model',
      ANTHROPIC_DEFAULT_SONNET_MODEL: 'my-model',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'my-model',
      CLAUDE_CODE_SUBAGENT_MODEL: 'my-model',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_AUTOUPDATER: '1',
    });
  });

  it('起動: SKILL もナレッジもなく、キーが空・設定の場所の指定がない場合', () => {
    const dir = tmpDir();
    const s = defaultSettings('claude-code');
    s.agent.claudePath = '/opt/claude';
    const inv = claudeCodeAdapter.invocation({ s, input: input(dir), workspace: { homeDir: '/h', knowledgeDirs: () => [] } as never, llm: LLM });
    expect(inv.command).toBe('/opt/claude');
    expect(inv.args.join(' ')).not.toContain('Skill(');
    expect(inv.args).not.toContain('--add-dir');
    expect(inv.env.ANTHROPIC_AUTH_TOKEN).toBe('tok');
    expect(inv.env.CLAUDE_CONFIG_DIR).toBe(path.join(dir, '.agent-home'));
  });

  it('設定のひな形は permissions.deny だけ(サンドボックスの設定を入れず、キーも書かない)', () => {
    const files = claudeCodeAdapter.configFiles?.(defaultSettings('claude-code')) ?? {};
    expect(Object.keys(files)).toEqual(['settings.json']);
    expect(JSON.parse(files['settings.json'])).toEqual({ permissions: { deny: ['WebFetch', 'WebSearch'] } });
  });

  it('出力の記録から SKILL の通知・コマンドの思考・本文が取れ、stream_event などは読み飛ばす', () => {
    const events = fixture.flatMap((l) => claudeCodeAdapter.parse(l, ['knowledge-search']));
    expect(events).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'cat .claude/skills/knowledge-search/SKILL.md; echo hello' } },
      { kind: 'skill', name: 'knowledge-search' },
      { kind: 'final', text: '回答です。' },
    ]);
  });

  it('各ツール・thinking・エラーを読み、知らない型・JSON でない行は無視する', () => {
    const asst = (...blocks: object[]) => ({ type: 'assistant', message: { content: blocks } });
    const p = (o: unknown, skills: string[] = ['a']): CliEvent[] => claudeCodeAdapter.parse(JSON.stringify(o), skills);
    const use = (name: string, input?: object) => ({ type: 'tool_use', name, input });
    expect(p(asst({ type: 'thinking', thinking: '考え' }))).toEqual([
      { kind: 'progress', text: '考えています…' },
      { kind: 'thought', step: { kind: 'reasoning', text: '考え' } },
    ]);
    expect(p(asst({ type: 'thinking', thinking: '' }))).toEqual([]);
    expect(p(asst({ type: 'text', text: 'x' }))).toEqual([]);
    expect(p(asst(use('Skill', { skill: 'a' })))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'skill', name: 'a' },
    ]);
    expect(p(asst(use('Skill', { skill: 'other' })))).toEqual([{ kind: 'progress', text: 'スキルを実行しています…' }]);
    expect(p(asst(use('Read', { file_path: '.claude/skills/a/SKILL.md' })))).toEqual([{ kind: 'skill', name: 'a' }]);
    expect(p(asst(use('Read', { file_path: 'knowledge/x.md' })))).toEqual([]);
    expect(p(asst(use('Write', {})))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(p(asst(use('Edit')))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(p(asst(use('Grep', {})))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p(asst(use('Bash', {})))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p(asst(use('Bash', { command: 'ls' })))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'ls' } },
    ]);
    expect(p({ type: 'result', is_error: true, result: '接続できません' })).toEqual([{ kind: 'error', message: '接続できません' }]);
    expect(p({ type: 'result', is_error: true, subtype: 'error_max_turns' })).toEqual([{ kind: 'error', message: 'error_max_turns' }]);
    expect(p({ type: 'result', is_error: true })).toEqual([{ kind: 'error', message: 'unknown error' }]);
    expect(p({ type: 'result', is_error: false, result: '' })).toEqual([]);
    expect(p({ type: 'assistant', message: {} })).toEqual([]);
    expect(p({ type: 'assistant' })).toEqual([]);
    expect(p({ type: 'stream_event', event: {} })).toEqual([]);
    expect(p({ type: 'system', subtype: 'init' })).toEqual([]);
    expect(p(null)).toEqual([]);
    expect(claudeCodeAdapter.parse('not json', [])).toEqual([]);
  });
});
