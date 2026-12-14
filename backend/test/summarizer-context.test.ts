import { openDatabase } from '../src/db/database';
import { createRepositories } from '../src/repositories';
import { ContextBuilder, renderPrompt } from '../src/services/context-builder.service';
import { defaultSettings } from '../src/services/settings.service';
import { splitSentences, Summarizer, truncate } from '../src/services/summarizer.service';
import { FakeLlm } from './helpers';

describe('summarizer utils', () => {
  it('splitSentences はコードブロックを除き短文を捨てる', () => {
    expect(splitSentences('今日は晴れです。明日は雨です!\nOK\n```js\ncode\n```\nThis is a pen. And more')).toEqual([
      '今日は晴れです。',
      '明日は雨です!',
      'This is a pen.',
      'And more',
    ]);
  });
  it('truncate', () => {
    expect(truncate('abc', 5)).toBe('abc');
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 0)).toBe('…');
  });
});

describe('Summarizer', () => {
  const items = [
    { role: 'user' as const, content: 'システム1 のバッチ時刻を教えてください。' },
    { role: 'assistant' as const, content: '02:00 に売上集計です。06:00 に帳票出力です。' },
  ];

  it('summaryModel 設定時は chat で要約し上限で切り詰める', async () => {
    const s = defaultSettings();
    s.lightModel.summaryModel = 'tiny';
    s.history.maxSummaryChars = 100;
    const llm = new FakeLlm();
    llm.chatImpl = () => ' ' + 'x'.repeat(200);
    const out = await new Summarizer(() => s, llm.asClient()).summarize('前の要約', items);
    expect(out).toHaveLength(100);
    expect(llm.chatCalls[0][1].content).toContain('前の要約');
    expect(llm.chatCalls[0][1].content).toContain('ユーザ: システム1');
    const out2 = await new Summarizer(() => s, llm.asClient()).summarize(null, items);
    expect(llm.chatCalls[1][1].content).toContain('(なし)');
    expect(out2).toHaveLength(100);
  });

  it('chat 失敗時は抽出型(Embedding)へフォールバック', async () => {
    const s = defaultSettings();
    s.lightModel.summaryModel = 'tiny';
    const llm = new FakeLlm();
    llm.chatImpl = () => {
      throw new Error('x');
    };
    const out = await new Summarizer(() => s, llm.asClient()).summarize('- ユーザ: 以前の話題です。', items);
    expect(out).toContain('- ユーザ: システム1 のバッチ時刻を教えてください。');
    expect(out).toContain('以前の話題です');
  });

  it('抽出型は上限に収まる文だけを原順で採用する', async () => {
    const s = defaultSettings();
    s.history.maxSummaryChars = 100;
    const llm = new FakeLlm();
    const long = { role: 'user' as const, content: 'あ'.repeat(150) + '。' };
    const out = await new Summarizer(() => s, llm.asClient()).summarize(null, [long, ...items]);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out).not.toContain('あああ');
  });

  it('Embedding 失敗時は先頭文抽出、上限超過は古い側を切る', async () => {
    const s = defaultSettings();
    s.history.maxSummaryChars = 100;
    const llm = new FakeLlm();
    llm.embedImpl = () => {
      throw new Error('down');
    };
    const many = Array.from({ length: 10 }, (_, i) => ({ role: 'user' as const, content: `質問番号${i}について教えてください。` }));
    const out = await new Summarizer(() => s, llm.asClient()).summarize('前', many);
    expect(out.length).toBe(100);
    expect(out.startsWith('…')).toBe(true);
    expect(out).toContain('質問番号9');
    const short = await new Summarizer(() => s, llm.asClient()).summarize(null, [{ role: 'assistant', content: 'OK' }]);
    expect(short).toBe('- AI: OK');
  });

  it('Embedding 未設定、または文が無い場合は先頭文抽出', async () => {
    const s = defaultSettings();
    s.lightModel.embeddingModel = '';
    const llm = new FakeLlm();
    expect(await new Summarizer(() => s, llm.asClient()).summarize(null, items)).toContain('- ユーザ: システム1');
    const s2 = defaultSettings();
    expect(await new Summarizer(() => s2, llm.asClient()).summarize(null, [{ role: 'user', content: 'a' }])).toBe('- ユーザ: a');
    expect(llm.embedCalls).toHaveLength(0);
  });
});

