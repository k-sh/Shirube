import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Container } from '../container';
import { requireUser } from '../middleware/auth';
import { errorBody } from '../middleware/error-handler';
import { parse } from '../middleware/validate';
import { mimeOf } from '../services/file-store.service';
import { logicalRel } from '../services/safe-path';
import { SEARCH_LIMITS, type SearchParams } from '../services/search/search-core';
import { contentDisposition } from './files.routes';

const treeQuery = z.object({ path: z.string().max(1000).default('') });
const fileQuery = z.object({ root: z.enum(['knowledge', 'originals']).default('knowledge'), path: z.string().min(1).max(1000) });
const imageQuery = fileQuery.extend({
  sheet: z.coerce.number().int().min(0).max(1000),
  image: z.coerce.number().int().min(0).max(10000),
});
const flag = z
  .enum(['0', '1'])
  .default('0')
  .transform((v) => v === '1');
const searchQuery = z.object({
  q: z.string().min(1, '検索語を入力してください').max(SEARCH_LIMITS.maxQueryLength, `検索語は ${SEARCH_LIMITS.maxQueryLength} 文字以内で入力してください`),
  mode: z.enum(['content', 'name']).default('content'),
  regex: flag,
  case: flag,
  dir: z.string().max(SEARCH_LIMITS.maxDirLength, `ディレクトリの条件は ${SEARCH_LIMITS.maxDirLength} 文字以内で入力してください`).default(''),
  dirRegex: flag,
  kb: z.string().max(64).optional(),
  /** 用語辞書で広げない */
  exact: flag,
});
const RAW_INLINE = /^image\//;
const htmlParams = z.object({ root: z.enum(['knowledge', 'originals']), path: z.array(z.string().min(1)).min(1).max(100) });

/** HTML の表示用配信口の CSP(スクリプト・フォーム・外部通信を止め、同じ配信口の資源だけを許可する) */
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

  /** 検索は利用者ごとに回数を制限する(1 人で検索の枠を占有させない) */
  const searchLimiter = rateLimit({
    windowMs: 60_000,
    limit: () => c.search.limits.ratePerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `user:${req.user!.id}`,
    handler: (_req, res) => {
      res.status(429).json(errorBody('RATE_LIMITED', '検索の回数が多すぎます。しばらくしてから再度お試しください'));
    },
  });

  /** ナレッジの検索。入力の誤り(400)は回数に数えないよう、検査してから回数を数える */
  r.get(
    '/search',
    (req, res, next) => {
      const q = parse(searchQuery, req.query);
      const params: SearchParams = {
        q: q.q,
        mode: q.mode,
        regex: q.regex,
        caseSensitive: q.case,
        dirRegex: q.dirRegex,
        ...(q.dir ? { dir: q.dir } : {}),
        ...(q.kb ? { kb: q.kb } : {}),
        ...(q.exact ? { exact: true } : {}),
      };
      c.search.compile(params);
      res.locals.searchParams = params;
      next();
    },
    searchLimiter,
    async (req, res) => {
      // 応答を待たずに切断されたら検索を止め、枠を空ける
      const abort = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) abort.abort();
      });
      res.json(await c.search.search(res.locals.searchParams as SearchParams, req.user!.id, abort.signal));
    },
  );

  r.get('/raw', (req, res) => {
    const q = parse(fileQuery, req.query);
    const full = c.knowledge.resolveFile(q.root, q.path);
    // 名前と Content-Type は要求されたパス(リンクそのものの名前。一覧・表示と同じ)で決める
    const name = logicalRel(q.path).split('/').pop() as string;
    const mime = mimeOf(name);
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
