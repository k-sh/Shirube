import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { KnowledgeService } from '../../core/knowledge.service';
import type { SearchResult } from '../../core/models';
import { markdownHeadingLines } from '../../shared/markdown.component';
import { splitRanges } from '../../core/util';
import { headingIndexAt, KnowledgeSearchComponent } from './knowledge-search.component';

describe('splitRanges', () => {
  it('一致位置で分け、並べ替え・重なりの統合・範囲外の切り詰めを行う', () => {
    expect(splitRanges('abcdef', [[1, 3]])).toEqual([
      { text: 'a', hit: false },
      { text: 'bc', hit: true },
      { text: 'def', hit: false },
    ]);
    expect(
      splitRanges('abcdef', [
        [4, 9],
        [0, 2],
        [1, 3],
        [3, 3],
      ]),
    ).toEqual([
      { text: 'abc', hit: true },
      { text: 'd', hit: false },
      { text: 'ef', hit: true },
    ]);
    // 隣接は 1 つにまとめる
    expect(
      splitRanges('abcd', [
        [0, 2],
        [2, 4],
      ]),
    ).toEqual([{ text: 'abcd', hit: true }]);
    expect(splitRanges('ab', [[-3, 1]])).toEqual([
      { text: 'a', hit: true },
      { text: 'b', hit: false },
    ]);
    expect(splitRanges('ab')).toEqual([{ text: 'ab', hit: false }]);
    expect(splitRanges('', [])).toEqual([]);
  });
});

