import fs from 'node:fs';
import path from 'node:path';
import { AgentWorkspace } from '../src/services/agent/agent-workspace';
import { agentDescription, extraName, extraOf, lintExtra, mergeHooks, parseHooks, validExtraFile } from '../src/services/agent/agent-extras';
import { fromLayoutPath, LAYOUTS, toLayoutPath } from '../src/services/agent/agent-layout';
import { buildAgentsMd } from '../src/services/agent/agents-md-template';
import { selectForSystem, systemsFor } from '../src/services/system-harness';
import { defaultSettings } from '../src/services/settings.service';
import { single, tmpDir, write } from './helpers';

const MD = '---\nname: manual-researcher\ndescription: 製品マニュアルを調べる\ntools: Read\n---\n\n本文';
const TOML = 'name = "researcher"\ndescription = "調べる"\ndeveloper_instructions = "指示"\n';
const HOOK = (cmd: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ ...extra, hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: cmd }] }] } });

function ws(systems: string[] = [], harness: Record<string, { skills: string[]; subagents?: string[]; hooks?: string[] }> = {}) {
  const base = tmpDir();
  const kd = path.join(base, 'knowledge');
  write(kd, 'a/x.md', '# x');
  return {
    base,
    w: new AgentWorkspace(
      path.join(base, 'data'),
      single(kd),
      () => systems,
      () => harness,
    ),
  };
}

/** 保存済みの設定の写しで、1 回分の実行ディレクトリを作る(試し実行と同じ手順) */
function trialRun(
  ws: AgentWorkspace,
  run: string,
  home: string,
  layout: Parameters<AgentWorkspace['prepareRun']>[1],
  settings: Parameters<AgentWorkspace['shadow']>[1],
  plan: Parameters<AgentWorkspace['shadow']>[2],
  system: string | null = null,
) {
  const shadow = ws.shadow(home, settings, plan);
  const r = shadow.prepareRun(run, layout, settings.agent.runner, system);
  return { ...r, configHome: r.configHome ?? shadow.codexHome, masks: shadow.pathMasks(run, settings.agent.runner) };
}

describe('サブエージェント・フックのパス', () => {
  it('構成ごとの場所へ変換し、戻せる。構成のパスでないものは拒否', () => {
    for (const l of ['codex', 'claude-code', 'copilot'] as const) {
      const a = toLayoutPath(l, 'agents/x.md');
      expect(a).toBe(`${LAYOUTS[l].agentsDir}/x.md`);
      expect(fromLayoutPath(l, a)).toBe('agents/x.md');
      const h = toLayoutPath(l, 'hooks/h.json');
      expect(h).toBe(`${LAYOUTS[l].hooksDir}/h.json`);
      expect(fromLayoutPath(l, h)).toBe('hooks/h.json');
      expect(() => fromLayoutPath(l, `${LAYOUTS[l].agentsDir}/`)).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    }
    expect(extraOf('agents/a.md')).toEqual({ kind: 'agent', file: 'a.md' });
    expect(extraOf('hooks/a.json')).toEqual({ kind: 'hook', file: 'a.json' });
    expect(extraOf('skills/a/SKILL.md')).toBeNull();
    expect(validExtraFile('agent', 'a-1.toml')).toBe(true);
    expect(validExtraFile('agent', 'A.md')).toBe(false);
    expect(validExtraFile('agent', 'a.json')).toBe(false);
    expect(validExtraFile('hook', 'a.json')).toBe(true);
    expect(validExtraFile('hook', 'a.md')).toBe(false);
    expect(extraName('a-1.toml')).toBe('a-1');
  });
});

