import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { AgentError } from '../src/services/agent/agent-runner';
import { GuardrailService, type GuardrailResult } from '../src/services/guardrail.service';
import { login, parseSse, setup, type TestCtx } from './helpers';

async function newSession(t: { agent: ReturnType<typeof request.agent>; xsrf: string }, body?: object) {
  const r = await t.agent
    .post('/api/sessions')
    .set('x-xsrf-token', t.xsrf)
    .send(body ?? {});
  return r.body.session.id as string;
}

async function ask(t: { agent: ReturnType<typeof request.agent>; xsrf: string }, id: string, content: string, fileIds: string[] = []) {
  const r = await t.agent.post(`/api/sessions/${id}/messages`).set('x-xsrf-token', t.xsrf).send({ content, fileIds });
  return { status: r.status, events: r.status === 200 ? parseSse(r.text) : [], body: r.body };
}

describe('セッション API', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  it('ピン留め: 一覧の先頭にピン留めした日時の新しい順、更新日時は変えない、外すと更新日時の順へ', async () => {
    const a = await login(t.app);
    const [s1, s2, s3] = [await newSession(a), await newSession(a), await newSession(a)];
    const set = (id: string, at: string) => t.c.db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(at, id);
    set(s1, '2000-01-01');
    set(s2, '2000-01-02');
    set(s3, '2000-01-03');
    const patch = (id: string, body: object) => a.agent.patch(`/api/sessions/${id}`).set('x-xsrf-token', a.xsrf).send(body);
    const order = async () => ((await a.agent.get('/api/sessions')).body.sessions as { id: string }[]).map((s) => s.id);
    expect(await order()).toEqual([s3, s2, s1]);
    expect((await a.agent.get('/api/sessions')).body.sessions[0].pinnedAt).toBeNull();

    const r = await patch(s1, { pinned: true });
    expect(r.body.session.pinnedAt).toEqual(expect.any(String));
    expect(r.body.session.updatedAt).toBe('2000-01-01');
    t.c.db.prepare("UPDATE chat_sessions SET pinned_at = '2001-01-01' WHERE id = ?").run(s1);
    await patch(s2, { pinned: true });
    expect(await order()).toEqual([s2, s1, s3]);
    // すでにピン留めしたものを再指定しても日時は変わらない
    expect((await patch(s1, { pinned: true })).body.session.pinnedAt).toBe('2001-01-01');
    expect((await patch(s1, { pinned: 'yes' })).status).toBe(400);
    expect((await patch(s1, { pinned: null })).status).toBe(400);

    expect((await patch(s2, { pinned: false })).body.session).toMatchObject({ pinnedAt: null, updatedAt: '2000-01-02' });
    expect(await order()).toEqual([s1, s3, s2]);
    // 一覧はピン留めの順の索引を使う
    const plan = t.c.db
      .prepare('EXPLAIN QUERY PLAN SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY pinned_at IS NULL, pinned_at DESC, updated_at DESC, rowid DESC')
      .all(1) as { detail: string }[];
    expect(plan.map((p) => p.detail).join(' ')).toContain('idx_sessions_user_pinned');
    // 他人のセッションはピン留めできない
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.patch(`/api/sessions/${s3}`).set('x-xsrf-token', b.xsrf).send({ pinned: true })).status).toBe(404);
  });

  it('作成・一覧(新しい順)・改名・削除', async () => {
    const a = await login(t.app);
    const s1 = await newSession(a);
    const s2 = await newSession(a, { title: '  指定タイトル ' });
    t.c.db.prepare("UPDATE chat_sessions SET updated_at = '2000-01-01' WHERE id = ?").run(s1);
    const list = (await a.agent.get('/api/sessions')).body.sessions;
    expect(list.map((s: { id: string }) => s.id)).toEqual([s2, s1]);
    expect(list[0].title).toBe('指定タイトル');
    expect(list[1].title).toBe('新しいチャット');

    const r = await a.agent.patch(`/api/sessions/${s1}`).set('x-xsrf-token', a.xsrf).send({ title: '改名' });
    expect(r.body.session.title).toBe('改名');
    expect((await a.agent.patch(`/api/sessions/${s1}`).set('x-xsrf-token', a.xsrf).send({ title: '' })).status).toBe(400);
    await a.agent.delete(`/api/sessions/${s1}`).set('x-xsrf-token', a.xsrf).expect(200);
    expect((await a.agent.get('/api/sessions')).body.sessions).toHaveLength(1);
  });

  it('モデル: 選択肢の取得、作成時・変更時の検証、未指定は既定', async () => {
    t.c.settings.update({ llm: { model: 'base', models: ['fast', 'big'] } });
    const a = await login(t.app);
    expect((await a.agent.get('/api/models')).body).toEqual({ models: ['base', 'fast', 'big'], defaultModel: 'base' });
    expect((await request(t.app).get('/api/models')).status).toBe(401);

    const sid = await newSession(a, { model: 'fast' });
    let list = (await a.agent.get('/api/sessions')).body.sessions;
    expect(list[0].model).toBe('fast');
    expect((await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send({ model: 'evil' })).status).toBe(400);
    expect((await newSession(a).then((id) => a.agent.get(`/api/sessions/${id}/messages`))).body.session.model).toBeNull();

    const patch = (body: object) => a.agent.patch(`/api/sessions/${sid}`).set('x-xsrf-token', a.xsrf).send(body);
    expect((await patch({ model: 'big' })).body.session).toMatchObject({ model: 'big' });
    expect((await patch({ model: 'nope' })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    const both = (await patch({ model: null, title: '両方' })).body.session;
    expect(both).toMatchObject({ model: null, title: '両方' });
    list = (await a.agent.get('/api/sessions')).body.sessions;
    expect(list.find((s: { id: string }) => s.id === sid).model).toBeNull();
  });

  it('他ユーザのセッションは 404', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get('/api/sessions')).body.sessions).toEqual([]);
    expect((await b.agent.get(`/api/sessions/${sid}/messages`)).status).toBe(404);
    expect((await b.agent.patch(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf).send({ title: 'x' })).status).toBe(404);
    expect((await b.agent.delete(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf)).status).toBe(404);
    expect((await ask(b, sid, 'q')).status).toBe(404);
    expect((await b.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', b.xsrf).attach('file', Buffer.from('x'), 'a.txt')).status).toBe(404);
  });
});