describe('headingIndexAt', () => {
  const md = [
    '---', // 1 フロントマター
    'title: x', // 2
    '---', // 3
    '# 概要', // 4 見出し 0
    '本文', // 5
    '```', // 6
    '# コード内', // 7
    '```', // 8
    '手順', // 9 セットテキスト見出し 1
    '===', // 10
    '- 項目', // 11
    '---', // 12 水平線(リストの後)
    '', // 13
    '---', // 14 水平線(空行の後)
    '<h3>HTML 見出し</h3>', // 15 見出し 2
    '~~~~', // 16 HTML ブロックの続き
    '~~~', // 17
    '# まだ HTML', // 18
    '~~~~', // 19
    '### 最後', // 20 HTML ブロック(15 行目〜空行まで)の続きなので見出しにならない
    '    ---', // 21 インデントのコード
  ].join('\n');

  it('フロントマター・フェンス内・HTML ブロックの続きを除き、ATX・セットテキスト・HTML の見出しを数える', () => {
    expect(headingIndexAt(md, 1)).toBe(-1);
    expect(headingIndexAt(md, 3)).toBe(-1);
    expect(headingIndexAt(md, 4)).toBe(0);
    expect(headingIndexAt(md, 7)).toBe(0);
    expect(headingIndexAt(md, 8)).toBe(0);
    // セットテキストは本文の行から見出しになる
    expect(headingIndexAt(md, 9)).toBe(1);
    expect(headingIndexAt(md, 10)).toBe(1);
    expect(headingIndexAt(md, 14)).toBe(1);
    expect(headingIndexAt(md, 15)).toBe(2);
    expect(headingIndexAt(md, 19)).toBe(2);
    expect(headingIndexAt(md, 20)).toBe(2);
    expect(headingIndexAt(md, 99)).toBe(2);
    expect(markdownHeadingLines(md)).toEqual([4, 9, 15]);
  });

  it('見出しがない・CRLF・フロントマターなし', () => {
    expect(headingIndexAt('本文だけ', 1)).toBe(-1);
    expect(headingIndexAt('a\r\n---\r\nb', 3)).toBe(0);
    expect(headingIndexAt('---\r\na: 1\r\n---', 3)).toBe(-1);
    // フロントマター直後の行は下線の本文にしない
    expect(headingIndexAt('---\na: 1\n---\n===', 4)).toBe(-1);
    expect(headingIndexAt('# a\n---', 2)).toBe(0);
    expect(headingIndexAt('```\n# a', 2)).toBe(-1);
    // 単独の CR は検索と同じく改行と数えない(marked の解析した見出しを検索の行に直す)
    expect(markdownHeadingLines('intro\r# A\r本文\n# B')).toEqual([1, 2]);
    expect(markdownHeadingLines('---\r\na: 1\r\n---\r\n# A')).toEqual([4]);
    // BOM 付きのフロントマターは見出しに数えない
    expect(markdownHeadingLines('\uFEFF---\na: 1\n---\n# A')).toEqual([4]);
    // 同じ内容は計算し直さない
    const doc = '# x\n## y';
    expect(markdownHeadingLines(doc)).toBe(markdownHeadingLines(doc));
  });

  it('描画と同じ字句解析で、引用・リストの中の見出し・HTML の見出しも数える(コメント・コードの中は数えない)', () => {
    const doc = [
      '> # 引用の見出し', // 1 見出し 0
      '', // 2
      '- 項目', // 3
      '  ## リストの見出し', // 4 見出し 1
      '', // 5
      '<!-- <h2>コメント</h2>', // 6
      '-->', // 7
      '<div>', // 8
      '<h2>一つ目</h2>', // 9 見出し 2
      '', // 10
      '<h3>二つ目</h3>', // 11 見出し 3
      '</div>', // 12
      '', // 13
      '`<h2>コード</h2>` の説明', // 14
      '', // 15
      '複数行の', // 16 セットテキスト見出し 4
      '見出し', // 17
      '---', // 18
    ].join('\n');
    expect(markdownHeadingLines(doc)).toEqual([1, 4, 9, 11, 16]);
    expect(headingIndexAt(doc, 3)).toBe(0);
    expect(headingIndexAt(doc, 8)).toBe(1);
    expect(headingIndexAt(doc, 10)).toBe(2);
    expect(headingIndexAt(doc, 15)).toBe(3);
    expect(headingIndexAt(doc, 17)).toBe(4);
  });

  it('サニタイズで消える・描画されない HTML の中の見出しは数えず、表のセルの見出しはブロックの先頭の行とする', () => {
    const doc = [
      "<script>document.write('<h2>x</h2>')</script>", // 1
      '', // 2
      '<template><h2>t</h2></template>', // 3
      '', // 4
      '<div title="<h2>属性</h2>"><style>h2{}</style></div>', // 5
      '', // 6
      '## A', // 7 見出し 0
      '', // 8
      '| 列 |', // 9 見出し 1(セルの中)
      '|---|', // 10
      '| <h3>セル</h3> |', // 11
      '', // 12
      '## B', // 13 見出し 2
    ].join('\n');
    expect(markdownHeadingLines(doc)).toEqual([7, 9, 13]);
    expect(headingIndexAt(doc, 14)).toBe(2);
    // 同じ HTML ブロック内の、コメント・script・属性値の中の見出しは位置の候補にもしない
    const mixed = ['<div title="<h2>">', '<!-- <h2>c</h2>', '-->', "<script>'<h2>'</script>", '<h2>本物</h2>', '</div>'].join('\n');
    expect(markdownHeadingLines(mixed)).toEqual([5]);
    // 本文中のアポストロフィ・引用符は属性値として扱わない(挟まれた見出しを見落とさない)
    expect(markdownHeadingLines(["<div><p>It's</p>", '<h2>B</h2>', "<p>don't</p></div>"].join('\n'))).toEqual([2]);
    expect(markdownHeadingLines(['<div><p>"a', '<h2>B</h2>', 'b"</p></div>'].join('\n'))).toEqual([2]);
    // タグの中の属性値は「>」を含んでもよい
    expect(markdownHeadingLines(['<div title="a>b <h2>">', "<span data-x='<h3>'>x</span>", '<h2>本物</h2></div>'].join('\n'))).toEqual([3]);
  });
});

const result = (extra: Partial<SearchResult> = {}): SearchResult => ({
  mode: 'content',
  files: [],
  totalMatches: 0,
  skippedLarge: 0,
  scanned: 3,
  elapsedMs: 1,
  ...extra,
});

