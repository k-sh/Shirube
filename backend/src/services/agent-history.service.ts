import { nowIso } from '../db/database';
import { AppError, notFound } from '../errors';
import { contentHash, type AgentHistoryRepository, type AgentVersionListRow, type AgentVersionRow } from '../repositories/agent-history.repository';
import type { AgentWorkspace } from './agent/agent-workspace';

/** 残す版の数 */
export const AGENT_HISTORY_MAX = 100;

/** 版を作った操作 */
export type AgentChangeAction =
  'initial' | 'external' | 'agents_md_saved' | 'skill_created' | 'skill_deleted' | 'skill_file_saved' | 'skill_file_deleted' | 'restored' | 'file_restored';

/** 版の対象(スキル名・パス・戻した版) */
export interface AgentChangeDetail {
  name?: string;
  path?: string;
  from?: number;
}

/** 直前の版との違い */
export interface AgentFileChange {
  path: string;
  kind: 'added' | 'modified' | 'deleted';
}

/** 一覧に出す版 */
export interface AgentVersionSummary {
  id: number;
  createdAt: string;
  /** 操作した管理者の表示名(起動時の版・削除されたアカウントは null) */
  userName: string | null;
  /** 操作した管理者のアカウントが削除されたか */
  userDeleted: boolean;
  action: AgentChangeAction;
  detail: AgentChangeDetail | null;
  changes: AgentFileChange[];
  /** 最新の版か */
  latest: boolean;
}

/** 起動時に作る版(操作した管理者がいない) */
const SYSTEM_ACTIONS: readonly string[] = ['initial', 'external'];

/**
 * 版のファイルの一覧(パス → ハッシュ)を読む。
 *
 * @param row - 版(なければ空)
 * @returns パス → ハッシュ
 */
function manifest(row: AgentVersionRow | undefined): Record<string, string> {
  return row ? (JSON.parse(row.files) as Record<string, string>) : {};
}

/**
 * 2 つの版のファイルの違い(パスの順)。
 *
 * @param before - 前の版のパス → ハッシュ
 * @param after - 後の版のパス → ハッシュ
 * @returns 追加・変更・削除されたファイル
 */
export function diffManifests(before: Record<string, string>, after: Record<string, string>): AgentFileChange[] {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const out: AgentFileChange[] = [];
  for (const p of paths) {
    if (!(p in before)) out.push({ path: p, kind: 'added' });
    else if (!(p in after)) out.push({ path: p, kind: 'deleted' });
    else if (before[p] !== after[p]) out.push({ path: p, kind: 'modified' });
  }
  return out;
}

/**
 * AGENT 設定(AGENTS.md と SKILL のファイル)の版を残し、一覧・差分・戻すを提供する。
 */
export class AgentHistoryService {
  constructor(
    private readonly repo: AgentHistoryRepository,
    private readonly workspace: AgentWorkspace,
  ) {}

  /**
   * 今の AGENT 設定を版として残す。直前の版と同じ内容なら残さない。
   *
   * @param userId - 操作した管理者(起動時は null)
   * @param action - 操作
   * @param detail - 対象
   * @returns 残した版の ID(残さなかったら null)
   */
  record(userId: number | null, action: AgentChangeAction, detail: AgentChangeDetail | null = null): number | null {
    const files = this.workspace.readConfigFiles();
    const latest = this.repo.latest();
    if (latest) {
      const now: Record<string, string> = {};
      for (const [p, content] of files) now[p] = contentHash(content);
      if (diffManifests(manifest(latest), now).length === 0) return null;
    }
    return this.repo.add({ createdAt: nowIso(), userId, action, detail, files }, AGENT_HISTORY_MAX);
  }

  /** 起動時に、版がなければ最初の版を、画面の外で変わっていればその版を残す */
  recordStartup(): void {
    this.record(null, this.repo.latest() ? 'external' : 'initial');
  }

