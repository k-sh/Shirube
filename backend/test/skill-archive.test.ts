import JSZip from 'jszip';
import { exportSkills, readSkillArchive } from '../src/services/agent/skill-archive';
import { login, setup, type TestCtx } from './helpers';

type Entry = string | { data: string | Buffer; mode?: number };
/** 名前 → 内容の zip を作る(mode を指定したエントリは UNIX の権限を付ける) */
async function makeZip(entries: Record<string, Entry>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, e] of Object.entries(entries)) {
    if (typeof e === 'string') zip.file(name, e);
    else zip.file(name, e.data, { unixPermissions: e.mode });
  }
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}
const SKILL = (name: string) => `---\nname: ${name}\ndescription: d\n---\n本文\n`;
const skipped = (r: Awaited<ReturnType<typeof readSkillArchive>>) => Object.fromEntries(r.skipped.map((s) => [s.path, s.reason]));
const bad = (p: Promise<unknown>, code: string, message?: string) =>
  expect(p).rejects.toMatchObject({ code, ...(message ? { message: expect.stringContaining(message) } : {}) });

describe('SKILL の zip の書き出し', () => {
  const files = new Map([
    ['AGENTS.md', '指示'],
    ['skills/a/SKILL.md', SKILL('a')],
    ['skills/a/references/x.md', 'x'],
    ['skills/ab/SKILL.md', SKILL('ab')],
  ]);
  const names = async (buf: Buffer) => Object.keys((await JSZip.loadAsync(buf)).files).sort();

  it('すべて: SKILL ごとのフォルダに置き、指示ファイルは含めない', async () => {
    const z = await exportSkills(files);
    expect(await names(z)).toEqual(['a/', 'a/SKILL.md', 'a/references/', 'a/references/x.md', 'ab/', 'ab/SKILL.md']);
    expect(await (await JSZip.loadAsync(z)).file('a/references/x.md')!.async('string')).toBe('x');
  });

  it('1 つ: 名前の前方一致で別の SKILL を含めない。名前の規則違反は 400、ない SKILL は 404', async () => {
    expect(await names(await exportSkills(files, 'a'))).toEqual(['a/', 'a/SKILL.md', 'a/references/', 'a/references/x.md']);
    await bad(exportSkills(files, '../x'), 'VALIDATION');
    await bad(exportSkills(files, 'zz'), 'NOT_FOUND');
    expect(await names(await exportSkills(new Map()))).toEqual([]);
  });
});

