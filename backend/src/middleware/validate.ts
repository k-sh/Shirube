import type { z } from 'zod';
import { AppError } from '../errors';

/**
 * zod スキーマで検証する。
 *
 * @param schema - 検証に使うスキーマ
 * @param data - 検証する値(リクエストの本文・クエリなど)
 * @returns 検証を通った値
 * @throws AppError(VALIDATION) 検証に失敗したとき。details に項目ごとの誤りを入れる
 */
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
