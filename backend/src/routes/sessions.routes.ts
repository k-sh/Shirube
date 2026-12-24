import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Container } from '../container';
import { AppError } from '../errors';
import { requireUser } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { toPublicFile } from '../repositories/file.repository';
import { toPublicSession, type SessionRow } from '../repositories/session.repository';
import { DEFAULT_SESSION_TITLE, type ChatEvent } from '../services/chat.service';
import { FEEDBACK_MEMO_MAX } from '../services/feedback.service';
import { parseHistoryQuery, searchHistory } from '../services/history-search';
import { validateModel, validateSystem } from '../services/settings.service';

const titleSchema = z.object({ title: z.string().trim().min(1).max(100) });
const modelSchema = z.string().max(200).nullable().optional();
const systemSchema = z.string().max(40).nullable().optional();
const patchSchema = z
  .object({ title: titleSchema.shape.title.optional(), model: modelSchema, system: systemSchema, pinned: z.boolean().optional() })
  .refine((b) => b.title !== undefined || b.model !== undefined || b.system !== undefined || b.pinned !== undefined, {
    message: 'title・model・system・pinned のいずれかを指定してください',
  });
const feedbackSchema = z.object({ rating: z.enum(['good', 'bad']), memo: z.string().max(FEEDBACK_MEMO_MAX).default('') });
const searchSchema = z.object({ q: z.string() });
const messageIdParam = z.coerce.number().int().positive();
const stopSchema = z.object({ messageId: z.number().int().positive() });
const askSchema = z.object({
  content: z.string().max(100_000),
  fileIds: z.array(z.string().max(64)).max(10).default([]),
});

export function sessionRoutes(c: Container): Router {
  const r = Router();
  r.use(requireUser);

  const owned = (req: Request): SessionRow => {
    const s = c.repos.sessions.findOwned(String(req.params.id), req.user!.id);
    if (!s) throw new AppError('NOT_FOUND', 'セッションが見つかりません');
    return s;
  };

  r.get('/', (req, res) => {
    res.json({ sessions: c.repos.sessions.listByUser(req.user!.id).map(toPublicSession) });
  });

  // 自分の質問履歴とセッション名の検索
  r.get('/search', (req, res) => {
    const { q } = parse(searchSchema, req.query);
    res.json(searchHistory(c.repos, req.user!.id, parseHistoryQuery(q)));
  });

  r.post('/', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const title = typeof body.title === 'string' && body.title.trim() ? parse(titleSchema, body).title : DEFAULT_SESSION_TITLE;
    const opts = parse(z.object({ model: modelSchema, system: systemSchema }), body);
    const model = validateModel(c.settings.get(), opts.model);
    const system = validateSystem(c.settings.get(), opts.system);
    res.status(201).json({ session: toPublicSession(c.repos.sessions.create(req.user!.id, title, model, system)) });
  });

  r.patch('/:id', (req, res) => {
    const s = owned(req);
    const body = parse(patchSchema, req.body);
    // 検証をすべて終えてから保存する(一部だけ保存されないように)
    const model = body.model !== undefined ? validateModel(c.settings.get(), body.model) : undefined;
    const system = body.system !== undefined ? validateSystem(c.settings.get(), body.system) : undefined;
    if (model !== undefined) c.repos.sessions.setModel(s.id, model);
    if (system !== undefined) c.repos.sessions.setSystem(s.id, system);
    if (body.pinned !== undefined) c.repos.sessions.setPinned(s.id, body.pinned);
    if (body.title !== undefined) c.repos.sessions.rename(s.id, body.title);
    res.json({ session: toPublicSession(c.repos.sessions.findById(s.id)!) });
  });

  r.delete('/:id', (req, res) => {
    const s = owned(req);
    if (c.chat.isBusy(s.id)) throw new AppError('CONFLICT', '回答の生成中は削除できません');
    for (const f of c.repos.files.listBySession(s.id)) c.fileStore.removeBlob(f.id);
    c.repos.sessions.delete(s.id);
    res.json({ ok: true });
  });

  r.get('/:id/messages', (req, res) => {
    const s = owned(req);
    res.json({ session: toPublicSession(s), messages: c.chat.listMessages(s.id), busy: c.chat.isBusy(s.id) });
  });

  // 生成中の回答の中止(生成中でなければ何もしない)
  r.post('/:id/stop', (req, res) => {
    const s = owned(req);
    c.chat.stop(s.id, parse(stopSchema, req.body).messageId);
    res.status(204).end();
  });

  // 回答へのフィードバック(評価と任意のメモ。写しは管理者が改善に使う)
  r.put('/:id/messages/:messageId/feedback', (req, res) => {
    const s = owned(req);
    const body = parse(feedbackSchema, req.body);
    const messageId = parse(messageIdParam, req.params.messageId);
    res.json({ feedback: c.feedback.save(s.id, messageId, req.user!.id, body.rating, body.memo) });
  });
  r.delete('/:id/messages/:messageId/feedback', (req, res) => {
    const s = owned(req);
    c.feedback.remove(s.id, parse(messageIdParam, req.params.messageId));
    res.json({ ok: true });
  });

  // 添付アップロード(メモリに受けて検証後に保存)
  r.post(
    '/:id/files',
    (req, res, next) => {
      owned(req);
      multer({ storage: multer.memoryStorage(), limits: { fileSize: c.fileStore.maxUploadBytes(), files: 1 } }).single('file')(req, res, next);
    },
    (req, res) => {
      const s = owned(req);
      if (!req.file) throw new AppError('VALIDATION', 'ファイルを指定してください');
      // multer は latin1 でファイル名を解釈するため UTF-8 に戻す
      const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      const row = c.fileStore.saveUpload(req.user!.id, s.id, name, req.file.buffer);
      res.status(201).json({ file: toPublicFile(row) });
    },
  );

  // 質問送信。応答は SSE(text/event-stream)
  r.post('/:id/messages', async (req, res) => {
    const body = parse(askSchema, req.body);
    const prepared = c.chat.prepare(req.user!, String(req.params.id), body.content, body.fileIds);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const emit = (e: ChatEvent): void => {
      // 応答を終えた後・接続が切れた後には書かない
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    };
    await c.chat.execute(prepared, emit, controller.signal);
    res.write('event: done\ndata: {}\n\n');
    res.end();
  });

  return r;
}
