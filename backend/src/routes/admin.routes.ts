import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import type { Container } from '../container';
import { AppError } from '../errors';
import { requireAdmin } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { registerAgentConfigRoutes } from './agent-config.routes';
import { registerEvalRoutes } from './eval.routes';
import { toPublicUser } from '../repositories/user.repository';
import { toFeedbackDetail, toFeedbackSummary } from '../services/feedback.service';
import { PROPOSAL_MAX_FEEDBACK } from '../services/improvement.service';
import { resolveModel, validateModel } from '../services/settings.service';
import { LAYOUTS } from '../services/agent/agent-layout';
import { API_FORMAT_LABELS, apiFormat, runnerInfo, runnerInfos } from '../services/agent/runner-info';
import { shownDetail } from '../services/agent-history.service';
import { STATS_DAYS, STATS_TZ_MAX, type StatsDays } from '../services/stats.service';

const usernameRe = /^[A-Za-z0-9._@-]{3,50}$/;
const roleSchema = z.enum(['admin', 'user']);
const createUserSchema = z.object({
  username: z.string().regex(usernameRe, 'ユーザ名は英数字と ._@- の 3〜50 文字'),
  displayName: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
  role: roleSchema.default('user'),
});
const updateUserSchema = z
  .object({ displayName: z.string().trim().min(1).max(100).optional(), role: roleSchema.optional(), isActive: z.boolean().optional() })
  .strict();
const passwordSchema = z.object({ password: z.string().min(1).max(200) });
const idParam = z.coerce.number().int().positive();
const contentSchema = z.object({ content: z.string().max(1024 * 1024) });
const skillCreateSchema = z.object({ name: z.string().max(64), description: z.string().max(1024).default('') });
const skillFileQuery = z.object({ path: z.string().min(1).max(500) });
const testSchema = z.object({
  target: z.enum(['llm', 'embedding', 'summary']),
  /** 画面で編集中の設定(保存前)。省略すると保存済みの設定で確かめる */
  settings: z.record(z.string(), z.unknown()).optional(),
});
const auditQuery = z.object({
  q: z.string().max(200).optional(),
  action: z.string().max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
const feedbackQuery = z.object({
  rating: z.enum(['good', 'bad']).optional(),
  status: z.enum(['open', 'done']).optional(),
  hasMemo: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const proposalSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(PROPOSAL_MAX_FEEDBACK),
  model: z.string().max(200).nullable().optional(),
});
const rejectionSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
  summary: z.string().max(2000),
  changes: z.array(z.object({ path: z.string().max(500), reason: z.string().max(1000) })).max(20),
  autoId: z.number().int().positive().nullable().optional(),
});
const statsQuery = z.object({
  days: z.coerce
    .number()
    .refine((n): n is StatsDays => (STATS_DAYS as readonly number[]).includes(n), { message: '期間は 7・30・90 日のいずれかです' })
    .default(30),
  tz: z.coerce.number().int().min(-STATS_TZ_MAX).max(STATS_TZ_MAX).default(0),
});
const feedbackStatusSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(100), status: z.enum(['open', 'done']) });

/** ガイドのある場所(src でも dist でも、リポジトリの docs/) */
const DOCS_DIR = path.resolve(__dirname, '..', '..', '..', 'docs');
/** 画面で読めるガイド */
const GUIDES = new Map([
  ['harness', 'harness-guide.md'],
  ['admin', 'admin-guide.md'],
]);