describe('SKILL の zip の読み込み', () => {
  it('フォルダごとの SKILL を名前の順に読み、ファイルはパスの順に並べる', async () => {
    const r = await readSkillArchive(
      await makeZip({ 'b/SKILL.md': SKILL('b'), 'a/SKILL.md': SKILL('a'), 'a/references/z.md': 'z', 'a/references/y.md': 'y' }),
      'skills.zip',
    );
    expect(r.skills.map((s) => s.name)).toEqual(['a', 'b']);
    expect(r.skills[0].files.map((f) => f.path)).toEqual(['SKILL.md', 'references/y.md', 'references/z.md']);
    expect(r.skipped).toEqual([]);
  });

  it('ほかの構成のパス(.claude/skills/…)も、SKILL.md のあるフォルダを SKILL にする。内側の SKILL.md は外側のファイル', async () => {
    const r = await readSkillArchive(
      await makeZip({ '.claude/skills/faq/SKILL.md': SKILL('faq'), '.claude/skills/faq/sub/SKILL.md': 'x', 'CLAUDE.md': '指示' }),
      'a.zip',
    );
    expect(r.skills).toEqual([
      {
        name: 'faq',
        files: [
          { path: 'SKILL.md', content: SKILL('faq') },
          { path: 'sub/SKILL.md', content: 'x' },
        ],
      },
    ]);
    expect(skipped(r)).toEqual({ 'CLAUDE.md': 'SKILL のフォルダの外です' });
  });

  it('一番上に SKILL.md があれば、フロントマターの name、なければ zip のファイル名を SKILL の名前にする', async () => {
    const a = await readSkillArchive(await makeZip({ 'SKILL.md': `---\nname: "from-meta"\n---\n`, 'r/x.md': 'x' }), 'file.zip');
    expect(a.skills.map((s) => s.name)).toEqual(['from-meta']);
    const b = await readSkillArchive(await makeZip({ 'SKILL.md': '# 見出しだけ' }), 'my-skill.ZIP');
    expect(b.skills.map((s) => s.name)).toEqual(['my-skill']);
    const c = await readSkillArchive(await makeZip({ 'SKILL.md': '---\ndescription: d\n---\n' }), 'by-file.zip');
    expect(c.skills.map((s) => s.name)).toEqual(['by-file']);
  });

  it('取り込まないファイルを理由とともに返す', async () => {
    const r = await readSkillArchive(
      await makeZip({
        'a/SKILL.md': SKILL('a'),
        'a/ok.md': '\uFEFFbom',
        'a/.hidden/x.md': 'h',
        'a/.env': 'h',
        'a/img.png': { data: Buffer.from([137, 80, 0, 71]) },
        'a/latin.txt': { data: Buffer.from([0xff, 0xfe, 0xfd]) },
        'a/big.md': 'x'.repeat(1024 * 1024 + 1),
        'a/link': { data: 'SKILL.md', mode: 0o120777 },
        'a/exec.sh': { data: 'echo', mode: 0o100755 },
        '__MACOSX/a/._SKILL.md': 'x',
        'a/.DS_Store': 'x',
        'a/Thumbs.db': 'x',
        '../evil.md': 'x',
        'a/../b.md': 'x',
        '/abs.md': 'x',
        'a\\win.md': 'x',
        'readme.md': 'x',
      }),
      'a.zip',
    );
    expect(r.skills[0].files.map((f) => f.path)).toEqual(['SKILL.md', 'exec.sh', 'ok.md']);
    expect(r.skills[0].files.find((f) => f.path === 'ok.md')!.content).toBe('bom');
    expect(skipped(r)).toEqual({
      '/abs.md': '不正なパスです',
      'evil.md': 'SKILL のフォルダの外です', // JSZip は .. を取り除いて読む
      'b.md': 'SKILL のフォルダの外です',
      'a\\win.md': '不正なパスです',
      '__MACOSX/a/._SKILL.md': '不要なファイルです',
      'a/.DS_Store': '不要なファイルです',
      'a/Thumbs.db': '不要なファイルです',
      'a/.hidden/x.md': '隠しファイルです',
      'a/.env': '隠しファイルです',
      'a/big.md': '1MB を超えています',
      'a/img.png': 'テキストではありません',
      'a/latin.txt': 'テキストではありません',
      'a/link': 'リンクです',
      'readme.md': 'SKILL のフォルダの外です',
    });
  });

  it('SKILL ごと除く: 名前の規則違反・同じ名前・SKILL.md を読めない・ファイルが多すぎる', async () => {
    const many: Record<string, string> = { 'many/SKILL.md': SKILL('many') };
    for (let i = 0; i < 100; i++) many[`many/f${i}.md`] = 'x';
    const r = await readSkillArchive(
      await makeZip({
        'ok/SKILL.md': SKILL('ok'),
        'Bad Name/SKILL.md': SKILL('x'),
        'a/ok/SKILL.md': SKILL('ok'),
        'bin/SKILL.md': { data: Buffer.from([0, 1]) } as unknown as string,
        'bin/x.md': 'x',
        ...many,
      }),
      'a.zip',
    );
    expect(r.skills.map((s) => s.name)).toEqual(['ok']);
    expect(skipped(r)).toEqual({
      'Bad Name/': 'SKILL の名前が規則に合いません',
      'a/ok/': '同じ名前の SKILL が既にあります',
      'bin/': 'SKILL.md を読めません',
      'many/': 'ファイルが 100 個を超えています',
    });
    expect(r.skills[0].files).toEqual([{ path: 'SKILL.md', content: SKILL('ok') }]);
    const top = await readSkillArchive(await makeZip({ 'SKILL.md': '---\nname: Bad_Name\n---\n' }), 'x.zip').catch((e) => e);
    expect(top).toMatchObject({ code: 'VALIDATION', message: expect.stringContaining('取り込める SKILL がありません') });
  });

  it('上限: zip でない・SKILL がない・エントリ数・1 つの大きさ・展開後の合計・5MB は拒否する', async () => {
    await bad(readSkillArchive(Buffer.from('zip ではない'), 'x.zip'), 'VALIDATION', 'zip ファイルとして読めません');
    await bad(readSkillArchive(await makeZip({ 'readme.md': 'x' }), 'x.zip'), 'VALIDATION', '取り込める SKILL がありません');
    const entries: Record<string, string> = { 'a/SKILL.md': SKILL('a') };
    for (let i = 0; i < 2000; i++) entries[`a/f${i}.md`] = '';
    await bad(readSkillArchive(await makeZip(entries), 'x.zip'), 'TOO_LARGE');
    const chunk = 'x'.repeat(900 * 1024);
    await bad(readSkillArchive(await makeZip({ 'a/SKILL.md': chunk, 'a/b.md': chunk }), 'x.zip'), 'TOO_LARGE');
    await bad(readSkillArchive(Buffer.alloc(5 * 1024 * 1024 + 1), 'x.zip'), 'TOO_LARGE');
    // 合計の範囲内なら 1MB ちょうどのファイルも取り込める
    const ok = await readSkillArchive(await makeZip({ 'a/SKILL.md': SKILL('a'), 'a/one.md': 'x'.repeat(1024 * 1024) }), 'x.zip');
    expect(ok.skills[0].files).toHaveLength(2);
  });
});

