import { Router } from 'express';
import { z } from 'zod';
import type { Container } from '../container';
import { requireUser } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { mimeOf } from '../services/file-store.service';
import { contentDisposition } from './files.routes';

const treeQuery = z.object({ path: z.string().max(1000).default('') });
const fileQuery = z.object({ root: z.enum(['knowledge', 'originals']).default('knowledge'), path: z.string().min(1).max(1000) });
const imageQuery = fileQuery.extend({
  sheet: z.coerce.number().int().min(0).max(1000),
  image: z.coerce.number().int().min(0).max(10000),
});
const RAW_INLINE = /^image\//;
const htmlParams = z.object({ root: z.enum(['knowledge', 'originals']), path: z.array(z.string().min(1)).min(1).max(100) });

/** HTML の表示用配信口の CSP(スクリプト・フォーム・外部通信を止め、同じ配信口の資源だけを許可する。knowledge-qa-system 20.1、20.2) */
export const HTML_VIEW_CSP =
  "sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; " +
  "media-src 'self'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'";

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

  r.get('/html/:root/*path', (req, res) => {
    const p = parse(htmlParams, req.params);
    const asset = c.knowledge.htmlAsset(p.root, p.path.join('/'));
    res.setHeader('Content-Type', asset.mime);
    res.setHeader('Content-Security-Policy', HTML_VIEW_CSP);
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-cache');
    res.sendFile(asset.full, { dotfiles: 'allow' });
  });

  r.get('/excel-image', async (req, res) => {
    const q = parse(imageQuery, req.query);
    const img = await c.knowledge.readExcelImage(q.root, q.path, q.sheet, q.image);
    res.setHeader('Content-Type', img.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(img.data);
  });

  return r;
}
