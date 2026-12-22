/**
 * 各エージェント CLI の契約テスト。模擬の LLM(`fake-llm.js`)に実際の CLI をつなぎ、
 * 「SKILL を読むシェルを 1 回呼ぶ → 本文を返す」の 2 往復で、アダプタが事象と本文を取り出せることを確かめる。
 * CLI が入っていなければ飛ばす(通常の `npm test` と CI は CLI なしで通る)。CLI の更新で出力の形が変わったときの検知に使う。
 * 実行ファイルは PATH から探す。別の場所は環境変数 `CONTRACT_OPENCODE`・`CONTRACT_CLAUDE`・`CONTRACT_GEMINI`・`CONTRACT_COPILOT` で指定する。
 */
import { spawnSync } from 'node:child_process';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { claudeCodeAdapter } from '../src/services/agent/adapters/claude-code';
import { copilotCliAdapter } from '../src/services/agent/adapters/copilot-cli';
import { geminiCliAdapter } from '../src/services/agent/adapters/gemini-cli';
import { opencodeAdapter } from '../src/services/agent/adapters/opencode';
import { AgentWorkspace } from '../src/services/agent/agent-workspace';
import { CliRunner, type CliAdapter } from '../src/services/agent/cli-runner';
import type { AgentRunnerKind } from '../src/services/agent/runner-info';
import { defaultSettings } from '../src/services/settings.service';
import { single, tmpDir } from './helpers';
import express from 'express';
import { LlmProxy, PROXY_MOUNT } from '../src/services/agent/llm-proxy';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { start } = require('./fake-llm.js') as { start: (port?: number) => Promise<Server> };

function find(name: string, override: string | undefined): string | undefined {
  const cmd = override || name;
  const r = spawnSync(cmd, ['--version'], { stdio: 'ignore', timeout: 20000 });
  return r.error ? undefined : cmd;
}

const targets: Array<{
  adapter: CliAdapter;
  runner: AgentRunnerKind;
  provider: 'ollama' | 'litellm';
  cmd: string | undefined;
  pathKey: 'opencodePath' | 'claudePath' | 'geminiPath' | 'copilotPath';
}> = [
  { adapter: opencodeAdapter, runner: 'opencode', provider: 'ollama', cmd: find('opencode', process.env.CONTRACT_OPENCODE), pathKey: 'opencodePath' },
  { adapter: claudeCodeAdapter, runner: 'claude-code', provider: 'ollama', cmd: find('claude', process.env.CONTRACT_CLAUDE), pathKey: 'claudePath' },
  { adapter: geminiCliAdapter, runner: 'gemini-cli', provider: 'litellm', cmd: find('gemini', process.env.CONTRACT_GEMINI), pathKey: 'geminiPath' },
  { adapter: copilotCliAdapter, runner: 'copilot-cli', provider: 'ollama', cmd: find('copilot', process.env.CONTRACT_COPILOT), pathKey: 'copilotPath' },
];

describe('各 CLI の契約テスト(CLI が入っている環境だけ)', () => {
  let server: Server;
  let proxyServer: Server;
  let proxy: LlmProxy;
  let port: number;
  const savedNoProxy = { NO_PROXY: process.env.NO_PROXY, no_proxy: process.env.no_proxy };

  beforeAll(async () => {
    server = await start(0);
    port = (server.address() as AddressInfo).port;
    // CLI は Knowledge Compass の中継(実際に待ち受ける)を経由して模擬の LLM につなぐ
    const app = express();
    app.use(PROXY_MOUNT, (req, res) => proxy.handler(req, res));
    proxyServer = await new Promise<Server>((resolve) => {
      const sv = app.listen(0, '127.0.0.1', () => resolve(sv));
    });
    proxy = new LlmProxy(`http://127.0.0.1:${(proxyServer.address() as AddressInfo).port}`);
    // 模擬の LLM(ローカル)へはプロキシを通さない
    process.env.NO_PROXY = `127.0.0.1,${process.env.NO_PROXY ?? ''}`;
    process.env.no_proxy = process.env.NO_PROXY;
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    await new Promise((r) => proxyServer.close(r));
    for (const [k, v] of Object.entries(savedNoProxy)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  for (const t of targets) {
    (t.cmd ? it : it.skip)(
      `${t.runner}: 2 往復で SKILL の通知・思考・本文を取り出せる`,
      async () => {
        const base = tmpDir();
        const ws = new AgentWorkspace(path.join(base, 'data'), single(base));
        ws.seedDefaults();
        ws.registerAdapter(t.adapter);
        const s = defaultSettings(t.runner);
        s.llm.provider = t.provider;
        s.llm.baseUrl = `http://127.0.0.1:${port}/v1`;
        s.llm.model = 'my-model';
        s.llm.timeoutSec = 90;
        s.agent[t.pathKey] = t.cmd as string;
        ws.sync(s);
        const runDir = path.join(base, 'run');
        const prep = ws.prepareRun(runDir, s.agent.configLayout, t.runner);
        const routes: string[] = [];
        const thoughts: string[] = [];
        const result = await new CliRunner(t.adapter, () => s, ws, proxy).run({
          prompt: 'スキルで調べて答えてください。質問: テスト\n',
          model: 'my-model',
          runDir,
          outputDir: prep.outputDir,
          attachments: [],
          signal: new AbortController().signal,
          onProgress: () => undefined,
          onRoute: (a) => routes.push(a),
          onThought: (x) => thoughts.push(x.text),
          skills: prep.skills,
          configHome: prep.configHome,
        });
        expect(result.text).toBe('回答です。');
        expect(routes).toEqual(['knowledge-search']);
        expect(thoughts.join('\n')).toContain('knowledge-search/SKILL.md');
      },
      120_000,
    );
  }

  it('CLI が 1 つもなくても、このテストファイル自体は通る', () => {
    expect(targets).toHaveLength(4);
  });
});
