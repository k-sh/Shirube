import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError } from '../errors';

export function errorBody(code: string, message: string, details?: unknown) {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json(errorBody(err.code, err.message, err.details));
    return;
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json(errorBody('TOO_LARGE', 'ファイルサイズが上限を超えています'));
    } else {
      res.status(400).json(errorBody('VALIDATION', `アップロードエラー: ${err.code}`));
    }
    return;
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json(errorBody('VALIDATION', 'JSON の形式が不正です'));
    return;
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json(errorBody('TOO_LARGE', 'リクエストが大きすぎます'));
    return;
  }
  console.error('[error]', err);
  res.status(500).json(errorBody('INTERNAL', '内部エラーが発生しました'));
}
