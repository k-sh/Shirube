import fs from 'node:fs';
import path from 'node:path';
import type TestAgent from 'supertest/lib/agent';
import { AppError } from '../src/errors';
import { AgentWorkspace, DEFAULT_AGENTS_MD } from '../src/services/agent/agent-workspace';
import { MockRunner } from '../src/services/agent/mock-runner';
import { absoluteMounts, CitationService } from '../src/services/citation.service';
import { KnowledgeBases } from '../src/services/knowledge-bases';
import { KnowledgeService } from '../src/services/knowledge.service';
import { login, setup, single, tmpDir, write, writeXlsx } from './helpers';

/** 複数構成のテスト用ナレッジ: a(原本あり)と b(原本なし) */
async function makeMulti(base: string): Promise<KnowledgeBases> {
  const ka = path.join(base, 'k-a');
  const kb = path.join(base, 'k-b');
  const oa = path.join(base, 'o-a');
  write(ka, 'sys/手順.md', '---\noriginal: sys/手順書.xlsx\nsheet: 2\n---\n# 手順\n本文 E100\n');
  write(ka, 'sys/障害.md', '# 障害\nE100\n');
  write(ka, 'page.html', '<p>a</p>');
  await writeXlsx(path.join(ka, 'book.xlsx'), [['a', 1]]);
  write(kb, 'b.md', '# B\nE100\n');
  write(kb, 'sub/c.txt', 'E100');
  await writeXlsx(path.join(oa, 'sys/手順書.xlsx'), [['原本', 1]]);
  await writeXlsx(path.join(oa, 'deep/障害.xlsx'), [['原本2', 2]]);
  return new KnowledgeBases(
    [
      { index: 1, name: 'a', dir: ka, originalsDir: oa },
      { index: 2, name: 'b', dir: kb },
    ],
    true,
  );
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as AppError).code;
  }
  return undefined;
}

describe('KnowledgeService(複数構成)', () => {
  let k: KnowledgeService;
  beforeAll(async () => {
    k = new KnowledgeService(await makeMulti(tmpDir()));
  });

  it('空のパスのツリーは登録順のナレッジの一覧', () => {
    expect(k.list('')).toEqual([
      { name: 'a', path: 'a', type: 'dir' },
      { name: 'b', path: 'b', type: 'dir' },
    ]);
  });

  it('ナレッジの中のツリーはナレッジパスで返す', () => {
    expect(k.list('a').map((e) => e.path)).toEqual(['a/sys', 'a/book.xlsx', 'a/page.html']);
    expect(k.list('a/sys').map((e) => e.path)).toEqual(['a/sys/手順.md', 'a/sys/障害.md']);
    expect(k.list('b/sub')).toEqual([expect.objectContaining({ name: 'c.txt', path: 'b/sub/c.txt', type: 'file', kind: 'text' })]);
  });

  it('未登録の名前は 404、ナレッジをまたぐ .. は 400', () => {
    expect(codeOf(() => k.list('c'))).toBe('NOT_FOUND');
    expect(codeOf(() => k.resolveFile('knowledge', 'c/x.md'))).toBe('NOT_FOUND');
    expect(codeOf(() => k.resolveFile('knowledge', 'a/../b/b.md'))).toBe('BAD_PATH');
    expect(codeOf(() => k.resolveFile('knowledge', 'a'))).toBe('BAD_PATH');
  });

  it('ファイルの表示用データのパス・URL・原本はナレッジパス', async () => {
    const v = await k.read('knowledge', 'a/sys/手順.md');
    expect(v).toMatchObject({
      path: 'a/sys/手順.md',
      name: '手順.md',
      rawUrl: `/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('a/sys/手順.md')}`,
      original: 'a/sys/手順書.xlsx',
      originalSheet: '2',
    });
    expect((await k.read('knowledge', 'a/page.html')).htmlUrl).toBe('/api/knowledge/html/knowledge/a/page.html');
    expect((await k.read('knowledge', 'a/book.xlsx')).sheets?.length).toBe(1);
    expect((await k.read('originals', 'a/sys/手順書.xlsx')).path).toBe('a/sys/手順書.xlsx');
  });

  it('原本は同じナレッジの原本ディレクトリの中から探し、原本のないナレッジは探さない', async () => {
    expect(k.findOriginal('a/sys/障害.md')).toBe('a/deep/障害.xlsx');
    expect(k.findOriginal('b/b.md')).toBeUndefined();
    expect(k.findOriginal('c/b.md')).toBeUndefined();
    expect(codeOf(() => k.resolveFile('originals', 'b/x.xlsx'))).toBe('NOT_FOUND');
  });

  it('存在の確認はナレッジパスで返す', () => {
    expect(k.exists('b/sub/c.txt')).toBe('b/sub/c.txt');
    expect(k.exists('b/none.md')).toBeUndefined();
    expect(k.exists('c/b.md')).toBeUndefined();
  });

  it('表示形式の規則のディレクトリ条件はナレッジパスで判定する', () => {
    const ks = new KnowledgeService(new KnowledgeBases(k.bases.list(), true), undefined, () => [{ type: 'dir', value: 'b/sub', format: 'json' }]);
    expect(ks.list('b/sub')[0]).toMatchObject({ kind: 'text', format: 'json' });
  });
});

