import { extractRoute, skillFromCommand } from '../src/services/route.service';
import { openDatabase } from '../src/db/database';
import { MessageRepository } from '../src/repositories/message.repository';
import { login, parseSse, setup, type TestCtx } from './helpers';
import request from 'supertest';

const known = { skills: ['sys1-search', 'sys2-search'], systems: ['system1', 'system2'] };
const block = (o: unknown) => '```knowledge-compass\n' + (typeof o === 'string' ? o : JSON.stringify(o)) + '\n```';

describe('extractRoute', () => {
  it('改名の前の言語名 shirube のブロックも読み取る(保存済みの AGENTS.md)', () => {
    const r = extractRoute('回答\n```shirube\n{"clarify":{"question":"どれ?","options":["a","b"]}}\n```', { skills: [], systems: [] });
    expect(r.content).not.toContain('shirube');
    expect(r.clarify?.options).toEqual(['a', 'b']);
  });

  it('経路を取り出して本文から除く', () => {
    const r = extractRoute(
      `答えです。\n\n${block({ routes: [{ system: ' system1 ', environment: ' 本番 ', agent: 'sys1-search', reason: ' 理由 ' }] })}\n`,
      known,
    );
    expect(r).toEqual({ content: '答えです。', routes: [{ system: 'system1', environment: '本番', agent: 'sys1-search', reason: '理由' }] });
  });

  it('未登録のスキル・システム、形式違反を捨て、最大 3 件・文字数で切り詰める', () => {
    const long = 'あ'.repeat(300);
    const routes = [
      { system: 'system1', agent: 'unknown' },
      { system: 'system9', agent: 'sys1-search' },
      { system: '', agent: 'sys1-search' },
      { agent: 'sys1-search' },
      'x',
      { system: 'system1', agent: 'sys1-search', environment: '   ', reason: '' },
      { system: 'system2', agent: 'sys2-search', environment: 'e'.repeat(30), reason: long },
      { system: 'system1', agent: 'sys2-search' },
      { system: 'system2', agent: 'sys1-search' },
    ];
    const r = extractRoute(block({ routes }), known);
    expect(r.routes).toHaveLength(3);
    expect(r.routes[0]).toEqual({ system: 'system1', agent: 'sys1-search' });
    expect(r.routes[1].environment).toHaveLength(20);
    expect(r.routes[1].reason).toHaveLength(200);
    expect(r.routes[2]).toEqual({ system: 'system1', agent: 'sys2-search' });
  });

  it('案内できるシステムが空なら照合しない(長すぎる名前は捨てる)', () => {
    const r = extractRoute(
      block({
        routes: [
          { system: 'どこでも', agent: 'sys1-search' },
          { system: 'x'.repeat(41), agent: 'sys1-search' },
        ],
      }),
      {
        skills: known.skills,
        systems: [],
      },
    );
    expect(r.routes).toEqual([{ system: 'どこでも', agent: 'sys1-search' }]);
  });

  it('ブロックなし・不正 JSON・JSON がオブジェクトでない・routes が配列でない場合は経路なし', () => {
    expect(extractRoute('  本文  ', known)).toEqual({ content: '本文', routes: [] });
    expect(extractRoute(`本文\n${block('{"routes": [')}`, known)).toEqual({ content: '本文', routes: [] });
    expect(extractRoute(`本文\n${block('null')}`, known)).toEqual({ content: '本文', routes: [] });
    expect(extractRoute(`本文\n${block({ routes: 'x' })}`, known)).toEqual({ content: '本文', routes: [] });
  });

  it('複数のブロックは最後を採用し、すべて本文から除く', () => {
    const r = extractRoute(
      `A\n${block({ routes: [{ system: 'system1', agent: 'sys1-search' }] })}\n\n\n\nB\n${block({ routes: [{ system: 'system2', agent: 'sys2-search' }] })}`,
      known,
    );
    expect(r.content).toBe('A\n\nB');
    expect(r.routes).toEqual([{ system: 'system2', agent: 'sys2-search' }]);
  });

  it('確認: 有効なら本文を問いと理由から作り、経路は付けない', () => {
    const clarify = { question: ' どちら? ', reason: ' 両方にあります ', options: ['system1', 'system2'] };
    expect(extractRoute(`前置き\n${block({ clarify, routes: [{ system: 'system1', agent: 'sys1-search' }] })}`, known)).toEqual({
      content: 'どちら?\n\n両方にあります',
      routes: [],
      clarify: { question: 'どちら?', reason: '両方にあります', options: ['system1', 'system2'] },
    });
    expect(extractRoute(block({ clarify: { question: 'Q', options: ['a', 'b', 'c', 'd'] } }), known).clarify).toEqual({
      question: 'Q',
      options: ['a', 'b', 'c', 'd'],
    });
  });

  it('確認の違反(選択肢 1 件・5 件・重複・長すぎる・問いなし)は通常の回答として扱う', () => {
    const bad = [
      { question: 'Q', options: ['a'] },
      { question: 'Q', options: ['a', 'b', 'c', 'd', 'e'] },
      { question: 'Q', options: ['a', 'a'] },
      { question: 'Q', options: ['a', 'b'.repeat(41)] },
      { question: ' ', options: ['a', 'b'] },
      { question: 'Q'.repeat(201), options: ['a', 'b'] },
    ];
    for (const clarify of bad) {
      const r = extractRoute(`本文\n${block({ clarify })}`, known);
      expect(r).toEqual({ content: '本文', routes: [] });
    }
  });
});

