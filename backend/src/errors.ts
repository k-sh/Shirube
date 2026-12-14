export type ErrorCode =
  'VALIDATION' | 'BAD_PATH' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'CSRF' | 'NOT_FOUND' | 'CONFLICT' | 'TOO_LARGE' | 'RATE_LIMITED' | 'UPSTREAM' | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  BAD_PATH: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  CSRF: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_LARGE: 413,
  RATE_LIMITED: 429,
  /** 接続先(LLM など)のエラー・応答を読めないとき */
  UPSTREAM: 502,
  INTERNAL: 500,
};

/** API で返すアプリケーションエラー */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const notFound = (what = 'リソース'): AppError => new AppError('NOT_FOUND', `${what}が見つかりません`);