describe('ナレッジ API(複数構成)', () => {
  let agent: TestAgent;
  let bases: KnowledgeBases;
  beforeAll(async () => {
    bases = await makeMulti(tmpDir());
    const t = await setup({ knowledgeBases: bases.list(), knowledgeNested: true });
    agent = (await login(t.app)).agent;
  });

  it('画面への提供: /api/config の knowledge と /api/admin/system の knowledgeBases', async () => {
    expect((await agent.get('/api/config')).body.knowledge).toEqual({ names: ['a', 'b'], nested: true });
    expect((await agent.get('/api/admin/system')).body.knowledgeBases).toEqual([
      { name: 'a', dir: bases.get('a')!.dir, originalsDir: bases.get('a')!.originalsDir },
      { name: 'b', dir: bases.get('b')!.dir, originalsDir: null },
    ]);
  });

  it('ツリー・ファイル・生ファイル・HTML 配信口をナレッジパスで扱う', async () => {
    expect((await agent.get('/api/knowledge/tree')).body.entries.map((e: { path: string }) => e.path)).toEqual(['a', 'b']);
    expect((await agent.get('/api/knowledge/tree?path=b')).body.entries.map((e: { path: string }) => e.path)).toEqual(['b/sub', 'b/b.md']);
    expect((await agent.get('/api/knowledge/file').query({ path: 'b/b.md' })).body.file).toMatchObject({ path: 'b/b.md', content: '# B\nE100\n' });
    const raw = await agent
      .get('/api/knowledge/raw')
      .query({ path: 'b/sub/c.txt' })
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(raw.status).toBe(200);
    expect((raw.body as Buffer).toString()).toBe('E100');
    expect(raw.headers['content-disposition']).toContain('c.txt');
    expect((await agent.get('/api/knowledge/html/knowledge/a/page.html')).text).toBe('<p>a</p>');
    expect((await agent.get('/api/knowledge/file').query({ path: 'c/b.md' })).status).toBe(404);
    expect((await agent.get('/api/knowledge/file').query({ root: 'originals', path: 'b/x.xlsx' })).status).toBe(404);
  });

  it('検索は kb のナレッジの中だけを探し、結果をナレッジパスで返す', async () => {
    const a = await agent.get('/api/knowledge/search').query({ kb: 'a', q: 'E100' });
    expect(a.status).toBe(200);
    expect(a.body.files.map((f: { path: string }) => f.path)).toEqual(['a/sys/手順.md', 'a/sys/障害.md']);
    const b = await agent.get('/api/knowledge/search').query({ kb: 'b', q: 'E100', dir: '^sub$', dirRegex: '1' });
    expect(b.body.files.map((f: { path: string }) => f.path)).toEqual(['b/sub/c.txt']);
    const name = await agent.get('/api/knowledge/search').query({ kb: 'b', q: 'c', mode: 'name' });
    expect(name.body.files.map((f: { path: string }) => f.path)).toEqual(['b/sub/c.txt']);
  });

  it('検索の kb がない・未登録なら 400 / 404', async () => {
    const none = await agent.get('/api/knowledge/search').query({ q: 'E100' });
    expect(none.status).toBe(400);
    expect(none.body.error.details).toEqual([expect.objectContaining({ path: 'kb' })]);
    expect((await agent.get('/api/knowledge/search').query({ kb: 'c', q: 'E100' })).status).toBe(404);
  });

  it('ナレッジのディレクトリがなければ 404', async () => {
    fs.rmSync(bases.get('b')?.dir as string, { recursive: true });
    expect((await agent.get('/api/knowledge/tree?path=b')).status).toBe(404);
    expect((await agent.get('/api/knowledge/search').query({ kb: 'b', q: 'E100' })).status).toBe(404);
  });
});

