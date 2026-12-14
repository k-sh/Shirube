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
import { validateModel } from '../services/settings.service';

const titleSchema = z.object({ title: z.string().trim().min(1).max(100) });
const modelSchema = z.string().max(200).nullable().optional();
const patchSchema = z
  .object({ title: titleSchema.shape.title.optional(), model: modelSchema })
  .refine((b) => b.title !== undefined || b.model !== undefined, { message: 'title または model を指定してください' });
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

  r.post('/', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const title = typeof body.title === 'string' && body.title.trim() ? parse(titleSchema, body).title : DEFAULT_SESSION_TITLE;
    const model = validateModel(c.settings.get(), parse(z.object({ model: modelSchema }), body).model);
    res.status(201).json({ session: toPublicSession(c.repos.sessions.create(req.user!.id, title, model)) });
  });

  r.patch('/:id', (req, res) => {
    const s = owned(req);
    const body = parse(patchSchema, req.body);
    if (body.model !== undefined) c.repos.sessions.setModel(s.id, validateModel(c.settings.get(), body.model));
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
