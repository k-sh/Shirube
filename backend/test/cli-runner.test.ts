import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { AgentError, type AgentRunInput } from '../src/services/agent/agent-runner';
import { commonEnv, CliRunner, PROXY_ENV_KEYS, withLoopbackNoProxy, type CliAdapter, type CliEvent, type SpawnFn } from '../src/services/agent/cli-runner';
import { defaultSettings } from '../src/services/settings.service';
import { LlmProxy } from '../src/services/agent/llm-proxy';

class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  stdin = new PassThrough();
  killed: string[] = [];
  kill(sig: string): boolean {
    this.killed.push(sig);
    return true;
  }
}

/** 1 行 = JSON。{t:'x'} は text、{f:'x'} は final、{e:'x'} は error、{p}・{th}・{sk} は進捗・思考・SKILL、{reset} は本文の巻き戻し */
function testAdapter(id: CliAdapter['id'], stdin: string | null, finalFile?: string): CliAdapter {
  return {
    id,
    label: 'テスト CLI',
    invocation: ({ input }) => ({ command: 'tcli', args: ['x'], env: { A: '1' }, stdin, cwd: input.runDir, finalFile }),
    resetTextOn: (line) => line.includes('"reset"'),
    parse(line): CliEvent[] {
      let o: Record<string, string>;
      try {
        o = JSON.parse(line) as Record<string, string>;
      } catch {
        return [];
      }
      const out: CliEvent[] = [];
      if (o.t) out.push({ kind: 'text', text: o.t });
      if (o.f) out.push({ kind: 'final', text: o.f });
      if (o.e) out.push({ kind: 'error', message: o.e });
      if (o.p) out.push({ kind: 'progress', text: o.p });
      if (o.th) out.push({ kind: 'thought', step: { kind: 'command', text: o.th } });
      if (o.sk) out.push({ kind: 'skill', name: o.sk });
      return out;
    },
  };
}

function setup(adapter: CliAdapter, mutate?: (s: ReturnType<typeof defaultSettings>) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-runner-'));
  const s = defaultSettings();
  mutate?.(s);
  const child = new FakeChild();
  const calls: Array<{ cmd: string; args: string[]; opts: { env?: NodeJS.ProcessEnv; cwd?: string } }> = [];
  const spawn = ((cmd: string, args: string[], opts: object) => {
    calls.push({ cmd, args, opts });
    return child;
  }) as unknown as SpawnFn;
  const workspace = { homeDir: path.join(dir, 'home') } as never;
  const runner = new CliRunner(adapter, () => s, workspace, proxy, spawn, 5);
  const events = { progress: [] as string[], thoughts: [] as string[], routes: [] as string[] };
  const input: AgentRunInput = {
    prompt: 'P',
    model: 'm',
    runDir: dir,
    outputDir: path.join(dir, 'o'),
    attachments: [],
    signal: new AbortController().signal,
    onProgress: (t) => events.progress.push(t),
    onThought: (t) => events.thoughts.push(t.text),
    onRoute: (a) => events.routes.push(a),
  };
  return { dir, s, child, calls, runner, input, events };
}
const line = (o: object): string => JSON.stringify(o) + '\n';

const proxy = new LlmProxy('http://127.0.0.1:3000');