describe('CitationService(複数構成)', () => {
  let svc: CitationService;
  let bases: KnowledgeBases;
  beforeAll(async () => {
    bases = await makeMulti(tmpDir());
    svc = new CitationService(new KnowledgeService(bases), absoluteMounts(bases));
  });

  it('knowledge/<名前>/… をナレッジパスでリンク化し、原本を同じナレッジから探す', () => {
    const r = svc.linkify('[手順](knowledge/a/sys/手順.md#章) [B](<knowledge/b/b.md>) [C](./knowledge/b/sub/c.txt)');
    expect(r.content).toBe(
      `[手順](knowledge://${encodeURI('a/sys/手順.md')}#${encodeURIComponent('章')}) [B](knowledge://b/b.md) [C](knowledge://b/sub/c.txt)`,
    );
    expect(r.citations).toEqual([{ path: 'a/sys/手順.md', original: 'a/sys/手順書.xlsx', originalSheet: '2' }, { path: 'b/b.md' }, { path: 'b/sub/c.txt' }]);
  });

  it('登録されていない名前・ナレッジの直下(名前なし)は表示名だけを残す', () => {
    const r = svc.linkify('[X](knowledge/c/b.md) [Y](knowledge/b.md) [Z](knowledge/a)');
    expect(r.content).toBe('X Y Z');
    expect(r.citations).toEqual([]);
  });

  it('各ナレッジディレクトリ(実パスを含む)の絶対パス表記をそのナレッジのナレッジパスにする', () => {
    const b = bases.get('b')?.dir as string;
    const r = svc.linkify(`根拠: ${b}/b.md と ${fs.realpathSync(b)}/sub/c.txt`);
    expect(r.content).toBe('根拠: [b.md](knowledge://b/b.md) と [c.txt](knowledge://b/sub/c.txt)');
    expect(r.citations.map((c) => c.path)).toEqual(['b/b.md', 'b/sub/c.txt']);
  });

  it('absoluteMounts は単一構成ではナレッジの直下、複数構成では名前を前に付ける', () => {
    const dir = tmpDir();
    const s = absoluteMounts(single(dir));
    expect(s).toEqual([
      { dir, kpath: '' },
      { dir: fs.realpathSync(dir), kpath: '' },
    ]);
    expect(absoluteMounts(single(path.join(dir, 'none')))).toEqual([{ dir: path.join(dir, 'none'), kpath: '' }]);
    expect(absoluteMounts(bases).map((m) => m.kpath)).toEqual(['a', 'a', 'b', 'b']);
  });
});

