import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { claudeCodeAdapter } from '../src/services/agent/adapters/claude-code';
import { copilotCliAdapter } from '../src/services/agent/adapters/copilot-cli';
import { geminiCliAdapter } from '../src/services/agent/adapters/gemini-cli';
import { opencodeAdapter } from '../src/services/agent/adapters/opencode';
import { AgentError, type AgentRunInput } from '../src/services/agent/agent-runner';
import { AgentWorkspace } from '../src/services/agent/agent-workspace';
import { CliRunner, type CliAdapter, type SpawnFn } from '../src/services/agent/cli-runner';
import { defaultSettings } from '../src/services/settings.service';
import { single, tmpDir } from './helpers';
import { LlmProxy } from '../src/services/agent/llm-proxy';

class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  stdin = new PassThrough();
  kill(): boolean {
    return true;
  }
}

const cases: Array<[CliAdapter, 'opencode' | 'claude-code' | 'gemini-cli' | 'copilot-cli', 'ollama' | 'litellm' | 'vllm' | 'llamacpp']> = [
  [opencodeAdapter, 'opencode', 'ollama'],
  [claudeCodeAdapter, 'claude-code', 'ollama'],
  [geminiCliAdapter, 'gemini-cli', 'litellm'],
  [copilotCliAdapter, 'copilot-cli', 'ollama'],
  [claudeCodeAdapter, 'claude-code', 'vllm'],
  [opencodeAdapter, 'opencode', 'llamacpp'],
  [copilotCliAdapter, 'copilot-cli', 'vllm'],
];

const proxy = new LlmProxy('http://127.0.0.1:3000');

describe('CLI ごとの実行(模擬の CLI)', () => {
  it.each(cases)('%# 質問が準備から回答まで通り、SKILL の通知・思考・設定の場所が働く', async (adapter, runner, provider) => {
    const base = tmpDir();
    const kd = path.join(base, 'k');
    fs.mkdirSync(kd);
    const ws = new AgentWorkspace(path.join(base, 'data'), single(kd));
    ws.seedDefaults();
    ws.registerAdapter(adapter);
    const s = defaultSettings(runner);
    s.llm.provider = provider;
    ws.sync(s);
    const runDir = path.join(base, 'run');
    const prep = ws.prepareRun(runDir, s.agent.configLayout, runner);
    const child = new FakeChild();
    const calls: Array<{ cmd: string; opts: { env?: NodeJS.ProcessEnv; cwd?: string } }> = [];
    const spawn = ((cmd: string, _args: string[], opts: { env?: NodeJS.ProcessEnv; cwd?: string }) => {
      calls.push({ cmd, opts });
      return child;
    }) as unknown as SpawnFn;
    const routes: string[] = [];
    const thoughts: string[] = [];
    const input: AgentRunInput = {
      prompt: '質問',
      model: 'm',
      runDir,
      outputDir: prep.outputDir,
      attachments: [],
      signal: new AbortController().signal,
      onProgress: () => undefined,
      onRoute: (a) => routes.push(a),
      onThought: (t) => thoughts.push(t.text),
      skills: prep.skills,
      configHome: prep.configHome,
    };
    const p = new CliRunner(adapter, () => s, ws, proxy, spawn, 5).run(input);
    const file = { opencode: 'opencode', 'claude-code': 'claude-code', 'gemini-cli': 'gemini-cli', 'copilot-cli': 'copilot-cli' }[runner];
    child.stdout.write(fs.readFileSync(path.join(__dirname, `fixtures/agent-cli/${file}.jsonl`), 'utf8'));
    child.emit('close', 0);
    await expect(p).resolves.toEqual({ text: '回答です。' });
    expect(routes).toEqual(['knowledge-search']);
    expect(thoughts).toHaveLength(1);
    expect(calls[0].opts.cwd).toBe(runDir);
    expect(Object.values(calls[0].opts.env ?? {})).toContain(path.join(runDir, '.agent-home'));
  });

  it('使えない組み合わせの設定は AgentError(起動しない)', async () => {
    const base = tmpDir();
    const ws = new AgentWorkspace(path.join(base, 'data'), single(base));
    const s = defaultSettings('claude-code');
    s.llm.provider = 'openai-compatible';
    let spawned = false;
    const spawn = (() => {
      spawned = true;
      return new FakeChild();
    }) as unknown as SpawnFn;
    const input = {
      prompt: 'x',
      model: 'm',
      runDir: base,
      outputDir: base,
      attachments: [],
      signal: new AbortController().signal,
      onProgress: () => undefined,
    };
    await expect(new CliRunner(claudeCodeAdapter, () => s, ws, proxy, spawn).run(input)).rejects.toBeInstanceOf(AgentError);
    expect(spawned).toBe(false);
  });
});
