import request from 'supertest';
import { clip, parseProposalJson, PROPOSAL_LIMITS } from '../src/services/improvement.service';
import { login, parseSse, setup, type TestCtx } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

describe('フィードバックからの改善案', () => {
  let t: TestCtx;
  let a: Agent;
  beforeEach(async () => {
    t = await setup();
    a = await login(t.app);
  });

  /** 質問して回答にフィードバックを付け、フィードバックの ID を返す */
  async function feedback(question: string, rating: 'good' | 'bad', memo: string, withThoughts = true): Promise<number> {
    const sid = (await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf).send({})).body.session.id as string;
    t.runner.impl = async (input) => {
      if (withThoughts) {
        input.onThought?.({ kind: 'command', text: 'rg 手順' });
        input.onThought?.({ kind: 'reasoning', text: '探す' });
      }
      return {
        text: withThoughts
          ? `答え: ${question}\n\n\`\`\`knowledge-compass\n{"routes":[{"system":"system1","environment":"本番","agent":"knowledge-search","reason":"r"}]}\n\`\`\``
          : `答え: ${question}`,
      };
    };
    const ev = parseSse((await a.agent.post(`/api/sessions/${sid}/messages`).set('x-xsrf-token', a.xsrf).send({ content: question })).text);
    const mid = (ev.find((e) => e.event === 'assistant_message')!.data.message as { id: number }).id;
    await a.agent.put(`/api/sessions/${sid}/messages/${mid}/feedback`).set('x-xsrf-token', a.xsrf).send({ rating, memo }).expect(200);
    return t.c.repos.feedback.findByMessage(mid)!.id;
  }
  const propose = (body: object, who: Agent = a) => who.agent.post('/api/admin/feedback/proposals').set('x-xsrf-token', who.xsrf).send(body);
  const skill = (): string => t.c.workspace.listSkills()[0].name;

  it('モックの実行方式では決まった改善案を返し、監査ログに残す。保存はしない', async () => {
    const id = await feedback('手順は?', 'bad', 'system2 も見てほしい');
    const before = t.c.workspace.getAgentsMd();
    const r = await propose({ ids: [id, id] }).expect(200);
    const p = r.body.proposal;
    expect(p.summary).toContain('1 件');
    expect(p.ignored).toBe(0);
    expect(p.changes[0]).toMatchObject({ path: 'AGENTS.md', action: 'update', before });
    expect(p.changes[0].after).toContain('フィードバックからの補足');
    expect(p.changes[1]).toMatchObject({ path: `skills/${skill()}/references/feedback-notes.md`, action: 'create', before: null });
    expect(t.c.workspace.getAgentsMd()).toBe(before);
    expect(t.c.workspace.listSkillFiles(skill())).not.toContain('references/feedback-notes.md');
    expect(t.c.repos.audit.list(10).find((l) => l.action === 'feedback_proposal')).toMatchObject({ detail: expect.stringContaining('"count":1') });
  });

  it('採用しなかった理由を保存・一覧・削除でき、次の改善案に新しい 10 件を渡す(監査ログに理由は残さない)', async () => {
    const id = await feedback('手順は?', 'bad', 'm');
    const post = (body: object) => a.agent.post('/api/admin/feedback/rejections').set('x-xsrf-token', a.xsrf).send(body);
    const base = { summary: '要約', changes: [{ path: 'AGENTS.md', reason: '補足' }] };
    await post({ ...base, reason: '  ' }).expect(400);
    await post({ ...base, reason: 'x'.repeat(1001) }).expect(400);
    for (let i = 1; i <= 11; i++) await post({ ...base, reason: `理由${i}番`, autoId: null }).expect(200);
    const items = (await a.agent.get('/api/admin/feedback/rejections').expect(200)).body.items;
    expect(items).toHaveLength(11);
    expect(items[0]).toMatchObject({ reason: '理由11番', userName: 'admin', autoId: null, ...base });

    const { text } = t.c.improvement.userPrompt([t.c.repos.feedback.findById(id)!], 'a');
    expect(text).toContain('# 以前に採用しなかった改善案(新しい順に 10 件)');
    expect(text).toContain('理由11番');
    expect(text).toContain('- AGENTS.md: 補足');
    expect(text).not.toContain('理由1番');
    expect((await propose({ ids: [id] }).expect(200)).body.proposal.summary).toContain('採用しなかった改善案 10 件を考慮');

    const del = (rid: number) => a.agent.delete(`/api/admin/feedback/rejections/${rid}`).set('x-xsrf-token', a.xsrf);
    await del(items[0].id).expect(200);
    await del(items[0].id).expect(404);
    expect(t.c.repos.rejections.list()).toHaveLength(10);
    const audit = t.c.repos.audit.list(50);
    expect(audit.find((l) => l.action === 'feedback_rejection_deleted')).toBeDefined();
    expect(audit.find((l) => l.action === 'feedback_proposal_rejected')!.detail).not.toContain('理由');
  });

  it('採用しなかった改善案は新しい 50 件だけ残し、管理者以外は使えない', async () => {
    const userId = t.c.repos.users.list()[0].id;
    for (let i = 0; i < 51; i++) t.c.repos.rejections.add({ userId, autoId: null, reason: `r${i}`, summary: 's', changes: [] });
    expect(t.c.repos.rejections.list()).toHaveLength(50);
    // 一覧に残っている自動の改善案の記録は、古くても残す
    const auto = t.c.repos.proposals.add({ trigger: 'manual', model: 'm', feedbackIds: [1], result: null, error: 'x' });
    t.c.repos.rejections.add({ userId, autoId: auto.id, reason: '自動', summary: 's', changes: [] });
    for (let i = 0; i < 51; i++) t.c.repos.rejections.add({ userId, autoId: null, reason: `n${i}`, summary: 's', changes: [] });
    expect(t.c.repos.rejections.list()).toHaveLength(51);
    expect(t.c.repos.rejections.list().some((r) => r.autoId === auto.id)).toBe(true);
    // AI に渡す分は、全体の上限に収まる件数まで
    const big = Array.from({ length: 20 }, (_, i) => ({ path: `p${i}`, reason: 'y'.repeat(500) }));
    for (let i = 0; i < 10; i++) t.c.repos.rejections.add({ userId, autoId: null, reason: 'z'.repeat(1000), summary: 's', changes: big });
    const { text } = t.c.improvement.userPrompt([], 'a');
    expect(text).toContain('# 以前に採用しなかった改善案(新しい順に 3 件)');
    await request(t.app).get('/api/admin/feedback/rejections').expect(401);
  });

  it('スキルがなければモックは AGENTS.md だけを変える', async () => {
    const id = await feedback('手順は?', 'good', '');
    for (const s of t.c.workspace.listSkills()) t.c.workspace.deleteSkill(s.name);
    const p = (await propose({ ids: [id] }).expect(200)).body.proposal;
    expect(p.changes.map((c: { path: string }) => c.path)).toEqual(['AGENTS.md']);
  });

  it('LLM に今の指示書とフィードバックを渡し、出力を検証して変更にする', async () => {
    t.c.settings.update({ llm: { model: 'base', models: ['big'] } });
    const id1 = await feedback('手順は?', 'bad', 'system2 も見てほしい');
    const id2 = await feedback('連絡先は?', 'good', '', false);
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    const name = skill();
    t.c.workspace.writeSkillFile(name, 'references/old.md', '# 古い\n');
    t.c.workspace.writeSkillFile(name, 'notes.txt', 'テキスト');
    const skillMd = t.c.workspace.readSkillFile(name, 'SKILL.md');
    const changes = [
      { path: 'AGENTS.md', reason: '補足', content: 'new agents' },
      { path: `skills/${name}/SKILL.md`, reason: '短く', content: `${skillMd}\n- 詳細は references/steps.md` },
      { path: `skills/${name}/references/steps.md`, content: '# 手順' },
      { path: `skills/${name}/references/old.md`, reason: '同じ', content: '# 古い\n' },
      { path: `skills/${name}/references/steps.md`, reason: '重複', content: '# 2' },
      { path: `skills/${name}/references/../SKILL.md`, reason: '外', content: 'x' },
      { path: `skills/${name}/references/.hidden.md`, reason: '隠し', content: 'x' },
      { path: `skills/${name}/notes.txt`, reason: '対象外', content: 'x' },
      { path: 'skills/nope/SKILL.md', reason: 'なし', content: 'x' },
      { path: 'README.md', reason: '外', content: 'x' },
      { path: 'skills/x', reason: '形', content: 'x' },
      { path: `skills/${name}/references/empty.md`, reason: '空', content: '  \n' },
      { path: `skills/${name}/references/big.md`, reason: '大', content: 'a'.repeat(1024 * 1024 + 1) },
    ];
    t.llm.chatImpl = () => '説明\n```json\n' + JSON.stringify({ summary: '要点', changes }) + '\n```\n以上';
    const p = (await propose({ ids: [id1, id2], model: 'big' }).expect(200)).body.proposal;
    expect(p.summary).toBe('要点');
    expect(p.changes.map((c: { path: string; action: string }) => [c.path, c.action])).toEqual([
      ['AGENTS.md', 'update'],
      [`skills/${name}/SKILL.md`, 'update'],
      [`skills/${name}/references/steps.md`, 'create'],
    ]);
    expect(p.changes[1].before).toBe(skillMd);
    expect(p.changes[2].reason).toBe('');
    expect(p.ignored).toBe(10);
    const [sys, user] = t.llm.chatCalls.at(-1)!;
    expect(sys.content).toContain('references/<');
    expect(sys.content).toContain('絶対に守るルール');
    expect(user.content).toContain('# 今の AGENTS.md');
    expect(user.content).toContain(`### skills/${name}/references/old.md`);
    expect(user.content).not.toContain('### skills/' + name + '/notes.txt');
    expect(user.content).toContain('system2 も見てほしい');
    expect(user.content).toContain('## フィードバック 1: 役に立たなかった');
    expect(user.content).toContain('## フィードバック 2: 役に立った');
    expect(user.content).toContain('- 実行: rg 手順');
    expect(user.content).toContain('- 考え: 探す');
    expect(user.content).toContain('system1 › 本番 › knowledge-search');
    expect(user.content).toContain('- 経路: (なし)');
  });

  it('JSON のブロックがなくても、最初の { から最後の } までを読む。変更なしも受け付ける', async () => {
    const id = await feedback('手順は?', 'good', '');
    t.c.settings.update({ agent: { runner: 'codex' } });
    t.llm.chatImpl = () => 'はい {"summary":"変更は不要です"} 以上';
    expect((await propose({ ids: [id] }).expect(200)).body.proposal).toEqual({ summary: '変更は不要です', changes: [], ignored: 0 });
  });

  it('出力を読めないとき・LLM がエラーのときは 502', async () => {
    const id = await feedback('手順は?', 'bad', '');
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    t.llm.chatImpl = () => 'JSON ではありません';
    expect((await propose({ ids: [id] }).expect(502)).body.error.code).toBe('UPSTREAM');
    t.llm.chatImpl = () => '{"changes":[]}';
    await propose({ ids: [id] }).expect(502);
    t.llm.chatImpl = () => {
      throw new Error('timeout');
    };
    const r = await propose({ ids: [id] }).expect(502);
    expect(r.body.error.message).toContain('timeout');
    expect(t.c.semaphore.running).toBe(0);
  });

  it('入力の検証: 件数・存在しない ID・モデル・管理者以外', async () => {
    const id = await feedback('手順は?', 'bad', '');
    await propose({ ids: [] }).expect(400);
    await propose({ ids: Array.from({ length: 21 }, (_, i) => i + 1) }).expect(400);
    await propose({ ids: [id, 9999] }).expect(404);
    await propose({ ids: [id], model: 'unknown' }).expect(400);
    t.c.userAdmin.create(1, { username: 'bob', displayName: 'ボブ', password: 'password1', role: 'user' });
    await propose({ ids: [id] }, await login(t.app, 'bob', 'password1')).expect(403);
  });

  it('長いファイルは上限で省略し、途中までのファイル・省いたファイルの変更は除く', async () => {
    const id = await feedback('手順は?', 'bad', 'm'.repeat(PROPOSAL_LIMITS.memo));
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    const name = skill();
    for (let i = 0; i < 7; i++) t.c.workspace.writeSkillFile(name, `references/r${i}.md`, 'x'.repeat(PROPOSAL_LIMITS.file + 1));
    t.c.workspace.createSkill('zz-other', '別');
    t.c.workspace.setAgentsMd('a'.repeat(PROPOSAL_LIMITS.file + 1));
    const changes = [
      { path: 'AGENTS.md', content: 'short' },
      { path: `skills/${name}/references/r0.md`, content: 'short' },
      { path: 'skills/zz-other/SKILL.md', content: 'short' },
      { path: `skills/${name}/SKILL.md`, content: 'short' },
      { path: 'skills/zz-other/references/new.md', content: '新規' },
    ];
    t.llm.chatImpl = () => JSON.stringify({ summary: 's', changes });
    const p = (await propose({ ids: [id] }).expect(200)).body.proposal;
    expect(p.changes.map((c: { path: string }) => c.path)).toEqual([`skills/${name}/SKILL.md`, 'skills/zz-other/references/new.md']);
    expect(p.ignored).toBe(3);
    const user = t.llm.chatCalls.at(-1)![1].content;
    expect(user).toContain('…(以下略)');
    expect(user).toContain('(長いため途中までです。このファイルは変更しないでください)');
    expect(user).toContain('(長さの上限のため、以降のファイルは省略しました。省略したファイルは変更しないでください)');
    expect(user).not.toContain('## skills/zz-other/');
  });

  it('スキルがなく AGENTS.md が空でもプロンプトを作れる', async () => {
    const id = await feedback('手順は?', 'bad', '');
    t.c.settings.update({ agent: { runner: 'original-agent' } });
    for (const s of t.c.workspace.listSkills()) t.c.workspace.deleteSkill(s.name);
    t.c.workspace.setAgentsMd('');
    t.llm.chatImpl = () => '{"summary":"s"}';
    await propose({ ids: [id] }).expect(200);
    const user = t.llm.chatCalls.at(-1)![1].content;
    expect(user).toContain('(スキルはありません)');
    expect(user).toContain('(空)');
  });

  it('質問のない写し(質問の前にない確認など)は「(なし)」と書く', () => {
    const { text } = t.c.improvement.userPrompt([{ rating: 'bad', memo: '', question: '', system: null, answer: 'a', thoughts: null, routes: null }], 'md');
    expect(text).toContain('### 質問\n(なし)');
  });
});

describe('改善案の部品', () => {
  it('clip は上限を超えたら印を付ける', () => {
    expect(clip('あいう', 3)).toBe('あいう');
    expect(clip('あいうえ', 3)).toBe('あいう\n…(以下略)');
  });
  it('parseProposalJson は言語名のない ``` ブロックも読む', () => {
    expect(parseProposalJson('```\n{"summary":"a"}\n```')).toEqual({ summary: 'a', changes: [] });
    expect(() => parseProposalJson('')).toThrow('改善案を読み取れませんでした');
  });
});