describe('skillFromCommand', () => {
  it('登録済みスキルの SKILL.md だけを返す', () => {
    expect(skillFromCommand('cat .github/skills/x/SKILL.md && cat .agents/skills/sys2-search/SKILL.md', known.skills)).toBe('sys2-search');
    expect(skillFromCommand('cat skills/sys1-search/README.md', known.skills)).toBeUndefined();
  });
});

describe('MessageRepository の経路・確認', () => {
  it('保存して読み出せ、なしは NULL', () => {
    const db = openDatabase(':memory:');
    db.prepare("INSERT INTO users (username, display_name, password_hash, role, is_active, created_at) VALUES ('u','u','x','user',1,'t')").run();
    db.prepare("INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES ('s', 1, 't', 't', 't')").run();
    const repo = new MessageRepository(db);
    const a = repo.add('s', 'assistant', 'x', 'ok', [], 'm', { routes: [{ system: 's', agent: 'a' }] });
    const b = repo.add('s', 'assistant', 'y', 'ok', [], 'm', { routes: [], clarify: { question: 'q', options: ['1', '2'] } });
    const c = repo.add('s', 'user', 'z');
    expect([a.routes, a.clarify, b.routes, c.routes, c.clarify]).toEqual(['[{"system":"s","agent":"a"}]', null, null, null, null]);
    expect(JSON.parse(b.clarify as string)).toEqual({ question: 'q', options: ['1', '2'] });
  });
});

async function newSession(a: { agent: ReturnType<typeof request.agent>; xsrf: string }) {
  return (await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send({})).body.session.id as string;
}
async function ask(a: { agent: ReturnType<typeof request.agent>; xsrf: string }, id: string, content: string) {
  const r = await a.agent.post(`/api/sessions/${id}/messages`).set('x-xsrf-token', a.xsrf).send({ content, fileIds: [] });
  return parseSse(r.text);
}

describe('質問応答の経路と確認', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
    t.c.settings.update({ app: { systems: ['sys'] } });
  });

  it('途中の route イベントを送り、経路付きで保存する(根拠の検出対象にしない)', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.runner.impl = async (input) => {
      expect(input.skills).toEqual(['knowledge-search']);
      input.onRoute?.('knowledge-search');
      return {
        text: `答え knowledge://default/sys/手順.md\n${block({
          routes: [
            { system: 'sys', agent: 'knowledge-search', reason: 'R' },
            { system: 'x', agent: 'knowledge-search' },
          ],
        })}`,
      };
    };
    const events = await ask(a, sid, '手順は?');
    expect(events.map((e) => e.event)).toEqual(['user_message', 'progress', 'route', 'assistant_message', 'done']);
    expect(events[2].data).toEqual({ type: 'route', agent: 'knowledge-search' });
    const msg = events[3].data.message as { content: string; routes: unknown; citations: unknown[] };
    expect(msg.content).not.toContain('original-agent');
    expect(msg.routes).toEqual([{ system: 'sys', agent: 'knowledge-search', reason: 'R' }]);
    expect(msg.citations).toHaveLength(1);
    const list = (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages;
    expect(list[0].routes).toBeUndefined();
    expect(list[1].routes).toEqual(msg.routes);
  });

  it('確認を保存し、選択肢の文言は通常の質問として履歴付きで処理する', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.runner.impl = async () => ({ text: block({ clarify: { question: 'どちら?', reason: '両方', options: ['sys', 'other'] } }) });
    const first = await ask(a, sid, 'バッチは?');
    const msg = first[first.length - 2].data.message as { content: string; clarify: unknown; routes?: unknown };
    expect(msg.content).toBe('どちら?\n\n両方');
    expect(msg.clarify).toEqual({ question: 'どちら?', reason: '両方', options: ['sys', 'other'] });
    expect(msg.routes).toBeUndefined();
    t.runner.impl = async () => ({ text: '経路なしの答え' });
    const second = await ask(a, sid, 'sys');
    expect(t.runner.inputs[1].prompt).toContain('### アシスタント\nどちら?\n\n両方');
    expect(t.runner.inputs[1].prompt).toContain('## 今回の質問\nsys');
    const m2 = second[second.length - 2].data.message as { content: string; status: string };
    expect(m2).toMatchObject({ content: '経路なしの答え', status: 'ok' });
  });

  it('アプリ設定の systems はログイン済みにだけ返す。設定は検証する', async () => {
    const anon = await request(t.app).get('/api/config');
    expect(anon.body.systems).toBeUndefined();
    expect(anon.body.knowledge).toBeUndefined();
    const a = await login(t.app);
    expect((await a.agent.get('/api/config')).body.systems).toEqual(['sys']);
    expect((await a.agent.get('/api/config')).body.knowledge).toEqual({ names: ['default'] });
    const dup = await a.agent
      .put('/api/admin/settings')
      .set('x-xsrf-token', a.xsrf)
      .send({ app: { systems: ['a', 'a'] } });
    expect(dup.status).toBe(400);
    const many = await a.agent
      .put('/api/admin/settings')
      .set('x-xsrf-token', a.xsrf)
      .send({ app: { systems: Array.from({ length: 21 }, (_, i) => `s${i}`) } });
    expect(many.status).toBe(400);
    const long = await a.agent
      .put('/api/admin/settings')
      .set('x-xsrf-token', a.xsrf)
      .send({ app: { systems: ['x'.repeat(41)] } });
    expect(long.status).toBe(400);
  });
});
