import type { Request, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Container } from '../container';
import { AppError } from '../errors';
import { parse } from '../middleware/validate';
import { shownDetail, type AgentVersionSummary } from '../services/agent-history.service';
import type { AgentTrialEvent } from '../services/agent-trial.service';
import { fromLayoutPath, LAYOUTS, toLayoutPath, type AgentConfigLayout } from '../services/agent/agent-layout';
import { AGENTS_PREFIX, HOOKS_PREFIX, KNOWLEDGE_DOC_PATHS } from '../services/agent/agent-layout';
import { extraOf, type ExtraKind } from '../services/agent/agent-extras';
import { KNOWLEDGE_PREFIX } from '../services/agent/knowledge-config';
import { knowledgeDescription } from '../services/agent/knowledge-assembly';
import { AGENTS_MD_PATH, SKILLS_PREFIX, type InternalChange } from '../services/agent/agent-workspace';
import { ARCHIVE_MAX_BYTES, exportSkills, readSkillArchive } from '../services/agent/skill-archive';

const idParam = z.coerce.number().int().positive();
const pathSchema = z.string().min(1).max(600);
const historyQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  path: pathSchema.optional(),
});
const pathQuery = z.object({ path: pathSchema });
/** 版のメモ(前後の空白を除いて 200 文字まで・改行なし。空なら消す) */
export const noteSchema = z
  .string()
  .transform((v) => v.trim())
  .pipe(
    z
      .string()
      .max(200, '200 文字以内で入力してください')
      .regex(/^[^\r\n]*$/, '改行は使えません'),
  );
const noteBody = z.object({ note: noteSchema }).strict();
const compareQuery = z.object({ a: idParam, b: idParam });
const contentSchema = z.object({ content: z.string().max(1024 * 1024) });
const previewSchema = z.object({ path: pathSchema, content: z.string().max(1024 * 1024) }).strict();
const changeSchema = z.union([
  z.object({ path: pathSchema, content: z.string().max(1024 * 1024) }).strict(),
  z.object({ path: pathSchema, from: pathSchema }).strict(),
  z.object({ path: pathSchema, deleted: z.literal(true) }).strict(),
]);
const commitSchema = z
  .object({
    base: z.number().int().positive(),
    note: noteSchema.optional(),
    changes: z.array(changeSchema).min(1).max(2000),
  })
  .strict();
const trialSchema = z
  .object({
    question: z.string().min(1).max(10_000),
    model: z.string().max(200).nullish(),
    system: z.string().max(200).nullish(),
    changes: z.array(changeSchema).max(2000).optional(),
  })
  .strict();
const exportQuery = z.object({ skill: z.string().min(1).max(64).optional() });
const renameSchema = z.object({ from: pathSchema, to: pathSchema }).strict();
const restoreSchema = z
  .object({ base: z.number().int().positive(), path: pathSchema.optional(), skill: z.string().min(1).max(64).optional() })
  .strict()
  .refine((b) => b.path === undefined || b.skill === undefined, { message: 'path と skill は同時に指定できません' });

/** 内部のパスを分けたもの */
type ConfigTarget =
  | { kind: 'instructions' }
  | { kind: 'knowledge'; name: string; rest: string }
  | { kind: 'skill'; name: string; rel: string }
  | { kind: ExtraKind; file: string };

/**
 * 内部のパスを、指示ファイルか SKILL のフォルダ・その中のパスに分ける。
 *
 * @param internal - 内部のパス
 * @returns 分けたもの(SKILL のフォルダ自身は rel が空)
 */
function split(internal: string): ConfigTarget {
  if (internal === AGENTS_MD_PATH) return { kind: 'instructions' };
  if (internal.startsWith(KNOWLEDGE_PREFIX)) {
    const [name, ...tail] = internal.slice(KNOWLEDGE_PREFIX.length).split('/');
    return { kind: 'knowledge', name, rest: tail.join('/') };
  }
  const extra = extraOf(internal);
  if (extra) return extra;
  const rest = internal.slice(SKILLS_PREFIX.length);
  const i = rest.indexOf('/');
  return i < 0 ? { kind: 'skill', name: rest, rel: '' } : { kind: 'skill', name: rest.slice(0, i), rel: rest.slice(i + 1) };
}

