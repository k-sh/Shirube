import type { z } from 'zod';
import { AppError } from '../errors';

/** zod スキーマで検証し、失敗時は VALIDATION エラー */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new AppError(
      'VALIDATION',
      '入力値が不正です',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return r.data;
}
