import fs from 'node:fs';
import path from 'node:path';
import { opencodeAdapter, opencodeConfig, OPENCODE_MESSAGE, OPENCODE_PROMPT_FILE } from '../src/services/agent/adapters/opencode';
import type { AgentRunInput } from '../src/services/agent/agent-runner';
import type { CliEvent } from '../src/services/agent/cli-runner';
import { defaultSettings } from '../src/services/settings.service';
import { tmpDir } from './helpers';
const LLM = { base: 'http://127.0.0.1:3000/internal/llm/base', root: 'http://127.0.0.1:3000/internal/llm/root', key: 'tok' };

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/agent-cli/opencode.jsonl'), 'utf8').split('\n').filter(Boolean);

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

describe('OpenCode アダプタ', () => {
  it('起動: メッセージを先に置き、プロンプトはファイルで渡し、キーは設定の文字列に出さない', () => {
    const dir = tmpDir();
    const s = defaultSettings('opencode');
    s.llm.apiKey = 'sk-secret';
    s.llm.baseUrl = 'http://llm:4000/v1';
    const inv = opencodeAdapter.invocation({ s, input: input(dir, { configHome: '/cfg' }), workspace: { homeDir: '/h' } as never, llm: LLM });
    expect(inv.command).toBe('opencode');
    expect(inv.args).toEqual([
      'run',
      OPENCODE_MESSAGE,
      '--format',
      'json',
      '-m',
      'qa/my-model',
      '--dir',
      dir,
      '--title',
      'knowledge-compass',
      '-f',
      OPENCODE_PROMPT_FILE,
    ]);
    expect(inv.args.indexOf(OPENCODE_MESSAGE)).toBeLessThan(inv.args.indexOf('-f'));
    expect(fs.readFileSync(path.join(dir, OPENCODE_PROMPT_FILE), 'utf8')).toBe('質問 P');
    expect(inv.stdin).toBeNull();
    expect(inv.cwd).toBe(dir);
    expect(inv.env).toMatchObject({
      HOME: '/h',
      QA_LLM_API_KEY: 'tok',
      OPENCODE_CONFIG_DIR: '/cfg',
      XDG_DATA_HOME: '/cfg/data',
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      OPENCODE_DISABLE_MODELS_FETCH: '1',
      OPENCODE_DISABLE_EXTERNAL_SKILLS: '1',
      OPENCODE_DISABLE_CLAUDE_CODE: '1',
    });
    expect(inv.env.OPENCODE_CONFIG_CONTENT).not.toContain('sk-secret');
    expect(JSON.stringify(inv)).not.toContain('sk-secret');
    expect(inv.env.OPENCODE_CONFIG_CONTENT).toContain(LLM.base);
    expect(JSON.parse(inv.env.OPENCODE_CONFIG_CONTENT as string)).toEqual({
      autoupdate: false,
      share: 'disabled',
      provider: {
        qa: {
          npm: '@ai-sdk/openai-compatible',
          name: 'qa',
          options: { baseURL: LLM.base, apiKey: '{env:QA_LLM_API_KEY}' },
          models: { 'my-model': { name: 'my-model' } },
        },
      },
      permission: { edit: 'allow', bash: 'allow', webfetch: 'deny' },
      tools: { webfetch: false, websearch: false },
    });
    expect(JSON.parse(opencodeConfig('http://p/base', 'x')).provider.qa.models).toEqual({ x: { name: 'x' } });
  });

  it('起動: キーが空ならダミー値、設定の場所の指定がなければ実行ディレクトリの .agent-home', () => {
    const dir = tmpDir();
    const s = defaultSettings('opencode');
    s.agent.opencodePath = '/opt/opencode';
    const inv = opencodeAdapter.invocation({ s, input: input(dir), workspace: { homeDir: '/h' } as never, llm: LLM });
    expect(inv.command).toBe('/opt/opencode');
    expect(inv.env.QA_LLM_API_KEY).toBe('tok');
    expect(inv.env.OPENCODE_CONFIG_DIR).toBe(path.join(dir, '.agent-home'));
  });

  it('出力の記録から進捗・コマンドの思考・SKILL の通知・本文が取れ、本文は最後の step_start 以降の text', () => {
    const events: CliEvent[] = [];
    let text = '';
    for (const l of fixture) {
      if (opencodeAdapter.resetTextOn?.(l)) text = '';
      for (const e of opencodeAdapter.parse(l, ['knowledge-search'])) {
        events.push(e);
        if (e.kind === 'text') text += e.text;
      }
    }
    expect(events).toEqual([
      { kind: 'progress', text: '考えています…' },
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'cat skills/knowledge-search/SKILL.md; echo hello' } },
      { kind: 'skill', name: 'knowledge-search' },
      { kind: 'progress', text: '考えています…' },
      { kind: 'text', text: '回答です。' },
    ]);
    expect(text).toBe('回答です。');
  });

  it('各ツール・reasoning・エラーを読み、知らない型・JSON でない行・空の本文は無視する', () => {
    const p = (o: unknown, skills: string[] = ['a']): CliEvent[] => opencodeAdapter.parse(JSON.stringify(o), skills);
    const tool = (name: string, input: object) => ({ type: 'tool_use', part: { tool: name, state: { input } } });
    expect(p({ type: 'reasoning', part: { text: '考え' } })).toEqual([{ kind: 'thought', step: { kind: 'reasoning', text: '考え' } }]);
    expect(p(tool('skill', { name: 'a' }))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'skill', name: 'a' },
    ]);
    expect(p(tool('skill', { name: 'unknown' }))).toEqual([{ kind: 'progress', text: 'スキルを実行しています…' }]);
    expect(p(tool('read', { filePath: '.opencode/skills/a/SKILL.md' }))).toEqual([{ kind: 'skill', name: 'a' }]);
    expect(p(tool('read', { filePath: 'knowledge/x.md' }))).toEqual([]);
    expect(p(tool('write', {}))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(p(tool('edit', {}))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(p(tool('grep', {}))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p(tool('bash', {}))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p({ type: 'tool_use' })).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p(tool('bash', { command: 'ls' }))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'ls' } },
    ]);
    expect(p({ type: 'error', error: { data: { message: 'quota' } } })).toEqual([{ kind: 'error', message: 'quota' }]);
    expect(p({ type: 'error', error: { message: 'm' } })).toEqual([{ kind: 'error', message: 'm' }]);
    expect(p({ type: 'error', error: { name: 'N' } })).toEqual([{ kind: 'error', message: 'N' }]);
    expect(p({ type: 'error' })).toEqual([{ kind: 'error', message: 'unknown error' }]);
    // 無視するもの
    expect(p({ type: 'text', part: { text: '' } })).toEqual([]);
    expect(p({ type: 'text' })).toEqual([]);
    expect(p({ type: 'reasoning', part: {} })).toEqual([]);
    expect(p({ type: 'step_finish' })).toEqual([]);
    expect(p({ type: 'future' })).toEqual([]);
    expect(p(7)).toEqual([]);
    expect(p(null)).toEqual([]);
    expect(opencodeAdapter.parse('not json', [])).toEqual([]);
    expect(opencodeAdapter.resetTextOn?.('not json')).toBe(false);
  });
});