describe('サブエージェントの説明とフックのまとめ', () => {
  it('説明を Markdown のフロントマターと TOML から読む', () => {
    expect(agentDescription('a.md', MD)).toBe('製品マニュアルを調べる');
    expect(agentDescription('a.md', '本文だけ')).toBe('');
    expect(agentDescription('a.md', '---\ndescription: "引用"\n---\n')).toBe('引用');
    expect(agentDescription('a.toml', TOML)).toBe('調べる');
    expect(agentDescription('a.toml', "description = 'single'")).toBe('single');
    expect(agentDescription('a.toml', 'description = "a \\"q\\""')).toBe('a "q"');
    expect(agentDescription('a.toml', 'name = "x"')).toBe('');
  });

  it('フックの JSON を読む。ルートに hooks のオブジェクトがないものは null', () => {
    expect(parseHooks(HOOK('a'))).not.toBeNull();
    for (const bad of ['{', '[]', 'null', '{"hooks":[]}', '{"x":1}', '"s"']) expect(parseHooks(bad)).toBeNull();
  });

  it('イベントごとに連結し、最初のファイルのほかのキーを使い、読めないものは除く', () => {
    const merged = JSON.parse(
      mergeHooks([HOOK('a', { version: 1 }), 'broken', HOOK('b', { version: 2 }), '{"hooks":{"Stop":[{"x":1}],"Bad":"no"}}']) as string,
    );
    expect(merged.version).toBe(1);
    expect(merged.hooks.PostToolUse).toHaveLength(2);
    expect(merged.hooks.Stop).toEqual([{ x: 1 }]);
    expect(merged.hooks.Bad).toBeUndefined();
    // version 以外のルートのキー・__proto__ などのイベント名は持ち込まない・壊さない
    const odd = JSON.parse(mergeHooks(['{"permissions":{"allow":["X"]},"env":{"A":"1"},"hooks":{"constructor":[{"x":1}],"__proto__":[{"y":2}]}}']) as string);
    expect(odd.permissions).toBeUndefined();
    expect(odd.env).toBeUndefined();
    expect(odd.hooks.constructor).toEqual([{ x: 1 }]);
    expect(mergeHooks([])).toBeNull();
    expect(mergeHooks(['broken'])).toBeNull();
    expect(JSON.parse(mergeHooks([HOOK('a')], { permissions: { deny: ['X'] }, hooks: { Old: [] } }) as string)).toMatchObject({
      permissions: { deny: ['X'] },
      hooks: { PostToolUse: [expect.anything()] },
    });
  });
});

describe('サブエージェント・フックの点検', () => {
  const rules = (...a: Parameters<typeof lintExtra>): string[] => lintExtra(...a).map((f) => f.rule);
  it('Markdown: 必須項目・名前の一致・本文・形式の違い', () => {
    expect(lintExtra('agent', 'manual-researcher.md', MD, 'claude-code', 'claude-code')).toEqual([]);
    expect(rules('agent', 'a.md', '本文', 'claude-code', 'claude-code')).toEqual(['agent-required']);
    expect(rules('agent', 'a.md', '---\ntools: x\n---\n本文', 'claude-code', 'claude-code')).toEqual(['agent-required', 'agent-required']);
    expect(rules('agent', 'other.md', MD, 'claude-code', 'claude-code')).toEqual(['agent-name']);
    expect(rules('agent', 'manual-researcher.md', '---\nname: manual-researcher\ndescription: d\n---\n', 'claude-code', 'claude-code')).toEqual(['agent-body']);
    expect(rules('agent', 'manual-researcher.md', MD, 'codex', 'codex')).toEqual(['agent-format']);
  });
  it('TOML: 必須項目と形式の違い', () => {
    expect(lintExtra('agent', 'researcher.toml', TOML, 'codex', 'codex')).toEqual([]);
    expect(rules('agent', 'r.toml', 'name = "r"', 'codex', 'codex')).toEqual(['agent-required', 'agent-required']);
    expect(rules('agent', 'r.toml', TOML, 'claude-code', 'claude-code')).toEqual(['agent-format']);
  });
  it('フック: JSON の形。実行方式が構成と合わないときは情報', () => {
    expect(lintExtra('hook', 'h.json', HOOK('a'), 'claude-code', 'claude-code')).toEqual([]);
    expect(rules('hook', 'h.json', '{', 'claude-code', 'claude-code')).toEqual(['hook-format']);
    expect(lintExtra('hook', 'h.json', HOOK('a'), 'claude-code', 'gemini-cli')).toEqual([expect.objectContaining({ rule: 'runner-mismatch', level: 'info' })]);
    expect(rules('agent', 'manual-researcher.md', MD, 'claude-code', 'gemini-cli')).toEqual(['runner-mismatch']);
  });
});

describe('システムごとの対応づけ(サブエージェント・フック)', () => {
  const app = { systems: ['s1', 's2'], systemHarness: { s1: { skills: [], subagents: ['a', 'gone'], hooks: ['h'] }, s2: { skills: ['k'] } } };
  it('種類ごとに選ぶ。チェックのない種類・システム・指定なしは null', () => {
    expect(selectForSystem(app, 's1', 'subagents', ['a', 'b'])).toEqual(['a']);
    expect(selectForSystem(app, 's1', 'hooks', ['h', 'x'])).toEqual(['h']);
    expect(selectForSystem(app, 's2', 'subagents', ['a'])).toBeNull();
    expect(selectForSystem(app, 's1', 'subagents', ['b'])).toBeNull();
    expect(selectForSystem(app, null, 'hooks', ['h'])).toBeNull();
    expect(selectForSystem(app, 'other', 'hooks', ['h'])).toBeNull();
    expect(systemsFor(app, 'subagents', 'a')).toEqual(['s1']);
    expect(systemsFor(app, 'hooks', 'zzz')).toEqual([]);
  });
});

