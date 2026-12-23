import fs from 'node:fs';
import path from 'node:path';
import { KnowledgeSelector, parseSelection } from '../src/services/knowledge-selector.service';
import { PromptCommands } from '../src/services/prompt-command';
import { setup, tmpDir } from './helpers';

/** alpha・beta の 2 つのナレッジで組み立てる */
async function two(): ReturnType<typeof setup> {
  const root = tmpDir();
  const bases = ['alpha', 'beta'].map((name, i) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    return { index: i + 1, name, dir };
  });
  return setup({ knowledgeBases: bases });
}

/** 起点の下にファイルを書く */
function put(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

describe('parseSelection', () => {
  it('知っている名前だけを登録順に読み、読めなければ空', () => {
    expect(parseSelection('結果: {"knowledge":["b","x","a"],"reason":" r "}', ['a', 'b'])).toEqual({ names: ['a', 'b'], reason: 'r' });
    expect(parseSelection('{"knowledge":"a"}', ['a'])).toEqual({ names: [], reason: '' });
    expect(parseSelection('なし', ['a'])).toEqual({ names: [], reason: '' });
  });
});

describe('ナレッジの AGENT 設定', () => {
  it('選んだナレッジの指示・SKILL・サブエージェントだけを実行ディレクトリに置く', async () => {
    const t = await two();
    const ws = t.c.workspace;
    const alpha = t.c.knowledge.bases.get('alpha')!.dir;
    const beta = t.c.knowledge.bases.get('beta')!.dir;
    put(alpha, {
      'CLAUDE.md': 'alpha の指示',
      '.claude/skills/find/SKILL.md': '---\nname: find\ndescription: 探す\nallowed-tools: Bash\n---\n手順',
      '.claude/skills/find/run.sh': 'echo',
      '.claude/agents/checker.md': '---\nname: checker\ndescription: 確認\n---\n確認する',
      '.claude/commands/report.md': '---\ndescription: 報告\n---\n$ARGUMENTS を報告して',
    });
    put(beta, { 'CLAUDE.md': 'beta の指示', '.claude/commands/memo.md': 'メモして' });

    const run = path.join(t.base, 'run');
    const r = ws.prepareRun(run, 'codex', 'codex', null, ['alpha']);
    await r.ready;
    const md = fs.readFileSync(path.join(run, 'AGENTS.md'), 'utf8');
    expect(md).toContain('alpha の指示');
    expect(md).not.toContain('beta');
    expect(fs.readdirSync(path.join(run, 'knowledge'))).toEqual(['alpha']);
    expect(r.skills).toContain('find');
    expect(r.noScripts).toEqual(['find']);
    expect(r.subagents).toEqual(['checker']);
    expect(fs.existsSync(path.join(run, '.codex', 'agents', 'checker.toml'))).toBe(true);
    const skill = fs.readFileSync(path.join(run, '.agents', 'skills', 'find', 'SKILL.md'), 'utf8');
    expect(skill).toContain('knowledge/alpha/');
    expect(skill).not.toContain('allowed-tools');
    expect(ws.knowledgeSummaries('claude-code').map((k) => k.name)).toEqual(['alpha', 'beta']);
    expect(ws.knowledgeForSystem('A')).toEqual([]);

    // original-agent はサブエージェントを内容で受け取る
    const own = ws.prepareRun(path.join(t.base, 'run2'), 'codex', 'original-agent', null, ['alpha']);
    await own.ready;
    expect(own.harness?.subagents.map((a) => a.name)).toEqual(['checker']);

    const prompts = new PromptCommands(
      () => t.c.settings.get(),
      ws,
      () => ['alpha', 'beta'],
    );
    expect(prompts.list(null).map((p) => p.command)).toEqual(['/memo', '/report']);
    expect(prompts.expand('/report 障害')).toEqual({ content: '障害 を報告して', knowledge: 'alpha' });
    expect(prompts.expand('/beta:memo 追記')).toEqual({ content: 'メモして\n\n追記', knowledge: 'beta' });
    expect(prompts.expand('/unknown x')).toEqual({ content: '/unknown x', knowledge: null });
    expect(prompts.expand('ふつうの質問')).toEqual({ content: 'ふつうの質問', knowledge: null });
  });

  it('紐付けがあればそれを、なければ AI が選び、失敗すればすべて', async () => {
    const t = await two();
    let reply: () => Promise<string> = () => Promise.resolve('{"knowledge":["beta"],"reason":"関係する"}');
    const calls: unknown[] = [];
    const llm = { chat: (ep: unknown) => (calls.push(ep), reply()) } as never;
    const s = t.c.settings.get();
    s.agent.runner = 'codex';
    const selector = new KnowledgeSelector(() => s, t.c.workspace, llm);
    const ask = { question: 'q', system: null, model: 'm', previous: ['alpha'], summary: '要約' };
    await expect(selector.select(ask)).resolves.toEqual({ names: ['beta'], source: 'ai', reason: '関係する' });
    s.lightModel = { ...s.lightModel, baseUrl: 'http://light/v1', summaryModel: 'small' };
    await selector.select(ask);
    expect(calls.at(-1)).toMatchObject({ model: 'small' });
    reply = () => Promise.reject(new Error('x'));
    await expect(selector.select(ask)).resolves.toMatchObject({ names: ['alpha', 'beta'], source: 'all' });
    reply = () => Promise.resolve('{}');
    await expect(selector.select(ask)).resolves.toMatchObject({ source: 'all' });

    s.agent.runner = 'mock';
    await expect(selector.select({ ...ask, question: 'beta について' })).resolves.toMatchObject({ names: ['beta'], source: 'ai' });
    await expect(selector.select(ask)).resolves.toMatchObject({ source: 'all' });

    s.app.systemHarness = { A: { skills: ['beta/find'] } } as never;
    await expect(selector.select({ ...ask, system: 'A' })).resolves.toMatchObject({ names: ['beta'], source: 'system' });
  });
});
