import path from 'node:path';
import { loadEnv, parseKnowledgeDirs } from '../src/config/env';
import { AppError } from '../src/errors';
import { KnowledgeBases } from '../src/services/knowledge-bases';
import { tmpDir } from './helpers';

const base = '/base';

describe('parseKnowledgeDirs', () => {
  it('従来の指定だけなら名前 default の 1 件(単一構成)にする', () => {
    expect(parseKnowledgeDirs({ KNOWLEDGE_DIR: 'k', ORIGINALS_DIR: 'o' }, base)).toEqual({
      nested: false,
      bases: [{ name: 'default', dir: path.join(base, 'k'), originalsDir: path.join(base, 'o') }],
    });
    expect(parseKnowledgeDirs({}, base)).toEqual({ nested: false, bases: [{ name: 'default', dir: path.join(base, 'knowledge') }] });
  });

  it('名前=パスの並びを登録順に読み、原本を名前で対応付ける(空白・空の項目は無視)', () => {
    const r = parseKnowledgeDirs({ KNOWLEDGE_DIRS: ' system2 = /k/s2 ,, system1=k/s1=x,', ORIGINALS_DIRS: 'system1=/o/s1' }, base);
    expect(r).toEqual({
      nested: true,
      bases: [
        { name: 'system2', dir: '/k/s2' },
        { name: 'system1', dir: path.join(base, 'k/s1=x'), originalsDir: '/o/s1' },
      ],
    });
  });

  it.each([
    [{ KNOWLEDGE_DIRS: 'System1=/k' }, 'KNOWLEDGE_DIRS: ナレッジの名前「System1」'],
    [{ KNOWLEDGE_DIRS: '-a=/k' }, 'ナレッジの名前「-a」'],
    [{ KNOWLEDGE_DIRS: `${'a'.repeat(65)}=/k` }, 'ナレッジの名前'],
    [{ KNOWLEDGE_DIRS: 'a=/k,a=/l' }, 'ナレッジの名前「a」が重複'],
    [{ KNOWLEDGE_DIRS: 'a' }, '「a」は「名前=パス」'],
    [{ KNOWLEDGE_DIRS: 'a= ' }, '「a」のパスが空'],
    [{ KNOWLEDGE_DIRS: ' , ' }, 'KNOWLEDGE_DIRS にナレッジが 1 つもありません'],
    [{ KNOWLEDGE_DIRS: 'a=/k', KNOWLEDGE_DIR: '/k' }, 'KNOWLEDGE_DIRS と KNOWLEDGE_DIR は同時に指定できません'],
    [{ KNOWLEDGE_DIRS: 'a=/k', ORIGINALS_DIR: '/o' }, 'ORIGINALS_DIRS と ORIGINALS_DIR は同時に指定できません'],
    [{ ORIGINALS_DIRS: 'a=/o' }, 'ORIGINALS_DIRS は KNOWLEDGE_DIRS と組で指定します'],
    [{ KNOWLEDGE_DIRS: 'a=/k', ORIGINALS_DIRS: 'b=/o' }, 'ORIGINALS_DIRS: 「b」は KNOWLEDGE_DIRS に登録されていません'],
    [{ KNOWLEDGE_DIRS: 'a=/k', ORIGINALS_DIRS: 'a=/o,a=/p' }, 'ORIGINALS_DIRS: ナレッジの名前「a」が重複'],
  ])('誤り %j を項目を示すエラーにする', (env, message) => {
    expect(() => parseKnowledgeDirs(env, base)).toThrow(message);
  });

  it('空の従来の指定は指定なしとして扱う', () => {
    expect(parseKnowledgeDirs({ KNOWLEDGE_DIRS: 'a=/k', KNOWLEDGE_DIR: '', ORIGINALS_DIR: '' }, base).nested).toBe(true);
    expect(parseKnowledgeDirs({ ORIGINALS_DIRS: '' }, base).nested).toBe(false);
  });

  it('loadEnv が登録されたナレッジを返し、誤りでは起動しない', () => {
    const dir = tmpDir();
    const env = loadEnv({ JWT_SECRET: 'x', KNOWLEDGE_DIRS: 'a=/k/a,b=/k/b', ORIGINALS_DIRS: 'b=/o/b' }, dir);
    expect(env.knowledgeNested).toBe(true);
    expect(env.knowledgeBases).toEqual([
      { name: 'a', dir: '/k/a' },
      { name: 'b', dir: '/k/b', originalsDir: '/o/b' },
    ]);
    expect(() => loadEnv({ JWT_SECRET: 'x', KNOWLEDGE_DIRS: 'A=/k' }, dir)).toThrow('ナレッジの名前');
  });
});

describe('KnowledgeBases', () => {
  const a = { name: 'a', dir: '/k/a' };
  const b = { name: 'b', dir: '/k/b', originalsDir: '/o/b' };
  const nested = new KnowledgeBases([a, b], true);
  const single = new KnowledgeBases([{ name: 'default', dir: '/k' }], false);

  it('登録順の一覧と名前での取得', () => {
    expect(nested.list()).toEqual([a, b]);
    expect(nested.nested).toBe(true);
    expect(nested.get('b')).toBe(b);
    expect(nested.get('c')).toBeUndefined();
  });

  it('複数構成ではナレッジパスの先頭をナレッジの名前とする', () => {
    expect(nested.resolve('b/x/y.md')).toEqual({ base: b, rel: 'x/y.md' });
    expect(nested.resolve('a')).toEqual({ base: a, rel: '' });
    expect(nested.resolve('a/')).toEqual({ base: a, rel: '' });
  });

  it.each(['', '/a/x.md', 'c/x.md', 'c'])('複数構成で未登録・空のナレッジパス %j は NOT_FOUND', (kpath) => {
    expect(() => nested.resolve(kpath)).toThrow(AppError);
    try {
      nested.resolve(kpath);
    } catch (e) {
      expect((e as AppError).code).toBe('NOT_FOUND');
    }
  });

  it('単一構成ではパス全体をナレッジ内の相対パスとする', () => {
    const only = single.list()[0];
    expect(single.resolve('sys/a.md')).toEqual({ base: only, rel: 'sys/a.md' });
    expect(single.resolve('')).toEqual({ base: only, rel: '' });
    expect(single.toKpath(only, 'sys/a.md')).toBe('sys/a.md');
  });

  it('ナレッジ内の相対パスをナレッジパスにする', () => {
    expect(nested.toKpath(b, 'x/y.md')).toBe('b/x/y.md');
    expect(nested.toKpath(b, '')).toBe('b');
  });

  it('単一構成で 1 件以外はエラー', () => {
    expect(() => new KnowledgeBases([a, b], false)).toThrow('単一構成');
    expect(() => new KnowledgeBases([], true)).toThrow('ナレッジが 1 つもありません');
  });
});