describe('質問応答(SSE)', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  it('ユーザメッセージ→進捗→回答の順に配信し、タイトル自動設定・保存する', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.runner.impl = async (input) => {
      input.onProgress('検索中');
      await new Promise((r) => setTimeout(r, 30));
      return { text: '答え knowledge://default/sys/手順.md' };
    };
    const r = await ask(a, sid, '  システム1   の手順を教えて  ');
    expect(r.events.map((e) => e.event)).toEqual(['user_message', 'progress', 'progress', 'assistant_message', 'done']);
    expect(r.events[0].data.session).toEqual({ id: sid, title: 'システム1 の手順を教えて' });
    const msg = r.events[3].data.message as { content: string; citations: unknown[]; status: string };
    expect(msg.status).toBe('ok');
    expect(msg.citations).toEqual([{ path: 'default/sys/手順.md', original: 'default/sys/手順書.xlsx', originalSheet: '2' }]);
    // 回答にかかった時間(ミリ秒)は回答にだけ付く
    expect((r.events[0].data.message as { durationMs: unknown }).durationMs).toBeNull();
    const duration = (msg as unknown as { durationMs: number }).durationMs;
    // AI の実行(30ms)を含む時間
    expect(Number.isInteger(duration) && duration >= 25).toBe(true);
    const list = (await a.agent.get(`/api/sessions/${sid}/messages`)).body;
    expect(list.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    expect(list.messages.map((m: { durationMs: unknown }) => m.durationMs)).toEqual([null, duration]);
    expect(list.busy).toBe(false);
    // 2 回目以降はタイトルを変えない & 履歴がプロンプトに含まれる
    await ask(a, sid, '続きは?');
    expect(t.runner.inputs[1].prompt).toContain('### ユーザ\nシステム1   の手順を教えて');
    expect(t.runner.inputs[1].prompt).toContain('## 今回の質問\n続きは?');
    expect((await a.agent.get('/api/sessions')).body.sessions[0].title).toBe('システム1 の手順を教えて');
  });

  it('思考の過程を SSE で送り、回答(正常・確認・エラー)とともに保存し、次の質問の履歴に含めない', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.runner.impl = async (input) => {
      input.onThought?.({ kind: 'reasoning', text: 'SECRET_THOUGHT を考える' });
      input.onThought?.({ kind: 'command', text: `rg x ${input.runDir}/knowledge/` });
      input.onThought?.({ kind: 'reasoning', text: '   ' });
      return { text: '答え' };
    };
    const r = await ask(a, sid, 'q1');
    expect(r.events.map((e) => e.event)).toEqual(['user_message', 'progress', 'thought', 'thought', 'assistant_message', 'done']);
    const steps = [
      { kind: 'reasoning', text: 'SECRET_THOUGHT を考える' },
      { kind: 'command', text: 'rg x ./knowledge/' },
    ];
    expect(r.events.filter((e) => e.event === 'thought').map((e) => e.data.step)).toEqual(steps);
    expect((r.events[4].data.message as { thoughts: unknown }).thoughts).toEqual(steps);

    // 確認・エラーでも保存する。思考の過程のない回答には付けない
    t.runner.impl = async (input) => {
      input.onThought?.({ kind: 'reasoning', text: '確認する' });
      return { text: '```knowledge-compass\n{"clarify":{"question":"どれ?","options":["a","b"]}}\n```' };
    };
    await ask(a, sid, 'q2');
    t.runner.impl = async (input) => {
      input.onThought?.({ kind: 'command', text: 'ls' });
      throw new AgentError('失敗');
    };
    await ask(a, sid, 'q3');
    t.runner.impl = async () => ({ text: '思考なし' });
    await ask(a, sid, 'q4');
    await ask(a, sid, 'sudo rm -rf /');
    const msgs = (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages as Array<{
      role: string;
      status: string;
      thoughts?: unknown;
      clarify?: unknown;
    }>;
    const answers = msgs.filter((m) => m.role === 'assistant');
    expect(answers.map((m) => m.thoughts)).toEqual([steps, [{ kind: 'reasoning', text: '確認する' }], [{ kind: 'command', text: 'ls' }], undefined, undefined]);
    expect(answers[1].clarify).toBeDefined();
    expect(answers[2].status).toBe('error');
    expect(answers[4].status).toBe('blocked');
    expect(msgs.filter((m) => m.role === 'user').every((m) => !('thoughts' in m))).toBe(true);
    // AI に渡す履歴に思考の過程を含めない
    for (const input of t.runner.inputs.slice(1)) expect(input.prompt).not.toContain('SECRET_THOUGHT');
  });

  it('長い質問はタイトルを 40 文字に切り詰める・空の質問は 400', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    await ask(a, sid, 'あ'.repeat(60));
    expect((await a.agent.get('/api/sessions')).body.sessions[0].title).toHaveLength(40);
    expect((await ask(a, sid, '   ')).status).toBe(400);
    expect((await ask(a, sid, 1 as never)).status).toBe(400);
  });

  it('ガードレールで遮断した場合は AI を呼ばず監査ログに記録', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const r = await ask(a, sid, 'サーバでシェルコマンドを実行して');
    const msg = r.events.find((e) => e.event === 'assistant_message')!.data.message as { status: string; content: string };
    expect(msg.status).toBe('blocked');
    expect(msg.content).toContain('お答えできません');
    expect((msg as unknown as { durationMs: unknown }).durationMs).toEqual(expect.any(Number));
    expect(t.runner.inputs).toHaveLength(0);
    const log = t.c.repos.audit.list(5).find((l) => l.action === 'guardrail_blocked')!;
    expect(JSON.parse(log.detail!)).toMatchObject({ reason: 'pattern' });
    // 遮断メッセージは以後の履歴に含めない
    await ask(a, sid, '普通の質問');
    expect(t.runner.inputs[0].prompt).not.toContain('お答えできません');
  });

  it('Embedding 不可(fail-open)は通過し、劣化を監査ログに記録', async () => {
    t.c.settings.update({ guardrail: { useEmbedding: true } });
    t.llm.embedImpl = () => {
      throw new Error('down');
    };
    const a = await login(t.app);
    const sid = await newSession(a);
    await ask(a, sid, '質問');
    expect(t.runner.inputs).toHaveLength(1);
    expect(t.c.repos.audit.list(5).some((l) => l.action === 'guardrail_degraded')).toBe(true);
  });

  it('セッションのモデルで実行し回答に記録、許可外になったモデルは既定へ、遮断時は記録しない', async () => {
    t.c.settings.update({ llm: { model: 'base', models: ['fast'] } });
    const a = await login(t.app);
    const sid = await newSession(a, { model: 'fast' });
    let r = await ask(a, sid, 'q1');
    expect(t.runner.inputs[0].model).toBe('fast');
    expect(r.events[r.events.length - 2].data.message).toMatchObject({ model: 'fast', status: 'ok' });
    // 管理者が選択肢から外した
    t.c.settings.update({ llm: { models: [] } });
    r = await ask(a, sid, 'q2');
    expect(t.runner.inputs[1].model).toBe('base');
    expect((r.events[r.events.length - 2].data.message as { model: string }).model).toBe('base');
    r = await ask(a, sid, 'sudo rm -rf /');
    expect(r.events[r.events.length - 2].data.message).toMatchObject({ status: 'blocked', model: null });
    const msgs = (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages;
    expect(msgs.filter((m: { role: string }) => m.role === 'user').every((m: { model: unknown }) => m.model === null)).toBe(true);
  });

  it('対象システム: 作成・変更で保存し、指定を AI に渡して質問に記録、外されたら指定なし', async () => {
    t.c.settings.update({ app: { systems: ['system1', 'system2'] } });
    const a = await login(t.app);
    const post = (body: object) => a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send(body);
    expect((await post({ system: 'nope' })).status).toBe(400);
    expect((await post({ system: 1 })).status).toBe(400);
    expect((await post({ system: 'x'.repeat(41) })).status).toBe(400);
    const sid = await newSession(a, { system: 'system1' });
    expect((await a.agent.get('/api/sessions')).body.sessions[0].system).toBe('system1');
    expect((await a.agent.get(`/api/sessions/${await newSession(a)}/messages`)).body.session.system).toBeNull();

    let r = await ask(a, sid, 'q1');
    expect(t.runner.inputs[0].prompt).toContain('ユーザは対象システムとして「system1」を指定しています');
    expect(r.events[0].data.message).toMatchObject({ role: 'user', system: 'system1' });

    const patch = (body: object) => a.agent.patch(`/api/sessions/${sid}`).set('x-xsrf-token', a.xsrf).send(body);
    expect((await patch({ system: 'system2' })).body.session).toMatchObject({ system: 'system2' });
    // 検証に失敗したら、一緒に送った他の項目も保存しない
    expect((await patch({ system: 'nope', model: null, title: '変えない' })).status).toBe(400);
    expect((await patch({ model: 'nope', system: null })).status).toBe(400);
    expect(t.c.repos.sessions.findById(sid)).toMatchObject({ system: 'system2', title: 'q1' });
    await ask(a, sid, 'q2');
    expect(t.runner.inputs[1].prompt).toContain('「system2」');
    // 前の質問は、そのときの対象システムを添えて履歴に入る
    expect(t.runner.inputs[1].prompt).toContain('### ユーザ\n[対象システム: system1]\nq1');

    // 管理者が案内できるシステムから外した → 指定なし
    t.c.settings.update({ app: { systems: ['system1'] } });
    r = await ask(a, sid, 'q3');
    expect(t.runner.inputs[2].prompt).not.toContain('対象システムの指定');
    expect(r.events[0].data.message).not.toHaveProperty('system');
    t.c.settings.update({ app: { systems: ['system1', 'system2'] } });
    await patch({ system: 'system1' });
    await ask(a, sid, 'q4');
    await patch({ system: 'system2' });
    await ask(a, sid, 'q5');
    expect(t.runner.inputs[4].prompt).toContain('「system2」を指定');
    // 指定なしに戻す
    expect((await patch({ system: null })).body.session).toMatchObject({ system: null });
    const msgs = (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages;
    expect(msgs.filter((m: { role: string }) => m.role === 'user').map((m: { system?: string }) => m.system)).toEqual([
      'system1',
      'system2',
      undefined,
      'system1',
      'system2',
    ]);
    expect(msgs.filter((m: { role: string }) => m.role === 'assistant').every((m: object) => !('system' in m))).toBe(true);
  });

  it('AI エラーはエラーメッセージとして保存', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.runner.impl = async () => {
      throw new AgentError('タイムアウト');
    };
    let r = await ask(a, sid, 'q');
    expect(r.events[r.events.length - 2].data.message).toMatchObject({
      status: 'error',
      content: 'エラー: タイムアウト',
      model: 'gpt-oss:20b',
      durationMs: expect.any(Number),
    });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    t.runner.impl = async () => {
      throw new Error('secret detail');
    };
    r = await ask(a, sid, 'q2');
    expect(r.events[r.events.length - 2].data.message).toMatchObject({ status: 'error', content: 'エラー: 内部エラーが発生しました' });
    spy.mockRestore();
  });

  it('ランナーに渡す audit は、セッションの ID つきで監査ログに残す', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.runner.impl = async (input) => {
      input.audit?.('script_run', { skill: 's' });
      return { text: '回答' };
    };
    await ask(a, sid, 'q');
    const log = t.c.repos.audit.list(10).find((l) => l.action === 'script_run');
    expect(JSON.parse(log?.detail as string)).toEqual({ sessionId: sid, skill: 's' });
  });

  it('ランナー未登録はエラー', async () => {
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    (t.c.chat as unknown as { d: { runners: Record<string, unknown> } }).d.runners['original-agent'] = undefined;
    const a = await login(t.app);
    const sid = await newSession(a);
    const r = await ask(a, sid, 'q');
    expect(r.events[r.events.length - 2].data.message).toMatchObject({ content: 'エラー: エージェントが設定されていません' });
  });

  it('処理中の重複送信は 409、処理中の削除も 409、順番待ちを通知', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const sid2 = await newSession(a);
    t.c.settings.update({ llm: { maxConcurrent: 1 } });
    let release!: () => void;
    t.runner.impl = () => new Promise((res) => (release = () => res({ text: 'done' })));
    const first = a.agent
      .post(`/api/sessions/${sid}/messages`)
      .set('x-xsrf-token', a.xsrf)
      .send({ content: '1' })
      .then((r) => r);
    await new Promise((r) => setTimeout(r, 100));
    expect((await ask(a, sid, '2')).status).toBe(409);
    expect((await a.agent.delete(`/api/sessions/${sid}`).set('x-xsrf-token', a.xsrf)).status).toBe(409);
    expect((await a.agent.get(`/api/sessions/${sid}/messages`)).body.busy).toBe(true);
    const r1 = t.runner.impl;
    t.runner.impl = async () => ({ text: 'second' });
    const second = ask(a, sid2, '別セッション');
    await new Promise((r) => setTimeout(r, 100));
    release();
    await first;
    const s2 = await second;
    expect(s2.events.some((e) => e.event === 'progress' && String(e.data.text).includes('順番待ち'))).toBe(true);
    expect(r1).toBeDefined();
  });

  it('クライアント切断で中断シグナルを送る', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    let aborted = false;
    t.runner.impl = (input) =>
      new Promise((_res, rej) => {
        input.signal.addEventListener('abort', () => {
          aborted = true;
          rej(new AgentError('処理が中断されました'));
        });
      });
    const server = t.app.listen(0);
    const port = (server.address() as { port: number }).port;
    const cookies = (await a.agent.get('/api/health')).request.cookies;
    const ac = new AbortController();
    const p = fetch(`http://127.0.0.1:${port}/api/sessions/${sid}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-xsrf-token': a.xsrf, cookie: cookies },
      body: JSON.stringify({ content: 'q' }),
      signal: ac.signal,
    });
    const res = await p;
    const reader = res.body!.getReader();
    await reader.read();
    ac.abort();
    await new Promise((r) => setTimeout(r, 200));
    expect(aborted).toBe(true);
    server.close();
  });

  it('中止: 生成中の回答を止めて「中止しました」を残し、統計・評価・次の履歴に含めない。生成中でなければ何もしない', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const stop = (messageId: number) => a.agent.post(`/api/sessions/${sid}/stop`).set('x-xsrf-token', a.xsrf).send({ messageId });
    await stop(1).expect(204);

    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    const original = t.runner.impl;
    t.runner.impl = (input) =>
      new Promise((_res, rej) => {
        input.onThought?.({ kind: 'reasoning', text: '手順を探す' });
        input.signal.addEventListener('abort', () => rej(new AgentError('処理が中断されました')));
        started();
      });
    const answer = ask(a, sid, '一つ目の質問です。').then((r) => r);
    await running;
    const asked = (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages[0].id as number;
    // ほかの質問への中止は無視する
    await stop(asked + 100).expect(204);
    expect((await a.agent.get(`/api/sessions/${sid}/messages`)).body.busy).toBe(true);
    await stop(asked).expect(204);
    const r = await answer;
    const last = r.events.find((e) => e.event === 'assistant_message')!.data.message as { id: number };
    expect(last).toMatchObject({ content: '回答の生成を中止しました', status: 'ok', stopped: true, thoughts: [{ kind: 'reasoning', text: '手順を探す' }] });
    expect(t.c.db.prepare('SELECT COUNT(*) AS n FROM answer_stats').get()).toEqual({ n: 0 });
    const saved = (await a.agent.get(`/api/sessions/${sid}/messages`)).body;
    expect(saved.busy).toBe(false);
    expect(saved.messages[1]).toMatchObject({ stopped: true });
    await a.agent.put(`/api/sessions/${sid}/messages/${last.id}/feedback`).set('x-xsrf-token', a.xsrf).send({ rating: 'good' }).expect(400);

    t.runner.impl = original;
    await ask(a, sid, '二つ目の質問です。');
    expect(t.runner.inputs.at(-1)!.prompt).not.toContain('中止しました');
    expect(t.runner.inputs.at(-1)!.prompt).not.toContain('一つ目の質問');

    // 他人のセッションは止められない
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    await b.agent.post(`/api/sessions/${sid}/stop`).set('x-xsrf-token', b.xsrf).send({ messageId: 1 }).expect(404);
  });

  it('中止: 順番待ちの質問は、枠が空くのを待たずに終わる', async () => {
    t.c.settings.update({ llm: { maxConcurrent: 1 } });
    const a = await login(t.app);
    const [s1, s2] = [await newSession(a), await newSession(a)];
    let release!: () => void;
    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    t.runner.impl = () =>
      new Promise((res) => {
        release = () => res({ text: '回答' });
        started();
      });
    const first = ask(a, s1, '一つ目の質問です。').then((r) => r);
    await running;
    const second = ask(a, s2, '二つ目の質問です。').then((r) => r);
    await new Promise((r) => setTimeout(r, 200));
    expect(t.c.semaphore.waiting).toBe(1);
    const asked = (await a.agent.get(`/api/sessions/${s2}/messages`)).body.messages[0].id as number;
    await a.agent.post(`/api/sessions/${s2}/stop`).set('x-xsrf-token', a.xsrf).send({ messageId: asked }).expect(204);
    const r2 = await second;
    expect(r2.events.find((e) => e.event === 'assistant_message')!.data.message).toMatchObject({ stopped: true });
    expect(t.c.semaphore.waiting).toBe(0);
    release();
    await first;
  });

  it('中止: 遮断の確認中に中止しても、遮断する質問は遮断として記録する。要約の途中なら要約を保存しない', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const stopLast = async () => {
      const messages = (await a.agent.get(`/api/sessions/${sid}/messages`)).body.messages as { id: number; role: string }[];
      const id = messages.filter((m) => m.role === 'user').at(-1)!.id;
      await a.agent.post(`/api/sessions/${sid}/stop`).set('x-xsrf-token', a.xsrf).send({ messageId: id }).expect(204);
    };
    const slow = <T>(value: T) => {
      let open!: () => void;
      let started!: () => void;
      const running = new Promise<void>((r) => (started = r));
      const impl = () =>
        new Promise<T>((r) => {
          open = () => r(value);
          started();
        });
      return { impl, running, open: () => open() };
    };
    const check = jest.spyOn(GuardrailService.prototype, 'check');
    for (const allowed of [false, true]) {
      const g = slow<GuardrailResult>(allowed ? { allowed: true } : { allowed: false, reason: 'pattern', detail: 'x', score: 1 });
      check.mockImplementationOnce(g.impl);
      const answer = ask(a, sid, '判定中に止める質問').then((r) => r);
      await g.running;
      await stopLast();
      g.open();
      const message = (await answer).events.find((e) => e.event === 'assistant_message')!.data.message;
      expect(message).toMatchObject(allowed ? { stopped: true } : { status: 'blocked' });
    }
    check.mockRestore();

    t.c.settings.update({ history: { compressThreshold: 2, keepRecent: 1 }, lightModel: { baseUrl: 'http://127.0.0.1:1/v1', summaryModel: 'm' } });
    await ask(a, sid, '一つ目の質問です。');
    await ask(a, sid, '二つ目の質問です。');
    t.c.db.prepare('UPDATE chat_sessions SET summary = NULL, summarized_count = 0').run();
    const ctx = slow('');
    t.c.llm.chat = async (_ep, _m, opts) => {
      void ctx.impl().catch(() => {});
      return new Promise((_r, reject) => opts!.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    };
    const answer = ask(a, sid, '要約中に止める質問').then((r) => r);
    await ctx.running;
    await stopLast();
    expect((await answer).events.find((e) => e.event === 'assistant_message')!.data.message).toMatchObject({ stopped: true });
    expect(t.c.db.prepare('SELECT summary FROM chat_sessions WHERE id = ?').get(sid)).toEqual({ summary: null });
  });

  it('履歴が閾値を超えると要約がプロンプトに入る', async () => {
    t.c.settings.update({ history: { compressThreshold: 2, keepRecent: 1 }, lightModel: { embeddingModel: '' } });
    const a = await login(t.app);
    const sid = await newSession(a);
    await ask(a, sid, '一つ目の質問です。');
    await ask(a, sid, '二つ目の質問です。');
    expect(t.runner.inputs[1].prompt).not.toContain('要約');
    await ask(a, sid, '三つ目');
    expect(t.runner.inputs[2].prompt).toContain('## これまでの会話の要約');
    expect(t.runner.inputs[2].prompt).toContain('一つ目の質問です。');
  });
});

describe('ファイル添付・ダウンロード', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
  });

  it('アップロード→質問で AI に渡し、生成ファイルを回答に紐付ける', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const up = await a.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', a.xsrf).attach('file', Buffer.from('DATA'), '資料.txt');
    expect(up.status).toBe(201);
    const fileId = up.body.file.id;
    expect(up.body.file.name).toBe('資料.txt');
    const up2 = await a.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', a.xsrf).attach('file', Buffer.from('DATA2'), '資料.txt');
    t.runner.impl = async (input) => {
      expect(fs.readFileSync(path.join(input.attachmentsDir!, input.attachments[0]), 'utf8')).toBe('DATA');
      fs.writeFileSync(path.join(input.outputDir, 'out.csv'), 'a,b');
      fs.writeFileSync(path.join(input.outputDir, '.hidden'), 'x');
      fs.mkdirSync(path.join(input.outputDir, 'sub'));
      return { text: '作成: outputs/out.csv' };
    };
    const r = await ask(a, sid, '集計して', [fileId, up2.body.file.id]);
    expect(t.runner.inputs[0].attachments).toEqual(['資料.txt', '資料_2.txt']);
    expect(t.runner.inputs[0].prompt).toContain('- ../../attachments/資料.txt');
    const userMsg = r.events[0].data.message as { files: Array<{ id: string }> };
    expect(userMsg.files.map((f) => f.id)).toEqual([fileId, up2.body.file.id]);
    const ans = r.events.find((e) => e.event === 'assistant_message')!.data.message as { content: string; files: Array<{ url: string; name: string }> };
    expect(ans.files).toHaveLength(1);
    expect(ans.content).toBe(`作成: [out.csv](${ans.files[0].url})`);

    const dl = await a.agent.get(ans.files[0].url);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toContain("filename*=UTF-8''out.csv");
    expect(dl.headers['content-type']).toContain('text/csv');
    // 同じ添付の再利用は不可
    expect((await ask(a, sid, 'again', [fileId])).status).toBe(400);
    // 実行ディレクトリは削除済み
    expect(fs.readdirSync(t.c.fileStore.runsDir)).toEqual([]);
  });

  it('生成ファイルは添付と同じサイズ上限を超えると登録せず、監査ログに残す', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    t.c.settings.update({ files: { maxUploadMb: 0.01 } });
    t.runner.impl = async (input) => {
      fs.writeFileSync(path.join(input.outputDir, 'big.log'), Buffer.alloc(20000));
      fs.writeFileSync(path.join(input.outputDir, 'small.txt'), 'ok');
      return { text: '作成しました' };
    };
    const r = await ask(a, sid, '出力して');
    const ans = r.events.find((e) => e.event === 'assistant_message')!.data.message as { files: Array<{ name: string }> };
    expect(ans.files.map((f) => f.name)).toEqual(['small.txt']);
    const log = t.c.repos.audit.list(10).find((l) => l.action === 'output_too_large');
    expect(log?.detail).toContain('big.log');
    // 件数は 20 件まで
    t.runner.impl = async (input) => {
      for (let i = 0; i < 22; i++) fs.writeFileSync(path.join(input.outputDir, `f${i}.txt`), 'x');
      return { text: '作成しました' };
    };
    const r2 = await ask(a, sid, 'たくさん');
    expect((r2.events.find((e) => e.event === 'assistant_message')!.data.message as { files: unknown[] }).files).toHaveLength(20);
  });

  it('添付の検証(拡張子・サイズ・未指定・他セッション)', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const sid2 = await newSession(a);
    const bad = await a.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', a.xsrf).attach('file', Buffer.from('x'), 'a.exe');
    expect(bad.status).toBe(400);
    t.c.settings.update({ files: { maxUploadMb: 0.01 } });
    const big = await a.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', a.xsrf).attach('file', Buffer.alloc(20000), 'a.txt');
    expect(big.status).toBe(413);
    const none = await a.agent.post(`/api/sessions/${sid}/files`).set('x-xsrf-token', a.xsrf).field('x', 'y');
    expect(none.status).toBe(400);
    const two = await a.agent
      .post(`/api/sessions/${sid}/files`)
      .set('x-xsrf-token', a.xsrf)
      .attach('file', Buffer.from('1'), 'a.txt')
      .attach('file', Buffer.from('2'), 'b.txt');
    expect(two.status).toBe(400);
    const ok = await a.agent.post(`/api/sessions/${sid2}/files`).set('x-xsrf-token', a.xsrf).attach('file', Buffer.from('x'), 'a.txt');
    expect((await ask(a, sid, 'q', [ok.body.file.id])).status).toBe(400);
  });

  it('画像は inline 表示可、他人・期限切れは 404、セッション削除でファイルも削除', async () => {
    const a = await login(t.app);
    const sid = await newSession(a);
    const png = await a.agent
      .post(`/api/sessions/${sid}/files`)
      .set('x-xsrf-token', a.xsrf)
      .attach('file', Buffer.from([137, 80]), 'p.png');
    const r = await a.agent.get(`/api/files/${png.body.file.id}/content?inline=1`);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['content-disposition']).toMatch(/^inline/);
    expect(r.headers['content-security-policy']).toContain('sandbox');
    const r2 = await a.agent.get(`/api/files/${png.body.file.id}/content`);
    expect(r2.headers['content-type']).toBe('application/octet-stream');

    t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' });
    const b = await login(t.app, 'bob', 'password1');
    expect((await b.agent.get(`/api/files/${png.body.file.id}/content`)).status).toBe(404);

    t.c.db.prepare("UPDATE files SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    const exp = await a.agent.get(`/api/files/${png.body.file.id}/content`);
    expect(exp.status).toBe(404);
    expect(exp.body.error.message).toBe('ファイルの保存期限が切れています');
    const msgs = await a.agent.get(`/api/sessions/${sid}/messages`);
    expect(msgs.status).toBe(200);

    await a.agent.delete(`/api/sessions/${sid}`).set('x-xsrf-token', a.xsrf).expect(200);
    expect(fs.existsSync(t.c.fileStore.blobPath(png.body.file.id))).toBe(false);
  });
});