describe('AgentWorkspace(複数構成)', () => {
  it('作業ディレクトリに knowledge/<名前> のリンクを置く(存在しないナレッジは置かない)', async () => {
    const base = tmpDir();
    const bases = await makeMulti(base);
    const withMissing = new KnowledgeBases([...bases.list(), { index: 3, name: 'gone', dir: path.join(base, 'none') }], true);
    const ws = new AgentWorkspace(path.join(base, 'data'), withMissing);
    const run = path.join(base, 'run');
    ws.prepareRun(run);
    expect(fs.lstatSync(path.join(run, 'knowledge')).isDirectory()).toBe(true);
    expect(fs.readlinkSync(path.join(run, 'knowledge/a'))).toBe(path.join(base, 'k-a'));
    expect(fs.readlinkSync(path.join(run, 'knowledge/b'))).toBe(path.join(base, 'k-b'));
    expect(fs.existsSync(path.join(run, 'knowledge/gone'))).toBe(false);
  });

  it('スキルのファイルの {{KNOWLEDGE_DIR}} をスキルごとのナレッジの場所に置き換える', async () => {
    const base = tmpDir();
    let map: Record<string, string> = { s1: 'a', s3: 'gone' };
    const ws = new AgentWorkspace(
      path.join(base, 'data'),
      await makeMulti(base),
      () => [],
      () => map,
    );
    for (const n of ['s1', 's2', 's3']) {
      ws.createSkill(n, n);
      ws.writeSkillFile(n, 'SKILL.md', 'K={{KNOWLEDGE_DIR}}');
      ws.writeSkillFile(n, 'refs/howto.md', 'rg x {{KNOWLEDGE_DIR}} {{OUTPUT_DIR}}');
    }
    ws.writeSkillFile('s1', 'bin.dat', 'A\u0000{{KNOWLEDGE_DIR}}');
    const run = path.join(base, 'run');
    ws.prepareRun(run);
    const read = (rel: string): string => fs.readFileSync(path.join(run, '.agents/skills', rel), 'utf8');
    expect(read('s1/SKILL.md')).toBe('K=knowledge/a/');
    expect(read('s1/refs/howto.md')).toBe('rg x knowledge/a/ outputs/');
    expect(read('s1/bin.dat')).toBe('A\u0000{{KNOWLEDGE_DIR}}');
    expect(read('s2/SKILL.md')).toBe('K=knowledge/');
    expect(read('s3/SKILL.md')).toBe('K=knowledge/');
    expect(ws.listSkills().map(({ name, knowledge, knowledgeMissing }) => ({ name, knowledge, knowledgeMissing }))).toEqual([
      { name: 's1', knowledge: 'a', knowledgeMissing: false },
      { name: 's2', knowledge: null, knowledgeMissing: false },
      { name: 's3', knowledge: null, knowledgeMissing: true },
    ]);
    map = {};
    expect(ws.listSkills()[0].knowledge).toBeNull();
  });

  it('{{KNOWLEDGE_LIST}} をナレッジの一覧に、{{KNOWLEDGE_DIR}} を knowledge/ に置き換える', async () => {
    const base = tmpDir();
    const ws = new AgentWorkspace(
      path.join(base, 'data'),
      await makeMulti(base),
      () => [],
      () => ({ s1: 'a', s2: 'a', s9: 'b' }),
    );
    ws.createSkill('s1', '');
    ws.createSkill('s2', '');
    ws.setAgentsMd('D={{KNOWLEDGE_DIR}}\n{{KNOWLEDGE_LIST}}');
    // s9 は存在しないスキルなので数えない
    expect(ws.renderAgentsMd()).toBe('D=knowledge/\n- `knowledge/a/`(a): スキル s1、s2 が参照する\n- `knowledge/b/`(b): 参照するスキルなし');
    expect(DEFAULT_AGENTS_MD).toContain('{{KNOWLEDGE_LIST}}');
  });

  it('単一構成: スキルは knowledge/、AGENTS.md の {{KNOWLEDGE_DIR}} は絶対パス、一覧はすべてのスキル', () => {
    const base = tmpDir();
    const kd = path.join(base, 'k');
    write(kd, 'x.md', '#');
    const ws = new AgentWorkspace(
      path.join(base, 'data'),
      single(kd),
      () => [],
      () => ({ s1: 'a' }),
    );
    ws.createSkill('s1', '');
    ws.writeSkillFile('s1', 'SKILL.md', 'K={{KNOWLEDGE_DIR}}');
    ws.setAgentsMd('D={{KNOWLEDGE_DIR}}\n{{KNOWLEDGE_LIST}}');
    expect(ws.renderAgentsMd()).toBe(`D=${kd}\n- \`knowledge/\`: すべてのスキルが参照する`);
    const run = path.join(base, 'run');
    ws.prepareRun(run);
    expect(fs.readFileSync(path.join(run, '.github/skills/s1/SKILL.md'), 'utf8')).toBe('K=knowledge/');
    expect(fs.readlinkSync(path.join(run, 'knowledge'))).toBe(kd);
    expect(ws.listSkills()[0]).toMatchObject({ knowledge: null, knowledgeMissing: true });
  });
});

