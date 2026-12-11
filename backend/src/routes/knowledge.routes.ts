import { Router } from 'express';
import { z } from 'zod';
import type { Container } from '../container';
import { requireUser } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { mimeOf } from '../services/file-store.service';
import { contentDisposition } from './files.routes';

const treeQuery = z.object({ path: z.string().max(1000).default('') });
const fileQuery = z.object({ root: z.enum(['knowledge', 'originals']).default('knowledge'), path: z.string().min(1).max(1000) });
const RAW_INLINE = /^image\//;

export function knowledgeRoutes(c: Container): Router {
  const r = Router();
  r.use(requireUser);

  r.get('/tree', (req, res) => {
    const q = parse(treeQuery, req.query);
    res.json({ path: q.path, entries: c.knowledge.list(q.path) });
  });

  r.get('/file', async (req, res) => {
    const q = parse(fileQuery, req.query);
    res.json({ file: await c.knowledge.read(q.root, q.path) });
  });

  r.get('/raw', (req, res) => {
    const q = parse(fileQuery, req.query);
    const full = c.knowledge.resolveFile(q.root, q.path);
    const mime = mimeOf(full);
    const name = full.split(/[\\/]/).pop() as string;
    const inline = RAW_INLINE.test(mime) && req.query.download !== '1';
    res.setHeader('Content-Type', inline ? mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(inline ? 'inline' : 'attachment', name));
    // SVG 内スクリプト等を無効化
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=60');
    // パスは resolveWithin で検証済み。配置先の親パスにドットディレクトリがあっても配信できるよう dotfiles を許可する
    res.sendFile(full, { dotfiles: 'allow' });
  });

  return r;
}
