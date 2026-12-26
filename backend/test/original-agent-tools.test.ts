import fs from 'node:fs';
import path from 'node:path';
import {
  clip,
  MAX_LIST_ENTRIES,
  MAX_READ_LINES,
  MAX_SEARCH_FILES,
  MAX_TOOL_RESULT_CHARS,
  readOnlyTools,
  runTool,
  type ToolContext,
} from '../src/services/agent/original-agent/tools';
import { KnowledgeService } from '../src/services/knowledge.service';
import { SearchService } from '../src/services/search/search.service';
import { single, tmpDir, write } from './helpers';

describe('Knowledge Compass のツール(読み取り専用)', () => {
  let ctx: ToolContext;
  let dir: string;
  const tools = readOnlyTools();
  const call = (name: string, args: unknown) => runTool(tools, name, typeof args === 'string' ? args : JSON.stringify(args), ctx);

  beforeEach(() => {
    dir = tmpDir();
    const k = path.join(dir, 'k');
    const run = path.join(dir, 'run');
    write(k, 'sys/手順.md', ['# 手順', '再起動の手順', ...Array.from({ length: 500 }, (_, i) => `行${i + 3}`)].join('\n'));
    write(k, 'sys/障害.md', '# 障害\nE100 は再起動で直る\n');
    write(k, 'note.txt', 'テキストのメモ');
    write(k, 'bin.dat', Buffer.from([137, 80, 78, 71, 0]));
    write(k, 'pic.png', Buffer.from([137, 80, 78, 71]));
    write(k, '.secret/s.md', '秘密');
    fs.symlinkSync('/etc/hostname', path.join(k, 'outside.md'));
    write(run, '.agents/skills/doc/SKILL.md', '# doc\n手順書を探す');
    write(run, '.agents/skills/doc/ref/guide.md', 'guide');
    write(run, '.agents/skills/doc/.hidden', 'h');
    write(run, '.agents/skills/doc/bin.dat', Buffer.from([1, 0, 2]));
    write(run, '.agents/skills/other/SKILL.md', '# other (AI に渡していない)');
    fs.symlinkSync('/etc/hostname', path.join(run, '.agents/skills/doc/link.md'));
    write(run, 'attachments/memo.txt', 'メモの中身');
    write(run, 'attachments/pic.png', 'png');
    write(run, 'attachments/big.txt', 'x'.repeat(1_100_000));
    const bases = single(k);
    ctx = {
      runDir: run,
      skills: ['doc'],
      attachments: ['memo.txt', 'pic.png', 'big.txt', 'gone.txt'],
      outputDir: path.join(run, 'outputs'),
      knowledge: new KnowledgeService(bases),
      search: new SearchService(bases, () => []),
      signal: new AbortController().signal,
    };
  });

  it('ツールの定義は 5 つで、JSON Schema の形をしている', () => {
    expect(tools.map((t) => t.def.function.name)).toEqual(['read_skill', 'search_knowledge', 'read_file', 'list_files', 'read_attachment']);
    for (const t of tools) expect(t.def.function.parameters).toMatchObject({ type: 'object' });
  });

  it('clip: 上限までは変えず、超えたら切って注記する', () => {
    expect(clip('abc', 3)).toBe('abc');
    expect(clip('abcd', 3)).toBe('abc\n…(長いため以降を省略しました)');
    expect(clip('x'.repeat(MAX_TOOL_RESULT_CHARS + 1)).length).toBeLessThan(MAX_TOOL_RESULT_CHARS + 50);
  });

  describe('runTool', () => {
    it('未知のツール・JSON でない引数・オブジェクトでない引数は、エラーの文で返す', async () => {
      expect(await call('nope', {})).toEqual({ ok: false, malformed: true, text: expect.stringContaining('ツール「nope」はありません') });
      expect(await call('list_files', '{x')).toEqual({ ok: false, malformed: true, text: 'エラー: 引数が JSON として読めません' });
      expect((await call('list_files', '[]')).text).toContain('JSON のオブジェクト');
      expect((await call('list_files', '5')).ok).toBe(false);
      expect((await call('list_files', 'null')).ok).toBe(false);
    });
    it('引数が空の文字列なら {} として扱う', async () => {
      expect((await call('list_files', '  ')).ok).toBe(true);
    });
    it('想定外の例外は内容を出さずに失敗として返し、中止のときは投げ直す', async () => {
      const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest.spyOn(ctx.knowledge, 'list').mockImplementation(() => {
        throw new Error('secret detail');
      });
      expect(await call('list_files', {})).toEqual({ ok: false, text: 'エラー: ツールの実行に失敗しました' });
      expect(spy).toHaveBeenCalled();
      const ac = new AbortController();
      ac.abort();
      await expect(runTool(tools, 'list_files', '{}', { ...ctx, signal: ac.signal })).rejects.toThrow('secret detail');
      spy.mockRestore();
    });
    it('引数の型の誤りを知らせる', async () => {
      expect((await call('read_file', { kb: 1, path: 'a' })).text).toContain('文字列');
      expect((await call('read_file', { kb: 'default' })).text).toContain('引数 path が必要');
      expect((await call('read_file', { kb: 'default', path: 'note.txt', startLine: 0 })).text).toContain('1 以上の整数');
      expect((await call('read_file', { kb: 'default', path: 'note.txt', startLine: 1.5 })).text).toContain('1 以上の整数');
      expect((await call('search_knowledge', { q: 'a', kb: 'default', regex: 'yes' })).text).toContain('true か false');
      expect((await call('search_knowledge', { q: 'a', kb: 'default', mode: 'x' })).text).toContain('content か name');
    });
  });

  it('search_knowledge の結果は、用語辞書で加えた言葉を知らせる', async () => {
    const search = {
      search: async () => ({ mode: 'content', files: [], totalMatches: 0, scanned: 0, skippedLarge: 0, elapsedMs: 0, expanded: ['月締め', '月次'] }),
    };
    const tool = tools.find((t) => t.def.function.name === 'search_knowledge')!;
    const text = await tool.run({ q: '締め', kb: 'default' }, { ...ctx, search: search as never });
    expect(text).toContain('同じ意味の言葉でも検索しました: 月締め、月次');
  });

  describe('read_skill', () => {
    it('既定は SKILL.md で、SKILL 内のファイルの一覧を添える(隠しファイルは除く)', async () => {
      const r = await call('read_skill', { name: 'doc' });
      expect(r.ok).toBe(true);
      expect(r.text).toContain('手順書を探す');
      expect(r.text).toContain('ref/guide.md');
      expect(r.text).not.toContain('.hidden');
    });
    it('SKILL 内のファイルを指定して読める', async () => {
      expect(await call('read_skill', { name: 'doc', path: 'ref/guide.md' })).toEqual({ ok: true, text: 'guide' });
    });
    it('AI に渡していない SKILL・範囲外・隠しファイル・外を指すリンク・テキストでないものは拒否する', async () => {
      expect((await call('read_skill', { name: 'other' })).text).toContain('SKILL「other」はありません。使える SKILL: doc');
      expect((await call('read_skill', { name: '../k' })).ok).toBe(false);
      expect((await call('read_skill', { name: 'doc', path: '../other/SKILL.md' })).text).toBe('エラー: 指定できないパスです');
      expect((await call('read_skill', { name: 'doc', path: '/etc/passwd' })).text).toBe('エラー: 指定できないパスです');
      expect((await call('read_skill', { name: 'doc', path: '.hidden' })).text).toBe('エラー: 指定できないパスです');
      expect((await call('read_skill', { name: 'doc', path: 'link.md' })).text).toBe('エラー: ファイルが見つかりません');
      expect((await call('read_skill', { name: 'doc', path: 'none.md' })).text).toBe('エラー: ファイルが見つかりません');
      expect((await call('read_skill', { name: 'doc', path: 'ref' })).text).toBe('エラー: ファイルではありません');
      expect((await call('read_skill', { name: 'doc', path: 'bin.dat' })).text).toContain('テキストファイルではない');
    });
    it('SKILL がないときの案内は「(なし)」', async () => {
      ctx.skills = [];
      expect((await call('read_skill', { name: 'doc' })).text).toContain('(なし)');
    });
    it('ファイルの一覧は上限までにする', async () => {
      for (let i = 0; i < 60; i++) write(ctx.runDir, `.agents/skills/doc/many/f${String(i).padStart(2, '0')}.md`, 'x');
      const text = (await call('read_skill', { name: 'doc' })).text;
      expect(text.match(/\.md/g)?.length).toBeLessThanOrEqual(52);
    });
  });

  describe('read_file', () => {
    it('行番号つきで読み、最大行数で切って続きの案内を出す', async () => {
      const r = await call('read_file', { kb: 'default', path: 'sys/手順.md' });
      expect(r.ok).toBe(true);
      expect(r.text).toContain(`default/sys/手順.md(1〜${MAX_READ_LINES} 行目 / 全 502 行)`);
      expect(r.text).toContain('2: 再起動の手順');
      expect(r.text).toContain(`${MAX_READ_LINES}: 行${MAX_READ_LINES}`);
      expect(r.text).not.toContain(`${MAX_READ_LINES + 1}: `);
      expect(r.text).toContain(`startLine=${MAX_READ_LINES + 1}`);
    });
    it('行の範囲を指定でき、終わりまで読めたら続きの案内はない。endLine が大きくても上限で切る', async () => {
      const r = await call('read_file', { kb: 'default', path: 'sys/手順.md', startLine: 500, endLine: 502 });
      expect(r.text).toContain('500: 行500');
      expect(r.text).not.toContain('続きは');
      const wide = await call('read_file', { kb: 'default', path: 'sys/手順.md', startLine: 2, endLine: 99999 });
      expect(wide.text).toContain(`(2〜${MAX_READ_LINES + 1} 行目`);
      expect((await call('read_file', { kb: 'default', path: 'sys/手順.md', startLine: 600 })).text).toContain('範囲外です(全 502 行)');
    });
    it('path に kb の名前が付いていても読める。テキストも読める', async () => {
      expect((await call('read_file', { kb: 'default', path: 'default/sys/障害.md' })).text).toContain('E100');
      expect((await call('read_file', { kb: 'default', path: 'note.txt' })).text).toContain('1: テキストのメモ');
    });
    it('範囲外・隠し・外を指すリンク・未登録のナレッジは拒否し、対応しない形式は理由を返す', async () => {
      for (const p of ['../x.md', '/etc/passwd', '.secret/s.md', 'outside.md', 'none.md']) {
        expect((await call('read_file', { kb: 'default', path: p })).ok).toBe(false);
      }
      expect((await call('read_file', { kb: 'nope', path: 'note.txt' })).ok).toBe(false);
      expect((await call('read_file', { kb: 'default', path: 'pic.png' })).text).toContain('読めるのは Markdown とテキストだけ');
      expect((await call('read_file', { kb: 'default', path: 'bin.dat' })).ok).toBe(false);
    });
  });

  describe('list_files', () => {
    it('kb がなければナレッジの一覧、あれば中身を返す(隠しファイル・外を指すリンクは出ない)', async () => {
      expect(await call('list_files', {})).toEqual({ ok: true, text: 'default/' });
      const r = (await call('list_files', { kb: 'default' })).text;
      expect(r).toContain('default/sys/');
      expect(r).toContain('default/note.txt(');
      expect(r).not.toContain('.secret');
      expect(r).not.toContain('outside.md');
      expect((await call('list_files', { kb: 'default', path: 'sys' })).text).toContain('default/sys/障害.md');
      expect((await call('list_files', { kb: 'default', path: 'default/sys' })).text).toContain('default/sys/障害.md');
    });
    it('空のディレクトリ・ファイルを指す・存在しない・件数が多い場合', async () => {
      fs.mkdirSync(path.join(dir, 'k', 'empty'));
      expect((await call('list_files', { kb: 'default', path: 'empty' })).text).toBe('(空です)');
      expect((await call('list_files', { kb: 'default', path: 'note.txt' })).ok).toBe(false);
      expect((await call('list_files', { kb: 'default', path: 'nope' })).ok).toBe(false);
      for (let i = 0; i < MAX_LIST_ENTRIES + 5; i++) write(path.join(dir, 'k'), `many/f${i}.md`, 'x');
      const r = (await call('list_files', { kb: 'default', path: 'many' })).text;
      expect(r).toContain('…ほか 5 件');
    });
    it('サイズの分からない項目はサイズを付けない', async () => {
      jest.spyOn(ctx.knowledge, 'list').mockReturnValue([{ name: 'a', path: 'default/a', type: 'file' }]);
      expect((await call('list_files', { kb: 'default' })).text).toBe('default/a');
    });
  });

  describe('search_knowledge', () => {
    it('中身を検索し、パスと一致した行を返す', async () => {
      const r = (await call('search_knowledge', { q: '再起動', kb: 'default' })).text;
      expect(r).toContain('2 ファイル・2 行が一致しました。');
      expect(r).toContain('default/sys/手順.md(1 行)');
      expect(r).toContain('  2: 再起動の手順');
    });
    it('ファイル名の検索・正規表現・ディレクトリの絞り込み・大文字小文字', async () => {
      expect((await call('search_knowledge', { q: '障害', kb: 'default', mode: 'name' })).text).toContain('default/sys/障害.md');
      expect((await call('search_knowledge', { q: 'E\\d+', kb: 'default', regex: true })).text).toContain('E100');
      expect((await call('search_knowledge', { q: '再起動', kb: 'default', dir: 'sys' })).text).toContain('2 ファイル');
      expect((await call('search_knowledge', { q: 'e100', kb: 'default', caseSensitive: true })).text).toContain('一致するファイルはありません');
    });
    it('検索の誤り(正規表現・未登録のナレッジ・必須の欠け)はエラーの文で返す', async () => {
      expect((await call('search_knowledge', { q: '(', kb: 'default', regex: true })).ok).toBe(false);
      expect((await call('search_knowledge', { q: 'a', kb: 'nope' })).text).toContain('ナレッジが見つかりません');
      expect((await call('search_knowledge', { q: 'a' })).text).toContain('引数 kb が必要');
    });
    it('多いときは、載せるファイルと行を上限で切って、残りの数と打ち切りの理由を添える', async () => {
      const search = {
        search: async () => ({
          mode: 'content',
          totalMatches: 100,
          elapsedMs: 1,
          scanned: 1,
          skippedLarge: 0,
          truncated: 'files',
          files: Array.from({ length: MAX_SEARCH_FILES + 3 }, (_, i) => ({
            path: `default/f${i}.md`,
            name: `f${i}.md`,
            kind: 'markdown',
            matchCount: 30,
            matches: Array.from({ length: 30 }, (_, j) => ({ line: j + 1, text: 't', ranges: [], before: false, after: false })),
          })),
        }),
      };
      const r = (await runTool(tools, 'search_knowledge', '{"q":"t","kb":"default"}', { ...ctx, search: search as unknown as SearchService })).text;
      expect(r).toContain('…ほか 3 ファイル');
      expect(r).toContain('(打ち切り: files');
      expect(r.match(/ {2}\d+: t/g)?.length).toBeLessThan(600);
      expect(r).not.toContain(`default/f${MAX_SEARCH_FILES}.md`);
    });
    it('一致行のないファイル(matches なし)でも落ちない', async () => {
      const search = { search: async () => ({ mode: 'content', files: [{ path: 'default/a.md', matchCount: 1 }], totalMatches: 1 }) };
      expect((await runTool(tools, 'search_knowledge', '{"q":"t","kb":"default"}', { ...ctx, search: search as unknown as SearchService })).text).toContain(
        'default/a.md(1 行)',
      );
    });
  });

  describe('read_attachment', () => {
    it('添付のテキストを読む', async () => {
      expect(await call('read_attachment', { name: 'memo.txt' })).toEqual({ ok: true, text: 'メモの中身' });
    });
    it('ない名前・テキストでない形式・大きすぎる・実体がない添付は拒否する', async () => {
      expect((await call('read_attachment', { name: 'x.txt' })).text).toContain('添付: memo.txt、pic.png');
      expect((await call('read_attachment', { name: '../k/note.txt' })).ok).toBe(false);
      expect((await call('read_attachment', { name: 'pic.png' })).text).toContain('この形式の添付ファイルは読めません');
      expect((await call('read_attachment', { name: 'big.txt' })).text).toContain('大きすぎて');
      expect((await call('read_attachment', { name: 'gone.txt' })).text).toBe('エラー: ファイルが見つかりません');
    });
    it('添付がないときの案内は「(なし)」', async () => {
      ctx.attachments = [];
      expect((await call('read_attachment', { name: 'a.txt' })).text).toContain('(なし)');
    });
    it('長い添付は切り詰める', async () => {
      write(ctx.runDir, 'attachments/long.txt', 'あ'.repeat(MAX_TOOL_RESULT_CHARS + 100));
      ctx.attachments = ['long.txt'];
      expect((await call('read_attachment', { name: 'long.txt' })).text).toContain('以降を省略しました');
    });
  });
});