describe('MockRunner(複数構成)', () => {
  it('根拠をナレッジパスで示す(名前が質問に含まれる Markdown、なければ最初のナレッジの最初の Markdown)', async () => {
    const base = tmpDir();
    const bases = await makeMulti(base);
    const input = (prompt: string) => ({
      prompt,
      model: 'm',
      runDir: base,
      outputDir: path.join(base, 'outputs'),
      attachments: [],
      signal: new AbortController().signal,
      onProgress: () => undefined,
      skills: ['s1'],
    });
    const r = await new MockRunner(bases, 0).run(input('q'));
    expect(r.text).toContain('[手順.md](knowledge/a/sys/手順.md)');
    expect(r.text).toContain('"system":"a"');
    expect((await new MockRunner(bases, 0).run(input('b を見て'))).text).toContain('[b.md](knowledge/b/b.md)');
  });
});

describe('スキルの参照ナレッジ API', () => {
  it('保存・解除・検証・スキルの削除で対応を除く', async () => {
    const bases = await makeMulti(tmpDir());
    const t = await setup({ knowledgeBases: bases.list(), knowledgeNested: true });
    const { agent, xsrf } = await login(t.app);
    const put = (name: string, knowledge: unknown) => agent.put(`/api/admin/skills/${name}/knowledge`).set('x-xsrf-token', xsrf).send({ knowledge });
    await agent.post('/api/admin/skills').set('x-xsrf-token', xsrf).send({ name: 'faq' }).expect(201);
    const ok = await put('faq', 'b');
    expect(ok.status).toBe(200);
    expect(ok.body.skills.find((s: { name: string }) => s.name === 'faq')).toMatchObject({ knowledge: 'b', knowledgeMissing: false });
    expect(t.c.settings.get().agent.skillKnowledge).toEqual({ faq: 'b' });
    expect(fs.readFileSync(path.join(t.c.workspace.codexHome, 'skills/faq/SKILL.md'), 'utf8')).toContain('name: faq');
    expect((await put('faq', 'zzz')).status).toBe(400);
    expect((await put('nope', 'a')).status).toBe(400);
    expect((await put('faq', 1)).status).toBe(400);
    // 設定画面の保存(agent セクション)では対応を書き換えない
    t.c.settings.update({ agent: { skillKnowledge: { faq: 'a' }, sandbox: 'read-only' } });
    expect(t.c.settings.get().agent.skillKnowledge).toEqual({ faq: 'b' });
    await put('faq', null).expect(200);
    expect(t.c.settings.get().agent.skillKnowledge).toEqual({});
    await put('faq', 'a').expect(200);
    await agent.delete('/api/admin/skills/faq').set('x-xsrf-token', xsrf).expect(200);
    expect(t.c.settings.get().agent.skillKnowledge).toEqual({});
    const audit = t.c.repos.audit.list(50).map((l: { action: string }) => l.action);
    expect(audit).toContain('skill_knowledge_set');
  });

  it('単一構成では未設定(null)だけを受け付ける', async () => {
    const t = await setup();
    const { agent, xsrf } = await login(t.app);
    const put = (knowledge: unknown) => agent.put('/api/admin/skills/knowledge-search/knowledge').set('x-xsrf-token', xsrf).send({ knowledge });
    expect((await put('default')).status).toBe(400);
    const ok = await put(null);
    expect(ok.status).toBe(200);
    expect(ok.body.skills[0]).toMatchObject({ name: 'knowledge-search', knowledge: null, knowledgeMissing: false });
  });
});