/**
 * AGENT 設定のファイル(構成のパス)と、その版の API を登録する。管理者の確認は呼び出し側のルータが行う。
 *
 * @param r - 管理 API のルータ
 * @param c - コンテナ
 * @param actor - 要求した管理者の ID を返す関数
 * @param resync - 作業ディレクトリへ反映する関数
 */
export function registerAgentConfigRoutes(r: Router, c: Container, actor: (req: Request) => number, resync: () => void): void {
  const layout = (): AgentConfigLayout => c.settings.get().agent.configLayout;
  /**
   * 構成のパスを、SKILL のファイルの内部のパスとして読む。
   *
   * @param shown - 構成のパス
   * @returns SKILL の名前と相対パス
   * @throws AppError(BAD_PATH) SKILL のファイルでないとき
   */
  const skillFile = (shown: string): { name: string; rel: string } => {
    const t = split(fromLayoutPath(layout(), shown));
    if (t.kind !== 'skill' || !t.rel) throw new AppError('BAD_PATH', 'SKILL の中のファイルを指定してください');
    return t;
  };
  const shownSummary = (v: AgentVersionSummary, l: AgentConfigLayout): AgentVersionSummary => {
    return { ...v, detail: shownDetail(v.action, v.detail, l), changes: v.changes.map((ch) => ({ ...ch, path: toLayoutPath(l, ch.path) })) };
  };

  // ---- ファイル(構成のパス)
  r.get('/agent-config/tree', (_req, res) => {
    const l = layout();
    const skills = c.workspace.listSkills();
    const agents = c.workspace.listAgents();
    const hooks = c.workspace.listHooks();
    const files = [{ path: LAYOUTS[l].instructions, skill: null as string | null }];
    for (const s of skills) for (const f of s.files) files.push({ path: toLayoutPath(l, `${SKILLS_PREFIX}${s.name}/${f}`), skill: s.name });
    for (const a of agents) files.push({ path: toLayoutPath(l, `${AGENTS_PREFIX}${a.file}`), skill: null });
    for (const h of hooks) files.push({ path: toLayoutPath(l, `${HOOKS_PREFIX}${h.file}`), skill: null });
    // ナレッジに登録した設定(編集の対象)。ナレッジのフォルダのものは /knowledge-config で返す
    for (const f of c.workspace.listKnowledgeFiles()) files.push({ path: toLayoutPath(l, f), skill: null });
    res.json({
      knowledge: c.knowledge.bases.list().map((b) => b.name),
      knowledgeItems: c.workspace.knowledgeItems(l),
      layout: l,
      instructions: LAYOUTS[l].instructions,
      skillsDir: LAYOUTS[l].skillsDir,
      agentsDir: LAYOUTS[l].agentsDir,
      hooksDir: LAYOUTS[l].hooksDir,
      agentExt: LAYOUTS[l].agentExt,
      hooksTarget: LAYOUTS[l].hooksTarget,
      runner: LAYOUTS[l].runner,
      files,
      skills,
      agents,
      hooks,
    });
  });
  // 1 つのナレッジの設定の一覧(読み取りだけ)
  r.get('/knowledge-config/:name', (req, res) => {
    const l = layout();
    const name = parse(z.string().min(1).max(64), req.params.name);
    const config = c.workspace.knowledgeConfig(name, l);
    const prefix = `${KNOWLEDGE_PREFIX}${name}/`;
    const shown = (rest: string): string => toLayoutPath(l, `${prefix}${rest}`);
    const own = config.files.get('description.txt');
    config.files.delete('description.txt');
    res.json({
      name,
      prefix,
      instructions: shown('instructions.md'),
      skillsDir: `${prefix}${LAYOUTS[l].skillsDir}`,
      agentsDir: `${prefix}${LAYOUTS[l].agentsDir}`,
      rulesDir: `${prefix}${KNOWLEDGE_DOC_PATHS[l].rulesDir}`,
      promptsDir: `${prefix}${KNOWLEDGE_DOC_PATHS[l].promptsDir}`,
      ruleExt: KNOWLEDGE_DOC_PATHS[l].ruleExt,
      promptExt: KNOWLEDGE_DOC_PATHS[l].promptExt,
      descriptionPath: `${prefix}description.txt`,
      description: own ? c.workspace.readKnowledgeFile(name, 'description.txt', l) : null,
      // 説明を入力していないときに使う説明
      autoDescription: knowledgeDescription(config),
      folderFiles: [...config.files.values()].filter((f) => f.origin === 'folder').map((f) => shown(f.rest)),
      problems: config.problems,
    });
  });
  r.get('/agent-config/file', (req, res) => {
    const { path } = parse(pathQuery, req.query);
    const t = split(fromLayoutPath(layout(), path));
    if (t.kind === 'knowledge') {
      res.json({ path, content: c.workspace.readKnowledgeFile(t.name, t.rest, layout()) });
      return;
    }
    if (t.kind === 'instructions') {
      const content = c.workspace.getAgentsMd();
      res.json({ path, content });
      return;
    }
    if (t.kind === 'agent' || t.kind === 'hook') {
      res.json({ path, content: c.workspace.readExtra(t.kind, t.file) });
      return;
    }
    const { name, rel } = skillFile(path);
    res.json({ path, content: c.workspace.readSkillFile(name, rel) });
  });
  r.put('/agent-config/file', (req, res) => {
    const { path } = parse(pathQuery, req.query);
    const { content } = parse(contentSchema, req.body);
    if (split(fromLayoutPath(layout(), path)).kind === 'instructions') {
      c.workspace.setAgentsMd(content);
      resync();
      c.agentHistory.record(actor(req), 'agents_md_saved');
      c.repos.audit.log(actor(req), 'agents_md_updated');
    } else {
      const { name, rel } = skillFile(path);
      c.workspace.writeSkillFile(name, rel, content);
      resync();
      c.agentHistory.record(actor(req), 'skill_file_saved', { name, path: rel });
      c.repos.audit.log(actor(req), 'skill_file_saved', { name, path: rel });
    }
    res.json({ ok: true });
  });
  r.post('/agent-config/file', (req, res) => {
    const { path } = parse(pathQuery, req.query);
    const { name, rel } = skillFile(path);
    c.workspace.createSkillFile(name, rel);
    resync();
    c.agentHistory.record(actor(req), 'skill_file_saved', { name, path: rel });
    c.repos.audit.log(actor(req), 'skill_file_saved', { name, path: rel });
    res.status(201).json({ ok: true });
  });
  r.delete('/agent-config/file', (req, res) => {
    const { path } = parse(pathQuery, req.query);
    const { name, rel } = skillFile(path);
    c.workspace.deleteSkillFile(name, rel);
    resync();
    c.agentHistory.record(actor(req), 'skill_file_deleted', { name, path: rel });
    c.repos.audit.log(actor(req), 'skill_file_deleted', { name, path: rel });
    res.json({ ok: true });
  });
  // AI に渡る内容のプレビュー。読み取りだけなので版・監査ログには残さない
  r.post('/agent-config/preview', (req, res) => {
    const body = parse(previewSchema, req.body);
    res.json(c.workspace.preview(fromLayoutPath(layout(), body.path), body.content, c.settings.get().agent.runner));
  });
  // AGENT 設定の点検。読み取りだけなので版・監査ログには残さない
  r.post('/agent-config/lint', (req, res) => {
    const body = parse(previewSchema, req.body);
    const { configLayout, runner } = c.settings.get().agent;
    res.json(c.workspace.lint(fromLayoutPath(layout(), body.path), body.content, { layout: configLayout, runner }));
  });
  // 試し実行。応答は SSE(text/event-stream)。保存済みの設定・会話・統計には何も残さない
  r.post('/agent-config/trial', async (req, res) => {
    const body = parse(trialSchema, req.body);
    const prepared = c.agentTrial.prepare(actor(req), body);
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const emit = (e: AgentTrialEvent): void => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    };
    await c.agentTrial.run(prepared, emit, controller.signal);
    if (!res.writableEnded && !res.destroyed) {
      res.write('event: done\ndata: {}\n\n');
      res.end();
    }
  });
  r.post('/agent-config/rename', (req, res) => {
    const body = parse(renameSchema, req.body);
    const fromInternal = fromLayoutPath(layout(), body.from);
    const toInternal = fromLayoutPath(layout(), body.to);
    const from = split(fromInternal);
    const to = split(toInternal);
    if (from.kind !== 'skill' || to.kind !== 'skill') throw new AppError('VALIDATION', '指示ファイルの名前は変えられません');
    if (!from.rel && !to.rel) c.workspace.renameSkill(from.name, to.name);
    else if (from.rel && to.rel && from.name === to.name) c.workspace.renameSkillPath(from.name, from.rel, to.rel);
    else throw new AppError('VALIDATION', 'SKILL をまたいで移すことはできません');
    resync();
    c.agentHistory.record(actor(req), 'renamed', { from: fromInternal, to: toInternal });
    c.repos.audit.log(actor(req), 'agent_config_renamed', { from: fromInternal, to: toInternal });
    res.json({ ok: true });
  });

  // ---- SKILL の zip
  r.get('/agent-config/export', async (req, res) => {
    const { skill } = parse(exportQuery, req.query);
    const zip = await exportSkills(c.workspace.readConfigFiles(), skill);
    c.repos.audit.log(actor(req), 'agent_config_exported', skill ? { skill } : {});
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${skill ?? 'skills'}.zip"`);
    res.send(zip);
  });
  r.post(
    '/agent-config/import',
    multer({ storage: multer.memoryStorage(), limits: { fileSize: ARCHIVE_MAX_BYTES, files: 1 } }).single('file'),
    async (req, res) => {
      if (!req.file) throw new AppError('VALIDATION', 'zip ファイルを指定してください');
      // multer は latin1 でファイル名を解釈するため UTF-8 に戻す
      const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      res.json(await readSkillArchive(req.file.buffer, name));
    },
  );

  // ---- 版(パスは構成のパス)
  r.get('/agent-history', (req, res) => {
    const q = parse(historyQuery, req.query);
    const l = layout();
    const { items, total } = c.agentHistory.list(q.limit, q.offset, q.path === undefined ? undefined : fromLayoutPath(l, q.path));
    res.json({ items: items.map((v) => shownSummary(v, l)), total, layout: l });
  });
  r.get('/agent-history/compare', (req, res) => {
    const q = parse(compareQuery, req.query);
    const l = layout();
    const { from, to, changes } = c.agentHistory.compare(q.a, q.b);
    res.json({ from, to, changes: changes.map((ch) => ({ ...ch, path: toLayoutPath(l, ch.path) })) });
  });
  r.get('/agent-history/compare/file', (req, res) => {
    const q = parse(compareQuery.extend({ path: pathSchema }), req.query);
    res.json({ path: q.path, ...c.agentHistory.compareFile(q.a, q.b, fromLayoutPath(layout(), q.path)) });
  });
  r.get('/agent-history/:id/file', (req, res) => {
    const id = parse(idParam, req.params.id);
    const { path } = parse(pathQuery, req.query);
    res.json({ path, ...c.agentHistory.fileDiff(id, fromLayoutPath(layout(), path)) });
  });
  r.post('/agent-config/commit', (req, res) => {
    const body = parse(commitSchema, req.body);
    const l = layout();
    const changes = body.changes.map((ch) => ({
      ...ch,
      path: fromLayoutPath(l, ch.path),
      ...('from' in ch ? { from: fromLayoutPath(l, ch.from) } : {}),
    })) as InternalChange[];
    const { version, paths } = c.agentHistory.commit(actor(req), body.base, changes, body.note || null, resync);
    c.repos.audit.log(actor(req), 'agent_config_committed', { version, count: changes.length, paths });
    res.json({ version });
  });
  r.put('/agent-history/:id/note', (req, res) => {
    const id = parse(idParam, req.params.id);
    const { note } = parse(noteBody, req.body);
    c.agentHistory.setNote(id, note || null);
    c.repos.audit.log(actor(req), 'agent_version_note_updated', { version: id });
    res.json({ note: note || null });
  });
  r.post('/agent-history/:id/restore', (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(restoreSchema, req.body);
    const path = body.path === undefined ? undefined : fromLayoutPath(layout(), body.path);
    const version = c.agentHistory.restore(id, body.base, actor(req), { path, skill: body.skill });
    resync();
    c.repos.audit.log(actor(req), 'agent_config_restored', { from: id, ...(path ? { path } : {}), ...(body.skill ? { skill: body.skill } : {}), version });
    res.json({ version });
  });
}
