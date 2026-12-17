import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { AppError } from '../src/errors';
import {
  buildRegExps,
  clipLine,
  dirMatches,
  matchLine,
  runSearch,
  SEARCH_LIMITS,
  SearchInputError,
  type SearchHit,
  type SearchLimits,
  type SearchParams,
} from '../src/services/search/search-core';
import { KnowledgeService } from '../src/services/knowledge.service';
import { defaultWorkerSpec, SearchService } from '../src/services/search/search.service';
import type { FormatRule } from '../src/services/text-format';
import { login, setup, single, type TestCtx, tmpDir, write } from './helpers';

const P = (q: string, extra: Partial<SearchParams> = {}): SearchParams => ({
  q,
  mode: 'content',
  regex: false,
  caseSensitive: false,
  dirRegex: false,
  kb: 'default',
  ...extra,
});

/** 検索用のナレッジ */
function makeSearchKnowledge(): string {
  const base = tmpDir('search-');
  const k = path.join(base, 'knowledge');
  write(k, 'top.md', '# トップ\nERROR at top\n');
  write(k, 'system1/本番/手順.md', '# 手順\n\n## 再起動\nサービスを再起動する\nerror: E100\n');
  write(k, 'system1/本番/設定.yaml', 'timeout: 30\nretry: 3\n');
  write(k, 'system1/開発/メモ.txt', '﻿E100 開発\r\n2 行目 e100\r\n');
  write(k, 'system2/本番/page.html', '<p>E100 の説明</p>\n');
  write(k, 'system2/本番/app.c', 'int main(void) { return 0; } // E100\n');
  write(k, 'system2/data.bin', Buffer.from([0x45, 0x31, 0x30, 0x30, 0x00, 0x01]));
  write(k, 'system2/image.png', 'E100');
  write(k, 'system2/book.xlsx', 'E100');
  write(k, 'system2/doc.docx', 'E100');
  write(k, 'system2/legacy.dat', Buffer.from('E100 規則でテキスト\0'));
  write(k, 'system2/plain-noext', 'E100 拡張子なし');
  write(k, '.hidden/secret.md', 'E100');
  write(k, 'system1/.secret.md', 'E100');
  write(base, 'outside/leak.md', 'E100');
  fs.symlinkSync(path.join(base, 'outside'), path.join(k, 'escape'));
  fs.symlinkSync(path.join(k, 'system1'), path.join(k, 'system1/loop'));
  fs.symlinkSync(path.join(base, 'nowhere'), path.join(k, 'broken'));
  // 隠しディレクトリ・隠しファイルを指すリンクの中身も見せない
  fs.symlinkSync(path.join(k, '.hidden/secret.md'), path.join(k, 'notes.md'));
  fs.symlinkSync(path.join(k, '.hidden'), path.join(k, 'peek'));
  // ファイルでもディレクトリでもないもの(名前付きパイプ)は辿らない
  execFileSync('mkfifo', [path.join(k, 'system2/pipe.md')]);
  return k;
}

const L = (extra: Partial<SearchLimits> = {}): SearchLimits => ({ ...SEARCH_LIMITS, ...extra });

function collect(root: string, p: SearchParams, limits = L(), rules: FormatRule[] = [], now?: () => number) {
  const hits: SearchHit[] = [];
  const progress: number[] = [];
  const done = runSearch(root, p, rules, limits, (h, stats) => (h ? hits.push(h) : progress.push(stats.scanned)), now);
  return { hits, done, progress, paths: hits.map((h) => h.path) };
}

