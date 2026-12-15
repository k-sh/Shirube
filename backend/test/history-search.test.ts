import request from 'supertest';
import { findRanges, HISTORY_SESSIONS_MAX, parseHistoryQuery, snippet } from '../src/services/history-search';
import { login, setup, type TestCtx } from './helpers';

describe('質問履歴の検索', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  /** セッションを作り、質問・回答を指定の日時で加える */
  const make = (userId: number, title: string, questions: [string, string][], updatedAt = '2000-01-01T00:00:00.000Z') => {
    const s = t.c.repos.sessions.create(userId, title);
    for (const [content, at] of questions) {
      const m = t.c.repos.messages.add(s.id, 'user', content);
      t.c.db.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run(at, m.id);
      t.c.repos.messages.add(s.id, 'assistant', `回答: ${content} 回答だけの語`);
    }
    t.c.db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(updatedAt, s.id);
    return s.id;
  };
  const search = async (a: Awaited<ReturnType<typeof login>>, q: string) => a.agent.get('/api/sessions/search').query({ q });

  it('自分の質問とセッション名から、すべての語を含むものをセッションごとにまとめて新しい順に返す', async () => {
    const a = await login(t.app);
    const s1 = make(1, '夜間バッチの調査', [
      ['夜間バッチが失敗した', '2001-01-01T00:00:00.000Z'],
      ['バッチの再実行の手順', '2001-01-02T00:00:00.000Z'],
    ]);
    const s2 = make(1, '別の話', [
      ['夜間 の バッチ 1', '2002-01-01T00:00:00.000Z'],
      ['夜間 の バッチ 2', '2002-01-02T00:00:00.000Z'],
      ['夜間 の バッチ 3', '2002-01-03T00:00:00.000Z'],
      ['夜間 の バッチ 4', '2002-01-04T00:00:00.000Z'],
    ]);
    const s3 = make(1, '夜間バッチのメモ', [['関係のない質問', '2003-01-01T00:00:00.000Z']], '2001-06-01T00:00:00.000Z');
    make(1, '無関係', [['ほかの質問', '2004-01-01T00:00:00.000Z']]);
    // 他の利用者の質問は出ない
    const bobId = t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' }).id;
    make(bobId, '夜間バッチ', [['夜間バッチ', '2009-01-01T00:00:00.000Z']]);

    const r = await search(a, '　夜間 バッチ ');
    expect(r.status).toBe(200);
    expect(r.body.truncated).toBe(false);
    expect(r.body.results.map((x: { session: { id: string } }) => x.session.id)).toEqual([s2, s3, s1]);
    const [r2, r3, r1] = r.body.results;
    // 4 件一致したセッションは新しい 3 件と件数
    expect(r2.matchCount).toBe(4);
    expect(r2.matches.map((m: { text: string }) => m.text)).toEqual(['夜間 の バッチ 4', '夜間 の バッチ 3', '夜間 の バッチ 2']);
    expect(r2.matches[0]).toMatchObject({
      createdAt: '2002-01-04T00:00:00.000Z',
      before: false,
      after: false,
      ranges: [
        [0, 2],
        [5, 8],
      ],
    });
    expect(r2.titleRanges).toEqual([]);
    // 名前だけが一致したセッションは更新日時で並ぶ
    expect(r3).toMatchObject({
      matchCount: 0,
      matches: [],
      titleRanges: [
        [0, 2],
        [2, 5],
      ],
    });
    // 名前と質問の両方が一致。回答だけにある語は一致しない
    expect(r1.matchCount).toBe(1);
    expect(r1.matches[0].text).toBe('夜間バッチが失敗した');
    expect(r1.titleRanges).toEqual([
      [0, 2],
      [2, 5],
    ]);
    expect(r1.session).toMatchObject({ id: s1, title: '夜間バッチの調査', pinnedAt: null });
    expect((await search(a, '回答だけの語')).body.results).toEqual([]);
    // 他の利用者からは自分のものだけ
    const b = await login(t.app, 'bob', 'password1');
    expect((await search(b, '夜間')).body.results).toHaveLength(1);
  });

  it('英字の大文字・小文字を区別せず、% _ \\ を文字として照合する', async () => {
    const a = await login(t.app);
    make(1, 't', [
      ['Error E100 が出る', '2001-01-01T00:00:00.000Z'],
      ['進捗 100% の表示', '2001-01-02T00:00:00.000Z'],
      ['file_name と C:\\path', '2001-01-03T00:00:00.000Z'],
      ['filename', '2001-01-04T00:00:00.000Z'],
      ['Äpfel', '2001-01-05T00:00:00.000Z'],
    ]);
    const texts = async (q: string) => ((await search(a, q)).body.results[0]?.matches ?? []).map((m: { text: string }) => m.text);
    expect(await texts('error e100')).toEqual(['Error E100 が出る']);
    expect(await texts('100%')).toEqual(['進捗 100% の表示']);
    expect(await texts('%')).toEqual(['進捗 100% の表示']);
    expect(await texts('_')).toEqual(['file_name と C:\\path']);
    expect(await texts('\\')).toEqual(['file_name と C:\\path']);
    // 英字(ASCII)以外は大文字・小文字をそろえない(SQLite の LIKE と同じ)
    expect(await texts('äpfel')).toEqual([]);
    expect(await texts('Äpfel')).toEqual(['Äpfel']);
  });

  it(`${HISTORY_SESSIONS_MAX} 件で打ち切る`, async () => {
    const a = await login(t.app);
    const ids = Array.from({ length: HISTORY_SESSIONS_MAX + 1 }, (_, i) =>
      make(1, `s${i}`, [['検索語', `2001-01-01T00:00:${String(i).padStart(2, '0')}.000Z`]]),
    );
    const r = await search(a, '検索語');
    expect(r.body.truncated).toBe(true);
    expect(r.body.results).toHaveLength(HISTORY_SESSIONS_MAX);
    expect(r.body.results[0].session.id).toBe(ids[HISTORY_SESSIONS_MAX]);
    expect((await search(a, 's1')).body.truncated).toBe(false);
  });

  it('同じ日時のセッションは作成日時・ID の新しい順', async () => {
    const a = await login(t.app);
    const x = make(1, '同じ', []);
    const y = make(1, '同じ', []);
    t.c.db.prepare("UPDATE chat_sessions SET created_at = '2000-01-01' WHERE id = ?").run(x);
    t.c.db.prepare("UPDATE chat_sessions SET created_at = '2000-01-02' WHERE id = ?").run(y);
    expect((await search(a, '同じ')).body.results.map((r: { session: { id: string } }) => r.session.id)).toEqual([y, x]);
    t.c.db.prepare("UPDATE chat_sessions SET created_at = '2000-01-01' WHERE id IN (?, ?)").run(x, y);
    const expected = [x, y].sort().reverse();
    expect((await search(a, '同じ')).body.results.map((r: { session: { id: string } }) => r.session.id)).toEqual(expected);
  });

  it('検索語の誤りは 400、未ログインは 401', async () => {
    const a = await login(t.app);
    expect((await search(a, '   ')).status).toBe(400);
    expect((await search(a, 'あ'.repeat(201))).status).toBe(400);
    expect((await search(a, Array.from({ length: 11 }, (_, i) => `w${i}`).join(' '))).status).toBe(400);
    expect((await a.agent.get('/api/sessions/search')).status).toBe(400);
    expect((await a.agent.get('/api/sessions/search?q=a&q=b')).status).toBe(400);
    expect((await search(a, 'あ'.repeat(200))).status).toBe(200);
    expect((await search(a, Array.from({ length: 10 }, (_, i) => `w${i}`).join(' '))).status).toBe(200);
    expect((await request(t.app).get('/api/sessions/search?q=a')).status).toBe(401);
  });
});

