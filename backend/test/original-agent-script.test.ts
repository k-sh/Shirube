import fs from 'node:fs';
import path from 'node:path';
import { MAX_SCRIPT_OUTPUT_BYTES, runScript } from '../src/services/agent/original-agent/script-runner';
import { MAX_SCRIPT_RUNS, scriptEnv, scriptTools } from '../src/services/agent/original-agent/script-tools';
import { runTool, type ToolContext } from '../src/services/agent/original-agent/tools';
import { tmpDir, write } from './helpers';

const sig = () => new AbortController().signal;
const base = { cwd: '/', env: { PATH: process.env.PATH ?? '' }, timeoutMs: 5000 };

describe('runScript', () => {
  it('標準出力・標準エラー・終了コードを返す', async () => {
    const r = await runScript({ ...base, command: 'bash', args: ['-c', 'echo out; echo err >&2; exit 3'], signal: sig() });
    expect(r).toMatchObject({ exitCode: 3, stdout: 'out\n', stderr: 'err\n' });
    expect(r.stopped).toBeUndefined();
  });

  it('時間切れでは、子のプロセスも含めて止める', async () => {
    const dir = tmpDir();
    const pidFile = path.join(dir, 'pid');
    const r = await runScript({ ...base, timeoutMs: 300, command: 'bash', args: ['-c', `sleep 30 & echo $! > ${pidFile}; wait`], signal: sig() });
    expect(r.stopped).toBe('timeout');
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    await new Promise((res) => setTimeout(res, 200));
    // 終了済み(ゾンビは回収待ちなので生きているとは数えない)
    const state = fs.existsSync(`/proc/${pid}/stat`) ? fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0] : 'gone';
    expect(['gone', 'Z']).toContain(state);
  });

  it('中止(始める前・実行中)で止める', async () => {
    const pre = new AbortController();
    pre.abort();
    expect((await runScript({ ...base, command: 'bash', args: ['-c', 'sleep 30'], signal: pre.signal })).stopped).toBe('aborted');
    const ac = new AbortController();
    const p = runScript({ ...base, command: 'bash', args: ['-c', 'sleep 30'], signal: ac.signal });
    setTimeout(() => ac.abort(), 100);
    expect((await p).stopped).toBe('aborted');
  });

  it('出力が上限を超えたら止めて、上限までを返す', async () => {
    const r = await runScript({ ...base, command: 'bash', args: ['-c', 'yes x | head -c 1000000; sleep 30'], signal: sig() });
    expect(r.stopped).toBe('output');
    expect(r.stdout.length + r.stderr.length).toBeLessThanOrEqual(MAX_SCRIPT_OUTPUT_BYTES);
  });

  it('起動できなければ、理由を stderr に入れる', async () => {
    const r = await runScript({ ...base, command: '/nonexistent/interp', args: [], signal: sig() });
    expect(r.exitCode).toBeNull();
    expect(r.stderr).toContain('起動できません');
  });
});

describe('scriptEnv', () => {
  it('必要な変数だけ。秘密は渡さず、出力先はファイル出力のときだけ', () => {
    const keep = { ...process.env };
    process.env.JWT_SECRET = 'secret';
    process.env.QA_LLM_API_KEY = 'key';
    process.env.HTTPS_PROXY = 'http://p';
    delete process.env.LANG;
    try {
      const e = scriptEnv('/run', '/run/outputs', false);
      expect(Object.keys(e)).toEqual(expect.arrayContaining(['HOME', 'HTTPS_PROXY', 'LANG', 'PATH', 'TMPDIR']));
      expect(Object.keys(e).filter((k) => /SECRET|KEY|TOKEN|PASSWORD/.test(k) && k !== 'NODE_EXTRA_CA_CERTS')).toEqual([]);
      expect(e).toMatchObject({ HOME: '/run/.agent-home', TMPDIR: '/run/.agent-home/tmp', LANG: 'C.UTF-8' });
      expect(scriptEnv('/run', '/run/outputs', true).ORIGINAL_AGENT_OUTPUT_DIR).toBe('/run/outputs');
      process.env.LANG = 'ja_JP.UTF-8';
      expect(scriptEnv('/run', '/o', false).LANG).toBe('ja_JP.UTF-8');
    } finally {
      process.env = keep;
    }
  });
  it('PATH がなくても空にする', () => {
    const keep = process.env.PATH;
    delete process.env.PATH;
    expect(scriptEnv('/r', '/o', false).PATH).toBe('');
    process.env.PATH = keep;
  });
});

