import fs from 'node:fs';
import path from 'node:path';
import { readKnowledgeConfig } from '../src/services/agent/knowledge-config';
import { KnowledgeSelector } from '../src/services/knowledge-selector.service';
import { PromptCommands } from '../src/services/prompt-command';
import { login, setup, tmpDir, type TestCtx } from './helpers';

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

describe('レビューの指摘への対応', () => {
  it('選んでいる最中の中止は、選べなかった扱いにしない', async () => {
    const t = await two();
    const s = t.c.settings.get();
    s.agent.runner = 'codex';
    const abort = new AbortController();
    const llm = {
      chat: () => {
        abort.abort();
        return Promise.reject(new Error('aborted'));
      },
    } as never;
    const selector = new KnowledgeSelector(() => s, t.c.workspace, llm);
    await expect(selector.select({ question: 'q', system: null, model: 'm', signal: abort.signal })).rejects.toThrow('aborted');
  });

  it('未保存のプロンプトを重ねて展開する', async () => {
    const t = await two();
    const dir = t.c.knowledge.bases.get('alpha')!.dir;
    fs.mkdirSync(path.join(dir, '.claude', 'commands'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'commands', 'old.md'), '元');
    const registered = path.join(t.c.workspace.knowledgeConfigDir, 'alpha', 'prompts');
    fs.mkdirSync(registered, { recursive: true });
    fs.writeFileSync(path.join(registered, 'reg.md'), '登録');
    const prompts = new PromptCommands(
      () => t.c.settings.get(),
      t.c.workspace,
      () => ['alpha'],
    );
    const draft = {
      writes: new Map([
        ['knowledge/alpha/prompts/new.md', '新しい $ARGUMENTS'],
        ['AGENTS.md', 'x'],
      ]),
      removes: ['knowledge/alpha/prompts/old.md', 'knowledge/alpha/prompts/reg.md'],
    };
    expect(prompts.expand('/alpha-new 質問', draft).content).toBe('新しい 質問');
    // フォルダのファイルは、登録分を消しても残る
    expect(prompts.expand('/alpha-old', draft).content).toBe('元');
    expect(prompts.expand('/alpha-reg', draft).content).toBe('/alpha-reg');
  });

  it('大きすぎる内容は保存させず、Codex には対象の SKILL だけを置いた CODEX_HOME を使う', async () => {
    const t = await two();
    const { agent, xsrf } = await login(t.app);
    const base = (await agent.get('/api/admin/agent-history')).body.items[0].id;
    await agent
      .post('/api/admin/agent-config/commit')
      .set('x-xsrf-token', xsrf)
      .send({ base, changes: [{ path: 'knowledge/alpha/AGENTS.md', content: 'あ'.repeat(400_000) }] })
      .expect(400);

    const skill = path.join(t.c.workspace.skillsDir, 'only-beta');
    fs.mkdirSync(skill, { recursive: true });
    fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: only-beta\ndescription: b\n---\nknowledge/beta/ を読む');
    t.c.workspace.sync(t.c.settings.get());
    const run = t.c.workspace.prepareRun(path.join(t.base, 'run1'), 'codex', 'codex', null, ['alpha']);
    await run.ready;
    expect(fs.existsSync(path.join(run.configHome!, 'config.toml'))).toBe(true);
    expect(fs.existsSync(path.join(run.configHome!, 'skills', 'only-beta'))).toBe(false);
    fs.rmSync(path.join(t.c.workspace.codexHome, 'config.toml'));
    const bare = t.c.workspace.prepareRun(path.join(t.base, 'run2'), 'codex', 'codex', null, ['alpha']);
    await bare.ready;
    expect(fs.existsSync(path.join(bare.configHome!, 'config.toml'))).toBe(false);
  });

  it('読めないファイル・フォルダは飛ばして、理由を残す', () => {
    const root = tmpDir();
    fs.mkdirSync(path.join(root, '.claude', 'commands'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'commands', 'a.md'), 'a');
    const access = jest.spyOn(fs, 'accessSync').mockImplementation(() => {
      throw new Error('EACCES');
    });
    expect(readKnowledgeConfig(root, path.join(root, 'none'), 'codex').problems).toHaveLength(1);
    access.mockRestore();
    const read = jest.spyOn(fs, 'readdirSync').mockImplementation(() => {
      throw new Error('EACCES');
    });
    expect(readKnowledgeConfig(root, path.join(root, 'none'), 'codex').files.size).toBe(0);
    read.mockRestore();
  });
});
