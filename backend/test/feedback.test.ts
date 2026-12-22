import { login, parseSse, setup, type TestCtx } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

async function newSession(a: Agent): Promise<string> {
  return (await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send({})).body.session.id as string;
}
async function ask(a: Agent, sid: string, content: string) {
  const r = await a.agent.post(`/api/sessions/${sid}/messages`).set('x-xsrf-token', a.xsrf).send({ content });
  return parseSse(r.text);
}
const answerId = (events: ReturnType<typeof parseSse>): number => (events.find((e) => e.event === 'assistant_message')!.data.message as { id: number }).id;
const questionId = (events: ReturnType<typeof parseSse>): number => (events[0].data.message as { id: number }).id;

describe('回答へのフィードバック', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });
  const put = (sid: string, mid: number, body: object, who: Agent = a) =>
    who.agent.put(`/api/sessions/${sid}/messages/${mid}/feedback`).set('x-xsrf-token', who.xsrf).send(body);
  const del = (sid: string, mid: number, who: Agent = a) => who.agent.delete(`/api/sessions/${sid}/messages/${mid}/feedback`).set('x-xsrf-token', who.xsrf);
  const messages = async (sid: string) => (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages as Array<Record<string, unknown>>;

  it('保存・更新・取り消し。写しを記録し、メッセージに自分のフィードバックを付ける', async () => {
    t.c.settings.update({ app: { systems: ['system1'] } });
    const sid = await newSession(a);
    await a.agent.patch(`/api/sessions/${sid}`).set('x-xsrf-token', a.xsrf).send({ system: 'system1' });
    t.runner.impl = async (input) => {
      input.onThought?.({ kind: 'command', text: 'rg 手順 ./knowledge/' });
      return { text: '答え\n\n```knowledge-compass\n{"routes":[{"system":"system1","environment":"本番","agent":"knowledge-search","reason":"理由"}]}\n```' };
    };
    const ev = await ask(a, sid, '手順は?');
    const mid = answerId(ev);
    expect((await put(sid, mid, { rating: 'bad', memo: '  system2 も見てほしい ' })).body.feedback).toEqual({ rating: 'bad', memo: 'system2 も見てほしい' });
    const row = t.c.repos.feedback.findByMessage(mid)!;
    expect(row).toMatchObject({ question: '手順は?', system: 'system1', answer: '答え', model: expect.any(String), status: 'open', user_id: 1 });
    expect(JSON.parse(row.thoughts!)).toEqual([{ kind: 'command', text: 'rg 手順 ./knowledge/' }]);
    expect(JSON.parse(row.routes!)[0]).toMatchObject({ system: 'system1' });
    expect((await a.agent.get(`/api/admin/feedback/${row.id}`)).body.feedback.routes[0]).toMatchObject({ system: 'system1', agent: 'knowledge-search' });
    const list = await messages(sid);
    expect(list.find((m) => m.id === mid)!.feedback).toEqual({ rating: 'bad', memo: 'system2 も見てほしい' });
    expect(list.find((m) => m.role === 'user')).not.toHaveProperty('feedback');

    // 更新すると評価とメモが変わり、状態が未対応に戻る。写しは最初のまま
    await new Promise((r) => setTimeout(r, 5));
    t.c.repos.feedback.setStatus([row.id], 'done');
    expect(t.c.repos.feedback.findById(row.id)!.updated_at > row.updated_at).toBe(true);
    expect((await put(sid, mid, { rating: 'good' })).body.feedback).toEqual({ rating: 'good', memo: '' });
    expect(t.c.repos.feedback.findByMessage(mid)).toMatchObject({ id: row.id, rating: 'good', memo: '', status: 'open', question: '手順は?' });

    await del(sid, mid).expect(200);
    expect(t.c.repos.feedback.findByMessage(mid)).toBeUndefined();
    expect((await messages(sid)).find((m) => m.id === mid)).not.toHaveProperty('feedback');
  });

  it('確認の回答は問いと選択肢を写す。会話・アカウントを削除しても写しは残る', async () => {
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'ボブ', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    const sid = await newSession(b);
    t.runner.impl = async () => ({
      text: '確認させてください。\n\n```knowledge-compass\n{"clarify":{"question":"どちら?","reason":"r","options":["system1","system2"]}}\n```',
    });
    const mid = answerId(await ask(b, sid, 'どっち'));
    await put(sid, mid, { rating: 'bad', memo: 'm' }, b).expect(200);
    expect(t.c.repos.feedback.findByMessage(mid)!.answer).toBe('確認: どちら?\n理由: r\n- system1\n- system2');

    // 確認に選択肢で答えた後の回答は、元の質問までさかのぼり、確認の問いと答えを添える(確認が続いても)
    const mid2 = answerId(await ask(b, sid, 'system1'));
    t.runner.impl = async () => ({ text: '答え' });
    const mid3 = answerId(await ask(b, sid, '本番'));
    await put(sid, mid3, { rating: 'good' }, b).expect(200);
    expect(t.c.repos.feedback.findByMessage(mid3)!.question).toBe('どっち\n(確認「どちら?」への回答: system1)\n(確認「どちら?」への回答: 本番)');
    expect(mid2).toBeLessThan(mid3);

    await del(sid, mid3, b).expect(200);
    await b.agent.delete(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf).expect(200);
    const [kept] = t.c.repos.feedback.list({ limit: 10, offset: 0 }).items;
    expect(kept).toMatchObject({ message_id: null, question: 'どっち', memo: 'm', display_name: 'ボブ' });
    t.c.userAdmin.delete(1, t.c.repos.users.findByUsername('bob')!.id);
    expect(t.c.repos.feedback.findById(kept.id)).toMatchObject({ user_id: null, display_name: null, question: 'どっち' });
    // 管理画面: 元の回答・アカウントがないことが分かる。思考の過程・経路のない写しは空
    expect((await a.agent.get('/api/admin/feedback')).body.items[0]).toMatchObject({ userName: null, messageExists: false, thoughtCount: 0 });
    expect((await a.agent.get(`/api/admin/feedback/${kept.id}`)).body.feedback).toMatchObject({ thoughts: [], routes: [], userName: null });
  });

  it('質問・遮断・エラーの回答、他人のセッション、ないメッセージ、不正な入力は保存しない', async () => {
    const sid = await newSession(a);
    const ev = await ask(a, sid, 'q');
    const qid = questionId(ev);
    const mid = answerId(ev);
    expect((await put(sid, qid, { rating: 'good' })).status).toBe(400);
    const blocked = answerId(await ask(a, sid, 'sudo rm -rf /'));
    expect((await put(sid, blocked, { rating: 'good' })).status).toBe(400);
    t.runner.impl = async () => {
      throw new Error('x');
    };
    const err = answerId(await ask(a, sid, 'q2'));
    expect((await put(sid, err, { rating: 'bad' })).status).toBe(400);
    expect((await del(sid, err)).status).toBe(400);
    expect((await put(sid, 999999, { rating: 'bad' })).status).toBe(404);
    expect((await del(sid, 999999)).status).toBe(404);
    expect((await put(sid, mid, { rating: 'meh' })).status).toBe(400);
    expect((await put(sid, mid, { rating: 'bad', memo: 'x'.repeat(2001) })).status).toBe(400);
    expect((await a.agent.put(`/api/sessions/${sid}/messages/abc/feedback`).set('x-xsrf-token', a.xsrf).send({ rating: 'bad' })).status).toBe(400);
    // 他人のセッション: 404
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await put(sid, mid, { rating: 'good' }, b)).status).toBe(404);
    expect((await del(sid, mid, b)).status).toBe(404);
    // 別のセッションのメッセージ: 404
    const other = await newSession(a);
    expect((await put(other, mid, { rating: 'good' })).status).toBe(404);
    expect(t.c.repos.feedback.list({ limit: 10, offset: 0 }).total).toBe(0);
  });

  it('理由のない確認・直前に質問のない回答も写せる', async () => {
    const sid = await newSession(a);
    const s = t.c.repos.sessions.findById(sid)!;
    const m = t.c.repos.messages.add(s.id, 'assistant', 'c', 'ok', [], null, { clarify: { question: 'Q', options: ['x', 'y'] } });
    await put(sid, m.id, { rating: 'good' }).expect(200);
    expect(t.c.repos.feedback.findByMessage(m.id)).toMatchObject({ question: '', system: null, answer: '確認: Q\n- x\n- y' });
  });

  it('フィードバックは次の質問の履歴と要約に入らない', async () => {
    const sid = await newSession(a);
    const mid = answerId(await ask(a, sid, 'q1'));
    await put(sid, mid, { rating: 'bad', memo: 'SECRET_MEMO' }).expect(200);
    await ask(a, sid, 'q2');
    expect(t.runner.inputs[1].prompt).not.toContain('SECRET_MEMO');
  });

  it('管理 API: 一覧(新しい順・絞り込み・ページ)・詳細・状態・削除。利用者は使えない', async () => {
    const sid = await newSession(a);
    const ids: number[] = [];
    for (const [i, rating, memo] of [
      [1, 'good', ''],
      [2, 'bad', 'メモ2'],
      [3, 'bad', ''],
    ] as const) {
      t.runner.impl = async (input) => {
        input.onThought?.({ kind: 'reasoning', text: `考え${i}` });
        return { text: `答え${i}`.repeat(i === 3 ? 100 : 1) };
      };
      const mid = answerId(await ask(a, sid, `質問${i}`));
      await put(sid, mid, { rating, memo }).expect(200);
      ids.push(t.c.repos.feedback.findByMessage(mid)!.id);
      t.c.db.prepare('UPDATE feedback SET created_at = ? WHERE id = ?').run(`2026-01-0${i}`, ids[ids.length - 1]);
    }
    const get = (q: string) => a.agent.get(`/api/admin/feedback${q}`);
    const r = (await get('')).body;
    expect(r.total).toBe(3);
    expect(r.items.map((x: { id: number }) => x.id)).toEqual([ids[2], ids[1], ids[0]]);
    expect(r.items[0]).toMatchObject({ rating: 'bad', question: '質問3', thoughtCount: 1, userName: '管理者', status: 'open', messageExists: true });
    expect(r.items[0].answer).toHaveLength(200);
    expect((await get('?rating=bad')).body.total).toBe(2);
    expect((await get('?hasMemo=true')).body.items.map((x: { memo: string }) => x.memo)).toEqual(['メモ2']);
    expect((await get('?limit=1&offset=1')).body).toMatchObject({ total: 3, items: [{ id: ids[1] }] });
    expect((await get('?limit=0')).status).toBe(400);

    const d = (await a.agent.get(`/api/admin/feedback/${ids[1]}`)).body.feedback;
    expect(d).toMatchObject({ id: ids[1], memo: 'メモ2', question: '質問2', answer: '答え2', thoughts: [{ kind: 'reasoning', text: '考え2' }], routes: [] });
    expect((await a.agent.get('/api/admin/feedback/999999')).status).toBe(404);

    const patch = (body: object) => a.agent.patch('/api/admin/feedback').set('x-xsrf-token', a.xsrf).send(body);
    expect((await patch({ ids: [ids[0], ids[1], 999999], status: 'done' })).body).toEqual({ updated: 2 });
    expect((await get('?status=open')).body.items.map((x: { id: number }) => x.id)).toEqual([ids[2]]);
    expect((await get('?status=done')).body.total).toBe(2);
    expect((await patch({ ids: [], status: 'done' })).status).toBe(400);

    await a.agent.delete(`/api/admin/feedback/${ids[0]}`).set('x-xsrf-token', a.xsrf).expect(200);
    expect((await a.agent.delete(`/api/admin/feedback/${ids[0]}`).set('x-xsrf-token', a.xsrf)).status).toBe(404);
    expect(t.c.repos.audit.list(5).some((l) => l.action === 'feedback_deleted')).toBe(true);

    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get('/api/admin/feedback')).status).toBe(403);
    expect((await b.agent.get(`/api/admin/feedback/${ids[1]}`)).status).toBe(403);
  });
});