describe('search-core', () => {
  let k: string;
  beforeAll(() => {
    k = makeSearchKnowledge();
  });

  it('buildRegExps: 部分一致は特殊文字をエスケープし、正規表現の誤りは欄を示す', () => {
    expect(buildRegExps(P('a.b(')).query.test('xa.b(y')).toBe(true);
    expect(buildRegExps(P('a.b')).query.flags).toBe('giu');
    expect(buildRegExps(P('a', { caseSensitive: true, dir: 'x' })).dir?.flags).toBe('u');
    expect(() => buildRegExps(P('(', { regex: true }))).toThrow(new SearchInputError('q', '正規表現が正しくありません: Unterminated group'));
    // grep で使う書き方(u では誤り)は u なしで受け付ける。u で通るものは u のまま
    for (const q of ['\\_id', 'a{', '\\<word']) expect(buildRegExps(P(q, { regex: true })).query.flags).toBe('gi');
    expect(buildRegExps(P('\\_id', { regex: true })).query.test('x_id')).toBe(true);
    expect(buildRegExps(P('\\p{Script=Han}+', { regex: true })).query.flags).toBe('giu');
    try {
      buildRegExps(P('a', { dir: '[', dirRegex: true }));
      fail('should throw');
    } catch (e) {
      expect((e as SearchInputError).field).toBe('dir');
    }
  });

  it('dirMatches: 上位ディレクトリのいずれかが一致', () => {
    const re = /本番$/u;
    expect(dirMatches('system1/本番/a.md', re)).toBe(true);
    expect(dirMatches('system1/本番/x/a.md', re)).toBe(true);
    expect(dirMatches('system1/開発/a.md', re)).toBe(false);
    expect(dirMatches('a.md', /.*/u)).toBe(false);
    // 区切りを含めた指定(末尾・先頭の `/`、`^…/`)も一致する
    expect(dirMatches('code/logs/app.log', /code\/logs\//iu)).toBe(true);
    expect(dirMatches('code/logs/app.log', /\/logs/iu)).toBe(true);
    expect(dirMatches('code/logs/app.log', /\/code\//iu)).toBe(true);
    expect(dirMatches('system1/a.md', /^system1\//u)).toBe(true);
    expect(dirMatches('system10/a.md', /^system1\//u)).toBe(false);
    expect(dirMatches('mycode/a.md', /\/code\//iu)).toBe(false);
  });

  it('matchLine: 複数の一致・上限・長さ 0 の一致は数えない・サロゲートペア', () => {
    expect(matchLine('abcabc', /b/gu, 20)).toEqual([
      [1, 2],
      [4, 5],
    ]);
    expect(matchLine('aaaa', /a/gu, 2)).toHaveLength(2);
    expect(matchLine('abc', /x*/gu, 20)).toEqual([]);
    expect(matchLine('𠮷a', /a?/gu, 20)).toEqual([[2, 3]]);
    expect(matchLine('', /^/gu, 20)).toEqual([]);
  });

  it('clipLine: 短い行はそのまま、長い行は一致の周辺に切り詰めて位置を直す', () => {
    expect(clipLine('abc', [[0, 1]], 10, 2)).toEqual({ text: 'abc', ranges: [[0, 1]], before: false, after: false });
    const long = 'x'.repeat(100) + 'HIT' + 'y'.repeat(100);
    const c = clipLine(long, [[100, 103]], 20, 5);
    expect(c).toEqual({ text: 'xxxxxHITyyyyyyyyyyyy', ranges: [[5, 8]], before: true, after: true });
    // 末尾付近の一致は末尾まで詰めて 20 文字を確保する
    const tail = clipLine('x'.repeat(50) + 'END', [[50, 53]], 20, 5);
    expect(tail).toMatchObject({ text: 'x'.repeat(17) + 'END', ranges: [[17, 20]], before: true, after: false });
    // 窓の外の一致は除き、窓をまたぐ一致は切る
    const multi = clipLine(
      'ab' + 'x'.repeat(30),
      [
        [0, 2],
        [25, 40],
      ],
      10,
      0,
    );
    expect(multi.ranges).toEqual([[0, 2]]);
    const cross = clipLine('x'.repeat(10) + 'y'.repeat(30), [[8, 30]], 10, 2);
    expect(cross).toMatchObject({ ranges: [[2, 10]] });
  });

  it('clipLine: サロゲートペアの途中で切らない', () => {
    const s = '𠮷'.repeat(20);
    const start = clipLine(s, [[11, 13]], 10, 2);
    expect(start.text.startsWith('\uDC00') || /^[\uDC00-\uDFFF]/.test(start.text)).toBe(false);
    const end = clipLine('a' + s, [[0, 1]], 10, 0);
    expect(/[\uD800-\uDBFF]$/.test(end.text)).toBe(false);
  });

  it('全文検索: テキスト系だけを読み、バイナリ・画像・Office・隠しファイル・ルート外を除く(ツリーと同じ順)', () => {
    const { paths, hits, done } = collect(k, P('e100'));
    expect(paths).toEqual(['system1/開発/メモ.txt', 'system1/本番/手順.md', 'system2/本番/app.c', 'system2/本番/page.html', 'system2/plain-noext']);
    expect(done).toEqual({ scanned: expect.any(Number), skippedLarge: 0 });
    const memo = hits[0];
    // BOM と CRLF を除き、大文字小文字を区別しない
    expect(memo).toMatchObject({ kind: 'text', format: 'plain', matchCount: 2 });
    expect(memo.matches).toEqual([
      { line: 1, text: 'E100 開発', ranges: [[0, 4]], before: false, after: false },
      { line: 2, text: '2 行目 e100', ranges: [[5, 9]], before: false, after: false },
    ]);
    expect(hits[1]).toMatchObject({ kind: 'markdown', matches: [{ line: 5 }] });
  });

  it('全文検索: 大文字小文字の区別・正規表現・規則で読むファイル', () => {
    expect(collect(k, P('e100', { caseSensitive: true })).paths).toEqual(['system1/開発/メモ.txt']);
    expect(collect(k, P('^## ', { regex: true })).paths).toEqual(['system1/本番/手順.md']);
    const rules: FormatRule[] = [{ type: 'ext', value: '.dat', format: 'plain' }];
    expect(collect(k, P('規則で'), L(), rules).paths).toEqual(['system2/legacy.dat']);
  });

  it('ディレクトリの絞り込み: 部分一致・正規表現・直下のファイルは除外', () => {
    expect(collect(k, P('e100', { dir: 'system1' })).paths).toEqual(['system1/開発/メモ.txt', 'system1/本番/手順.md']);
    expect(collect(k, P('e100', { dir: '本番$', dirRegex: true })).paths).toEqual(['system1/本番/手順.md', 'system2/本番/app.c', 'system2/本番/page.html']);
    expect(collect(k, P('error', { dir: '.*', dirRegex: true })).paths).toEqual(['system1/本番/手順.md']);
    expect(collect(k, P('error')).paths).toEqual(['system1/本番/手順.md', 'top.md']);
  });

  it('ディレクトリの絞り込み(複数構成): ナレッジパスでも一致し、結果はナレッジパスで返す', () => {
    const run = (dir: string, dirRegex = false): string[] => {
      const hits: SearchHit[] = [];
      runSearch(k, P('error', { dir, dirRegex }), [], L(), (h) => (h ? hits.push(h) : undefined), undefined, 'kb1/');
      return hits.map((h) => h.path);
    };
    expect(run('system1/本番')).toEqual(['kb1/system1/本番/手順.md']);
    expect(run('kb1/system1/本番')).toEqual(['kb1/system1/本番/手順.md']);
    // ナレッジの名前だけなら、ナレッジの直下のファイルも含めてすべて一致する
    expect(run('^kb1$', true)).toEqual(['kb1/system1/本番/手順.md', 'kb1/top.md']);
    expect(run('kb2')).toEqual([]);
  });

  it('ファイル名検索: 名前の一致位置と種類を返す', () => {
    const { hits } = collect(k, P('本番', { mode: 'name' }));
    expect(hits).toEqual([]);
    const md = collect(k, P('.md', { mode: 'name' }));
    expect(md.paths).toEqual(['system1/本番/手順.md', 'top.md']);
    expect(md.hits[1]).toEqual({ path: 'top.md', name: 'top.md', kind: 'markdown', ranges: [[3, 6]] });
    const bin = collect(k, P('^data', { mode: 'name', regex: true }));
    expect(bin.hits[0]).toMatchObject({ kind: 'other' });
  });

  it('サイズの上限を超えるファイルは読まずに数える', () => {
    const { paths, done } = collect(k, P('e100'), L({ maxFileBytes: 31 }));
    expect(paths).toEqual(['system1/開発/メモ.txt', 'system2/本番/page.html', 'system2/plain-noext']);
    expect(done.skippedLarge).toBe(2);
  });

  it('上限: ファイル数・全体の行数・ファイルごとの行数・走査数', () => {
    expect(collect(k, P('e100'), L({ maxFiles: 2 }))).toMatchObject({ paths: ['system1/開発/メモ.txt', 'system1/本番/手順.md'], done: { truncated: 'files' } });
    // 全体の行数: メモ.txt(2 行一致)の 1 行目で上限に達する
    const m = collect(k, P('e100'), L({ maxMatches: 1 }));
    expect(m.done.truncated).toBe('matches');
    expect(m.hits.map((h) => h.matches?.length)).toEqual([1]);
    expect(m.hits[0].matchCount).toBe(2);
    // ちょうど上限で終わった後、次の一致で打ち切る
    const exact = collect(k, P('e100'), L({ maxMatches: 3 }));
    expect(exact).toMatchObject({ paths: ['system1/開発/メモ.txt', 'system1/本番/手順.md'], done: { truncated: 'matches' } });
    // ファイルごとの上限は打ち切りではない
    const per = collect(k, P('e100'), L({ maxMatchesPerFile: 1 }));
    expect(per.done.truncated).toBeUndefined();
    expect(per.hits[0]).toMatchObject({ matchCount: 2, matches: [{ line: 1 }] });
    expect(collect(k, P('e100', { mode: 'name' }), L({ maxScanFiles: 1 })).done.truncated).toBe('scan');
    expect(collect(k, P('.', { mode: 'name' }), L({ maxFiles: 1 })).done.truncated).toBe('files');
  });

  it('照合の前に途中の件数を知らせる(ディレクトリ条件に合わないファイルは照合しない)', () => {
    const r = collect(k, P('e100', { dir: 'system2' }));
    expect(r.progress.length).toBeGreaterThan(0);
    expect(r.progress.at(-1)).toBeLessThanOrEqual(r.done.scanned);
    expect(r.progress.length).toBeLessThan(r.done.scanned);
  });

  it('読めないディレクトリ・途中で消えたファイルは飛ばして検索を続ける', () => {
    const base = tmpDir('search-err-');
    write(base, 'a/x.md', 'HIT');
    write(base, 'b/y.md', 'HIT');
    write(base, 'c.md', 'HIT');
    const readdir = fs.readdirSync;
    const dirSpy = jest.spyOn(fs, 'readdirSync').mockImplementation(((p: fs.PathLike, o: unknown) => {
      if (String(p).endsWith(`${path.sep}a`)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
      return (readdir as (p: fs.PathLike, o: unknown) => unknown)(p, o);
    }) as typeof fs.readdirSync);
    const stat = fs.statSync;
    const statSpy = jest.spyOn(fs, 'statSync').mockImplementation(((p: fs.PathLike, o?: unknown) => {
      if (String(p).endsWith('c.md')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return (stat as (p: fs.PathLike, o?: unknown) => unknown)(p, o);
    }) as typeof fs.statSync);
    const read = fs.readFileSync;
    const readSpy = jest.spyOn(fs, 'readFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, o?: unknown) => {
      if (String(p).endsWith('y.md')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
      return (read as (p: fs.PathOrFileDescriptor, o?: unknown) => unknown)(p, o);
    }) as typeof fs.readFileSync);
    try {
      write(base, 'b/z.md', 'HIT');
      const r = collect(base, P('HIT'));
      expect(r.paths).toEqual(['b/z.md']);
      expect(r.done.truncated).toBeUndefined();
    } finally {
      dirSpy.mockRestore();
      statSpy.mockRestore();
      readSpy.mockRestore();
    }
  });

  it('隠しディレクトリ・隠しファイルを指すリンクは、検索・ツリー・表示のどれにも出さない', async () => {
    expect(collect(k, P('notes', { mode: 'name' })).paths).toEqual([]);
    expect(collect(k, P('secret', { mode: 'name' })).paths).toEqual([]);
    const ks = new KnowledgeService(single(k));
    expect(ks.list('').map((e) => e.name)).not.toEqual(expect.arrayContaining(['notes.md']));
    expect(ks.list('').map((e) => e.name)).not.toContain('peek');
    await expect(ks.read('knowledge', 'notes.md')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ks.read('knowledge', 'peek/secret.md')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(() => ks.list('peek')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('拡張子で種類が決まらないファイルが読めなくても、そのファイルを飛ばして検索を続ける', () => {
    const base = tmpDir('search-sniff-');
    write(base, 'notes', 'HIT');
    write(base, 'ok.md', 'HIT');
    const open = fs.openSync;
    const spy = jest.spyOn(fs, 'openSync').mockImplementation(((p: fs.PathLike, ...rest: unknown[]) => {
      if (String(p).endsWith(`${path.sep}notes`)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
      return (open as (p: fs.PathLike, ...r: unknown[]) => number)(p, ...rest);
    }) as typeof fs.openSync);
    try {
      expect(collect(base, P('HIT')).paths).toEqual(['ok.md']);
      // ファイル名検索では、読めないファイルも名前で見つかる(種類は「その他」)
      expect(collect(base, P('notes', { mode: 'name' })).hits).toEqual([expect.objectContaining({ path: 'notes', kind: 'other' })]);
    } finally {
      spy.mockRestore();
    }
  });

  it('同じディレクトリを指すリンクと実体はどちらも辿り、循環だけを止める', () => {
    const base = tmpDir('search-link-');
    write(base, 'system1/a.md', 'HIT');
    fs.symlinkSync(path.join(base, 'system1'), path.join(base, 'aaa'));
    fs.symlinkSync(path.join(base, 'system1'), path.join(base, 'system1/self'));
    expect(collect(base, P('HIT')).paths).toEqual(['aaa/a.md', 'system1/a.md']);
    expect(collect(base, P('HIT', { dir: '^system1$', dirRegex: true })).paths).toEqual(['system1/a.md']);
  });

  it('深さの上限を超えるディレクトリは辿らない', () => {
    const r = collect(k, P('e100'), L({ maxDepth: 1 }));
    expect(r.paths).toEqual(['system2/plain-noext']);
    // 黙って外さず、深すぎて辿らなかったことを知らせる
    expect(r.done.truncated).toBe('depth');
    expect(collect(k, P('e100'), L({ maxDepth: 20 })).done.truncated).toBeUndefined();
  });

  it('時間の上限: ファイルの間と 1,000 行ごとに確かめる', () => {
    let t = 0;
    const tick = (): number => (t += 1000);
    expect(collect(k, P('e100'), L({ softTimeMs: 2500 }), [], tick).done.truncated).toBe('time');
    const base = tmpDir('search-lines-');
    write(base, 'big.txt', 'x\n'.repeat(3000) + 'HIT\n');
    let calls = 0;
    // 開始・ファイル前の確認までは時間内、行の途中で時間切れ
    const now = (): number => (++calls > 3 ? 10_000 : 0);
    const r = collect(base, P('x'), L({ softTimeMs: 100 }), [], now);
    expect(r.done.truncated).toBe('time');
    expect(r.hits[0].matchCount).toBe(2000);
  });
});

describe('SearchService', () => {
  let k: string;
  beforeAll(() => {
    k = makeSearchKnowledge();
  });

  it('defaultWorkerSpec: .ts は tsx で、.js はそのまま起動する', () => {
    expect(defaultWorkerSpec('/x', '.js')).toEqual({ file: path.join('/x', 'search-worker.js'), execArgv: [] });
    expect(defaultWorkerSpec('/x', '.ts').execArgv).toEqual(['--import', 'tsx']);
  });

  it('Worker で検索し、件数と経過時間を返す', async () => {
    const svc = new SearchService(single(k), () => [{ type: 'ext', value: '.dat', format: 'plain' }]);
    const r = await svc.search(P('E100'));
    expect(r).toMatchObject({ mode: 'content', totalMatches: 7, skippedLarge: 0 });
    expect(r.files.map((f) => f.path)).toContain('default/system2/legacy.dat');
    expect(r.elapsedMs).toBeGreaterThanOrEqual(0);
    const n = await svc.search(P('.md', { mode: 'name' }));
    expect(n.totalMatches).toBe(2);
  });

  it('正規表現の誤りは欄を示す 400', () => {
    const svc = new SearchService(single(k), () => []);
    try {
      svc.compile(P('a', { dir: '(', dirRegex: true }));
      fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).details).toEqual([{ path: 'dir', message: expect.stringContaining('正規表現が正しくありません') }]);
    }
  });

  it('破滅的な正規表現を時間で止め、途中までの結果を返し、その間もイベントループは動く', async () => {
    const base = tmpDir('search-redos-');
    write(base, 'a.txt', 'aaa\n');
    write(base, 'b.txt', 'a'.repeat(40) + 'b\n');
    const svc = new SearchService(single(base), () => [], { hardTimeMs: 800 });
    let ticks = 0;
    const timer = setInterval(() => ticks++, 50);
    const r = await svc.search(P('^(a+)+$', { regex: true }));
    clearInterval(timer);
    expect(r.truncated).toBe('time');
    expect(r.files.map((f) => f.path)).toEqual(['default/a.txt']);
    // 停止したときの件数は、止まったファイル(b.txt)までの途中の件数
    expect(r.scanned).toBe(2);
    expect(ticks).toBeGreaterThan(5);
  });

  it('ナレッジディレクトリが無ければ 404', () => {
    expect(() => new SearchService(single(path.join(tmpDir('search-none-'), 'none')), () => []).search(P('a'))).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }),
    );
  });

  it('同時実行数を超えると 429', async () => {
    const svc = new SearchService(single(k), () => [], { maxConcurrent: 1 });
    const first = svc.search(P('E100'));
    expect(() => svc.search(P('E100'))).toThrow(expect.objectContaining({ code: 'RATE_LIMITED' }));
    await first;
    await expect(svc.search(P('E100'))).resolves.toBeDefined();
  });

  it('同じ利用者の新しい検索は実行中の検索を中止し(409)、ほかの利用者の検索は中止しない', async () => {
    const base = tmpDir('search-user-');
    write(base, 'b.txt', 'a'.repeat(40) + 'b\n');
    const svc = new SearchService(single(base), () => [], { hardTimeMs: 1500 });
    const slow = P('^(a+)+$', { regex: true });
    const first = svc.search(slow, 1);
    const other = svc.search(slow, 2);
    const second = svc.search(P('b'), 1);
    await expect(first).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(second).resolves.toMatchObject({ files: [{ path: 'default/b.txt' }] });
    await expect(other).resolves.toMatchObject({ truncated: 'time' });
    // 完了した検索は利用者の枠を残さない
    await expect(svc.search(P('b'), 1)).resolves.toBeDefined();
  });

  it('要求元が切断されたら(signal の中止)検索を止めて枠を空ける', async () => {
    const base = tmpDir('search-abort-');
    write(base, 'b.txt', 'a'.repeat(40) + 'b\n');
    const svc = new SearchService(single(base), () => [], { maxConcurrent: 1, hardTimeMs: 5000 });
    const ac = new AbortController();
    const started = Date.now();
    const slow = svc.search(P('^(a+)+$', { regex: true }), 1, ac.signal);
    setTimeout(() => ac.abort(), 100);
    await expect(slow).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(Date.now() - started).toBeLessThan(3000);
    await expect(svc.search(P('b'), 2)).resolves.toMatchObject({ files: [{ path: 'default/b.txt' }] });
    // 中止済みの signal では始めない
    expect(() => svc.search(P('b'), 1, ac.signal)).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    // 終わった検索の signal を中止しても何も起きない
    const done = new AbortController();
    await svc.search(P('b'), 1, done.signal);
    done.abort();
    await expect(svc.search(P('b'), 1)).resolves.toBeDefined();
  });

  it('混雑して新しい検索を始められないときは、同じ利用者の実行中の検索を中止しない', async () => {
    const base = tmpDir('search-busy-');
    write(base, 'b.txt', 'a'.repeat(40) + 'b\n');
    const svc = new SearchService(single(base), () => [], { maxConcurrent: 2, hardTimeMs: 1500 });
    const slow = P('^(a+)+$', { regex: true });
    const mine = svc.search(slow, 1);
    const other = svc.search(slow, 2);
    // 枠は埋まっているが、利用者 1 の検索を置き換えるなら始められる
    const replaced = svc.search(slow, 1);
    await expect(mine).rejects.toMatchObject({ code: 'CONFLICT' });
    // 利用者 3 は枠が無く 429。ほかの利用者の検索は中止しない
    expect(() => svc.search(P('b'), 3)).toThrow(expect.objectContaining({ code: 'RATE_LIMITED' }));
    // Worker を起動できなかったときも、置き換える前の検索は中止しない
    const failing = new SearchService(single(base), () => [], { maxConcurrent: 2, hardTimeMs: 1500 });
    const kept = failing.search(slow, 1);
    (failing as unknown as { worker: { file: string } }).worker = { file: '/no/such/worker.js', execArgv: ['--no-such-node-flag'] } as never;
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => failing.search(P('b'), 1)).toThrow(expect.objectContaining({ code: 'INTERNAL' }));
    spy.mockRestore();
    await expect(kept).resolves.toMatchObject({ truncated: 'time' });
    await expect(replaced).resolves.toMatchObject({ truncated: 'time' });
    await expect(other).resolves.toMatchObject({ truncated: 'time' });
  });

  it('Worker を起動できないときは 500 で、同時実行の枠を使わない', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const bad = new SearchService(single(k), () => [], { maxConcurrent: 1 }, { file: defaultWorkerSpec().file, execArgv: ['--no-such-node-flag'] });
    expect(() => bad.search(P('a'))).toThrow(expect.objectContaining({ code: 'INTERNAL' }));
    expect(() => bad.search(P('a'))).toThrow(expect.objectContaining({ code: 'INTERNAL' }));
    const rules = new SearchService(
      single(k),
      () => {
        throw new Error('rules');
      },
      { maxConcurrent: 1 },
    );
    expect(() => rules.search(P('a'))).toThrow(expect.objectContaining({ code: 'INTERNAL' }));
    expect(spy).toHaveBeenCalledTimes(3);
    spy.mockRestore();
  });

  it('Worker の例外・途中終了は 500', async () => {
    const dir = tmpDir('search-worker-');
    const throws = write(dir, 'throws.js', 'throw new Error("boom")');
    const exits = write(dir, 'exits.js', 'process.exit(0)');
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(new SearchService(single(k), () => [], {}, { file: throws, execArgv: [] }).search(P('a'))).rejects.toMatchObject({ code: 'INTERNAL' });
    await expect(new SearchService(single(k), () => [], {}, { file: exits, execArgv: [] }).search(P('a'))).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe('検索 API', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  let seq = 0;
  beforeAll(async () => {
    t = await setup();
    a = await login(t.app);
  });

  /** 回数の上限を独立に確かめるための新しい利用者 */
  async function setupUser(): Promise<Awaited<ReturnType<typeof login>>> {
    const name = `searcher${++seq}`;
    t.c.userAdmin.create(1, { username: name, displayName: name, password: 'userpass1', role: 'user' });
    return login(t.app, name, 'userpass1');
  }

  it('未ログインは 401', async () => {
    expect((await request(t.app).get('/api/knowledge/search?kb=default&q=a')).status).toBe(401);
  });

  it('全文・ファイル名検索とパラメータの解釈', async () => {
    const r = await a.agent.get(`/api/knowledge/search?kb=default&q=${encodeURIComponent('e100')}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ mode: 'content', files: [{ path: 'default/sys/障害.md', matches: [{ line: 2, text: 'E100' }] }] });
    const cs = await a.agent.get('/api/knowledge/search?kb=default&q=e100&case=1');
    expect(cs.body.files).toEqual([]);
    const n = await a.agent.get(`/api/knowledge/search?kb=default&q=${encodeURIComponent('^手順')}&mode=name&regex=1&dir=sys&dirRegex=1`);
    expect(n.body.files.map((f: SearchHit) => f.path)).toEqual(['default/sys/手順.md']);
  });

  it('入力の誤りは 400 と欄', async () => {
    const empty = await a.agent.get('/api/knowledge/search?kb=default&q=');
    expect(empty.status).toBe(400);
    expect(empty.body.error.details).toEqual([{ path: 'q', message: '検索語を入力してください' }]);
    const long = await a.agent.get(`/api/knowledge/search?kb=default&q=a&dir=${'x'.repeat(257)}`);
    expect(long.body.error.details[0].path).toBe('dir');
    const bad = await a.agent.get(`/api/knowledge/search?kb=default&q=${encodeURIComponent('[')}&regex=1`);
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0]).toMatchObject({ path: 'q', message: expect.stringContaining('正規表現が正しくありません') });
    expect((await a.agent.get('/api/knowledge/search?kb=default&q=a&mode=x')).status).toBe(400);
  });

  it('応答を待たずに切断された検索は止めて、同時実行の枠を空ける', async () => {
    const limits = t.c.search.limits;
    const saved = { maxConcurrent: limits.maxConcurrent, hardTimeMs: limits.hardTimeMs };
    Object.assign(limits, { maxConcurrent: 1, hardTimeMs: 5000 });
    write(t.c.env.knowledgeBases[0].dir, 'slow/b.txt', 'a'.repeat(40) + 'b\n');
    try {
      const u = await setupUser();
      const started = Date.now();
      await expect(u.agent.get(`/api/knowledge/search?kb=default&regex=1&q=${encodeURIComponent('^(a+)+$')}&dir=slow`).timeout(300)).rejects.toThrow();
      // 枠が空くまで待つ(止めなければ hardTimeMs の 5 秒かかる)
      let status = 429;
      while (status === 429 && Date.now() - started < 3000) status = (await a.agent.get('/api/knowledge/search?kb=default&q=b&dir=slow')).status;
      expect(status).toBe(200);
      expect(Date.now() - started).toBeLessThan(3000);
    } finally {
      Object.assign(limits, saved);
      fs.rmSync(path.join(t.c.env.knowledgeBases[0].dir, 'slow'), { recursive: true });
    }
  });

  it('利用者ごとの回数の上限を超えると 429(ほかの利用者は検索できる)', async () => {
    const limits = t.c.search.limits;
    const before = limits.ratePerMinute;
    limits.ratePerMinute = 1;
    try {
      const u = await setupUser();
      // 入力の誤り(400)は回数に数えない
      expect((await u.agent.get('/api/knowledge/search?kb=default&q=')).status).toBe(400);
      expect((await u.agent.get('/api/knowledge/search?kb=default&q=(&regex=1')).status).toBe(400);
      expect((await u.agent.get('/api/knowledge/search?kb=default&q=a')).status).toBe(200);
      const over = await u.agent.get('/api/knowledge/search?kb=default&q=a');
      expect(over.status).toBe(429);
      expect(over.body.error).toMatchObject({ code: 'RATE_LIMITED', message: expect.stringContaining('検索の回数') });
      // 上限を超えても入力の誤りは 400 のまま
      expect((await u.agent.get('/api/knowledge/search?kb=default&q=')).status).toBe(400);
      const v = await setupUser();
      expect((await v.agent.get('/api/knowledge/search?kb=default&q=a')).status).toBe(200);
    } finally {
      limits.ratePerMinute = before;
    }
  });
});
