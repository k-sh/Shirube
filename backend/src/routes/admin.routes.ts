import { Router } from 'express';
import { z } from 'zod';
import type { Container } from '../container';
import { AppError } from '../errors';
import { requireAdmin } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { toPublicUser } from '../repositories/user.repository';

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
const skillKnowledgeSchema = z.object({ knowledge: z.string().max(64).nullable() });
const testSchema = z.object({ target: z.enum(['llm', 'embedding', 'summary']) });

export function adminRoutes(c: Container): Router {
  const r = Router();
  r.use(requireAdmin);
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
    res.json({ settings: c.settings.getMasked(), allowMockAgent: c.env.allowMockAgent });
  });
  r.put('/settings', (req, res) => {
    c.settings.update(req.body);
    resync();
    c.repos.audit.log(actor(req), 'settings_updated', { sections: Object.keys(req.body as object) });
    res.json({ settings: c.settings.getMasked() });
  });
  r.post('/settings/test', async (req, res) => {
    const { target } = parse(testSchema, req.body);
    const s = c.settings.get();
    try {
      if (target === 'llm') {
        const models = await c.llm.ping({ baseUrl: s.llm.baseUrl, apiKey: s.llm.apiKey });
        res.json({ ok: true, message: `接続成功(モデル ${models.length} 件)`, models });
      } else if (target === 'embedding') {
        const lm = s.lightModel;
        if (!lm.baseUrl || !lm.embeddingModel) throw new Error('Embedding モデルが設定されていません');
        const [v] = await c.llm.embed({ baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.embeddingModel }, ['接続テスト']);
        res.json({ ok: true, message: `接続成功(次元数 ${v.length})` });
      } else {
        const lm = s.lightModel;
        if (!lm.baseUrl || !lm.summaryModel) throw new Error('要約モデルが設定されていません(抽出型要約を使用します)');
        const out = await c.llm.chat({ baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.summaryModel }, [
          { role: 'user', content: 'OK とだけ返答してください' },
        ]);
        res.json({ ok: true, message: `接続成功: ${out.slice(0, 50)}` });
      }
    } catch (e) {
      res.json({ ok: false, message: (e as Error).message });
    }
  });

  // ---- AGENTS.md
  r.get('/agents-md', (_req, res) => {
    res.json({ content: c.workspace.getAgentsMd() });
  });
  r.put('/agents-md', (req, res) => {
    c.workspace.setAgentsMd(parse(contentSchema, req.body).content);
    resync();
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
    c.repos.audit.log(actor(req), 'skill_created', { name: body.name });
    res.status(201).json({ skills: c.workspace.listSkills() });
  });
  r.delete('/skills/:name', (req, res) => {
    const name = String(req.params.name);
    if (!c.workspace.listSkills().some((s) => s.name === name)) throw new AppError('NOT_FOUND', 'スキルが見つかりません');
    c.workspace.deleteSkill(name);
    if (Object.hasOwn(c.settings.get().agent.skillKnowledge, name)) c.settings.setSkillKnowledge(name, null);
    resync();
    c.repos.audit.log(actor(req), 'skill_deleted', { name });
    res.json({ ok: true });
  });
  r.put('/skills/:name/knowledge', (req, res) => {
    const name = String(req.params.name);
    const { knowledge } = parse(skillKnowledgeSchema, req.body);
    if (!c.workspace.listSkills().some((s) => s.name === name)) {
      throw new AppError('VALIDATION', 'スキルが見つかりません', [{ path: 'name', message: '存在しないスキルです' }]);
    }
    if (knowledge !== null && !(c.knowledge.bases.nested && c.knowledge.bases.get(knowledge))) {
      throw new AppError('VALIDATION', '登録されていないナレッジです', [{ path: 'knowledge', message: '登録されていないナレッジです' }]);
    }
    c.settings.setSkillKnowledge(name, knowledge);
    resync();
    c.repos.audit.log(actor(req), 'skill_knowledge_set', { name, knowledge });
    res.json({ skills: c.workspace.listSkills() });
  });
  r.get('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    res.json({ path, content: c.workspace.readSkillFile(String(req.params.name), path) });
  });
  r.post('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    c.workspace.createSkillFile(String(req.params.name), path);
    resync();
    c.repos.audit.log(actor(req), 'skill_file_saved', { name: req.params.name, path });
    res.status(201).json({ ok: true });
  });
  r.put('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    c.workspace.writeSkillFile(String(req.params.name), path, parse(contentSchema, req.body).content);
    resync();
    c.repos.audit.log(actor(req), 'skill_file_saved', { name: req.params.name, path });
    res.json({ ok: true });
  });
  r.delete('/skills/:name/files', (req, res) => {
    const { path } = parse(skillFileQuery, req.query);
    c.workspace.deleteSkillFile(String(req.params.name), path);
    resync();
    c.repos.audit.log(actor(req), 'skill_file_deleted', { name: req.params.name, path });
    res.json({ ok: true });
  });

  // ---- audit / system
  r.get('/audit-logs', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
    res.json({ logs: c.repos.audit.list(limit) });
  });
  r.get('/system', (_req, res) => {
    res.json({
      knowledgeDir: c.env.knowledgeDir,
      originalsDir: c.env.originalsDir ?? null,
      knowledgeBases: c.knowledge.bases.list().map((b) => ({ name: b.name, dir: b.dir, originalsDir: b.originalsDir ?? null })),
      codexHome: c.workspace.codexHome,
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