describe('CliRunner', () => {
  it('事象を通知し、本文は text の連結・final 優先・終了ファイル最優先で決まる', async () => {
    const m = setup(testAdapter('codex', 'IN'));
    let stdin = '';
    m.child.stdin.on('data', (d) => (stdin += d));
    const p = m.runner.run(m.input);
    m.child.stdout.write(line({ p: '進捗', th: 'ls', sk: 'a' }) + line({ sk: 'a' }) + line({ sk: 'b' }) + 'not json\n\n');
    m.child.stdout.write(line({ t: 'x' }) + line({ reset: 1 }) + line({ t: 'He' }) + line({ t: 'llo ' }));
    m.child.emit('close', 0);
    await expect(p).resolves.toEqual({ text: 'Hello' });
    expect(stdin).toBe('IN');
    expect(m.events).toEqual({ progress: ['AI を起動しています…', '進捗'], thoughts: ['ls'], routes: ['a', 'b'] });
    expect(m.calls[0]).toMatchObject({ cmd: 'tcli', args: ['x'], opts: { cwd: m.dir, env: { A: '1' } } });

    const f = setup(testAdapter('codex', 'IN'));
    const p2 = f.runner.run(f.input);
    f.child.stdout.write(line({ t: 'tt' }) + line({ f: 'FINAL' }));
    f.child.emit('close', 0);
    await expect(p2).resolves.toEqual({ text: 'FINAL' });

    const file = setup(testAdapter('codex', null, ''));
    const lastFile = path.join(file.dir, 'last.txt');
    fs.writeFileSync(lastFile, '  FROM FILE \n');
    const withFile = setup(testAdapter('codex', null, lastFile));
    const p3 = withFile.runner.run(withFile.input);
    withFile.child.stdout.write(line({ f: 'FINAL' }));
    withFile.child.emit('close', 0);
    await expect(p3).resolves.toEqual({ text: 'FROM FILE' });
  });

  it('標準入力なしでも起動でき、最後の行(改行なし)も読む。error は最後のものが理由になる', async () => {
    const m = setup(testAdapter('codex', null));
    const p = m.runner.run(m.input);
    m.child.stdout.write(line({ e: 'first' }) + JSON.stringify({ e: 'last' }));
    m.child.emit('close', 1);
    await expect(p).rejects.toThrow('AI の実行に失敗しました: last');
  });

  it('使えない接続先種別の組み合わせは起動せずに失敗する', async () => {
    const m = setup(testAdapter('claude-code', null), (s) => {
      s.llm.provider = 'openai';
    });
    await expect(m.runner.run(m.input)).rejects.toThrow(AgentError);
    await expect(m.runner.run(m.input)).rejects.toThrow('この実行方式では使えない接続先です: claude-code / openai');
    expect(m.calls).toHaveLength(0);
  });

  it('viaProxy のアダプタには使い捨てトークンを渡し、終了で失効させ、ループバックはプロキシを通さない', async () => {
    let ctxLlm: unknown;
    const adapter: CliAdapter = {
      ...testAdapter('opencode', null),
      viaProxy: true,
      invocation: ({ input, llm }) => {
        ctxLlm = llm;
        return { command: 'tcli', args: [], env: { NO_PROXY: 'corp.local' }, stdin: null, cwd: input.runDir };
      },
    };
    const m = setup(adapter, (s) => {
      s.llm.apiKey = 'real-key';
      s.llm.provider = 'ollama';
    });
    const p = m.runner.run(m.input);
    const llm = ctxLlm as { base: string; root: string; key: string };
    expect(proxy.size).toBe(1);
    expect(llm.base).toBe('http://127.0.0.1:3000/internal/llm/base');
    expect(JSON.stringify(m.calls[0])).not.toContain('real-key');
    expect(m.calls[0].opts.env).toMatchObject({ NO_PROXY: 'corp.local,127.0.0.1,localhost,::1,127.0.0.1', no_proxy: '127.0.0.1,localhost,::1,127.0.0.1' });
    m.child.stdout.write(line({ t: 'ok' }));
    m.child.emit('close', 0);
    await expect(p).resolves.toEqual({ text: 'ok' });
    expect(proxy.size).toBe(0);
  });

  it('viaProxy でないアダプタ(Codex)には設定の接続先とキーをそのまま渡し、トークンは発行しない', async () => {
    let ctxLlm: unknown;
    const adapter: CliAdapter = {
      ...testAdapter('codex', null),
      invocation: ({ input, llm }) => {
        ctxLlm = llm;
        return { command: 'tcli', args: [], env: {}, stdin: null, cwd: input.runDir };
      },
    };
    const m = setup(adapter, (s) => {
      s.llm.baseUrl = 'http://llm:4000/v1';
      s.llm.apiKey = '';
    });
    const p = m.runner.run(m.input);
    expect(ctxLlm).toEqual({ base: 'http://llm:4000/v1', root: 'http://llm:4000', key: 'not-required' });
    m.child.stdout.write(line({ t: 'ok' }));
    m.child.emit('close', 0);
    await p;
    expect(proxy.size).toBe(0);
  });

  it('withLoopbackNoProxy: NO_PROXY がなければ、ループバックと中継のホストだけを入れる', () => {
    expect(withLoopbackNoProxy({}, '10.0.0.5')).toEqual({ NO_PROXY: '127.0.0.1,localhost,::1,10.0.0.5', no_proxy: '127.0.0.1,localhost,::1,10.0.0.5' });
  });

  it('起動に失敗したら、発行したトークンも失効させる', async () => {
    const adapter: CliAdapter = { ...testAdapter('opencode', null), viaProxy: true };
    const m = setup(adapter);
    const bad = new CliRunner(adapter, () => m.s, {} as never, proxy, (() => {
      throw new Error('ENOENT');
    }) as unknown as SpawnFn);
    await expect(bad.run(m.input)).rejects.toThrow('起動できません');
    expect(proxy.size).toBe(0);
  });

  it('起動の失敗は CLI の名前を付けて返す', async () => {
    const m = setup(testAdapter('codex', null));
    const bad = new CliRunner(testAdapter('codex', null), () => m.s, {} as never, proxy, (() => {
      throw new Error('ENOENT');
    }) as unknown as SpawnFn);
    await expect(bad.run(m.input)).rejects.toThrow('テスト CLI を起動できません: ENOENT');
    const p = m.runner.run(m.input);
    m.child.emit('error', new Error('EACCES'));
    await expect(p).rejects.toThrow('テスト CLI を起動できません: EACCES');
  });

  it('時間切れ・中止は SIGTERM のあと SIGKILL で止め、その後に届いた出力は捨てる', async () => {
    jest.useFakeTimers();
    try {
      const m = setup(testAdapter('codex', null), (s) => {
        s.llm.timeoutSec = 10;
      });
      const p = m.runner.run(m.input);
      const done = expect(p).rejects.toThrow('AI の応答がタイムアウトしました(10 秒)');
      jest.advanceTimersByTime(10_000);
      await done;
      m.child.stdout.write(line({ p: '遅れた進捗' }));
      m.child.emit('close', 0);
      jest.advanceTimersByTime(10);
      expect(m.child.killed).toEqual(['SIGTERM', 'SIGKILL']);
      expect(m.events.progress).toEqual(['AI を起動しています…']);
    } finally {
      jest.useRealTimers();
    }
    const ac = new AbortController();
    const a = setup(testAdapter('codex', null));
    const p = a.runner.run({ ...a.input, signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toThrow('処理が中断されました');
  });

  it('標準エラーの末尾が理由になり、本文が空なら exit code を返す', async () => {
    const m = setup(testAdapter('codex', null));
    const p = m.runner.run(m.input);
    m.child.stderr.write('a\nb\nc\nd\n');
    await new Promise((r) => setImmediate(r));
    m.child.emit('close', 2);
    await expect(p).rejects.toThrow('b c d');
    const n = setup(testAdapter('codex', null));
    const q = n.runner.run(n.input);
    n.child.emit('close', 0);
    await expect(q).rejects.toThrow('exit code 0');
  });
});

describe('commonEnv / PROXY_ENV_KEYS', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('PATH・HOME・LANG と、サーバに指定があるプロキシ・証明書の変数だけを渡す', () => {
    for (const k of PROXY_ENV_KEYS) delete process.env[k];
    process.env.HTTPS_PROXY = 'http://proxy:8080';
    process.env.no_proxy = 'localhost,.corp';
    process.env.NODE_EXTRA_CA_CERTS = '/ca.pem';
    process.env.JWT_SECRET = 'secret';
    process.env.LANG = 'ja_JP.UTF-8';
    const env = commonEnv({ homeDir: '/h' } as never);
    expect(env).toEqual({
      PATH: process.env.PATH,
      HOME: '/h',
      LANG: 'ja_JP.UTF-8',
      HTTPS_PROXY: 'http://proxy:8080',
      no_proxy: 'localhost,.corp',
      NODE_EXTRA_CA_CERTS: '/ca.pem',
    });
    delete process.env.LANG;
    expect(commonEnv({ homeDir: '/h' } as never).LANG).toBe('C.UTF-8');
    expect(PROXY_ENV_KEYS).toHaveLength(8);
  });
});

describe('CliRunner: サブエージェントの呼び出し', () => {
  it('同じ呼び出しは 1 回と数え、終了時に読む記録も、失敗しても数える', async () => {
    const base = testAdapter('codex', null);
    const adapter: CliAdapter = {
      ...base,
      parse: (l) => (l.includes('sub') ? [{ kind: 'subagent', id: '1', name: 'a' }] : []),
      collect: () => [{ kind: 'subagent', id: '2', name: 'b' }],
    };
    const m = setup(adapter);
    const names: string[] = [];
    const done = m.runner.run({ ...m.input, onSubagent: (n) => names.push(n) });
    m.child.stdout.write('sub\nsub\n');
    m.child.stdout.end();
    setImmediate(() => m.child.emit('close', 1));
    await expect(done).rejects.toThrow(AgentError);
    expect(names).toEqual(['a', 'b']);
  });
});
