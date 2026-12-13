import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import type { Container } from './container';
import { AppError } from './errors';
import { attachUser, csrf, requireUser } from './middleware/auth';
import { errorHandler } from './middleware/error-handler';
import { adminRoutes } from './routes/admin.routes';
import { authRoutes } from './routes/auth.routes';
import { fileRoutes } from './routes/files.routes';
import { knowledgeRoutes } from './routes/knowledge.routes';
import { sessionRoutes } from './routes/sessions.routes';
import { availableModels } from './services/settings.service';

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
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const api = express.Router();
  api.use(csrf(c.env.secureCookie));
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
      ...(req.user ? { systems: s.app.systems, knowledge: { names: c.knowledge.bases.list().map((b) => b.name), nested: c.knowledge.bases.nested } } : {}),
    });
  });
  // 利用者が選択できるモデル(ログイン済みのみ)
  api.get('/models', requireUser, (_req, res) => {
    const s = c.settings.get();
    res.json({ models: availableModels(s), defaultModel: s.llm.model });
  });
  api.use('/auth', authRoutes(c));
  api.use('/sessions', sessionRoutes(c));
  api.use('/files', fileRoutes(c));
  api.use('/knowledge', knowledgeRoutes(c));
  api.use('/admin', adminRoutes(c));
  api.use(() => {
    throw new AppError('NOT_FOUND', 'API が見つかりません');
  });
  app.use('/api', api);

  // 静的配信は Angular のビルド成果物のみ。その他のディレクトリは一切公開しない
  const dist = c.env.frontendDist;
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { dotfiles: 'deny', index: false, redirect: false }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(path.join(dist, 'index.html'), { dotfiles: 'allow' });
    });
  }
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
  });
  app.use(errorHandler);
  return app;
}
