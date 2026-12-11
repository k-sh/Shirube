import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Container } from '../container';
import { AUTH_COOKIE, requireUser } from '../middleware/auth';
import { errorBody } from '../middleware/error-handler';
import { parse } from '../middleware/validate';
import { toPublicUser } from '../repositories/user.repository';
import { TOKEN_TTL_SEC } from '../services/auth.service';

const loginSchema = z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) });
const passwordSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) });

export function authRoutes(c: Container): Router {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: c.env.loginRateLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, res) => {
      res.status(429).json(errorBody('RATE_LIMITED', 'ログイン試行回数が多すぎます。しばらくしてから再試行してください'));
    },
  });

  r.post('/login', limiter, (req, res) => {
    const { username, password } = parse(loginSchema, req.body);
    const { user, token } = c.auth.login(username, password);
    res.cookie(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: c.env.secureCookie,
      maxAge: TOKEN_TTL_SEC * 1000,
      path: '/',
    });
    res.json({ user: toPublicUser(user) });
  });

  r.post('/logout', (req, res) => {
    res.clearCookie(AUTH_COOKIE, { path: '/' });
    if (req.user) c.repos.audit.log(req.user.id, 'logout');
    res.json({ ok: true });
  });

  r.get('/me', requireUser, (req, res) => {
    res.json({ user: toPublicUser(req.user!) });
  });

  r.post('/password', requireUser, (req, res) => {
    const body = parse(passwordSchema, req.body);
    c.auth.changePassword(req.user!.id, body.currentPassword, body.newPassword);
    res.json({ ok: true });
  });

  return r;
}
