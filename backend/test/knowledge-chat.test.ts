import fs from 'node:fs';
import path from 'node:path';
import { fromLayoutPath, toLayoutPath } from '../src/services/agent/agent-layout';
import { agentFile, knowledgeAgents } from '../src/services/agent/knowledge-assembly';
import { readKnowledgeConfig } from '../src/services/agent/knowledge-config';
import { scriptTools } from '../src/services/agent/original-agent/script-tools';
import { readOnlyTools, runTool, type ToolContext } from '../src/services/agent/original-agent/tools';
import { KnowledgeSelector } from '../src/services/knowledge-selector.service';
import { PromptCommands } from '../src/services/prompt-command';
import { login, parseSse, setup, tmpDir, type TestCtx } from './helpers';

/** 起点の下にファイルを書く */
function put(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

/** alpha・beta の 2 つのナレッジで組み立てる */
async function two(): Promise<TestCtx> {
  const root = tmpDir();
  const bases = ['alpha', 'beta'].map((name, i) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    return { index: i + 1, name, dir };
  });
  return setup({ knowledgeBases: bases });
}

describe('チャットでの調べるナレッジとプロンプト', () => {
  it('プロンプトを展開し、選んだナレッジを回答に記録して、次の質問の手がかりにする', async () => {
    const t = await two();
    put(t.c.knowledge.bases.get('alpha')!.dir, { '.claude/commands/report.md': '$ARGUMENTS を報告して' });
    t.c.settings.update({ app: { systems: ['受注'] } });
    const { agent, xsrf } = await login(t.app);
    const listed = await agent.get('/api/prompts').expect(200);
    expect(listed.body.prompts).toEqual([{ command: '/alpha-report', name: 'report', knowledge: 'alpha', description: '' }]);
    await agent.get('/api/prompts').query({ system: '受注' }).expect(200);
    const session = (await agent.post('/api/sessions').set('x-xsrf-token', xsrf).send({}).expect(201)).body.session;
    const ask = async (content: string): Promise<Record<string, unknown>> => {
      const res = await agent.post(`/api/sessions/${session.id}/messages`).set('x-xsrf-token', xsrf).send({ content });
      const event = parseSse(res.text).find((e) => e.event === 'assistant_message')!;
      return (event.data as { message: Record<string, unknown> }).message;
    };
    // beta を選んだ上で、プロンプトのある alpha も加わる
    const first = await ask('/report beta の障害');
    expect(first['knowledge']).toMatchObject({ names: ['beta', 'alpha'], source: 'ai' });
    expect(t.runner.inputs[0].prompt).toContain('beta の障害 を報告して');
    expect(t.runner.inputs.map((i) => i.knowledge)).toEqual([['beta'], ['alpha'], ['beta', 'alpha']]);
    const second = await ask('続きを教えて');
    expect(second['knowledge']).toMatchObject({ source: 'all' });
    const history = (await agent.get(`/api/sessions/${session.id}/messages`)).body.messages;
    expect(history.filter((m: { knowledge?: unknown }) => m.knowledge)).toHaveLength(2);
    // 試し実行も同じ決め方
    const trial = await agent.post('/api/admin/agent-config/trial').set('x-xsrf-token', xsrf).send({ question: '/report beta' });
    expect(trial.text).toContain('調べるナレッジ: beta、alpha');

    // AI がどれも選ばなくても、呼んだプロンプトのナレッジは調べ、その理由を残す
    const select = jest.spyOn(KnowledgeSelector.prototype, 'select').mockResolvedValue({ names: [], source: 'ai', reason: '調べません' });
    expect((await ask('/report x'))['knowledge']).toEqual({ names: ['alpha'], source: 'system', reason: 'プロンプトの指定' });
    select.mockRestore();
  });

  it('選択の手がかりがないとき・名前が重なるプロンプト・入力の置き換え', async () => {
    const t = await two();
    for (const x of t.c.workspace.listSkills()) fs.rmSync(path.join(t.c.workspace.skillsDir, x.name), { recursive: true });
    put(t.c.knowledge.bases.get('alpha')!.dir, { '.claude/commands/same.md': '---\ndescription: a\n---\n${input:x} を確認' });
    put(t.c.knowledge.bases.get('beta')!.dir, { '.claude/commands/same.md': 'B' });
    const prompts = new PromptCommands(
      () => t.c.settings.get(),
      t.c.workspace,
      () => ['alpha', 'beta'],
    );
    expect(prompts.list(null).map((p) => p.command)).toEqual(['/alpha-same', '/beta-same']);
    expect(prompts.expand('/same x')).toEqual({ content: '/same x', knowledge: null });
    expect(prompts.expand('/alpha-same')).toEqual({ content: ' を確認'.trim().padStart(4, ' '), knowledge: 'alpha' });
    t.c.settings.update({ app: { systems: ['受注'], systemKnowledge: { unspecified: [], systems: { 受注: ['beta'] } } } });
    expect(prompts.list('受注').map((p) => p.knowledge)).toEqual(['beta']);

    const sent: string[] = [];
    const s = t.c.settings.get();
    s.agent.runner = 'codex';
    const llm = {
      chat: (_ep: unknown, messages: Array<{ content: string }>) => (sent.push(messages[1].content), Promise.resolve('{"knowledge":["alpha"]}')),
    } as never;
    const selector = new KnowledgeSelector(() => s, t.c.workspace, llm);
    await expect(selector.select({ question: 'q', system: '指定のないシステム', model: 'm' })).resolves.toMatchObject({ names: ['alpha'], source: 'ai' });
    expect(sent[0]).toContain('(説明なし)');
    expect(sent[0]).not.toContain('直前の回答');
    const one = await setup();
    await expect(new KnowledgeSelector(() => s, one.c.workspace, llm).select({ question: 'q', system: null, model: 'm' })).resolves.toMatchObject({
      source: 'single',
    });
  });

  it('original-agent のツールは、対象外のナレッジを読まない', async () => {
    const ctx = {
      allowed: ['alpha'],
      noScripts: ['find'],
      skills: ['find'],
      knowledge: {
        list: () => [
          { path: 'alpha', type: 'dir' },
          { path: 'beta', type: 'dir' },
        ],
      },
      signal: new AbortController().signal,
    } as unknown as ToolContext;
    const call = (name: string, args: object) => runTool(readOnlyTools(), name, JSON.stringify(args), ctx);
    for (const [name, args] of [
      ['read_file', { kb: 'beta', path: 'a.md' }],
      ['search_knowledge', { kb: 'beta', q: 'x' }],
      ['list_files', { kb: 'beta' }],
    ] as const) {
      expect((await call(name, args)).text).toContain('調べる対象ではありません');
    }
    const listed = await call('list_files', {});
    expect(listed.text).toBe('alpha/');
  });

  it('構成のパスとの対応、ファイルの端の扱い', async () => {
    expect(toLayoutPath('copilot', 'knowledge/a/rules/x.md')).toBe('knowledge/a/.github/instructions/x.instructions.md');
    expect(fromLayoutPath('copilot', 'knowledge/a/.github/prompts/x.prompt.md')).toBe('knowledge/a/prompts/x.md');
    expect(toLayoutPath('codex', 'knowledge/a/description.txt')).toBe('knowledge/a/description.txt');
    expect(toLayoutPath('codex', 'knowledge/a')).toBe('knowledge/a');

    const base = tmpDir();
    const kb = path.join(base, 'kb');
    put(kb, {
      '.github/agents/Reviewer.agent.md': '見る',
      '.github/agents/sub/deep.md': 'x',
      '.github/agents/note.txt': 'x',
      '.github/instructions/readme.md': 'x',
      '.github/skills/file.md': 'x',
      '.claude/agents/reviewer.md': 'x',
      '.claude/agents/bad name.md': 'x',
      '.claude/rules/.hidden.md': 'x',
    });
    fs.symlinkSync(path.join(kb, 'missing'), path.join(kb, 'AGENTS.md'));
    const config = readKnowledgeConfig(kb, path.join(base, 'reg'), 'copilot');
    expect([...config.files.keys()]).toEqual(['agents/reviewer.md']);
    expect(config.problems.map((p) => p.path)).toEqual(['.claude/agents/bad name.md']);
    const [a] = knowledgeAgents(config);
    expect(agentFile({ name: 'n', key: 'k/n', description: a.description, instructions: a.instructions }, '.md')).toContain('name: n');
  });

  it('紐付け・置くファイル・設定の端の扱い', async () => {
    const t = await two();
    const ws = t.c.workspace;
    const registered = path.join(ws.knowledgeConfigDir, 'alpha');
    put(registered, {
      'skills/own/SKILL.md': '---\nname: own\ndescription: d\n---\n本文',
      'skills/bare/SKILL.md': '本文だけ',
      'skills/own/data.bin': 'a\0b',
      'rules/plain.md': '条件なし',
    });
    t.c.settings.update({
      app: { systems: ['受注'], systemKnowledge: { unspecified: [], systems: { 受注: ['beta', 'alpha'] } } },
      agent: { extraConfigToml: 'project_doc_max_bytes = 2000' },
    });
    expect(ws.knowledgeCandidates('受注')).toEqual(['alpha', 'beta']);
    expect([...ws.readConfigFiles().keys()]).not.toContain('knowledge/alpha/skills/own/data.bin');
    expect(ws.buildConfigToml(t.c.settings.get()).match(/project_doc_max_bytes/g)).toHaveLength(1);
    const run = path.join(t.base, 'run');
    const r = ws.prepareRun(run, 'codex', 'codex', ['alpha']);
    await r.ready;
    const skills = path.join(run, '.agents', 'skills');
    expect(fs.readFileSync(path.join(skills, 'own', 'data.bin')).includes(0)).toBe(true);
    expect(fs.readFileSync(path.join(skills, 'own', 'SKILL.md'), 'utf8')).toContain('name: own\ndescription: d');
    expect(fs.readFileSync(path.join(skills, 'bare', 'SKILL.md'), 'utf8')).toContain('"alpha/bare"');
    expect(r.noScripts).toEqual([]);
  });

  it('original-agent は、フォルダの SKILL のスクリプトを実行しない', async () => {
    const ctx = { noScripts: ['find'], skills: ['find'], signal: new AbortController().signal } as unknown as ToolContext;
    const out = await runTool(scriptTools({ fileOutput: false, timeoutSec: 5 }), 'run_script', JSON.stringify({ skill: 'find', script: 'a.sh' }), ctx);
    expect(out.text).toContain('スクリプトは実行できません');
  });
});
