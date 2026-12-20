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
  return new KnowledgeBases([
    { index: 1, name: 'a', dir: ka, originalsDir: oa },
    { index: 2, name: 'b', dir: kb },
  ]);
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
    const ks = new KnowledgeService(new KnowledgeBases(k.bases.list()), undefined, () => [{ type: 'dir', value: 'b/sub', format: 'json' }]);
    expect(ks.list('b/sub')[0]).toMatchObject({ kind: 'text', format: 'json' });
  });
});

describe('ナレッジ API(複数構成)', () => {
  let agent: TestAgent;
  let bases: KnowledgeBases;
  beforeAll(async () => {
    bases = await makeMulti(tmpDir());
    const t = await setup({ knowledgeBases: bases.list() });
    agent = (await login(t.app)).agent;
  });

  it('画面への提供: /api/config の knowledge と /api/admin/system の knowledgeBases', async () => {
    expect((await agent.get('/api/config')).body.knowledge).toEqual({ names: ['a', 'b'] });
    expect((await agent.get('/api/admin/system')).body.knowledgeBases).toEqual([
      {
        index: 1,
        name: 'a',
        nameVar: 'KNOWLEDGE_NAME1',
        dir: bases.get('a')!.dir,
        dirVar: 'KNOWLEDGE_DIR1',
        originalsDir: bases.get('a')!.originalsDir,
        originalsVar: 'ORIGINALS_DIR1',
        placeholder: '{{KNOWLEDGE_DIR1}}',
        workspacePath: 'knowledge/a/',
      },
      {
        index: 2,
        name: 'b',
        nameVar: 'KNOWLEDGE_NAME2',
        dir: bases.get('b')!.dir,
        dirVar: 'KNOWLEDGE_DIR2',
        originalsDir: null,
        originalsVar: 'ORIGINALS_DIR2',
        placeholder: '{{KNOWLEDGE_DIR2}}',
        workspacePath: 'knowledge/b/',
      },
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

  it('ディレクトリの絞り込みは、ナレッジ内の相対パスとナレッジパスのどちらで書いても一致する', async () => {
    const paths = async (dir: string, dirRegex = false): Promise<string[]> =>
      (await agent.get('/api/knowledge/search').query({ kb: 'a', q: 'E100', dir, dirRegex: dirRegex ? '1' : '0' })).body.files.map(
        (f: { path: string }) => f.path,
      );
    expect(await paths('sys')).toEqual(['a/sys/手順.md', 'a/sys/障害.md']);
    expect(await paths('a/sys')).toEqual(['a/sys/手順.md', 'a/sys/障害.md']);
    expect(await paths('^a/sys$', true)).toEqual(['a/sys/手順.md', 'a/sys/障害.md']);
    expect(await paths('b/sub')).toEqual([]);
  });

  it('検索の kb がない・未登録なら 400 / 404', async () => {
    const none = await agent.get('/api/knowledge/search').query({ q: 'E100' });
    expect(none.status).toBe(400);
    expect(none.body.error.details).toEqual([expect.objectContaining({ path: 'kb' })]);
    expect((await agent.get('/api/knowledge/search').query({ kb: 'c', q: 'E100' })).status).toBe(404);
    // 名前としてだけ受け付ける
    expect((await agent.get('/api/knowledge/search').query({ kb: 'a/sys', q: 'E100' })).status).toBe(404);
    expect((await agent.get('/api/knowledge/search').query({ kb: 'a/', q: 'E100' })).status).toBe(404);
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

  it('absoluteMounts はナレッジの名前を前に付け、実パスも含める', () => {
    const dir = tmpDir();
    expect(absoluteMounts(single(dir))).toEqual([
      { dir, kpath: 'default' },
      { dir: fs.realpathSync(dir), kpath: 'default' },
    ]);
    expect(absoluteMounts(single(path.join(dir, 'none')))).toEqual([{ dir: path.join(dir, 'none'), kpath: 'default' }]);
    expect(absoluteMounts(bases).map((m) => m.kpath)).toEqual(['a', 'a', 'b', 'b']);
  });
});

describe('AgentWorkspace(複数構成)', () => {
  it('思考の過程から取り除くパス: 作業ディレクトリとナレッジディレクトリ(実体のパスを含む)', async () => {
    const base = tmpDir();
    const bases = await makeMulti(base);
    // ナレッジ b はリンク経由の指定(実体のパスも置き換える)
    fs.symlinkSync(path.join(base, 'k-b'), path.join(base, 'link-b'), 'dir');
    const list = [bases.list()[0], { ...bases.list()[1], dir: path.join(base, 'link-b') }, { index: 3, name: 'gone', dir: path.join(base, 'none') }];
    const ws = new AgentWorkspace(path.join(base, 'data'), new KnowledgeBases(list));
    const run = path.join(base, 'run');
    fs.mkdirSync(run);
    const masks = ws.pathMasks(run);
    expect(masks).toEqual(
      expect.arrayContaining([
        { from: run, to: '.' },
        { from: path.join(base, 'k-a'), to: './knowledge/a/' },
        { from: path.join(base, 'link-b'), to: './knowledge/b/' },
        { from: fs.realpathSync(path.join(base, 'k-b')), to: './knowledge/b/' },
        { from: path.join(base, 'none'), to: './knowledge/gone/' },
        { from: ws.codexHome, to: '$CODEX_HOME' },
        { from: ws.homeDir, to: '~' },
      ]),
    );
  });

  it('作業ディレクトリに knowledge/<名前> のリンクを置く(存在しないナレッジは置かない)', async () => {
    const base = tmpDir();
    const bases = await makeMulti(base);
    const withMissing = new KnowledgeBases([...bases.list(), { index: 3, name: 'gone', dir: path.join(base, 'none') }]);
    const ws = new AgentWorkspace(path.join(base, 'data'), withMissing);
    const run = path.join(base, 'run');
    ws.prepareRun(run);
    expect(fs.lstatSync(path.join(run, 'knowledge')).isDirectory()).toBe(true);
    expect(fs.readlinkSync(path.join(run, 'knowledge/a'))).toBe(path.join(base, 'k-a'));
    expect(fs.readlinkSync(path.join(run, 'knowledge/b'))).toBe(path.join(base, 'k-b'));
    expect(fs.existsSync(path.join(run, 'knowledge/gone'))).toBe(false);
  });

  it('プレビュー: 複数構成の置き換えと渡す・渡さない SKILL、未設定の番号は残して添える', async () => {
    const base = tmpDir();
    const ws = new AgentWorkspace(path.join(base, 'data'), await makeMulti(base), () => ['sys1']);
    ws.createSkill('s1', 's1');
    ws.writeSkillFile('s1', 'SKILL.md', 'K={{KNOWLEDGE_DIR2}}');
    ws.createSkill('s2', 's2');
    fs.writeFileSync(path.join(ws.skillsDir, 's2', 'SKILL.md'), '{{KNOWLEDGE_DIR9}}');
    const before = [...ws.readConfigFiles()].join('|');
    expect(ws.preview('AGENTS.md', 'A={{KNOWLEDGE_DIR1}} S={{SYSTEMS}} X={{KNOWLEDGE_DIR7}}\n{{KNOWLEDGE_LIST}}')).toEqual({
      content:
        'A=knowledge/a/ S=sys1 X={{KNOWLEDGE_DIR7}}\n- `knowledge/a/`(a、KNOWLEDGE_DIR1): 参照するスキルなし\n- `knowledge/b/`(b、KNOWLEDGE_DIR2): スキル s1 が参照する',
      missingVars: ['KNOWLEDGE_DIR7'],
      skills: { passed: ['s1'], skipped: ['s2'] },
    });
    expect(ws.preview('skills/new/refs/a.md', '{{OUTPUT_DIR}} {{KNOWLEDGE_LIST}}')).toEqual({
      content: 'outputs/ {{KNOWLEDGE_LIST}}',
      missingVars: [],
    });
    for (const bad of ['README.md', 'skills/s1', 'skills/s1/', 'skills/Bad/SKILL.md', 'x/s1/SKILL.md']) {
      expect(() => ws.preview(bad, '')).toThrow(expect.objectContaining({ code: 'BAD_PATH' }));
    }
    expect([...ws.readConfigFiles()].join('|')).toBe(before);
  });

  it('AGENTS.md とスキルの {{KNOWLEDGE_DIR<番号>}} を同じ値に置き換え、参照するナレッジを返す', async () => {
    const base = tmpDir();
    const ws = new AgentWorkspace(path.join(base, 'data'), await makeMulti(base));
    ws.createSkill('s1', 's1');
    ws.writeSkillFile('s1', 'SKILL.md', 'K={{KNOWLEDGE_DIR}}');
    ws.writeSkillFile('s1', 'refs/howto.md', 'rg x {{KNOWLEDGE_DIR2}} {{KNOWLEDGE_DIR1}} {{OUTPUT_DIR}}');
    ws.writeSkillFile('s1', 'bin.dat', 'A\u0000{{KNOWLEDGE_DIR2}}');
    ws.createSkill('s2', 's2');
    ws.writeSkillFile('s2', 'SKILL.md', 'K={{KNOWLEDGE_DIR2}}');
    ws.createSkill('s3', 's3');
    ws.setAgentsMd('D={{KNOWLEDGE_DIR}} E={{KNOWLEDGE_DIR2}}\n{{KNOWLEDGE_LIST}}');
    const run = path.join(base, 'run');
    ws.prepareRun(run);
    const read = (rel: string): string => fs.readFileSync(path.join(run, '.agents/skills', rel), 'utf8');
    expect(read('s1/SKILL.md')).toBe('K=knowledge/a/');
    expect(read('s1/refs/howto.md')).toBe('rg x knowledge/b/ knowledge/a/ outputs/');
    expect(read('s1/bin.dat')).toBe('A\u0000{{KNOWLEDGE_DIR2}}');
    expect(read('s2/SKILL.md')).toBe('K=knowledge/b/');
    expect(fs.readFileSync(path.join(run, 'AGENTS.md'), 'utf8')).toBe(
      'D=knowledge/a/ E=knowledge/b/\n- `knowledge/a/`(a、KNOWLEDGE_DIR1): スキル s1 が参照する\n- `knowledge/b/`(b、KNOWLEDGE_DIR2): スキル s1、s2 が参照する',
    );
    expect(ws.listSkills().map(({ name, knowledge, missingVars }) => ({ name, knowledge, missingVars }))).toEqual([
      {
        name: 's1',
        knowledge: [
          { variable: 'KNOWLEDGE_DIR1', name: 'a' },
          { variable: 'KNOWLEDGE_DIR2', name: 'b' },
        ],
        missingVars: [],
      },
      { name: 's2', knowledge: [{ variable: 'KNOWLEDGE_DIR2', name: 'b' }], missingVars: [] },
      { name: 's3', knowledge: [], missingVars: [] },
    ]);
    expect(DEFAULT_AGENTS_MD).toContain('{{KNOWLEDGE_LIST}}');
  });

  it('設定されていない番号のプレースホルダは保存できない', async () => {
    const base = tmpDir();
    const ws = new AgentWorkspace(path.join(base, 'data'), await makeMulti(base));
    ws.createSkill('s1', '');
    for (const text of ['{{KNOWLEDGE_DIR3}}', '{{KNOWLEDGE_DIR0}}', '{{KNOWLEDGE_DIR01}}', '{{KNOWLEDGE_DIR100}}']) {
      expect(codeOf(() => ws.setAgentsMd(text))).toBe('VALIDATION');
      expect(codeOf(() => ws.writeSkillFile('s1', 'SKILL.md', text))).toBe('VALIDATION');
    }
    expect(() => ws.setAgentsMd('{{KNOWLEDGE_DIR3}} {{KNOWLEDGE_DIR9}} {{KNOWLEDGE_DIR3}}')).toThrow(
      '設定されていない環境変数のプレースホルダがあります: KNOWLEDGE_DIR3、KNOWLEDGE_DIR9',
    );
    expect(ws.missingVars('{{KNOWLEDGE_DIR}} {{KNOWLEDGE_DIR2}} {{KNOWLEDGE_DIR_X}}')).toEqual([]);
    expect(ws.listSkillFiles('s1')).toEqual(['SKILL.md']);
    expect(ws.readSkillFile('s1', 'SKILL.md')).not.toContain('KNOWLEDGE_DIR3');
  });

  it('保存済みの設定されていない番号: スキルは渡さず、AGENTS.md は回答をエラーにする', async () => {
    const base = tmpDir();
    const data = path.join(base, 'data');
    const bases = await makeMulti(base);
    const ws = new AgentWorkspace(data, bases);
    ws.seedDefaults();
    ws.createSkill('ok', '');
    ws.createSkill('ng', '');
    ws.writeSkillFile('ng', 'SKILL.md', '{{KNOWLEDGE_DIR2}}');
    ws.writeSkillFile('ng', 'refs/x.md', '{{KNOWLEDGE_DIR}}');
    ws.setAgentsMd('{{KNOWLEDGE_DIR2}}\n{{KNOWLEDGE_LIST}}');
    // 環境変数から番号 2 を外した
    const ws1 = new AgentWorkspace(data, new KnowledgeBases([bases.list()[0]]));
    expect(ws1.listSkills().find((s) => s.name === 'ng')).toMatchObject({
      knowledge: [{ variable: 'KNOWLEDGE_DIR1', name: 'a' }],
      missingVars: ['KNOWLEDGE_DIR2'],
    });
    expect(ws1.usableSkills().map((s) => s.name)).toEqual(['ok']);
    expect(() => ws1.prepareRun(path.join(base, 'run'))).toThrow('AGENTS.md に設定されていない環境変数(KNOWLEDGE_DIR2)のプレースホルダがあります');
    fs.writeFileSync(ws1.agentsMdPath, '{{KNOWLEDGE_LIST}}');
    const run = path.join(base, 'run2');
    ws1.prepareRun(run);
    expect(fs.existsSync(path.join(run, '.agents/skills/ng'))).toBe(false);
    expect(fs.existsSync(path.join(run, '.agents/skills/ok'))).toBe(true);
    // 渡さないスキルは参照するスキルにも数えない
    expect(fs.readFileSync(path.join(run, 'AGENTS.md'), 'utf8')).toBe('- `knowledge/a/`(a、KNOWLEDGE_DIR1): 参照するスキルなし');
  });

  it('サンプルスキルは、登録されたすべてのナレッジの {{KNOWLEDGE_DIR<番号>}} を並べて調べる。廃止した {{KNOWLEDGE_ROOT}} は置き換えない', async () => {
    const base = tmpDir();
    const bases = await makeMulti(base);
    const ws = new AgentWorkspace(path.join(base, 'data'), new KnowledgeBases([{ ...bases.list()[1], index: 5 }]));
    ws.seedDefaults();
    expect(ws.readSkillFile('knowledge-search', 'SKILL.md')).toContain('"<キーワード>" {{KNOWLEDGE_DIR5}}`');
    expect(ws.listSkills()[0]).toMatchObject({ knowledge: [{ variable: 'KNOWLEDGE_DIR5', name: 'b' }], missingVars: [] });
    expect(ws.renderPlaceholders('rg x {{KNOWLEDGE_ROOT}}')).toBe('rg x {{KNOWLEDGE_ROOT}}');
    // 番号なしは 1 なので、番号 1 がなければ未設定。置き換えでは未設定の番号をそのまま残す
    expect(ws.missingVars('{{KNOWLEDGE_DIR}}')).toEqual(['KNOWLEDGE_DIR1']);
    expect(ws.renderPlaceholders('{{KNOWLEDGE_DIR}} {{KNOWLEDGE_DIR5}}')).toBe('{{KNOWLEDGE_DIR}} knowledge/b/');
    const ws1 = new AgentWorkspace(path.join(base, 'data1'), bases);
    ws1.seedDefaults();
    ws1.createSkill('s2', '');
    ws1.writeSkillFile('s2', 'SKILL.md', '{{KNOWLEDGE_DIR1}} {{KNOWLEDGE_DIR2}}');
    expect(ws1.listSkills().map((s) => s.knowledge.map((k) => k.name))).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
    ws1.setAgentsMd('{{KNOWLEDGE_LIST}}');
    const run = path.join(base, 'run');
    expect(ws1.prepareRun(run).skills).toEqual(['knowledge-search', 's2']);
    expect(fs.readFileSync(path.join(run, 'AGENTS.md'), 'utf8')).toBe(
      '- `knowledge/a/`(a、KNOWLEDGE_DIR1): スキル knowledge-search、s2 が参照する\n- `knowledge/b/`(b、KNOWLEDGE_DIR2): スキル knowledge-search、s2 が参照する',
    );
    expect(fs.readFileSync(path.join(run, '.agents/skills/knowledge-search/SKILL.md'), 'utf8')).toContain(
      'rg -L -n -i --max-count 20 "<キーワード>" knowledge/',
    );
  });

  it('起動時の警告: 未設定の番号を含む AGENTS.md・スキル', async () => {
    const base = tmpDir();
    const data = path.join(base, 'data');
    const bases = await makeMulti(base);
    const ws = new AgentWorkspace(data, bases);
    ws.createSkill('ng', '');
    ws.writeSkillFile('ng', 'SKILL.md', '{{KNOWLEDGE_DIR2}}');
    expect(ws.placeholderWarnings()).toEqual([]);
    ws.setAgentsMd('{{KNOWLEDGE_DIR2}}');
    const ws1 = new AgentWorkspace(data, new KnowledgeBases([bases.list()[0]]));
    expect(ws1.placeholderWarnings()).toEqual([
      'AGENTS.md に設定されていない環境変数(KNOWLEDGE_DIR2)のプレースホルダがあります。直すまで質問に回答できません',
      'スキル ng に設定されていない環境変数(KNOWLEDGE_DIR2)のプレースホルダがあるため、AI に渡しません',
    ]);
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
    expect(r.text).toContain('"system":"sys"');
    expect((await new MockRunner(bases, 0).run(input('b を見て'))).text).toContain('[b.md](knowledge/b/b.md)');
  });
});

describe('管理 API(プレースホルダ)', () => {
  it('AGENTS.md の自動生成: 番号のスキル・すべてのスキルを書き、未設定の番号のスキルを除く', async () => {
    const bases = await makeMulti(tmpDir());
    const t = await setup({ knowledgeBases: bases.list() });
    const { agent } = await login(t.app);
    t.c.workspace.createSkill('b-search', 'b を調べる {{X}}');
    t.c.workspace.writeSkillFile('b-search', 'refs/x.md', '{{KNOWLEDGE_DIR2}}');
    t.c.workspace.createSkill('plain', 'p');
    fs.mkdirSync(path.join(t.c.workspace.skillsDir, 'ng'));
    fs.writeFileSync(path.join(t.c.workspace.skillsDir, 'ng', 'SKILL.md'), '{{KNOWLEDGE_DIR5}}');
    t.c.settings.update({ app: { systems: ['a', 'b'] } });
    const { content } = (await agent.get('/api/admin/agents-md/generated')).body;
    expect(content).toContain('- `b-search`: b を調べる \uFF5B\uFF5BX\uFF5D\uFF5D(調べるナレッジ: `{{KNOWLEDGE_DIR2}}`(b))');
    expect(content).not.toContain('`ng`');
    // プレースホルダのないスキルは、{{KNOWLEDGE_LIST}} と同じく、どのナレッジの参照にも数えない
    expect(content).toContain('- `plain`: p(調べるナレッジ: 指定なし(スキルのファイルにナレッジのプレースホルダがありません))');
    expect(content).toContain('"agent":"b-search"');
    expect(content).toContain('"options":["a","b","どちらも調べる"]');
    expect(t.c.workspace.missingVars(content)).toEqual([]);
  });

  it('未設定の番号の保存は 400、agents-md は missingVars を返す', async () => {
    const bases = await makeMulti(tmpDir());
    const t = await setup({ knowledgeBases: bases.list() });
    const { agent, xsrf } = await login(t.app);
    const bad = await agent.put('/api/admin/agents-md').set('x-xsrf-token', xsrf).send({ content: 'x {{KNOWLEDGE_DIR3}}' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toContain('KNOWLEDGE_DIR3');
    const badSkill = await agent
      .put('/api/admin/skills/knowledge-search/files')
      .query({ path: 'SKILL.md' })
      .set('x-xsrf-token', xsrf)
      .send({ content: '{{KNOWLEDGE_DIR4}}' });
    expect(badSkill.status).toBe(400);
    expect((await agent.get('/api/admin/agents-md')).body.missingVars).toEqual([]);
    fs.writeFileSync(t.c.workspace.agentsMdPath, '{{KNOWLEDGE_DIR7}}');
    expect((await agent.get('/api/admin/agents-md')).body).toEqual({ content: '{{KNOWLEDGE_DIR7}}', missingVars: ['KNOWLEDGE_DIR7'] });
    const skills = (await agent.get('/api/admin/skills')).body.skills;
    expect(skills[0]).toMatchObject({
      name: 'knowledge-search',
      knowledge: [
        { variable: 'KNOWLEDGE_DIR1', name: 'a' },
        { variable: 'KNOWLEDGE_DIR2', name: 'b' },
      ],
      missingVars: [],
    });
    // 廃止した参照ナレッジの API
    expect((await agent.put('/api/admin/skills/knowledge-search/knowledge').set('x-xsrf-token', xsrf).send({ knowledge: 'a' })).status).toBe(404);
  });

  it('保存済みの設定の skillKnowledge は読み込みで捨てる', async () => {
    const t = await setup();
    t.c.settings.update({ agent: { skillKnowledge: { faq: 'a' }, sandbox: 'read-only' } });
    expect(t.c.settings.get().agent).not.toHaveProperty('skillKnowledge');
  });
});

describe('migrateKnowledgeRoot(廃止した {{KNOWLEDGE_ROOT}} の書き換え)', () => {
  it('AGENTS.md とスキルの文字ファイルを、すべての {{KNOWLEDGE_DIR<番号>}} に書き換える', async () => {
    const base = tmpDir();
    const ws = new AgentWorkspace(path.join(base, 'data'), await makeMulti(base));
    ws.seedDefaults();
    expect(ws.migrateKnowledgeRoot()).toEqual([]);
    const all = (ws.readSkillFile('knowledge-search', 'SKILL.md').match(/\{\{KNOWLEDGE_DIR\d+\}\}/g) ?? []).filter((v, i, a) => a.indexOf(v) === i).join(' ');
    expect(all).toContain('{{KNOWLEDGE_DIR');
    fs.writeFileSync(ws.agentsMdPath, 'a {{KNOWLEDGE_ROOT}}\nb `{{KNOWLEDGE_ROOT}}`, c {{KNOWLEDGE_ROOT}}x.md');
    ws.createSkill('m', '');
    ws.writeSkillFile('m', 'SKILL.md', 'rg "k" {{KNOWLEDGE_ROOT}}');
    ws.writeSkillFile('m', 'refs/r.md', 'なし');
    const bin = path.join(ws.skillsDir, 'm', 'refs', 'bin.md');
    fs.writeFileSync(bin, Buffer.from([0x7b, 0x00, 0x7d]));
    const big = path.join(ws.skillsDir, 'm', 'refs', 'big.md');
    fs.writeFileSync(big, '{{KNOWLEDGE_ROOT}}' + 'x'.repeat(2_000_000));
    expect(ws.migrateKnowledgeRoot()).toEqual(['AGENTS.md', 'skills/m/SKILL.md']);
    const first = all.split(' ')[0];
    expect(fs.readFileSync(ws.agentsMdPath, 'utf8')).toBe(`a ${all}\nb \`${all}\`, c ${first}x.md`);
    expect(ws.readSkillFile('m', 'SKILL.md')).toBe(`rg "k" ${all}`);
    expect(fs.readFileSync(big, 'utf8').startsWith('{{KNOWLEDGE_ROOT}}')).toBe(true);
    expect(ws.migrateKnowledgeRoot()).toEqual([]);
    // AGENTS.md がなくても落ちない
    fs.rmSync(ws.agentsMdPath);
    expect(ws.migrateKnowledgeRoot()).toEqual([]);
  });
});