describe('SKILL の zip の API', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const upload = (agent: typeof a.agent, buf: Buffer | null, name = 'テスト.zip') => {
    const r = agent.post('/api/admin/agent-config/import').set('x-xsrf-token', a.xsrf);
    return buf ? r.attach('file', buf, Buffer.from(name, 'utf8').toString('latin1')) : r.field('x', 'y');
  };

  it('書き出し: 保存済みの SKILL を zip で返し、監査ログに残す。ない SKILL は 404、名前の違反は 400', async () => {
    const all = await a.agent.get('/api/admin/agent-config/export').responseType('blob').expect(200);
    expect(all.headers['content-type']).toBe('application/zip');
    expect(all.headers['content-disposition']).toBe('attachment; filename="skills.zip"');
    expect(Object.keys((await JSZip.loadAsync(all.body)).files)).toContain('knowledge-search/SKILL.md');
    const one = await a.agent.get('/api/admin/agent-config/export?skill=knowledge-search').responseType('blob').expect(200);
    expect(one.headers['content-disposition']).toBe('attachment; filename="knowledge-search.zip"');
    expect((await a.agent.get('/api/admin/agent-config/export?skill=nope')).status).toBe(404);
    expect((await a.agent.get('/api/admin/agent-config/export?skill=Bad..')).status).toBe(400);
    const log = t.c.repos.audit.list(10).filter((e) => e.action === 'agent_config_exported');
    expect(log.map((e) => JSON.parse(e.detail as string))).toEqual([{ skill: 'knowledge-search' }, {}]);
  });

  it('読み込み: zip の SKILL を返すだけで、保存済みの設定・版・監査ログを変えない', async () => {
    const versions = t.c.agentHistory.list(100, 0).total;
    const files = [...t.c.workspace.readConfigFiles().entries()];
    const audit = t.c.repos.audit.list(1000).length;
    const r = await upload(a.agent, await makeZip({ 'SKILL.md': '# 名前なし', 'r/x.md': 'x' }), 'my-skill.zip').expect(200);
    expect(r.body).toEqual({
      skills: [
        {
          name: 'my-skill',
          files: [
            { path: 'SKILL.md', content: '# 名前なし' },
            { path: 'r/x.md', content: 'x' },
          ],
        },
      ],
      skipped: [],
    });
    expect(t.c.agentHistory.list(100, 0).total).toBe(versions);
    expect([...t.c.workspace.readConfigFiles().entries()]).toEqual(files);
    expect(t.c.repos.audit.list(1000).length).toBe(audit);
  });

  it('読み込み: ファイルなし・zip でない・SKILL なしは 400、5MB 超は 413', async () => {
    expect((await upload(a.agent, null)).body.error.code).toBe('VALIDATION');
    expect((await upload(a.agent, Buffer.from('zip ではない'))).body.error.message).toContain('zip ファイルとして読めません');
    expect((await upload(a.agent, await makeZip({ 'x.md': 'x' }))).body.error.message).toContain('取り込める SKILL がありません');
    expect((await upload(a.agent, Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
  });

  it('管理者以外は 403、未ログインは 401', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const u = await login(t.app, 'bob', 'password1');
    const zip = await makeZip({ 'SKILL.md': 'x' });
    expect((await u.agent.get('/api/admin/agent-config/export')).status).toBe(403);
    expect((await u.agent.post('/api/admin/agent-config/import').set('x-xsrf-token', u.xsrf).attach('file', zip, 'a.zip')).status).toBe(403);
    const anon = await login(t.app, '');
    expect((await anon.agent.get('/api/admin/agent-config/export')).status).toBe(401);
    expect((await anon.agent.post('/api/admin/agent-config/import').set('x-xsrf-token', anon.xsrf).attach('file', zip, 'a.zip')).status).toBe(401);
  });
});
