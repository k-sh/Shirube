import path from 'node:path';
import { loadEnv, parseKnowledgeDirs } from '../src/config/env';
import { AppError } from '../src/errors';
import { KnowledgeBases } from '../src/services/knowledge-bases';
import { tmpDir } from './helpers';

const base = '/base';

describe('parseKnowledgeDirs', () => {
  it('従来の指定だけなら番号 1・名前 default の 1 件(単一構成)にする', () => {
    expect(parseKnowledgeDirs({ KNOWLEDGE_DIR: 'k', ORIGINALS_DIR: 'o' }, base)).toEqual({
      nested: false,
      bases: [{ index: 1, name: 'default', dir: path.join(base, 'k'), originalsDir: path.join(base, 'o') }],
    });
    expect(parseKnowledgeDirs({}, base)).toEqual({ nested: false, bases: [{ index: 1, name: 'default', dir: path.join(base, 'knowledge') }] });
  });

  it('番号付きの指定を番号の小さい順に読み、原本を番号で対応付ける(番号の飛び・前後の空白・空の値は指定なし)', () => {
    const r = parseKnowledgeDirs(
      {
        KNOWLEDGE_DIR10: ' /k/s10 ',
        KNOWLEDGE_NAME10: ' system10 ',
        KNOWLEDGE_DIR2: 'k/s2',
        KNOWLEDGE_NAME2: 'system2',
        ORIGINALS_DIR2: '/o/s2',
        KNOWLEDGE_DIR3: '',
        KNOWLEDGE_NAME3: ' ',
        KNOWLEDGE_DIR: '',
        ORIGINALS_DIR: '',
        OTHER1: 'x',
      },
      base,
    );
    expect(r).toEqual({
      nested: true,
      bases: [
        { index: 2, name: 'system2', dir: path.join(base, 'k/s2'), originalsDir: '/o/s2' },
        { index: 10, name: 'system10', dir: '/k/s10' },
      ],
    });
  });

  it('番号付きのナレッジが 1 つでも複数構成にする', () => {
    expect(parseKnowledgeDirs({ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a' }, base)).toEqual({ nested: true, bases: [{ index: 1, name: 'a', dir: '/k' }] });
  });

  it.each([
    [{ KNOWLEDGE_DIR0: '/k', KNOWLEDGE_NAME0: 'a' }, 'KNOWLEDGE_DIR0: 番号は 1〜99'],
    [{ KNOWLEDGE_DIR01: '/k' }, 'KNOWLEDGE_DIR01: 番号は 1〜99'],
    [{ KNOWLEDGE_NAME100: 'a' }, 'KNOWLEDGE_NAME100: 番号は 1〜99'],
    [{ KNOWLEDGE_DIR1: '/k' }, 'KNOWLEDGE_DIR1: ナレッジの名前を KNOWLEDGE_NAME1 で指定してください'],
    [{ KNOWLEDGE_NAME1: 'a' }, 'KNOWLEDGE_NAME1: 対応する KNOWLEDGE_DIR1 が指定されていません'],
    [{ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a', ORIGINALS_DIR2: '/o' }, 'ORIGINALS_DIR2: 対応する KNOWLEDGE_DIR2 が指定されていません'],
    [{ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'System1' }, 'KNOWLEDGE_NAME1: ナレッジの名前「System1」'],
    [{ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: '-a' }, 'ナレッジの名前「-a」'],
    [{ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a'.repeat(65) }, 'ナレッジの名前'],
    [
      { KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a', KNOWLEDGE_DIR2: '/l', KNOWLEDGE_NAME2: 'a' },
      'KNOWLEDGE_NAME2: ナレッジの名前「a」が KNOWLEDGE_NAME1 と重複',
    ],
    [{ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a', KNOWLEDGE_DIR: '/k' }, 'KNOWLEDGE_DIR(番号なし)と KNOWLEDGE_DIR<番号> は同時に指定できません'],
    [{ KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a', ORIGINALS_DIR: '/o' }, 'ORIGINALS_DIR(番号なし)と KNOWLEDGE_DIR<番号> は同時に指定できません'],
    [{ KNOWLEDGE_DIRS: 'a=/k' }, 'KNOWLEDGE_DIRS は使えません。KNOWLEDGE_DIR<番号>'],
    [{ KNOWLEDGE_DIR: '/k', ORIGINALS_DIRS: 'a=/o' }, 'ORIGINALS_DIRS は使えません'],
  ])('誤り %j を変数名を示すエラーにする', (env, message) => {
    expect(() => parseKnowledgeDirs(env, base)).toThrow(message);
  });

  it('loadEnv が登録されたナレッジを返し、誤りでは起動しない', () => {
    const dir = tmpDir();
    const env = loadEnv(
      { JWT_SECRET: 'x', KNOWLEDGE_DIR1: '/k/a', KNOWLEDGE_NAME1: 'a', KNOWLEDGE_DIR2: '/k/b', KNOWLEDGE_NAME2: 'b', ORIGINALS_DIR2: '/o/b' },
      dir,
    );
    expect(env.knowledgeNested).toBe(true);
    expect(env.knowledgeBases).toEqual([
      { index: 1, name: 'a', dir: '/k/a' },
      { index: 2, name: 'b', dir: '/k/b', originalsDir: '/o/b' },
    ]);
    expect(() => loadEnv({ JWT_SECRET: 'x', KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'A' }, dir)).toThrow('ナレッジの名前');
  });
});

describe('KnowledgeBases', () => {
  const a = { index: 1, name: 'a', dir: '/k/a' };
  const b = { index: 2, name: 'b', dir: '/k/b', originalsDir: '/o/b' };
  const nested = new KnowledgeBases([a, b], true);
  const single = new KnowledgeBases([{ index: 1, name: 'default', dir: '/k' }], false);

  it('登録順の一覧と名前での取得', () => {
    expect(nested.list()).toEqual([a, b]);
    expect(nested.nested).toBe(true);
    expect(nested.get('b')).toBe(b);
    expect(nested.get('c')).toBeUndefined();
    expect(nested.byIndex(2)).toBe(b);
    expect(nested.byIndex(3)).toBeUndefined();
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
