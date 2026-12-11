import { Router } from 'express';
import type { Container } from '../container';
import { requireUser } from '../middleware/auth';

export function contentDisposition(type: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

const INLINE_SAFE = /^image\/(png|jpeg|gif|webp)$/;

export function fileRoutes(c: Container): Router {
  const r = Router();
  r.use(requireUser);

  r.get('/:id/content', (req, res) => {
    const f = c.fileStore.getOwned(String(req.params.id), req.user!.id);
    const inline = req.query.inline === '1' && INLINE_SAFE.test(f.mime);
    res.setHeader('Content-Type', inline ? f.mime : f.mime.startsWith('text/') ? f.mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(inline ? 'inline' : 'attachment', f.original_name));
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(c.fileStore.blobPath(f.id), { dotfiles: 'allow' });
  });

  return r;
}
