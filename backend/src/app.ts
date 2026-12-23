import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import type { Container } from './container';
import { AppError } from './errors';
import { attachUser, cookiePath, csrf, requireUser } from './middleware/auth';
import { errorHandler } from './middleware/error-handler';
import { adminRoutes } from './routes/admin.routes';
import { authRoutes } from './routes/auth.routes';
import { fileRoutes } from './routes/files.routes';
import { knowledgeRoutes } from './routes/knowledge.routes';
import { sessionRoutes } from './routes/sessions.routes';
import { PROXY_MOUNT } from './services/agent/llm-proxy';
import { availableModels } from './services/settings.service';

/** 画面の HTML の `<base href>` */
const BASE_TAG_RE = /<base\s+href="[^"]*"\s*\/?>/;

export function createApp(c: Container): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // Angular と mermaid はインラインスタイルを使う
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          // HTML の枠(ナレッジの HTML 表示)が外部サイトへ移動しないようにする
          frameSrc: ["'self'"],
          frameAncestors: ["'none'"],
          // helmet の既定の upgrade-insecure-requests は、http で公開する(リバースプロキシが TLS を終端しない)構成で、
          // CSS・JS を https で取りに行かせて読み込みに失敗させる。https での公開では不要なため付けない
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
      // HSTS は付けない(一度 https で開いたブラウザが http に戻れなくなるため)。https のみで公開するなら、リバースプロキシで付ける
      strictTransportSecurity: false,
    }),
  );
  // CLI 向けの LLM 中継(ループバック・使い捨てトークンのみ。本文をそのまま流すため、本文の解析より前につなぐ)
  app.use(PROXY_MOUNT, c.llmProxy.handler);
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const api = express.Router();
  api.use(csrf(c.env.secureCookie, cookiePath(c.env.basePath)));
  api.use(attachUser(c.auth));
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  api.get('/config', (req, res) => {
    const s = c.settings.get();
    res.json({
      title: s.app.title,
      welcomeMessage: s.app.welcomeMessage,
      maxUploadMb: s.files.maxUploadMb,
      allowedExtensions: s.files.allowedExtensions,
      // 案内できるシステムとナレッジの名前はログイン済みにだけ返す
      ...(req.user ? { systems: s.app.systems, knowledge: { names: c.knowledge.bases.list().map((b) => b.name) } } : {}),
    });
  });
  // 利用者が選択できるモデル(ログイン済みのみ)
  api.get('/models', requireUser, (_req, res) => {
    const s = c.settings.get();
    res.json({ models: availableModels(s), defaultModel: s.llm.model });
  });
  // ナレッジのプロンプト(ログイン済みのみ。対象システムを指定すると、そのシステムのものだけ)
  api.get('/prompts', requireUser, (req, res) => {
    const system = typeof req.query['system'] === 'string' && req.query['system'] !== '' ? req.query['system'] : null;
    res.json({ prompts: c.prompts.list(system) });
  });
  api.use('/auth', authRoutes(c));
  api.use('/sessions', sessionRoutes(c));
  api.use('/files', fileRoutes(c));
  api.use('/knowledge', knowledgeRoutes(c));
  api.use('/admin', adminRoutes(c));
  api.use(() => {
    throw new AppError('NOT_FOUND', 'API が見つかりません');
  });
  // 画面と API は 1 つのルータにまとめ、公開するサブパス(BASE_PATH。なければルート)の下につなぐ。サブパスの外は 404 になる
  const root = express.Router();
  root.use('/api', api);

  // 静的配信は Angular のビルド成果物のみ。その他のディレクトリは一切公開しない
  const base = c.env.basePath;
  const dist = c.env.frontendDist;
  const indexFile = dist ? path.join(dist, 'index.html') : undefined;
  if (dist && indexFile && fs.existsSync(indexFile)) {
    if (base && !BASE_TAG_RE.test(fs.readFileSync(indexFile, 'utf8'))) {
      throw new Error('画面の index.html に <base href> がないため、BASE_PATH を使えません(画面をビルドし直してください)');
    }
    // サブパスの末尾の / がないと、相対パスの JS・CSS を読めない
    root.get('/', (req, res, next) => {
      const q = req.originalUrl.indexOf('?');
      const pathPart = q < 0 ? req.originalUrl : req.originalUrl.slice(0, q);
      if (!base || pathPart.endsWith('/')) return next();
      res.redirect(301, `${base}/${q < 0 ? '' : req.originalUrl.slice(q)}`);
    });
    root.use(express.static(dist, { dotfiles: 'deny', index: false, redirect: false }));
    root.get(/^\/(?!api\/).*/, async (_req, res) => {
      const html = (await fs.promises.readFile(indexFile, 'utf8')).replace(BASE_TAG_RE, `<base href="${base}/">`);
      res.type('html').setHeader('Cache-Control', 'no-cache');
      res.send(html);
    });
  }
  app.use(base || '/', root);
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
  });
  app.use(errorHandler);
  return app;
}
