import fs from 'node:fs';
import path from 'node:path';
import { GEMINI_SETTINGS, geminiCliAdapter } from '../src/services/agent/adapters/gemini-cli';
import type { AgentRunInput } from '../src/services/agent/agent-runner';
import type { CliEvent } from '../src/services/agent/cli-runner';
import { defaultSettings } from '../src/services/settings.service';
import { tmpDir } from './helpers';
const LLM = { base: 'http://127.0.0.1:3000/internal/llm/base', root: 'http://127.0.0.1:3000/internal/llm/root', key: 'tok' };

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/agent-cli/gemini-cli.jsonl'), 'utf8').split('\n').filter(Boolean);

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

describe('Gemini CLI アダプタ', () => {
  it('起動: プロンプトは標準入力、接続先とキーは環境変数で渡す', () => {
    const dir = tmpDir();
    const s = defaultSettings('gemini-cli');
    s.llm.baseUrl = 'http://llm:4000/v1';
    s.llm.apiKey = 'sk-1';
    const inv = geminiCliAdapter.invocation({ s, input: input(dir, { configHome: '/cfg' }), workspace: { homeDir: '/h' } as never, llm: LLM });
    expect(inv.command).toBe('gemini');
    expect(inv.args).toEqual(['-p', '', '-o', 'stream-json', '-m', 'my-model', '--approval-mode', 'yolo', '--skip-trust']);
    expect(inv.stdin).toBe('質問 P');
    expect(inv.cwd).toBe(dir);
    expect(inv.env).toMatchObject({ HOME: '/h', GEMINI_CLI_HOME: '/cfg', GOOGLE_GEMINI_BASE_URL: LLM.root, GEMINI_API_KEY: 'tok' });
  });

  it('起動: キーが空ならダミー値、設定の場所の指定がなければ実行ディレクトリの .agent-home', () => {
    const dir = tmpDir();
    const s = defaultSettings('gemini-cli');
    s.agent.geminiPath = '/opt/gemini';
    const inv = geminiCliAdapter.invocation({ s, input: input(dir), workspace: { homeDir: '/h' } as never, llm: LLM });
    expect(inv.command).toBe('/opt/gemini');
    expect(inv.env.GEMINI_API_KEY).toBe('tok');
    expect(inv.env.GEMINI_CLI_HOME).toBe(path.join(dir, '.agent-home'));
  });

  it('設定のひな形: 認証方式・自動更新・利用状況の送信・ウェブのツールを止め、キーは書かない', () => {
    const files = geminiCliAdapter.configFiles?.(defaultSettings('gemini-cli')) ?? {};
    expect(Object.keys(files)).toEqual(['.gemini/settings.json']);
    expect(JSON.parse(files['.gemini/settings.json'])).toEqual({
      security: { auth: { selectedType: 'gemini-api-key' } },
      general: { enableAutoUpdate: false },
      privacy: { usageStatisticsEnabled: false },
      telemetry: { enabled: false },
      tools: { exclude: ['web_fetch', 'google_web_search'] },
    });
    expect(GEMINI_SETTINGS).not.toMatch(/key.*[:=]\s*"[^"]{8,}"/i);
  });

  it('出力の記録からコマンドの思考・SKILL の通知・本文が取れ、ツールの前の発言は本文に含めない', () => {
    const events: CliEvent[] = [];
    let text = '';
    for (const l of fixture) {
      if (geminiCliAdapter.resetTextOn?.(l)) text = '';
      for (const e of geminiCliAdapter.parse(l, ['knowledge-search'])) {
        events.push(e);
        if (e.kind === 'text') text += e.text;
      }
    }
    expect(events).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'cat .gemini/skills/knowledge-search/SKILL.md; echo hello' } },
      { kind: 'skill', name: 'knowledge-search' },
      { kind: 'text', text: '回答です。' },
    ]);
    expect(text).toBe('回答です。');
  });

  it('各ツール・エラーを読み、知らない型・JSON でない行は無視する', () => {
    const p = (o: unknown, skills: string[] = ['a']): CliEvent[] => geminiCliAdapter.parse(JSON.stringify(o), skills);
    const tool = (tool_name: string, parameters?: object) => ({ type: 'tool_use', tool_name, parameters });
    expect(p(tool('activate_skill', { name: 'a' }))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'skill', name: 'a' },
    ]);
    expect(p(tool('activate_skill', { name: 'zzz' }))).toEqual([{ kind: 'progress', text: 'スキルを実行しています…' }]);
    expect(p(tool('read_file', { file_path: '.gemini/skills/a/SKILL.md' }))).toEqual([{ kind: 'skill', name: 'a' }]);
    expect(p(tool('read_file', { file_path: 'knowledge/x.md' }))).toEqual([]);
    expect(p(tool('write_file', {}))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(p(tool('replace'))).toEqual([{ kind: 'progress', text: 'ファイルを作成しています…' }]);
    expect(p(tool('glob', {}))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p(tool('run_shell_command', {}))).toEqual([{ kind: 'progress', text: 'ツールを実行しています…' }]);
    expect(p(tool('run_shell_command', { command: 'ls' }))).toEqual([
      { kind: 'progress', text: 'スキルを実行しています…' },
      { kind: 'thought', step: { kind: 'command', text: 'ls' } },
    ]);
    expect(p({ type: 'result', status: 'error', error: { message: 'quota' } })).toEqual([{ kind: 'error', message: 'quota' }]);
    expect(p({ type: 'result', status: 'error', message: 'm' })).toEqual([{ kind: 'error', message: 'm' }]);
    expect(p({ type: 'result', status: 'cancelled' })).toEqual([{ kind: 'error', message: 'cancelled' }]);
    expect(p({ type: 'result' })).toEqual([{ kind: 'error', message: 'unknown error' }]);
    expect(p({ type: 'result', status: 'success' })).toEqual([]);
    expect(p({ type: 'error', message: 'boom' })).toEqual([{ kind: 'error', message: 'boom' }]);
    expect(p({ type: 'error', error: { message: 'e' } })).toEqual([{ kind: 'error', message: 'e' }]);
    expect(p({ type: 'error' })).toEqual([{ kind: 'error', message: 'unknown error' }]);
    // 無視するもの
    expect(p({ type: 'message', role: 'user', content: 'x' })).toEqual([]);
    expect(p({ type: 'message', role: 'assistant', content: '' })).toEqual([]);
    expect(p({ type: 'init' })).toEqual([]);
    expect(p(7)).toEqual([]);
    expect(geminiCliAdapter.parse('not json', [])).toEqual([]);
    expect(geminiCliAdapter.resetTextOn?.('not json')).toBe(false);
  });
});
