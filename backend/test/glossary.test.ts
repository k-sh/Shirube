import { login, setup, type TestCtx, tmpDir, write } from './helpers';
import { buildRegExps } from '../src/services/search/search-core';
import { glossaryNote, synonymsOf, wordPattern } from '../src/services/glossary';
import { renderPrompt } from '../src/services/context-builder.service';

const glossary = [
  { term: '締め処理', synonyms: ['月次クローズ', '月締め'], note: '毎月末の作業' },
  { term: 'アプリケーションサーバ', synonyms: ['AP'], note: '' },
  { term: '引当', synonyms: [], note: '在庫を確保すること' },
];

describe('用語辞書', () => {
  it('質問に含まれる組だけを、説明と一緒に節にする', () => {
    const note = glossaryNote('月次クローズの手順は?', glossary);
    expect(note).toContain('## 用語');
    expect(note).toContain('- 締め処理 = 月次クローズ = 月締め: 毎月末の作業');
    expect(note).not.toContain('引当');
    expect(glossaryNote('引当とは', glossary)).toContain('- 引当: 在庫を確保すること');
    expect(glossaryNote('天気は?', glossary)).toBe('');
  });

  it('英字の言葉は、前後が英字でないときだけ一致し、大文字・小文字は区別しない', () => {
    expect(glossaryNote('APIの仕様', glossary)).toBe('');
    expect(glossaryNote('apが落ちた', glossary)).toContain('アプリケーションサーバ = AP');
    expect(new RegExp(wordPattern('AP'), 'u').test('MAP')).toBe(false);
    expect(new RegExp(wordPattern('C++'), 'u').test('C++の本')).toBe(true);
  });

  it('渡す組は 20 まで', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ term: `用語${i}番`, synonyms: [], note: 'x' }));
    const note = glossaryNote(many.map((e) => e.term).join(' '), many);
    expect(note.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(20);
  });

  it('検索語が組の言葉と一致するときだけ、ほかの言葉を返す', () => {
    expect(synonymsOf(' 月締め ', glossary)).toEqual(['締め処理', '月次クローズ']);
    expect(synonymsOf('ap', glossary)).toEqual(['アプリケーションサーバ']);
    expect(synonymsOf('締め', glossary)).toEqual([]);
    expect(synonymsOf('ap', glossary, true)).toEqual(['アプリケーションサーバ', 'AP']);
  });

  it('用語の節は、今回の質問の前に置く', () => {
    const prompt = renderPrompt(
      { summary: null, recent: [], compressed: false },
      '締め処理は?',
      [],
      undefined,
      undefined,
      glossaryNote('締め処理は?', glossary),
    );
    expect(prompt.indexOf('## 用語')).toBeGreaterThan(-1);
    expect(prompt.indexOf('## 用語')).toBeLessThan(prompt.indexOf('## 今回の質問'));
  });
});

describe('用語辞書の保存と検索', () => {
  let t: TestCtx;
  beforeEach(async () => {
    const k = tmpDir('glossary-');
    write(k, 'a.md', '月次クローズは 18 時から\n締め処理が失敗したとき\nAPI の仕様\nap の再起動\n');
    write(k, '月締め.txt', 'x');
    t = await setup({ knowledgeDir: k });
    t.c.settings.update({ app: { glossary } });
  });

  const search = async (query: Record<string, string>) => {
    const { agent } = await login(t.app);
    const res = await agent.get('/api/knowledge/search').query({ kb: 'default', ...query });
    expect(res.status).toBe(200);
    return res.body;
  };

  it('組の言葉のどれでも検索し、加えた言葉を返す。exact なら広げない', async () => {
    const r = await search({ q: '締め処理' });
    expect(r.expanded).toEqual(['月次クローズ', '月締め']);
    expect(r.files[0].matches.map((m: { line: number }) => m.line)).toEqual([1, 2]);
    const exact = await search({ q: '締め処理', exact: '1' });
    expect(exact.expanded).toBeUndefined();
    expect(exact.totalMatches).toBe(1);
    expect((await search({ q: '締め処理', regex: '1' })).expanded).toBeUndefined();
  });

  it('前後に空白があっても入力した言葉に一致し、S1 は S10 に一致しない', async () => {
    expect((await search({ q: '締め処理 ' })).totalMatches).toBe(2);
    expect('S10 と S1'.match(new RegExp(wordPattern('S1'), 'gu'))).toEqual(['S1']);
  });

  it('ファイル名検索も広げる。加えた英字の言葉は単語にだけ一致する', async () => {
    expect((await search({ q: '締め処理', mode: 'name' })).files[0].name).toBe('月締め.txt');
    const r = await search({ q: 'アプリケーションサーバ' });
    expect(r.files[0].matches.map((m: { line: number }) => m.line)).toEqual([4]);
  });

  it('1 つの言葉が 2 つの行にある・言葉も説明もない行は保存しない', () => {
    const save = (rows: unknown) => () => t.c.settings.update({ app: { glossary: rows } });
    expect(save([...glossary, { term: '別', synonyms: ['ap'], note: '' }])).toThrow();
    expect(save([{ term: '別', synonyms: [], note: '' }])).toThrow();
    expect(t.c.settings.get().app.glossary).toHaveLength(3);
    // 1 行の中の重なり(大文字・小文字の違い)は 1 つにする。残りがなく説明もなければ保存しない
    expect(save([{ term: 'DB', synonyms: ['db'], note: '' }])).toThrow();
    save([{ term: 'DB', synonyms: ['db', 'データベース', 'データベース'], note: '' }])();
    expect(t.c.settings.get().app.glossary[0].synonyms).toEqual(['データベース']);
  });
});

it('広げた検索の正規表現は、長い言葉を先に照合する', () => {
  const { query } = buildRegExps({ q: '締め', mode: 'content', regex: false, caseSensitive: false, dirRegex: false, terms: ['締め処理', 'AP'] });
  expect('締め処理と AP と API'.match(query)).toEqual(['締め処理', 'AP']);
});
