import fs from 'node:fs';
import path from 'node:path';
import { COPILOT_SETTINGS, copilotCliAdapter, denyWriteRule } from '../src/services/agent/adapters/copilot-cli';
import type { AgentRunInput } from '../src/services/agent/agent-runner';
import type { CliEvent } from '../src/services/agent/cli-runner';
import { defaultSettings } from '../src/services/settings.service';
import { tmpDir } from './helpers';

const LLM = { base: 'http://127.0.0.1:3000/internal/llm/base', root: 'http://127.0.0.1:3000/internal/llm/root', key: 'tok' };

const read = (name: string): string[] =>
  fs
    .readFileSync(path.join(__dirname, `fixtures/agent-cli/${name}.jsonl`), 'utf8')
    .split('\n')
    .filter(Boolean);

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

const parse = (line: object, skills: string[] = ['knowledge-search']): CliEvent[] => copilotCliAdapter.parse(JSON.stringify(line), skills);

describe('GitHub Copilot CLI アダプタ', () => {
  it('中継を使う(本物のキーを CLI に渡さない)', () => {
    expect(copilotCliAdapter.viaProxy).toBe(true);
  });

  it('起動: プロンプトは標準入力、独自のモデルへの接続と GitHub への接続の停止を環境変数で渡す', () => {
    const dir = tmpDir();
    const s = defaultSettings('copilot-cli');
    s.llm.apiKey = 'sk-secret';
    const workspace = { homeDir: '/h', knowledgeDirs: () => ['/k1', '/k2'] } as never;
    const inv = copilotCliAdapter.invocation({ s, input: input(dir, { configHome: '/cfg' }), workspace, llm: LLM });
    expect(inv.command).toBe('copilot');
    expect(inv.args).toEqual([
      '--output-format',
      'json',
      '--allow-tool',
      'shell',
      '--allow-tool',
      'write',
      '--no-ask-user',
      '--disable-builtin-mcps',
      '--disable-client-telemetry',
      '--no-auto-update',
      '--available-tools',
      'bash',
      'read_bash',
      'stop_bash',
      'list_bash',
      'powershell',
      'view',
      'create',
      'edit',
      'skill',
      'grep',
      'glob',
      '--add-dir',
      '/k1',
      '--add-dir',
      '/k2',
      '--deny-tool',
      'write(/k1/**)',
      '--deny-tool',
      'write(/k2/**)',
    ]);
    // プロンプトを引数に出さない(標準入力)。`-p`・`--allow-all`・`--yolo` は使わない
    expect(inv.args).not.toContain('-p');
    expect(inv.args).not.toContain('--yolo');
    expect(inv.args).not.toContain('--allow-all');
    expect(inv.stdin).toBe('質問 P');
    expect(inv.cwd).toBe(dir);
    expect(inv.env).toMatchObject({
      HOME: '/h',
      COPILOT_HOME: '/cfg',
      COPILOT_OFFLINE: 'true',
      COPILOT_PROVIDER_BASE_URL: LLM.base,
      COPILOT_PROVIDER_TYPE: 'openai',
      COPILOT_PROVIDER_WIRE_API: 'completions',
      COPILOT_PROVIDER_BEARER_TOKEN: 'tok',
      COPILOT_MODEL: 'my-model',
      COPILOT_AUTO_UPDATE: 'false',
      COPILOT_DISABLE_LOGIN_SHELL_ENV: '1',
    });
    expect(JSON.stringify(inv)).not.toContain('sk-secret');
  });

  it('起動: OpenAI の API は Responses API、設定の場所の指定がなければ実行ディレクトリの .agent-home、パスは設定から', () => {
    const dir = tmpDir();
    const s = defaultSettings('copilot-cli');
    s.llm.provider = 'openai';
    s.llm.wireApi = 'responses';
    s.agent.copilotPath = '/opt/copilot';
    const inv = copilotCliAdapter.invocation({ s, input: input(dir), workspace: { homeDir: '/h', knowledgeDirs: () => [] } as never, llm: LLM });
    expect(inv.command).toBe('/opt/copilot');
    expect(inv.env.COPILOT_PROVIDER_WIRE_API).toBe('responses');
    expect(inv.env.COPILOT_HOME).toBe(path.join(dir, '.agent-home'));
    expect(inv.args).not.toContain('--add-dir');
    expect(inv.args).not.toContain('--deny-tool');
  });

  it('設定のひな形: 同梱の組み込みスキルを止め、キーは書かない', () => {
    const files = copilotCliAdapter.configFiles?.(defaultSettings('copilot-cli')) ?? {};
    expect(Object.keys(files)).toEqual(['settings.json']);
    expect(JSON.parse(files['settings.json'])).toEqual({ disabledSkills: ['customize-cloud-agent', 'github-pr-media', 'pr-stack'] });
    expect(COPILOT_SETTINGS).not.toMatch(/key|token/i);
  });

  it('出力の記録から、進捗・コマンドの思考・SKILL の通知・本文が取れ、途中のメッセージと ephemeral の行は読み飛ばす', () => {
    const events = read('copilot-cli').flatMap((l) => copilotCliAdapter.parse(l, ['knowledge-search']));
    expect(events).toContainEqual({ kind: 'progress', text: 'スキルを実行しています…' });
    expect(events).toContainEqual({ kind: 'thought', step: { kind: 'command', text: 'cat skills/knowledge-search/SKILL.md; echo hello' } });
    expect(events).toContainEqual({ kind: 'skill', name: 'knowledge-search' });
    // ツールを呼んだ途中のメッセージ(本文が空)は本文にならず、最後のメッセージだけが final
    expect(events.filter((e) => e.kind === 'final')).toEqual([{ kind: 'final', text: '回答です。' }]);
    expect(events.some((e) => e.kind === 'error')).toBe(false);
  });

  it('接続先に届かないときの記録から、エラーの理由が取れる', () => {
    const events = read('copilot-cli-error').flatMap((l) => copilotCliAdapter.parse(l, []));
    expect(events).toEqual([{ kind: 'error', message: expect.stringContaining('Could not connect to local model provider') }]);
  });

  it('ツールごとの事象: skill・view は登録済みの SKILL だけ通知し、create・edit はファイルの進捗、それ以外はツールの進捗', () => {
    const start = (toolName: string, args: object): object => ({ type: 'tool.execution_start', data: { toolName, arguments: args } });
    expect(parse(start('skill', { skill: 'knowledge-search' }))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'skill', name: 'knowledge-search' },
    ]);
    expect(parse(start('skill', { skill: 'pr-stack' }))).toEqual([{ kind: 'progress', text: 'スキルを実行しています…' }]);
    expect(parse(start('view', { path: '/run/skills/knowledge-search/SKILL.md' }))).toEqual([{ kind: 'skill', name: 'knowledge-search' }]);
    expect(parse(start('view', { path: '/run/knowledge/a.md' }))).toEqual([]);
    expect(parse(start('create', { path: 'outputs/a.md' }))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(parse(start('edit', { path: 'outputs/a.md' }))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(parse(start('grep', { pattern: 'x' }))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    // SKILL を読まないコマンドは、思考だけ(SKILL の通知なし)
    expect(parse(start('bash', { command: 'ls' }))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'ls' } },
    ]);
    // 引数のないシェル・SKILL は、ツールの進捗にとどめる
    expect(parse(start('bash', {}))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(parse({ type: 'tool.execution_start' })).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
  });

  it('メッセージ・エラーの境界: 本文が空・ツールの要求つきは本文にせず、理由がなければ unknown error', () => {
    expect(parse({ type: 'assistant.message', data: { content: '', toolRequests: [] } })).toEqual([]);
    expect(parse({ type: 'assistant.message', data: { content: '途中', toolRequests: [{}] } })).toEqual([]);
    expect(parse({ type: 'assistant.message' })).toEqual([]);
    expect(parse({ type: 'assistant.message', data: { content: '回答' } })).toEqual([{ kind: 'final', text: '回答' }]);
    expect(parse({ type: 'session.error' })).toEqual([{ kind: 'error', message: 'unknown error' }]);
  });

  it('シェルのツール名は OS により違う(powershell も同じに扱う)。意図の報告は進捗にしない。サブエージェントの発言は読み飛ばす', () => {
    const start = (toolName: string, extra: object = {}): object => ({
      type: 'tool.execution_start',
      data: { toolName, arguments: { command: 'cat skills/knowledge-search/SKILL.md' }, ...extra },
    });
    expect(parse(start('powershell'))).toContainEqual({ kind: 'skill', name: 'knowledge-search' });
    expect(parse(start('report_intent'))).toEqual([]);
    expect(parse(start('bash', { parentToolCallId: 'p1' }))).toEqual([]);
    expect(parse({ type: 'assistant.message', data: { content: 'サブの回答', parentToolCallId: 'p1' } })).toEqual([]);
  });

  it('同梱の組み込みスキルは、記録した CLI の一覧と同じものをすべて止めている(CLI の更新で増えたら、記録を取り直してここで気づく)', () => {
    const loaded = read('copilot-cli')
      .map((l) => JSON.parse(l) as { type: string; data?: { skills?: { name: string }[] } })
      .find((e) => e.type === 'session.skills_loaded');
    const builtin = (loaded?.data?.skills ?? []).map((k) => k.name).filter((n) => n !== 'knowledge-search');
    expect(builtin.length).toBeGreaterThan(0);
    expect((JSON.parse(COPILOT_SETTINGS) as { disabledSkills: string[] }).disabledSkills.sort()).toEqual(builtin.sort());
  });

  it('書き込みの拒否の規則: パターンの文字は文字そのものにし、括弧は 1 文字の任意に置き換える', () => {
    expect(denyWriteRule('/data/kb')).toBe('write(/data/kb/**)');
    expect(denyWriteRule('/data/kb (v2)/a*b?c[1]')).toBe('write(/data/kb ?v2?/a[*]b[?]c[[]1]/**)');
  });

  it('JSON でない行・オブジェクトでない行・知らない型は無視する', () => {
    expect(copilotCliAdapter.parse('not json', [])).toEqual([]);
    expect(copilotCliAdapter.parse('null', [])).toEqual([]);
    expect(parse({ type: 'assistant.message_delta', data: { deltaContent: 'x' } })).toEqual([]);
  });
});