  /**
   * 版を新しい順に返す。
   *
   * @param limit - 件数
   * @param offset - 飛ばす件数
   * @param path - 指定すると、このファイルを追加・変更・削除した版だけにする
   * @returns 版(直前の版との違いを添える)と版の総数(絞ったときは絞った数)
   */
  list(limit: number, offset: number, path?: string): { items: AgentVersionSummary[]; total: number } {
    const latestId = this.repo.latest()?.id;
    const summarize = (r: AgentVersionListRow): AgentVersionSummary => ({
      id: r.id,
      createdAt: r.created_at,
      userName: r.user_name,
      userDeleted: r.user_id === null && !SYSTEM_ACTIONS.includes(r.action),
      action: r.action as AgentChangeAction,
      detail: r.detail ? (JSON.parse(r.detail) as AgentChangeDetail) : null,
      changes: diffManifests(this.baseOf(r), manifest(r)),
      latest: r.id === latestId,
    });
    if (path === undefined) {
      const { rows, total } = this.repo.list(limit, offset);
      return { items: rows.map(summarize), total };
    }
    // 版は最大 AGENT_HISTORY_MAX 個のため、すべて読んで絞ってからページを切る
    const all = this.repo
      .list(-1, 0)
      .rows.map(summarize)
      .filter((v) => v.changes.some((ch) => ch.path === path));
    return { items: all.slice(offset, offset + limit), total: all.length };
  }

  /**
   * 版と比べる直前の版のファイル。古い版を消したために直前の版がないとき(最初の版を除く)は、
   * 何が変わったか分からないため、その版自身と比べて変更なしとする。
   *
   * @param row - 版
   * @returns 直前の版のパス → ハッシュ
   */
  private baseOf(row: AgentVersionRow): Record<string, string> {
    const prev = this.repo.previous(row.id);
    if (!prev && row.action !== 'initial') return manifest(row);
    return manifest(prev);
  }

  /**
   * 版のファイルと、直前の版の同じファイルの内容。
   *
   * @param id - 版の ID
   * @param path - ファイルのパス
   * @returns 直前の版の内容とこの版の内容(ないほうは null)
   * @throws AppError(NOT_FOUND) 版がないとき、どちらの版にもそのファイルがないとき
   */
  fileDiff(id: number, path: string): { before: string | null; after: string | null } {
    const row = this.repo.find(id);
    if (!row) throw notFound('版');
    const after = manifest(row)[path];
    const before = this.baseOf(row)[path];
    if (after === undefined && before === undefined) throw notFound('ファイル');
    return { before: before === undefined ? null : this.content(before), after: after === undefined ? null : this.content(after) };
  }

  /**
   * AGENT 設定の全体、または 1 つのファイルを版の内容に戻し、戻したことを版として残す。
   *
   * @param id - 戻す版の ID
   * @param base - 画面が前提にしている最新の版の ID
   * @param userId - 操作した管理者
   * @param path - 戻すファイル(省略時は全体)
   * @returns 残した版の ID(今と同じ内容で何も変わらなければ null)
   * @throws AppError(NOT_FOUND) 版がないとき
   * @throws AppError(CONFLICT) base が最新の版でないとき
   * @throws AppError(VALIDATION) その版にないファイルを指定したとき、戻す内容に設定されていない番号のプレースホルダがあるとき
   */
  restore(id: number, base: number, userId: number, path?: string): number | null {
    const row = this.repo.find(id);
    if (!row) throw notFound('版');
    if (this.repo.latest()?.id !== base) throw new AppError('CONFLICT', 'ほかの変更が先に保存されました。一覧を読み直してから、もう一度戻してください');
    const target = manifest(row);
    const current = this.workspace.readConfigFiles();
    const paths = path === undefined ? Object.keys(target) : [path];
    if (path !== undefined && !(path in target))
      throw new AppError('VALIDATION', 'この版にないファイルは戻せません', [{ path: 'path', message: 'この版にないファイルです' }]);

    const writes = new Map<string, string>();
    const problems: Array<{ path: string; message: string }> = [];
    for (const p of paths) {
      const content = this.content(target[p]);
      if (current.get(p) === content) continue;
      const missing = this.workspace.missingVars(content);
      if (missing.length) problems.push({ path: p, message: `設定されていない環境変数のプレースホルダがあります: ${missing.join('、')}` });
      writes.set(p, content);
    }
    if (problems.length) {
      throw new AppError('VALIDATION', `設定されていない環境変数のプレースホルダがあるため戻せません: ${problems.map((x) => x.path).join('、')}`, problems);
    }
    const removes = path === undefined ? [...current.keys()].filter((p) => !(p in target)) : [];
    this.workspace.writeConfigFiles(writes, removes);
    return this.record(userId, path === undefined ? 'restored' : 'file_restored', path === undefined ? { from: id } : { from: id, path });
  }

  /**
   * 内容を読む。
   *
   * @param hash - 内容のハッシュ
   * @returns 内容
   */
  private content(hash: string): string {
    // 版が参照する内容は、版と同じトランザクションで保存し、参照がなくなるまで消さない
    return this.repo.blob(hash)!;
  }
}