describe('KnowledgeSearchComponent', () => {
  let search: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    search = vi.fn(async () => result());
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: KnowledgeService, useValue: { search } }] });
  });

  async function create() {
    const f = TestBed.createComponent(KnowledgeSearchComponent);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const $ = <T extends HTMLElement>(id: string): T => el.querySelector(`[data-testid=${id}]`) as T;
    const type = async (id: string, value: string): Promise<void> => {
      const input = $<HTMLInputElement>(id);
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
    };
    const tick = async (id: string): Promise<void> => {
      $<HTMLInputElement>(id).click();
      await f.whenStable();
    };
    const submit = async (): Promise<void> => {
      $<HTMLFormElement>('search-form').dispatchEvent(new Event('submit', { cancelable: true }));
      await f.whenStable();
      await new Promise((r) => setTimeout(r, 0));
      await f.whenStable();
    };
    return { f, c: f.componentInstance, el, $, type, tick, submit };
  }

  it('用語辞書で広げた言葉を示し、入力した言葉だけで検索し直せる', async () => {
    search.mockResolvedValueOnce({ ...result(), expanded: ['月次クローズ', '月締め'] });
    const { $, type, submit, f } = await create();
    await type('search-q', '締め処理');
    await submit();
    // ボタンは、書き換えた入力欄ではなく、表示している結果の言葉で検索し直す
    await type('search-q', '棚卸');
    expect($('search-expanded').textContent).toContain('「月次クローズ」「月締め」でも検索しました');
    $<HTMLButtonElement>('search-exact').click();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ q: '締め処理', exact: true }), expect.any(AbortSignal));
    expect($('search-expanded')).toBeNull();
  });

  it('検索欄の指定を送り、空の検索語では検索しない', async () => {
    const { c, $, type, tick, submit } = await create();
    expect(c.active()).toBe(false);
    expect($('search-results')).toBeNull();
    await type('search-q', '   ');
    await submit();
    expect(search).not.toHaveBeenCalled();
    await type('search-q', 'E1+');
    await tick('search-regex');
    await tick('search-case');
    // ディレクトリの前後の空白は除いて送る
    await type('search-dir', ' 本番$ ');
    await tick('search-dir-regex');
    await submit();
    expect(search).toHaveBeenCalledWith({ q: 'E1+', mode: 'content', regex: true, caseSensitive: true, dir: '本番$', dirRegex: true }, expect.any(AbortSignal));
    expect($<HTMLInputElement>('search-q').placeholder).toBe('本文を検索');
    $<HTMLButtonElement>('search-mode-name').click();
    await submit();
    expect(search.mock.calls[1][0]).toMatchObject({ mode: 'name' });
    // 空白だけのディレクトリは絞り込みなし(空で送り、サービスはパラメータを付けない)
    await type('search-dir', '   ');
    await submit();
    expect(search.mock.calls.at(-1)![0]).toMatchObject({ dir: '' });
    expect($('search-mode-name').getAttribute('aria-selected')).toBe('true');
    expect($<HTMLInputElement>('search-q').placeholder).toBe('ファイル名を検索');
    $<HTMLButtonElement>('search-mode-content').click();
    await submit();
    expect(search.mock.calls.at(-1)![0]).toMatchObject({ mode: 'content' });
  });

  it('全文検索の結果: ファイルごとの件数、行番号、強調、切り詰め、残りの行数、開いているファイルの強調', async () => {
    search.mockResolvedValue(
      result({
        files: [
          {
            path: 'sys/a.md',
            name: 'a.md',
            kind: 'markdown',
            matchCount: 3,
            matches: [
              { line: 2, text: 'xx<b>E100</b>', ranges: [[5, 9]], before: true, after: true },
              { line: 9, text: 'E100', ranges: [[0, 4]], before: false, after: false },
            ],
          },
          {
            path: 'b.txt',
            name: 'b.txt',
            kind: 'text',
            format: 'plain',
            matchCount: 1,
            matches: [{ line: 1, text: 'e100', ranges: [[0, 4]], before: false, after: false }],
          },
        ],
        totalMatches: 4,
      }),
    );
    const { f, el, $, type, submit } = await create();
    f.componentRef.setInput('selected', { root: 'knowledge', path: 'b.txt' });
    await type('search-q', 'e100');
    await submit();
    expect($('search-count').textContent).toContain('2 ファイル・4 件');
    const files = el.querySelectorAll<HTMLAnchorElement>('[data-testid=search-file]');
    expect(files[0].textContent).toContain('sys/a.md');
    expect(files[0].getAttribute('href')).toBe(`/knowledge?path=${encodeURIComponent('sys/a.md')}`);
    expect(files[0].classList.contains('active')).toBe(false);
    expect(files[1].classList.contains('active')).toBe(true);
    expect(el.querySelectorAll('[data-testid=search-file-count]')[0].textContent).toBe('3');
    const lines = el.querySelectorAll<HTMLAnchorElement>('[data-testid=search-line]');
    expect(lines[0].getAttribute('href')).toBe(`/knowledge?path=${encodeURIComponent('sys/a.md')}&line=2`);
    // 行の内容はテキストとして表示し、一致部分を mark で強調する
    expect(lines[0].querySelector('.search-line-text')?.textContent).toBe('…xx<b>E100</b>…');
    expect(lines[0].querySelector('b')).toBeNull();
    expect(lines[0].querySelector('mark')?.textContent).toBe('E100');
    expect(lines[0].title).toBe('xx<b>E100</b>');
    expect(lines[1].querySelector('.search-line-no')?.textContent).toBe('9');
    // 行を選ぶと jump を通知する(同じ行の選び直しでページが移動し直すため)
    const jumps: unknown[] = [];
    f.componentInstance.jump.subscribe((j) => jumps.push(j));
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    lines[0].click();
    expect(jumps).toEqual([{ path: 'sys/a.md', line: 2 }]);
    expect($('search-more').textContent).toContain('ほか 1 行');
    expect(el.querySelectorAll('[data-testid=search-more]')).toHaveLength(1);
    expect($('search-truncated')).toBeNull();
    expect($('search-skipped')).toBeNull();
  });

  it('ファイル名検索の結果: 名前の強調とディレクトリ、アイコン', async () => {
    search.mockResolvedValue(
      result({
        mode: 'name',
        files: [
          { path: 'sys/手順.md', name: '手順.md', kind: 'markdown', ranges: [[0, 2]] },
          { path: 'top.xlsx', name: 'top.xlsx', kind: 'excel', ranges: [[0, 3]] },
        ],
        totalMatches: 2,
      }),
    );
    const { c, el, type, submit } = await create();
    await type('search-q', '手順');
    await submit();
    const files = el.querySelectorAll('[data-testid=search-file]');
    expect(files[0].querySelector('mark')?.textContent).toBe('手順');
    expect(files[0].querySelector('.search-path')?.textContent).toBe('sys');
    expect(files[1].querySelector('.search-path')?.textContent).toBe('');
    expect(el.querySelector('[data-testid=search-line]')).toBeNull();
    expect(c.icon(c.result()!.files[1])).toBe('file-spreadsheet');
    expect(c.more({ path: 'x', name: 'x', kind: 'other' })).toBe(0);
  });

  it('打ち切り・サイズ超過・0 件の表示', async () => {
    const { $, type, submit } = await create();
    search.mockResolvedValueOnce(result({ truncated: 'files', skippedLarge: 2 }));
    await type('search-q', 'x');
    await submit();
    expect($('search-empty').textContent).toContain('見つかりませんでした');
    expect($('search-truncated').textContent).toContain('上限に達したため');
    expect($('search-truncated').textContent).toContain('絞り込んでください');
    expect($('search-skipped').textContent).toContain('2 ファイルは検索していません');
    search.mockResolvedValueOnce(result({ truncated: 'time' }));
    await submit();
    expect($('search-truncated').textContent).toContain('時間がかかりすぎたため');
    search.mockResolvedValueOnce(result({ truncated: 'depth' }));
    await submit();
    expect($('search-truncated').textContent).toContain('階層が深すぎる');
    expect($('search-truncated').textContent).not.toContain('上限に達した');
  });

  it('正規表現の誤りは欄ごとに表示し、その他のエラーは結果の場所に表示する', async () => {
    const { c, $, type, submit } = await create();
    await type('search-q', '(');
    const err = (status: number, details?: unknown, message = '入力値が不正です') => new HttpErrorResponse({ status, error: { error: { message, details } } });
    search.mockRejectedValueOnce(
      err(400, [
        { path: 'q', message: '正規表現が正しくありません: Unterminated group' },
        { path: 'q', message: '2 つ目は使わない' },
        { path: 'mode', message: '対象外' },
      ]),
    );
    await submit();
    expect($('search-q-error').textContent).toBe('正規表現が正しくありません: Unterminated group');
    expect($('search-q').getAttribute('aria-invalid')).toBe('true');
    expect($('search-q').getAttribute('aria-describedby')).toBe('search-q-error');
    expect($('search-dir-error')).toBeNull();
    // 欄のエラーだけのときは結果を表示しない(ツリーを隠さない)
    expect(c.active()).toBe(false);
    search.mockRejectedValueOnce(err(400, [{ path: 'dir', message: 'ディレクトリの誤り' }]));
    await submit();
    expect($('search-q-error')).toBeNull();
    expect($('search-dir-error').textContent).toBe('ディレクトリの誤り');
    expect($('search-dir').getAttribute('aria-describedby')).toBe('search-dir-error');
    search.mockRejectedValueOnce(err(429, undefined, '検索が混み合っています'));
    await submit();
    expect($('search-dir-error')).toBeNull();
    expect($('search-error').textContent).toBe('検索が混み合っています');
    expect(c.active()).toBe(true);
    search.mockRejectedValueOnce(err(400, undefined, '入力値が不正です'));
    await submit();
    expect($('search-error').textContent).toBe('入力値が不正です');
    search.mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: null }));
    await submit();
    expect($('search-error').textContent).toContain('400');
    // ほかの画面の検索で中止された(409)はエラーにせず、案内だけ出す。検索し直すと消える
    search.mockRejectedValueOnce(err(409, undefined, '新しい検索を始めたため、この検索は中止しました'));
    await submit();
    expect($('search-error')).toBeNull();
    expect($('search-cancelled').textContent).toContain('ほかの画面で新しい検索を始めた');
    expect(c.active()).toBe(true);
    await submit();
    expect($('search-cancelled')).toBeNull();
    search.mockRejectedValueOnce(err(409, undefined, 'x'));
    await submit();
    c.clear();
    expect(c.cancelled()).toBe(false);
    expect(c.active()).toBe(false);
  });

  it('検索中の表示、古い応答の破棄、クリアで閉じる', async () => {
    const { c, $, type, submit } = await create();
    let first!: (r: SearchResult) => void;
    let second!: (r: SearchResult) => void;
    let failOld!: (e: unknown) => void;
    search
      .mockReturnValueOnce(new Promise((r) => (first = r)))
      .mockReturnValueOnce(new Promise((r) => (second = r)))
      .mockReturnValueOnce(new Promise((_, rej) => (failOld = rej)));
    await type('search-q', 'a');
    await submit();
    expect($('search-searching').textContent).toContain('検索中…');
    const firstSignal = search.mock.calls[0][1] as AbortSignal;
    await submit();
    // 次の検索を始めると、前の要求は切断する
    expect(firstSignal.aborted).toBe(true);
    first(result({ files: [{ path: 'old.md', name: 'old.md', kind: 'markdown', matchCount: 1, matches: [] }], totalMatches: 1 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(c.result()).toBeNull();
    expect(c.searching()).toBe(true);
    second(result());
    await new Promise((r) => setTimeout(r, 0));
    expect(c.result()).toEqual(result());
    expect(c.searching()).toBe(false);
    // 検索中にクリアした応答・エラーは表示しない
    await submit();
    const clearedSignal = search.mock.calls[2][1] as AbortSignal;
    $<HTMLButtonElement>('search-clear').click();
    // クリアすると要求を切断する(サーバの検索も止まる)
    expect(clearedSignal.aborted).toBe(true);
    failOld(new HttpErrorResponse({ status: 500 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(c.error()).toBe('');
    expect(c.active()).toBe(false);
    expect(c.q()).toBe('a');
    // 完了した検索の後のクリアでは何も切断しない
    expect((search.mock.calls[1][1] as AbortSignal).aborted).toBe(false);
  });

  it('画面を離れると、実行中の検索の要求を切断する', async () => {
    const { f, type, submit } = await create();
    search.mockReturnValueOnce(new Promise(() => undefined));
    await type('search-q', 'a');
    await submit();
    const signal = search.mock.calls[0][1] as AbortSignal;
    f.destroy();
    expect(signal.aborted).toBe(true);
  });

  it('選択中のナレッジ(kb)で検索し、ナレッジが変わったら結果を閉じる', async () => {
    const { f, c, type, submit } = await create();
    f.componentRef.setInput('kb', 'a');
    await f.whenStable();
    await type('search-q', 'E1');
    await submit();
    expect(search.mock.calls.at(-1)![0]).toMatchObject({ kb: 'a', q: 'E1' });
    expect(c.active()).toBe(true);
    // 検索中に切り替えたら、その応答は使わない
    let resolve!: (v: unknown) => void;
    search.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    void c.run();
    f.componentRef.setInput('kb', 'b');
    await f.whenStable();
    expect(c.active()).toBe(false);
    resolve(result());
    await new Promise((r) => setTimeout(r, 0));
    expect(c.result()).toBeNull();
    expect(c.q()).toBe('E1');
  });

  it('ナレッジが未定から決まったときは結果を閉じない', async () => {
    const { f, c, type, submit } = await create();
    await type('search-q', 'E1');
    await submit();
    expect(c.active()).toBe(true);
    // 設定が遅れて届き、未定(null)から最初のナレッジに決まった
    f.componentRef.setInput('kb', 'a');
    await f.whenStable();
    expect(c.active()).toBe(true);
    expect(c.result()).not.toBeNull();
  });

  it('未定(null)を挟んで別のナレッジになったら結果を閉じ、同じナレッジに戻ったら閉じない', async () => {
    const { f, c, type, submit } = await create();
    f.componentRef.setInput('kb', 'a');
    await f.whenStable();
    await type('search-q', 'E1');
    await submit();
    f.componentRef.setInput('kb', null);
    await f.whenStable();
    f.componentRef.setInput('kb', 'a');
    await f.whenStable();
    expect(c.active()).toBe(true);
    f.componentRef.setInput('kb', null);
    await f.whenStable();
    f.componentRef.setInput('kb', 'b');
    await f.whenStable();
    expect(c.active()).toBe(false);
    expect(c.result()).toBeNull();
  });

  it('画面の設定を読み込むまでは検索を始めない(ボタンも無効)', async () => {
    const { f, c, el, type, submit } = await create();
    f.componentRef.setInput('ready', false);
    await f.whenStable();
    expect((el.querySelector('[data-testid=search-run]') as HTMLButtonElement).disabled).toBe(true);
    await type('search-q', 'E1');
    await submit();
    await c.run();
    expect(search).not.toHaveBeenCalled();
    f.componentRef.setInput('ready', true);
    await f.whenStable();
    expect((el.querySelector('[data-testid=search-run]') as HTMLButtonElement).disabled).toBe(false);
    await c.run();
    expect(search).toHaveBeenCalledTimes(1);
  });
});
