import type { Db } from '../db/database';
import { nowIso } from '../db/database';

/** 確認用の質問の行 */
export interface EvalCaseRow {
  id: number;
  question: string;
  /** 対象システム(null は指定なし) */
  system: string | null;
  /** 選ばれるはずの SKILL(string[] の JSON) */
  skills: string;
  /** 回答に含まれるはずの語句(string[] の JSON) */
  phrases: string;
  memo: string;
  created_at: string;
  updated_at: string;
}

/** 確認用の質問の内容(検証済み) */
export interface EvalCaseValues {
  question: string;
  system: string | null;
  skills: string[];
  phrases: string[];
  memo: string;
}

export type EvalRunStatus = 'running' | 'done' | 'aborted' | 'interrupted';

/** 実行の行(実行した管理者の表示名と、結果のある質問の数を添える) */
export interface EvalRunRow {
  id: number;
  created_at: string;
  finished_at: string | null;
  user_id: number | null;
  user_name: string | null;
  /** 実行を始めたときの AGENT 設定の版 */
  agent_version: number | null;
  model: string;
  status: EvalRunStatus;
  total: number;
  passed: number;
  /** 結果のある質問の数 */
  done: number;
}

/** 質問ごとの結果の行(質問は実行したときの写し) */
export interface EvalResultRow {
  id: number;
  run_id: number;
  case_id: number;
  position: number;
  question: string;
  system: string | null;
  skills: string;
  phrases: string;
  passed: 0 | 1;
  missing_skills: string;
  missing_phrases: string;
  content: string;
  /** RouteStep[] の JSON */
  routes: string;
  /** Clarify の JSON(確認でなければ null) */
  clarify: string | null;
  duration_ms: number;
  error: string | null;
}

/** 書き込む結果 */
export type EvalResultInput = Omit<EvalResultRow, 'id' | 'run_id'>;

const RUN_SELECT = `SELECT r.*, u.display_name AS user_name, (SELECT COUNT(*) FROM eval_results x WHERE x.run_id = r.id) AS done
  FROM eval_runs r LEFT JOIN users u ON u.id = r.user_id`;

/** 確認用の質問集(質問・実行・結果) */
export class EvalRepository {
  constructor(private readonly db: Db) {}

  listCases(): EvalCaseRow[] {
    return this.db.prepare('SELECT * FROM eval_cases ORDER BY id').all() as EvalCaseRow[];
  }

  countCases(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM eval_cases').get() as { n: number }).n;
  }

  findCase(id: number): EvalCaseRow | undefined {
    return this.db.prepare('SELECT * FROM eval_cases WHERE id = ?').get(id) as EvalCaseRow | undefined;
  }

  /**
   * 確認用の質問を登録する。
   *
   * @param v - 内容
   * @returns 登録した質問
   */
  createCase(v: EvalCaseValues): EvalCaseRow {
    const now = nowIso();
    const id = this.db
      .prepare('INSERT INTO eval_cases (question, system, skills, phrases, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(v.question, v.system, JSON.stringify(v.skills), JSON.stringify(v.phrases), v.memo, now, now).lastInsertRowid;
    return this.findCase(Number(id)) as EvalCaseRow;
  }

  /**
   * 確認用の質問を変える。
   *
   * @param id - 質問の ID
   * @param v - 内容
   * @returns 変えた質問(なければ undefined)
   */
  updateCase(id: number, v: EvalCaseValues): EvalCaseRow | undefined {
    this.db
      .prepare('UPDATE eval_cases SET question = ?, system = ?, skills = ?, phrases = ?, memo = ?, updated_at = ? WHERE id = ?')
      .run(v.question, v.system, JSON.stringify(v.skills), JSON.stringify(v.phrases), v.memo, nowIso(), id);
    return this.findCase(id);
  }

  /**
   * 確認用の質問を消す(実行の結果は写しなので残る)。
   *
   * @param id - 質問の ID
   * @returns 消したか
   */
  deleteCase(id: number): boolean {
    return this.db.prepare('DELETE FROM eval_cases WHERE id = ?').run(id).changes > 0;
  }

  /**
   * 実行を作り、新しいものから keep 回を残して古い実行(実行中を除く)を消す。
   *
   * @param v - 実行した管理者・版・モデル・質問の数
   * @param v.userId - 実行した管理者
   * @param v.agentVersion - 実行を始めたときの AGENT 設定の版
   * @param v.model - モデル
   * @param v.total - 質問の数
   * @param keep - 残す実行の数
   * @returns 作った実行の ID
   */
  createRun(v: { userId: number; agentVersion: number | null; model: string; total: number }, keep: number): number {
    return this.db.transaction(() => {
      const id = Number(
        this.db
          .prepare("INSERT INTO eval_runs (created_at, user_id, agent_version, model, status, total) VALUES (?, ?, ?, ?, 'running', ?)")
          .run(nowIso(), v.userId, v.agentVersion, v.model, v.total).lastInsertRowid,
      );
      this.db.prepare("DELETE FROM eval_runs WHERE status != 'running' AND id NOT IN (SELECT id FROM eval_runs ORDER BY id DESC LIMIT ?)").run(keep);
      return id;
    })();
  }

  /**
   * 質問の結果を書き、合格なら実行の合格の数を増やす。
   *
   * @param runId - 実行の ID
   * @param r - 結果
   */
  addResult(runId: number, r: EvalResultInput): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO eval_results (run_id, case_id, position, question, system, skills, phrases, passed, missing_skills, missing_phrases, content, routes, clarify, duration_ms, error)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          runId,
          r.case_id,
          r.position,
          r.question,
          r.system,
          r.skills,
          r.phrases,
          r.passed,
          r.missing_skills,
          r.missing_phrases,
          r.content,
          r.routes,
          r.clarify,
          r.duration_ms,
          r.error,
        );
      if (r.passed) this.db.prepare('UPDATE eval_runs SET passed = passed + 1 WHERE id = ?').run(runId);
    })();
  }

  /**
   * 実行を終える。
   *
   * @param id - 実行の ID
   * @param status - 終わりの状態
   */
  finishRun(id: number, status: Exclude<EvalRunStatus, 'running'>): void {
    this.db.prepare('UPDATE eval_runs SET status = ?, finished_at = ? WHERE id = ?').run(status, nowIso(), id);
  }

  /**
   * 実行中のまま残った実行(サーバが止まった)を中断にする。
   *
   * @returns 中断にした数
   */
  interruptRunning(): number {
    return this.db.prepare("UPDATE eval_runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'").run(nowIso()).changes;
  }

  listRuns(): EvalRunRow[] {
    return this.db.prepare(`${RUN_SELECT} ORDER BY r.id DESC`).all() as EvalRunRow[];
  }

  findRun(id: number): EvalRunRow | undefined {
    return this.db.prepare(`${RUN_SELECT} WHERE r.id = ?`).get(id) as EvalRunRow | undefined;
  }

  listResults(runId: number): EvalResultRow[] {
    return this.db.prepare('SELECT * FROM eval_results WHERE run_id = ? ORDER BY position').all(runId) as EvalResultRow[];
  }
}
