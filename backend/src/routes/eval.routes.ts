import type { Request, Router } from 'express';
import { z } from 'zod';
import type { Container } from '../container';
import { parse } from '../middleware/validate';
import { SKILL_NAME_RE } from '../services/agent/agent-workspace';

const idParam = z.coerce.number().int().positive();
const caseSchema = z
  .object({
    question: z.string().min(1).max(10_000),
    system: z.string().max(200).nullish(),
    skills: z.array(z.string().regex(SKILL_NAME_RE)).max(10).optional(),
    phrases: z.array(z.string().max(200)).max(10).optional(),
    memo: z.string().max(1000).optional(),
  })
  .strict();
const runSchema = z.object({ model: z.string().max(200).nullish() }).strict();

/**
 * 確認用の質問集の管理 API を登録する(管理者だけの Router に登録する)。
 *
 * @param r - 管理者だけの Router
 * @param c - サービス一式
 * @param actor - 要求した管理者の ID を返す関数
 */
export function registerEvalRoutes(r: Router, c: Container, actor: (req: Request) => number): void {
  r.get('/eval/cases', (_req, res) => {
    res.json({ cases: c.evals.listCases() });
  });
  r.post('/eval/cases', (req, res) => {
    res.status(201).json({ case: c.evals.createCase(actor(req), parse(caseSchema, req.body)) });
  });
  r.put('/eval/cases/:id', (req, res) => {
    res.json({ case: c.evals.updateCase(actor(req), parse(idParam, req.params.id), parse(caseSchema, req.body)) });
  });
  r.delete('/eval/cases/:id', (req, res) => {
    c.evals.deleteCase(actor(req), parse(idParam, req.params.id));
    res.json({ ok: true });
  });
  r.get('/eval/runs', (_req, res) => {
    res.json({ runs: c.evals.listRuns() });
  });
  r.post('/eval/runs', (req, res) => {
    res.status(201).json({ run: c.evals.startRun(actor(req), parse(runSchema, req.body).model) });
  });
  r.get('/eval/runs/:id', (req, res) => {
    res.json({ run: c.evals.getRun(parse(idParam, req.params.id)) });
  });
  r.post('/eval/runs/:id/stop', (req, res) => {
    res.json({ run: c.evals.stopRun(parse(idParam, req.params.id)) });
  });
}