describe('run_script', () => {
  let ctx: ToolContext;
  let audits: Array<[string, Record<string, unknown>]>;
  let tools = scriptTools({ fileOutput: false, timeoutSec: 5 });
  const call = (args: unknown) => runTool(tools, 'run_script', JSON.stringify(args), ctx);

  beforeEach(() => {
    const run = path.join(tmpDir(), 'run');
    const skill = '.agents/skills/doc';
    write(run, `${skill}/hello.sh`, 'echo "hi $1 $ORIGINAL_AGENT_OUTPUT_DIR $JWT_SECRET $(basename $PWD)"');
    write(run, `${skill}/hello.js`, 'console.log("node", process.argv.slice(2).join(","), process.env.HOME)');
    write(run, `${skill}/sub/x.mjs`, 'console.log("mjs")');
    write(run, `${skill}/slow.sh`, 'sleep 30');
    write(run, `${skill}/data.txt`, 'x');
    write(run, `${skill}/.hidden.sh`, 'echo h');
    write(run, '.agents/skills/other/secret.sh', 'echo other');
    fs.symlinkSync('/bin/echo', path.join(run, skill, 'link.sh'));
    fs.symlinkSync(path.join(run, '.agents/skills/other/secret.sh'), path.join(run, skill, 'cross.sh'));
    fs.mkdirSync(path.join(run, skill, 'dir.sh'));
    audits = [];
    ctx = {
      runDir: run,
      outputDir: path.join(run, 'outputs'),
      skills: ['doc'],
      signal: sig(),
      audit: (a: string, d: Record<string, unknown>) => audits.push([a, d]),
    } as unknown as ToolContext;
    tools = scriptTools({ fileOutput: false, timeoutSec: 5 });
  });

  it('bash・node のスクリプトを、作業ディレクトリで、絞った環境変数で実行し、監査ログに残す', async () => {
    process.env.JWT_SECRET = 'topsecret';
    try {
      const r = await call({ skill: 'doc', script: 'hello.sh', args: ['A'] });
      expect(r.ok).toBe(true);
      expect(r.text).toContain('exit code: 0');
      expect(r.text).toMatch(/hi A\s+run/);
      expect(r.text).not.toContain('topsecret');
      const n = await call({ skill: 'doc', script: 'hello.js', args: ['a', 'b'] });
      expect(n.text).toContain(`node a,b ${path.join(ctx.runDir, '.agent-home')}`);
      expect((await call({ skill: 'doc', script: 'sub/x.mjs' })).text).toContain('mjs');
    } finally {
      delete process.env.JWT_SECRET;
    }
    expect(audits[0]).toEqual(['script_run', { skill: 'doc', script: 'hello.sh', args: ['A'], exitCode: 0, durationMs: expect.any(Number) }]);
  });

  it('ファイル出力が有効なときだけ、出力先を知らせる', async () => {
    tools = scriptTools({ fileOutput: true, timeoutSec: 5 });
    expect((await call({ skill: 'doc', script: 'hello.sh', args: ['A'] })).text).toContain(`hi A ${ctx.outputDir}`);
  });

  it('時間切れ・中止は結果に書き、監査ログに stopped を残す。audit がなくても動く', async () => {
    tools = scriptTools({ fileOutput: false, timeoutSec: 0.3 });
    const r = await call({ skill: 'doc', script: 'slow.sh' });
    expect(r.text).toContain('時間切れで止めました');
    expect(audits[0][1]).toMatchObject({ stopped: 'timeout' });
    const ac = new AbortController();
    ac.abort();
    ctx = { ...ctx, signal: ac.signal, audit: undefined };
    expect((await call({ skill: 'doc', script: 'slow.sh' })).text).toContain('中止されました');
  });

  it('出力が多すぎるスクリプトは止める', async () => {
    write(ctx.runDir, '.agents/skills/doc/flood.sh', 'yes x; ');
    expect((await call({ skill: 'doc', script: 'flood.sh' })).text).toContain('KB を超えたため止めました');
  });

  it('SKILL の外・リンクで外を指すもの・隠しファイル・未対応の拡張子・ディレクトリ・引数の誤りは実行しない', async () => {
    for (const script of ['../other/secret.sh', '/bin/echo', 'link.sh', 'cross.sh', '.hidden.sh', 'none.sh', 'dir.sh']) {
      expect((await call({ skill: 'doc', script })).ok).toBe(false);
    }
    expect((await call({ skill: 'doc', script: 'data.txt' })).text).toContain('.py・.sh・.js・.mjs');
    expect((await call({ skill: 'other', script: 'secret.sh' })).text).toContain('SKILL「other」はありません');
    expect((await call({ skill: '../x', script: 'a.sh' })).ok).toBe(false);
    expect(await call({ skill: 'doc' })).toMatchObject({ malformed: true });
    expect(await call({ skill: 'doc', script: 'hello.sh', args: 'x' })).toMatchObject({ malformed: true });
    expect(await call({ skill: 'doc', script: 'hello.sh', args: [1] })).toMatchObject({ malformed: true });
    expect((await call({ skill: 'doc', script: 'hello.sh', args: Array(21).fill('a') })).text).toContain('20 個まで');
    expect((await call({ skill: 'doc', script: 'hello.sh', args: ['a'.repeat(1001)] })).text).toContain('1000 文字まで');
    expect((await call({ skill: 'doc', script: 'hello.sh', args: ['a\0b'] })).text).toContain('NUL');
    expect(audits).toEqual([]);
  });

  it('SKILL がないときの案内は「(なし)」', async () => {
    ctx = { ...ctx, skills: [] };
    expect((await call({ skill: 'doc', script: 'hello.sh' })).text).toContain('(なし)');
  });

  it('1 回の回答で実行できる回数に上限がある', async () => {
    for (let i = 0; i < MAX_SCRIPT_RUNS; i++) expect((await call({ skill: 'doc', script: 'hello.sh' })).ok).toBe(true);
    expect((await call({ skill: 'doc', script: 'hello.sh' })).text).toContain('20 回まで');
  });

  it('python のスクリプトはインタプリタを決めて実行する(python3 がなければ起動エラーを返す)', async () => {
    write(ctx.runDir, '.agents/skills/doc/p.py', 'print("py")');
    const r = await call({ skill: 'doc', script: 'p.py' });
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/py|起動できません/);
  });
});
