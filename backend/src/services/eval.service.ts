import { AppError } from '../errors';
import type { AuditRepository } from '../repositories/audit.repository';
import type { EvalCaseRow, EvalRepository } from '../repositories/eval.repository';
import { type AppSettings, validateSystem } from './settings.service';

/** 確認用の質問の数の上限 */
export const EVAL_CASES_MAX = 100;

/** 確認用の質問(画面に返す形) */
export interface EvalCase {
  id: number;
  question: string;
  system: string | null;
  skills: string[];
  phrases: string[];
  memo: string;
  createdAt: string;
  updatedAt: string;
}

/** 確認用の質問の入力(形は呼び出し側で検証済み) */
export interface EvalCaseInput {
  question: string;
  system?: string | null;
  skills?: string[];
  phrases?: string[];
  memo?: string;
}

export interface EvalDeps {
  repo: EvalRepository;
  audit: AuditRepository;
  getSettings: () => AppSettings;
}

/**
 * 確認用の質問の行を画面に返す形にする。
 *
 * @param row - 行
 * @returns 確認用の質問
 */
export function toEvalCase(row: EvalCaseRow): EvalCase {
  return {
    id: row.id,
    question: row.question,
    system: row.system,
    skills: JSON.parse(row.skills) as string[],
    phrases: JSON.parse(row.phrases) as string[],
    memo: row.memo,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 確認用の質問集(質問の管理と、まとめての実行) */
export class EvalService {
  constructor(private readonly d: EvalDeps) {}

  listCases(): EvalCase[] {
    return this.d.repo.listCases().map(toEvalCase);
  }

  /**
   * 確認用の質問を登録する。
   *
   * @param userId - 管理者の ID
   * @param input - 内容
   * @returns 登録した質問
   * @throws AppError(VALIDATION) 質問が空、指定できないシステム、または質問が上限に達しているとき
   */
  createCase(userId: number, input: EvalCaseInput): EvalCase {
    const values = this.values(input);
    if (this.d.repo.countCases() >= EVAL_CASES_MAX) throw new AppError('VALIDATION', `確認用の質問は ${EVAL_CASES_MAX} 件までです`);
    const row = this.d.repo.createCase(values);
    this.d.audit.log(userId, 'eval_case_created', { id: row.id });
    return toEvalCase(row);
  }

  /**
   * 確認用の質問を変える。
   *
   * @param userId - 管理者の ID
   * @param id - 質問の ID
   * @param input - 内容
   * @returns 変えた質問
   * @throws AppError(VALIDATION) 質問が空、または指定できないシステムのとき
   * @throws AppError(NOT_FOUND) 質問がないとき
   */
  updateCase(userId: number, id: number, input: EvalCaseInput): EvalCase {
    const row = this.d.repo.updateCase(id, this.values(input));
    if (!row) throw new AppError('NOT_FOUND', '確認用の質問が見つかりません');
    this.d.audit.log(userId, 'eval_case_updated', { id });
    return toEvalCase(row);
  }

  /**
   * 確認用の質問を消す(過去の実行の結果は残る)。
   *
   * @param userId - 管理者の ID
   * @param id - 質問の ID
   * @throws AppError(NOT_FOUND) 質問がないとき
   */
  deleteCase(userId: number, id: number): void {
    if (!this.d.repo.deleteCase(id)) throw new AppError('NOT_FOUND', '確認用の質問が見つかりません');
    this.d.audit.log(userId, 'eval_case_deleted', { id });
  }

  /**
   * 入力を保存する値にする(前後の空白を除き、空と重複の語句・SKILL を除く)。
   *
   * @param input - 入力
   * @returns 保存する値
   * @throws AppError(VALIDATION) 質問が空、または指定できないシステムのとき
   */
  private values(input: EvalCaseInput): { question: string; system: string | null; skills: string[]; phrases: string[]; memo: string } {
    const question = input.question.trim();
    if (!question) throw new AppError('VALIDATION', '質問を入力してください', [{ path: 'question', message: '質問を入力してください' }]);
    const uniq = (xs: string[] = []): string[] => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
    return {
      question,
      system: validateSystem(this.d.getSettings(), input.system ?? null),
      skills: uniq(input.skills),
      phrases: uniq(input.phrases),
      memo: (input.memo ?? '').trim(),
    };
  }
}