describe('AgentWorkspace: サブエージェント・フック', () => {
  it('保存・読み込み・一覧・版のファイルに入る。名前・件数・フォルダの違反は拒否', () => {
    const { w } = ws();
    const current = w.readConfigFiles();
    const plan = w.planConfigChanges(
      [
        { path: 'agents/manual-researcher.md', content: MD },
        { path: 'agents/r.toml', content: TOML },
        { path: 'hooks/audit.json', content: HOOK('a') },
      ],
      current,
    );
    w.writeConfigFiles(plan.writes, plan.removes);
    expect(w.listAgents()).toEqual([
      { name: 'manual-researcher', file: 'manual-researcher.md', description: '製品マニュアルを調べる' },
      { name: 'r', file: 'r.toml', description: '調べる' },
    ]);
    expect(w.listHooks()).toEqual([{ name: 'audit', file: 'audit.json', description: '' }]);
    expect(w.readExtra('agent', 'r.toml')).toBe(TOML);
    expect(() => w.readExtra('agent', 'none.md')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(() => w.readExtra('hook', 'Bad.json')).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    const files = w.readConfigFiles();
    expect([...files.keys()].filter((k) => !k.startsWith('skills/'))).toEqual(['agents/manual-researcher.md', 'agents/r.toml', 'hooks/audit.json']);

    // 画面で編集できないファイル(NUL を含む・1MB 超)は版のファイルに入れない
    fs.writeFileSync(path.join(w.hooksDir, 'bin.json'), Buffer.from([123, 0, 125]));
    fs.writeFileSync(path.join(w.hooksDir, 'huge.json'), 'x'.repeat(1024 * 1024 + 1));
    expect([...w.readConfigFiles().keys()]).not.toContain('hooks/bin.json');
    expect([...w.readConfigFiles().keys()]).not.toContain('hooks/huge.json');
    fs.rmSync(path.join(w.hooksDir, 'bin.json'));
    fs.rmSync(path.join(w.hooksDir, 'huge.json'));
    const bad = (changes: Parameters<AgentWorkspace['planConfigChanges']>[0]) => () => w.planConfigChanges(changes, files);
    expect(bad([{ path: 'agents/Bad.md', content: MD }])).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    expect(bad([{ path: 'hooks/x.md', content: '{}' }])).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    for (const p of ['agents/', 'agents/a/b.md', 'agents/.a.md', 'hooks/..'])
      expect(bad([{ path: p, content: 'x' }])).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    // 名前の変更(写しと削除)・削除は通る
    const moved = w.planConfigChanges(
      [
        { path: 'agents/new.md', from: 'agents/manual-researcher.md' },
        { path: 'agents/manual-researcher.md', deleted: true },
      ],
      files,
    );
    expect(moved.writes.get('agents/new.md')).toBe(MD);
    expect(moved.removes).toEqual(['agents/manual-researcher.md']);
    w.writeConfigFiles(new Map(), ['hooks/audit.json']);
    expect(w.listHooks()).toEqual([]);
    // 上限
    const many = Array.from({ length: 101 }, (_, i) => ({ path: `hooks/h${i}.json`, content: HOOK('x') }));
    expect(bad(many)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    const manyAgents = Array.from({ length: 101 }, (_, i) => ({ path: `agents/a${i}.md`, content: MD }));
    expect(bad(manyAgents)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });

  it('一覧は規則に合わないファイルを無視し、プレビューはそのまま、点検は種類で分かれる', () => {
    const { w } = ws();
    fs.writeFileSync(path.join(w.agentsDir, 'Bad.md'), 'x');
    fs.mkdirSync(path.join(w.hooksDir, 'dir.json'));
    expect(w.listAgents()).toEqual([]);
    expect(w.listHooks()).toEqual([]);
    expect(w.preview('agents/a.md', 'x {{SYSTEMS}}')).toEqual({ content: 'x {{SYSTEMS}}' });
    expect(w.lint('agents/a.md', MD, { layout: 'codex', runner: 'codex' }).findings.map((f) => f.rule)).toEqual(['agent-format', 'agent-name']);
    expect(w.lint('hooks/h.json', '{').findings[0].rule).toBe('hook-format');
    expect(() => w.lint('agents/Bad.md', 'x')).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
  });

  it('実行ディレクトリ: サブエージェントを置き、フックは対象システムのものだけを構成の場所へまとめる', () => {
    const { base, w } = ws(['s1', 's2'], { s1: { skills: [], hooks: ['one'] }, s2: { skills: [] } });
    w.seedDefaults();
    const plan = w.planConfigChanges(
      [
        { path: 'agents/helper.md', content: MD },
        { path: 'hooks/one.json', content: HOOK('one') },
        { path: 'hooks/two.json', content: HOOK('two') },
      ],
      w.readConfigFiles(),
    );
    w.writeConfigFiles(plan.writes, plan.removes);
    const read = (run: string, rel: string) => fs.readFileSync(path.join(run, rel), 'utf8');
    const a = w.prepareRun(path.join(base, 'a'), 'claude-code', 'claude-code', 's1');
    expect(a.subagents).toEqual(['helper']);
    expect(read(path.join(base, 'a'), '.claude/agents/helper.md')).toBe(MD);
    expect(JSON.parse(read(path.join(base, 'a'), '.claude/settings.json')).hooks.PostToolUse).toHaveLength(1);
    // 指定なし・チェックのないシステムは、すべてのフック
    for (const [i, sys] of [null, 's2'].entries()) {
      const run = path.join(base, `b${i}`);
      w.prepareRun(run, 'copilot', 'copilot-cli', sys);
      expect(JSON.parse(read(run, '.github/hooks/knowledge-compass.json')).hooks.PostToolUse).toHaveLength(2);
      expect(fs.existsSync(path.join(run, '.github/hooks/one.json'))).toBe(false);
    }
    // 構成の CLI と今の実行方式が違うときは、その CLI が読まないので何も置かない(AI にも案内しない)
    const mis = w.prepareRun(path.join(base, 'm'), 'claude-code', 'codex', 's1');
    expect(mis.subagents).toEqual([]);
    expect(fs.existsSync(path.join(base, 'm', '.claude/agents'))).toBe(false);
    expect(fs.existsSync(path.join(base, 'm', '.claude/settings.json'))).toBe(false);
    // フックのファイルが読めないものだけ、サブエージェントがないときは何も置かない
    const none = ws();
    none.w.seedDefaults();
    none.w.prepareRun(path.join(none.base, 'n'), 'codex', 'codex');
    expect(fs.existsSync(path.join(none.base, 'n', '.codex'))).toBe(false);
    fs.writeFileSync(path.join(none.w.hooksDir, 'broken.json'), '{');
    none.w.prepareRun(path.join(none.base, 'n2'), 'codex', 'codex');
    expect(fs.existsSync(path.join(none.base, 'n2', '.codex/hooks.json'))).toBe(false);
  });

  it('試し実行の写しにもサブエージェント・フック(対象システムの選択を含む)を持ち込む', () => {
    const { base, w } = ws(['s1'], { s1: { skills: [], hooks: ['one'] } });
    w.seedDefaults();
    const plan = w.planConfigChanges(
      [
        { path: 'hooks/one.json', content: HOOK('one') },
        { path: 'hooks/two.json', content: HOOK('two') },
        { path: 'agents/helper.md', content: MD },
      ],
      w.readConfigFiles(),
    );
    w.writeConfigFiles(plan.writes, plan.removes);
    const d = defaultSettings();
    const settings = { ...d, agent: { ...d.agent, runner: 'claude-code' as const, configLayout: 'claude-code' as const } };
    const draft = w.planConfigChanges([{ path: 'agents/draft.md', content: MD }], w.readConfigFiles());
    const run = trialRun(w, path.join(base, 'run'), path.join(base, 'home'), 'claude-code', settings, draft, 's1');
    expect(run.subagents).toEqual(['draft', 'helper']);
    expect(JSON.parse(fs.readFileSync(path.join(base, 'run/.claude/settings.json'), 'utf8')).hooks.PostToolUse).toHaveLength(1);
    // 保存済みの設定は変わらない
    expect(w.listAgents().map((a) => a.name)).toEqual(['helper']);
  });

  it('AGENTS.md の自動生成: サブエージェントがあるときだけ節を加え、紐付けがあれば使うシステムも書く', () => {
    expect(buildAgentsMd({ knowledge: [], skills: [], subagents: [], systems: [] })).not.toContain('## サブエージェント');
    const md = buildAgentsMd({
      knowledge: [],
      skills: [],
      subagents: [
        { name: 'a', description: 'A の説明', systems: ['s1', 's2'] },
        { name: 'b', description: '', systems: [] },
      ],
      systems: ['s1'],
    });
    expect(md).toContain(
      '## サブエージェント\n- `a`: A の説明(使うシステム: s1、s2)\n- `b`: (説明なし)(使うシステム: 指定なし。対象システムを指定しない質問だけ)',
    );
    expect(md).toContain('対象システムが指定されたときは、そのシステムを使うサブエージェントの中から選んでください');
    const plain = buildAgentsMd({ knowledge: [], skills: [], subagents: [{ name: 'a', description: 'd', systems: [] }], systems: [] });
    expect(plain).toContain('## サブエージェント\n- `a`: d\n');
    expect(plain).not.toContain('使うシステム');
    const { w } = ws(['s1'], { s1: { skills: [], subagents: ['helper'] } });
    w.writeConfigFiles(new Map([['agents/helper.md', MD]]), []);
    expect(w.generateAgentsMd()).toContain('- `helper`: 製品マニュアルを調べる(使うシステム: s1)');
  });
});