describe('ContextBuilder', () => {
  function setup(threshold = 4, keep = 2) {
    const repos = createRepositories(openDatabase(':memory:'));
    const u = repos.users.create({ username: 'u', displayName: 'u', passwordHash: 'h', role: 'user' });
    const sess = repos.sessions.create(u.id, 't');
    const s = defaultSettings();
    s.history.compressThreshold = threshold;
    s.history.keepRecent = keep;
    s.history.maxCharsPerMessage = 100;
    const summarize = jest.fn(async (prev: string | null, items: { content: string }[]) => `${prev ? prev + '+' : ''}${items.map((i) => i.content).join(',')}`);
    const cb = new ContextBuilder(() => s, repos.sessions, repos.messages, { summarize } as never);
    return { repos, sess, cb, summarize };
  }

  it('閾値以下は全履歴をそのまま(ブロック・エラー・今回の質問は除外)', async () => {
    const { repos, sess, cb, summarize } = setup();
    repos.messages.add(sess.id, 'user', 'q1');
    repos.messages.add(sess.id, 'assistant', 'blocked', 'blocked');
    repos.messages.add(sess.id, 'assistant', 'err', 'error');
    repos.messages.add(sess.id, 'assistant', 'x'.repeat(200));
    const cur = repos.messages.add(sess.id, 'user', 'now');
    const ctx = await cb.build(repos.sessions.findById(sess.id)!, cur.id);
    expect(ctx.summary).toBeNull();
    expect(ctx.compressed).toBe(false);
    expect(ctx.recent.map((r) => r.content)).toEqual(['q1', 'x'.repeat(99) + '…']);
    expect(summarize).not.toHaveBeenCalled();
  });

  it('思考の過程は履歴にも要約の入力にも含めない', async () => {
    const { repos, sess, cb, summarize } = setup(2, 1);
    const thoughts = [{ kind: 'reasoning' as const, text: 'SECRET_THOUGHT' }];
    repos.messages.add(sess.id, 'user', 'q1');
    repos.messages.add(sess.id, 'assistant', 'a1', 'ok', [], null, { thoughts });
    repos.messages.add(sess.id, 'user', 'q2');
    repos.messages.add(sess.id, 'assistant', 'a2', 'ok', [], null, { thoughts });
    const cur = repos.messages.add(sess.id, 'user', 'now');
    const ctx = await cb.build(repos.sessions.findById(sess.id)!, cur.id);
    expect(ctx.compressed).toBe(true);
    expect(JSON.stringify(summarize.mock.calls)).not.toContain('SECRET_THOUGHT');
    expect(JSON.stringify(ctx)).not.toContain('SECRET_THOUGHT');
    expect(renderPrompt(ctx, 'now', [])).not.toContain('SECRET_THOUGHT');
  });

  it('対象システムを指定した質問は、履歴と要約の入力に対象システムを添える', async () => {
    const { repos, sess, cb, summarize } = setup(2, 1);
    repos.messages.add(sess.id, 'user', 'q1', 'ok', [], null, { system: 'system1' });
    repos.messages.add(sess.id, 'assistant', 'a1');
    repos.messages.add(sess.id, 'user', 'q2', 'ok', [], null, { system: 'system2' });
    const cur = repos.messages.add(sess.id, 'user', 'now', 'ok', [], null, { system: 'system2' });
    const ctx = await cb.build(repos.sessions.findById(sess.id)!, cur.id);
    expect(summarize.mock.calls[0][1].map((i) => i.content)).toEqual(['[対象システム: system1]\nq1', 'a1']);
    expect(ctx.recent.map((r) => r.content)).toEqual(['[対象システム: system2]\nq2']);
    // 対象システムは切り詰めた後に添える(本文に使える文字数を減らさない)
    repos.messages.add(sess.id, 'user', 'y'.repeat(100), 'ok', [], null, { system: 'system1' });
    const next = repos.messages.add(sess.id, 'user', 'now2');
    const ctx2 = await cb.build(repos.sessions.findById(sess.id)!, next.id);
    expect(ctx2.recent.find((r) => r.content.includes('y'))?.content).toBe(`[対象システム: system1]\n${'y'.repeat(100)}`);
  });

  it('閾値超過で古い履歴を要約し、再超過時は増分のみ要約する', async () => {
    const { repos, sess, cb, summarize } = setup(4, 2);
    for (let i = 1; i <= 5; i++) repos.messages.add(sess.id, i % 2 ? 'user' : 'assistant', `m${i}`);
    let cur = repos.messages.add(sess.id, 'user', 'now');
    let ctx = await cb.build(repos.sessions.findById(sess.id)!, cur.id);
    expect(ctx.summary).toBe('m1,m2,m3');
    expect(ctx.recent.map((r) => r.content)).toEqual(['m4', 'm5']);
    expect(ctx.compressed).toBe(true);
    expect(repos.sessions.findById(sess.id)).toMatchObject({ summary: 'm1,m2,m3', summarized_count: 3 });

    // 同じ範囲は再要約しない
    ctx = await cb.build(repos.sessions.findById(sess.id)!, cur.id);
    expect(summarize).toHaveBeenCalledTimes(1);
    expect(ctx.recent.map((r) => r.content)).toEqual(['m4', 'm5']);

    // 履歴が増えたら既存要約 + 増分
    repos.messages.add(sess.id, 'assistant', 'm7');
    cur = repos.messages.add(sess.id, 'user', 'now2');
    ctx = await cb.build(repos.sessions.findById(sess.id)!, cur.id);
    // 履歴 7 件(m1..m5, now, m7)→ 直近 2 件を残して m4,m5 を追加要約
    expect(ctx.summary).toBe('m1,m2,m3+m4,m5');
    expect(ctx.recent.map((r) => r.content)).toEqual(['now', 'm7']);
    expect(summarize).toHaveBeenCalledTimes(2);
  });

  it('renderPrompt', () => {
    expect(renderPrompt({ summary: null, recent: [], compressed: false }, 'Q', [])).toBe('## 今回の質問\nQ');
    const p = renderPrompt(
      {
        summary: 'S',
        recent: [
          { role: 'user', content: 'a' },
          { role: 'assistant', content: 'b' },
        ],
        compressed: true,
      },
      'Q',
      ['f.txt'],
    );
    expect(p).toContain('## これまでの会話の要約\nS');
    expect(p).toContain('### ユーザ\na\n\n### アシスタント\nb');
    expect(p).toContain('- attachments/f.txt');
    expect(p).not.toContain('対象システムの指定');
    const d = renderPrompt({ summary: null, recent: [], compressed: false }, 'Q', [], 'system1');
    expect(d).toBe(
      '## 対象システムの指定\nユーザは対象システムとして「system1」を指定しています。system1 についてだけ調べて回答してください。\n' +
        'システムを確かめる確認は返さないでください(環境を決めきれないときは確認を返してかまいません)。\n\n## 今回の質問\nQ',
    );
  });
});
