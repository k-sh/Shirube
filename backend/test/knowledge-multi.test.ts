import fs from 'node:fs';
import path from 'node:path';
import type TestAgent from 'supertest/lib/agent';
import { AppError } from '../src/errors';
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
      { name: 'a', dir: ka, originalsDir: oa },
      { name: 'b', dir: kb },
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