export function adminRoutes(c: Container): Router {
  const r = Router();
  r.use(requireAdmin);

  // 画面で読むガイド。利用者の入力からパスを組み立てない
  r.get('/docs/:id', async (req, res) => {
    const file = GUIDES.get(req.params.id);
    if (!file) throw new AppError('NOT_FOUND', 'ガイドがありません');
    res.json({ content: await fs.promises.readFile(path.join(DOCS_DIR, file), 'utf8') });
  });

  const actor = (req: { user?: { id: number } }): number => req.user!.id;
  const resync = (): void => c.workspace.sync(c.settings.get());

  // ---- users
  r.get('/users', (_req, res) => {
    res.json({ users: c.repos.users.list().map(toPublicUser) });
  });
  r.post('/users', (req, res) => {
    const body = parse(createUserSchema, req.body);
    res.status(201).json({ user: toPublicUser(c.userAdmin.create(actor(req), body)) });
  });
  r.patch('/users/:id', (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(updateUserSchema, req.body);
    res.json({ user: toPublicUser(c.userAdmin.update(actor(req), id, body)) });
  });
  r.post('/users/:id/password', (req, res) => {
    const id = parse(idParam, req.params.id);
    c.userAdmin.resetPassword(actor(req), id, parse(passwordSchema, req.body).password);
    res.json({ ok: true });
  });
  r.delete('/users/:id', (req, res) => {
    c.userAdmin.delete(actor(req), parse(idParam, req.params.id));
    res.json({ ok: true });
  });

  // ---- settings
  r.get('/settings', (_req, res) => {
    res.json({ settings: c.settings.getMasked(), allowMockAgent: c.env.allowMockAgent, runners: runnerInfos() });
  });
  r.put('/settings', (req, res) => {
    c.settings.update(req.body);
    resync();
    c.repos.audit.log(actor(req), 'settings_updated', { sections: Object.keys(req.body as object) });
    res.json({ settings: c.settings.getMasked() });
  });
  r.post('/settings/test', async (req, res) => {
    const { target, settings } = parse(testSchema, req.body);
    try {
      // 画面で編集中の値(保存前)で確かめる。伏せ字の API キーは、保存済みと同じベース URL のときだけ保存済みのキーを使う
      const s = settings ? c.settings.draft(settings) : c.settings.get();
      if (target === 'llm') {
        const { runner } = s.agent;
        const format = apiFormat(runner, s.llm.provider);
        if (!format) throw new Error(`${runnerInfo(runner).label} では ${s.llm.provider} を使えません`);
        if (!s.llm.model) throw new Error('既定のモデルが設定されていません');
        await c.llm.probe(format, { baseUrl: s.llm.baseUrl, apiKey: s.llm.apiKey, model: s.llm.model }, { tools: runner === 'original-agent' });
        res.json({
          ok: true,
          message: `接続成功(${API_FORMAT_LABELS[format]}・モデル ${s.llm.model}${runner === 'original-agent' ? '・ツール呼び出し対応' : ''})`,
        });
      } else if (target === 'embedding') {
        const lm = s.lightModel;
        if (!lm.baseUrl || !lm.embeddingModel) throw new Error('Embedding モデルが設定されていません');
        const [v] = await c.llm.embed({ baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.embeddingModel }, ['接続テスト']);
        res.json({ ok: true, message: `接続成功(${lm.embeddingModel}・次元数 ${v.length})` });
      } else {
        const lm = s.lightModel;
        if (!lm.baseUrl || !lm.summaryModel) throw new Error('要約モデルが設定されていません(抽出型要約を使用します)');
        const out = await c.llm.chat({ baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.summaryModel }, [
          { role: 'user', content: 'OK とだけ返答してください' },
        ]);
        res.json({ ok: true, message: `接続成功(${lm.summaryModel}): ${out.slice(0, 50)}` });
      }
    } catch (e) {
      const details = e instanceof AppError && Array.isArray(e.details) ? (e.details as Array<{ path: string; message: string }>) : [];
      res.json({
        ok: false,
        message: details.length ? `${(e as Error).message}: ${details.map((d) => `${d.path} ${d.message}`).join('、')}` : (e as Error).message,
      });
    }
  });

  // 保存済みの AI 接続先のモデル一覧。取得先は保存済みのベース URL に限る(未保存の URL へ API キーを送らない)。
  // 失敗も接続テストと同じく 200 の { ok: false, message } で返す
  r.get('/llm/models', async (_req, res) => {
    const { baseUrl, apiKey } = c.settings.get().llm;
    try {
      res.json({ ok: true, ...(await c.llm.listModels({ baseUrl, apiKey })) });
    } catch (e) {
      res.json({ ok: false, message: (e as Error).message });
    }
  });

  // ---- AGENTS.md
  r.get('/agents-md', (_req, res) => {
    const content = c.workspace.getAgentsMd();
    res.json({ content });
  });
  r.get('/agents-md/generated', (_req, res) => {
    res.json({ content: c.workspace.generateAgentsMd() });
  });
  r.put('/agents-md', (req, res) => {
    c.workspace.setAgentsMd(parse(contentSchema, req.body).content);
    resync();
    c.agentHistory.record(actor(req), 'agents_md_saved');
    c.repos.audit.log(actor(req), 'agents_md_updated');
    res.json({ ok: true });
  });

  // ---- skills (GitHub Copilot 互換: <name>/SKILL.md)
  r.get('/skills', (_req, res) => {
    res.json({ skills: c.workspace.listSkills() });
  });
  r.post('/skills', (req, res) => {
    const body = parse(skillCreateSchema, req.body);
    c.workspace.createSkill(body.name, body.description);
    resync();
    c.agentHistory.record(actor(req), 'skill_created', { name: body.name });
    c.repos.audit.log(actor(req), 'skill_created', { name: body.name });
    res.status(201).json({ skills: c.workspace.listSkills() });
  });
  r.delete('/skills/:name', (req, res) => {
    const name = String(req.params.name);
    if (!c.workspace.listSkills().some((s) => s.name === name)) throw new AppError('NOT_FOUND', 'スキルが見つかりません');
    c.workspace.deleteSkill(name);
    resync();
    c.agentHistory.record(actor(req), 'skill_deleted', { name });
    c.repos.audit.log(actor(req), 'skill_deleted', { name });
    res.json({ ok: true });
  });
  r.get('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    res.json({ path, content: c.workspace.readSkillFile(String(req.params.name), path) });
  });
  r.post('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    c.workspace.createSkillFile(String(req.params.name), path);
    resync();
    c.agentHistory.record(actor(req), 'skill_file_saved', { name: String(req.params.name), path });
    c.repos.audit.log(actor(req), 'skill_file_saved', { name: req.params.name, path });
    res.status(201).json({ ok: true });
  });
  r.put('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    c.workspace.writeSkillFile(String(req.params.name), path, parse(contentSchema, req.body).content);
    resync();
    c.agentHistory.record(actor(req), 'skill_file_saved', { name: String(req.params.name), path });
    c.repos.audit.log(actor(req), 'skill_file_saved', { name: req.params.name, path });
    res.json({ ok: true });
  });
  r.delete('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    c.workspace.deleteSkillFile(String(req.params.name), path);
    resync();
    c.agentHistory.record(actor(req), 'skill_file_deleted', { name: String(req.params.name), path });
    c.repos.audit.log(actor(req), 'skill_file_deleted', { name: req.params.name, path });
    res.json({ ok: true });
  });

  // ---- AGENT 設定のファイル(構成のパス)と版
  registerAgentConfigRoutes(r, c, actor, resync);

  // ---- 確認用の質問集
  registerEvalRoutes(r, c, actor);

  // ---- feedback(利用者のフィードバックと写し)
  r.get('/feedback', (req, res) => {
    const q = parse(feedbackQuery, req.query);
    const { items, total } = c.repos.feedback.list({ rating: q.rating, status: q.status, hasMemo: q.hasMemo === 'true', limit: q.limit, offset: q.offset });
    res.json({ items: items.map(toFeedbackSummary), total });
  });
  // 自動で作った改善案(/feedback/:id より先に登録する)
  r.get('/feedback/auto-proposals', (_req, res) => {
    res.json({ items: c.autoProposals.list() });
  });
  r.post('/feedback/auto-proposals/run', async (req, res) => {
    res.json({ item: await c.autoProposals.run('manual', actor(req)) });
  });
  r.get('/feedback/auto-proposals/:id', (req, res) => {
    res.json({ item: c.autoProposals.get(parse(idParam, req.params.id)) });
  });
  // 理由を付けて採用しなかった改善案(/feedback/:id より先に登録する)
  r.get('/feedback/rejections', (_req, res) => {
    res.json({ items: c.repos.rejections.list() });
  });
  r.post('/feedback/rejections', (req, res) => {
    const body = parse(rejectionSchema, req.body);
    const id = c.repos.rejections.add({ ...body, userId: actor(req), autoId: body.autoId ?? null });
    c.repos.audit.log(actor(req), 'feedback_proposal_rejected', { id });
    res.json({ id });
  });
  r.delete('/feedback/rejections/:id', (req, res) => {
    const id = parse(idParam, req.params.id);
    if (!c.repos.rejections.delete(id)) throw new AppError('NOT_FOUND', '記録が見つかりません');
    c.repos.audit.log(actor(req), 'feedback_rejection_deleted', { id });
    res.json({ ok: true });
  });
  r.get('/feedback/:id', (req, res) => {
    const row = c.repos.feedback.findById(parse(idParam, req.params.id));
    if (!row) throw new AppError('NOT_FOUND', 'フィードバックが見つかりません');
    res.json({ feedback: toFeedbackDetail(row) });
  });
  r.patch('/feedback', (req, res) => {
    const body = parse(feedbackStatusSchema, req.body);
    res.json({ updated: c.repos.feedback.setStatus(body.ids, body.status) });
  });
  r.post('/feedback/proposals', async (req, res) => {
    const body = parse(proposalSchema, req.body);
    const s = c.settings.get();
    const model = resolveModel(s, validateModel(s, body.model));
    const ids = [...new Set(body.ids)];
    const proposal = await c.improvement.propose(ids, model);
    c.repos.audit.log(actor(req), 'feedback_proposal', { count: ids.length });
    res.json({ proposal });
  });
  r.delete('/feedback/:id', (req, res) => {
    const id = parse(idParam, req.params.id);
    if (!c.repos.feedback.delete(id)) throw new AppError('NOT_FOUND', 'フィードバックが見つかりません');
    c.repos.audit.log(actor(req), 'feedback_deleted', { id });
    res.json({ ok: true });
  });

  // ---- stats(利用状況の統計)
  r.get('/stats', (req, res) => {
    const q = parse(statsQuery, req.query);
    const stats = c.stats.compute(q.days as StatsDays, q.tz);
    const l = c.settings.get().agent.configLayout;
    res.json({
      stats: {
        ...stats,
        instructions: LAYOUTS[l].instructions,
        versions: stats.versions.map((v) => ({ ...v, detail: v.action ? shownDetail(v.action, v.detail, l) : null })),
      },
    });
  });

  // ---- audit / system
  r.get('/audit-logs', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
    const q = parse(auditQuery, req.query);
    // 保存する時刻(ミリ秒つきの ISO 8601)と文字列で比べるため、同じ形に直す
    const iso = (v?: string): string | undefined => (v ? new Date(v).toISOString() : undefined);
    const { rows, total } = c.repos.audit.search({ q: q.q, action: q.action, from: iso(q.from), to: iso(q.to), limit });
    res.json({ logs: rows, total, actions: c.repos.audit.actions() });
  });
  // 選んだ方式の設定の場所(環境変数の名前と、サーバ上の共通の場所)。direct・mock は null
  const configHome = (): { name: string; path: string } | null => {
    const { runner } = c.settings.get().agent;
    const name = runnerInfo(runner).configEnv;
    if (!name) return null;
    return { name, path: runner === 'codex' ? c.workspace.codexHome : c.workspace.runnerHome(runner) };
  };
  r.get('/system', (_req, res) => {
    res.json({
      knowledgeBases: c.knowledge.bases.info(),
      configHome: configHome(),
      runningAgents: c.semaphore.running,
      waitingAgents: c.semaphore.waiting,
      nodeVersion: process.version,
    });
  });
  r.post('/cleanup', (req, res) => {
    const result = c.fileStore.cleanup();
    c.repos.audit.log(actor(req), 'cleanup_manual', result);
    res.json(result);
  });

  return r;
}
