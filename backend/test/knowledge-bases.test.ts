import path from 'node:path';
import { loadEnv, parseKnowledgeDirs } from '../src/config/env';
import { AppError } from '../src/errors';
import { KnowledgeBases } from '../src/services/knowledge-bases';
import { tmpDir } from './helpers';

const base = '/base';

describe('parseKnowledgeDirs', () => {
  it('番号なしの KNOWLEDGE_DIR・ORIGINALS_DIR は無視し、指定されていたものを ignored に返す(空の値は指定なし)', () => {
    const r = parseKnowledgeDirs({ KNOWLEDGE_DIR: 'k', ORIGINALS_DIR: 'o', KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a' }, base);
    expect(r).toEqual({ bases: [{ index: 1, name: 'a', dir: '/k' }], ignored: ['KNOWLEDGE_DIR', 'ORIGINALS_DIR'] });
    expect(parseKnowledgeDirs({ KNOWLEDGE_DIR: ' ', ORIGINALS_DIR: 'o', KNOWLEDGE_DIR1: '/k', KNOWLEDGE_NAME1: 'a' }, base).ignored).toEqual(['ORIGINALS_DIR']);
  });

  it('ナレッジが 1 つも指定されていなければ、番号なしの指定があっても起動しない', () => {
    expect(() => parseKnowledgeDirs({}, base)).toThrow('KNOWLEDGE_DIR1 と KNOWLEDGE_NAME1 を指定してください');
    expect(() => parseKnowledgeDirs({ KNOWLEDGE_DIR: 'k' }, base)).toThrow('KNOWLEDGE_DIR1 と KNOWLEDGE_NAME1 を指定してください');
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
      ignored: [],
      bases: [
        { index: 2, name: 'system2', dir: path.join(base, 'k/s2'), originalsDir: '/o/s2' },
        { index: 10, name: 'system10', dir: '/k/s10' },
      ],
    });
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
  ])('誤り %j を変数名を示すエラーにする', (env, message) => {
    expect(() => parseKnowledgeDirs(env, base)).toThrow(message);
  });

  it('loadEnv が登録されたナレッジを返し、誤りでは起動しない', () => {
    const dir = tmpDir();
    const env = loadEnv(
      { JWT_SECRET: 'x', KNOWLEDGE_DIR1: '/k/a', KNOWLEDGE_NAME1: 'a', KNOWLEDGE_DIR2: '/k/b', KNOWLEDGE_NAME2: 'b', ORIGINALS_DIR2: '/o/b' },
      dir,
    );
    expect(env.ignoredVars).toEqual([]);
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
  const nested = new KnowledgeBases([a, b]);

  it('登録順の一覧と名前での取得', () => {
    expect(nested.list()).toEqual([a, b]);
    expect(nested.get('b')).toBe(b);
    expect(nested.get('c')).toBeUndefined();
    expect(nested.byIndex(2)).toBe(b);
    expect(nested.byIndex(3)).toBeUndefined();
  });

  it('ナレッジパスの先頭をナレッジの名前とする', () => {
    expect(nested.resolve('b/x/y.md')).toEqual({ base: b, rel: 'x/y.md' });
    expect(nested.resolve('a')).toEqual({ base: a, rel: '' });
    expect(nested.resolve('a/')).toEqual({ base: a, rel: '' });
  });

  it.each(['', '/a/x.md', 'c/x.md', 'c'])('未登録・空のナレッジパス %j は NOT_FOUND', (kpath) => {
    expect(() => nested.resolve(kpath)).toThrow(AppError);
    try {
      nested.resolve(kpath);
    } catch (e) {
      expect((e as AppError).code).toBe('NOT_FOUND');
    }
  });

  it('ナレッジ内の相対パスをナレッジパスにする', () => {
    expect(nested.toKpath(b, 'x/y.md')).toBe('b/x/y.md');
    expect(nested.toKpath(b, '')).toBe('b');
  });

  it('1 つもなければエラー', () => {
    expect(() => new KnowledgeBases([])).toThrow('ナレッジが 1 つもありません');
  });
});