describe('質問履歴の検索の部品', () => {
  it('parseHistoryQuery: 空白(全角を含む)で区切る', () => {
    expect(parseHistoryQuery(' a　b\tc ')).toEqual(['a', 'b', 'c']);
    expect(() => parseHistoryQuery('　')).toThrow('検索語を入力してください');
  });

  it('findRanges: 各語のすべての一致位置を順に返す', () => {
    expect(findRanges('abcABCab', ['ab', 'C'])).toEqual([
      [0, 2],
      [2, 3],
      [3, 5],
      [5, 6],
      [6, 8],
    ]);
    expect(findRanges('aaaa', ['aa'])).toEqual([
      [0, 2],
      [2, 4],
    ]);
  });

  it('snippet: 改行を空白にし、最初の一致の少し前から 100 文字に切り詰める', () => {
    expect(snippet('一行目\r\n二行目\n三\r四', ['二'])).toEqual({ text: '一行目 二行目 三 四', before: false, after: false, ranges: [[4, 5]] });
    const long = 'あ'.repeat(50) + '語' + 'い'.repeat(100);
    const s = snippet(long, ['語']);
    expect(s).toMatchObject({ before: true, after: true, ranges: [[20, 21]] });
    expect(s.text).toBe('あ'.repeat(20) + '語' + 'い'.repeat(79));
    // 末尾に近ければ末尾から 100 文字
    const tail = snippet('あ'.repeat(150) + '語', ['語']);
    expect(tail).toMatchObject({ before: true, after: false, ranges: [[99, 100]] });
    expect(tail.text).toHaveLength(100);
    // 切り出しの端で切れた一致は範囲に収め、外の一致は除く
    const edge = snippet('あ'.repeat(30) + '語' + 'い'.repeat(78) + '語語' + 'う'.repeat(10), ['語語', '語']);
    expect(edge).toMatchObject({ before: true, after: true });
    expect(edge.ranges).toEqual([
      [20, 21],
      [99, 100],
      [99, 100],
    ]);
  });

  it('snippet: 一致がなければ先頭から切り出す', () => {
    expect(snippet('あ'.repeat(120), ['z'])).toEqual({ text: 'あ'.repeat(100), before: false, after: true, ranges: [] });
  });

  it('snippet: サロゲートペアを割らない', () => {
    // 先頭の端が 😀 の後半に当たる
    const head = snippet('😀'.repeat(15) + 'x語' + 'い'.repeat(120), ['語']);
    expect(head.text.startsWith('😀')).toBe(true);
    expect(head.text.charCodeAt(0)).toBe(0xd83d);
    // 末尾の端が 😀 の後半に当たる
    const tail = snippet('語' + 'あ'.repeat(98) + '😀' + 'い'.repeat(10), ['語']);
    expect(tail.text.endsWith('😀')).toBe(true);
    expect(tail.after).toBe(true);
  });
});
