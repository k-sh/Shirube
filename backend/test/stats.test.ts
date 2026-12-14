import { AgentError } from '../src/services/agent/agent-runner';
import { login, parseSse, setup, type TestCtx } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

async function newSession(a: Agent): Promise<string> {
  return (await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send({})).body.session.id as string;
}
async function ask(a: Agent, sid: string, content: string) {
  const r = await a.agent.post(`/api/sessions/${sid}/messages`).set('x-xsrf-token', a.xsrf).send({ content });
  return (parseSse(r.text).find((e) => e.event === 'assistant_message')!.data.message as { id: number }).id;
}
const routed = (agent: string, system = 'system1') => `答え\n\n\`\`\`shirube\n{"routes":[{"system":"${system}","agent":"${agent}"}]}\n\`\`\``;

describe('統計用の記録', () => {
  let t: TestCtx;
  beforeEach(async () => {
    t = await setup();
    t.c.settings.update({ app: { systems: ['system1'] } });
  });

  it('正常・確認・エラー・遮断の回答で記録を残し、本文を含めず、会話とアカウントを削除しても残る', async () => {
    const bobId = t.c.userAdmin.create(1, { username: 'bob', displayName: 'b', password: 'password1', role: 'user' }).id;
    const b = await login(t.app, 'bob', 'password1');
    const sid = await newSession(b);
    await b.agent.patch(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf).send({ system: 'system1' });
    t.runner.impl = async () => ({ text: routed('knowledge-search') });
    const m1 = await ask(b, sid, '秘密の質問');
    t.runner.impl = async () => ({ text: '```shirube\n{"clarify":{"question":"どれ?","options":["a","b"]}}\n```' });
    await ask(b, sid, 'q2');
    t.runner.impl = async () => {
      throw new AgentError('失敗');
    };
    await ask(b, sid, 'q3');
    await ask(b, sid, 'sudo rm -rf /');

    const rows = t.c.repos.answerStats.listSince('');
    expect(rows.map((r) => [r.status, r.clarify, r.system, r.user_id])).toEqual([
      ['ok', 0, 'system1', bobId],
      ['ok', 1, 'system1', bobId],
      ['error', 0, 'system1', bobId],
      ['blocked', 0, 'system1', bobId],
    ]);
    expect(rows[0]).toMatchObject({ message_id: m1, model: expect.any(String), duration_ms: expect.any(Number) });
    expect(JSON.parse(rows[0].routes!)).toEqual([{ system: 'system1', agent: 'knowledge-search' }]);
    expect(rows[3].model).toBeNull();
    // 本文は持たない
    expect(JSON.stringify(rows)).not.toContain('秘密');
    expect(Object.keys(rows[0]).sort()).toEqual(['clarify', 'created_at', 'duration_ms', 'id', 'message_id', 'model', 'routes', 'status', 'system', 'user_id']);

    // 会話・アカウントを削除しても残る
    await b.agent.delete(`/api/sessions/${sid}`).set('x-xsrf-token', b.xsrf).expect(200);
    t.c.userAdmin.delete(1, bobId);
    const after = t.c.repos.answerStats.listSince('');
    expect(after).toHaveLength(4);
    expect(after.every((r) => r.message_id === null && r.user_id === null)).toBe(true);
    // 日時で絞り込める
    expect(t.c.repos.answerStats.listSince('9999')).toEqual([]);
  });
});
