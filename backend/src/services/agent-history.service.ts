import { nowIso } from '../db/database';
import { AppError, notFound } from '../errors';
import { contentHash, type AgentHistoryRepository, type AgentVersionListRow, type AgentVersionRow } from '../repositories/agent-history.repository';
import { toLayoutPath, type AgentConfigLayout } from './agent/agent-layout';
import { SKILLS_PREFIX, type AgentWorkspace, type InternalChange } from './agent/agent-workspace';

/** 残す版の数 */
export const AGENT_HISTORY_MAX = 100;

/** 版を作った操作 */
export type AgentChangeAction =
  | 'initial'
  | 'external'
  | 'agents_md_saved'
  | 'skill_created'
  | 'skill_deleted'
  | 'skill_file_saved'
  | 'skill_file_deleted'
  | 'renamed'
  | 'restored'
  | 'file_restored'
  | 'skill_restored'
  | 'files_changed';

/** 版の対象(スキル名・パス・戻した版・名前の変更の前後) */
export interface AgentChangeDetail {
  name?: string;
  path?: string;
  /** 戻した版の ID(restored・file_restored・skill_restored)、または名前の変更の前のパス(renamed) */
  from?: number | string;
  /** 名前の変更の後のパス(renamed) */
  to?: string;
  /** 変わったファイルの数(files_changed) */
  count?: number;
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
  /** 直前の版の ID(古い版を消したなどでなければ null) */
  previous: number | null;
  /** 版のメモ(なければ null) */
  note: string | null;
}

/**
 * 版の対象のパスを、AGENT 設定の構成のパスで表した対象にする。
 *
 * @param action - 操作
 * @param detail - 対象(内部のパス)
 * @param layout - 構成
 * @returns 構成のパスにした対象(パスのない操作はそのまま)
 */
export function shownDetail(action: string, detail: AgentChangeDetail | null, layout: AgentConfigLayout): AgentChangeDetail | null {
  // file_restored・renamed の版には必ず対象のパスがある
  const d = detail as AgentChangeDetail;
  if (action === 'file_restored') return { ...d, path: toLayoutPath(layout, String(d.path)) };
  if (action === 'renamed') return { ...d, from: toLayoutPath(layout, String(d.from)), to: toLayoutPath(layout, String(d.to)) };
  return detail;
}

/**
 * 内部のパスの共通のフォルダ(パスが 1 つならそのファイルのフォルダ)。
 *
 * @param paths - パス
 * @returns 共通のフォルダ(なければ空文字)
 */
function commonDir(paths: string[]): string {
  const dirs = paths.map((p) => p.split('/').slice(0, -1));
  const first = dirs[0];
  let n = 0;
  while (n < first.length && dirs.every((d) => d[n] === first[n])) n++;
  return first.slice(0, n).join('/');
}

/**
 * まとめての保存の変更の中身から、版の操作と対象を決める。
 *
 * @param changes - 変更(内部のパス)
 * @param current - 保存前のファイル
 * @param plan - 反映するファイル(`planConfigChanges` の結果)
 * @returns 操作と対象(対象のない操作は null)
 */
export function commitAction(
  changes: InternalChange[],
  current: Map<string, string>,
  plan: { writes: Map<string, string>; removes: string[] },
): { action: AgentChangeAction; detail: AgentChangeDetail | null } {
  const skillOf = (p: string): string | null => (p.startsWith(SKILLS_PREFIX) ? p.slice(SKILLS_PREFIX.length).split('/')[0] : null);
  const relOf = (p: string): string => p.slice(SKILLS_PREFIX.length + (skillOf(p) as string).length + 1);
  const skills = new Set(changes.map((c) => skillOf(c.path)));
  const only = skills.size === 1 ? [...skills][0] : null;
  const existed = (name: string): boolean => [...current.keys()].some((p) => skillOf(p) === name);
  // 削除だけの変更(書き込みはない)で、その SKILL にファイルが残るか
  const remains = (name: string): boolean => [...current.keys()].some((p) => skillOf(p) === name && !plan.removes.includes(p));
  const allWrites = changes.every((c) => 'content' in c);
  const allDeletes = changes.every((c) => 'deleted' in c);
  if (only !== null) {
    if (allWrites && !existed(only)) {
      // 保存前にない SKILL には、保存後に SKILL.md があるため、必ず新しい SKILL の作成になる
      return { action: 'skill_created', detail: { name: only } };
    }
    if (allDeletes && !remains(only)) return { action: 'skill_deleted', detail: { name: only } };
  }
  if (changes.length === 1) {
    const [ch] = changes;
    if ('content' in ch) {
      return only === null ? { action: 'agents_md_saved', detail: null } : { action: 'skill_file_saved', detail: { name: only, path: relOf(ch.path) } };
    }
    if ('deleted' in ch) return { action: 'skill_file_deleted', detail: { name: only as string, path: relOf(ch.path) } };
  }
  const copies = changes.filter((c): c is { path: string; from: string } => 'from' in c);
  if (copies.length && copies.length * 2 === changes.length) {
    const froms = copies.map((c) => c.from).sort();
    const dels = plan.removes.slice().sort();
    if (froms.length === dels.length && froms.every((f, i) => f === dels[i])) {
      const single = copies.length === 1;
      const f = single ? copies[0].from : commonDir(froms);
      const t = single ? copies[0].path : commonDir(copies.map((c) => c.path));
      if (f !== t && copies.every((c) => c.path === t + c.from.slice(f.length))) return { action: 'renamed', detail: { from: f, to: t } };
    }
  }
  const changed = [...plan.writes].filter(([p, content]) => current.get(p) !== content).length + plan.removes.length;
  return { action: 'files_changed', detail: { count: changed } };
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
   * @param note - メモ(なければ省略か null)
   * @returns 残した版の ID(残さなかったら null)
   */
  record(userId: number | null, action: AgentChangeAction, detail: AgentChangeDetail | null = null, note: string | null = null): number | null {
    const files = this.workspace.readConfigFiles();
    const latest = this.repo.latest();
    if (latest) {
      const now: Record<string, string> = {};
      for (const [p, content] of files) now[p] = contentHash(content);
      if (diffManifests(manifest(latest), now).length === 0) return null;
    }
    return this.repo.add({ createdAt: nowIso(), userId, action, detail, files, note }, AGENT_HISTORY_MAX);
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
      previous: this.repo.previous(r.id)?.id ?? null,
      note: r.note,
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
   * 複数のファイルの変更をまとめて反映し、1 つの版(メモ付き)として残す。
   * 反映の途中で失敗したら、書く前の内容に戻してからエラーにする。
   *
   * @param userId - 操作した管理者
   * @param base - 画面が前提にしている最新の版の ID
   * @param changes - 変更(内部のパス)
   * @param note - メモ(なければ null)
   * @param resync - 作業ディレクトリへ反映する関数
   * @returns 残した版の ID(反映の結果が今と同じなら null)と、変わったパス
   * @throws AppError(CONFLICT) base が最新の版でないとき
   * @throws AppError(BAD_PATH) AGENT 設定のパスでないとき
   * @throws AppError(VALIDATION) 変更が規則に違反するとき(何も書かない)
   * @throws AppError(NOT_FOUND) ない写し元・ないファイルの削除があるとき
   */
  commit(userId: number, base: number, changes: InternalChange[], note: string | null, resync: () => void): { version: number | null; paths: string[] } {
    if (this.repo.latest()?.id !== base) {
      throw new AppError('CONFLICT', 'ほかの管理者の変更が先に保存されています。履歴を読み直してから保存してください');
    }
    const current = this.workspace.readConfigFiles();
    const plan = this.workspace.planConfigChanges(changes, current);
    const { action, detail } = commitAction(changes, current, plan);
    try {
      this.workspace.writeConfigFiles(plan.writes, plan.removes);
      resync();
    } catch (e) {
      const back = new Map([...plan.removes, ...plan.writes.keys()].filter((p) => current.has(p)).map((p) => [p, current.get(p) as string]));
      this.workspace.writeConfigFiles(
        back,
        [...plan.writes.keys()].filter((p) => !current.has(p)),
      );
      throw e;
    }
    const paths = [...new Set(changes.map((c) => c.path))].sort();
    return { version: this.record(userId, action, detail, note), paths };
  }

  /**
   * 版のメモを保存する(版も AGENT 設定も変えない)。
   *
   * @param id - 版の ID
   * @param note - メモ(消すなら null)
   * @throws AppError(NOT_FOUND) 版がないとき
   */
  setNote(id: number, note: string | null): void {
    if (!this.repo.setNote(id, note)) throw notFound('版');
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
   * 2 つの版の間に変わったファイル(ID の小さい版から大きい版への違い)。
   *
   * @param a - 版の ID
   * @param b - もう 1 つの版の ID
   * @returns 古い版・新しい版の ID と、追加・変更・削除されたファイル(同じ版なら空)
   * @throws AppError(NOT_FOUND) どちらかの版がないとき
   */
  compare(a: number, b: number): { from: number; to: number; changes: AgentFileChange[] } {
    const [older, newer] = this.pair(a, b);
    return { from: older.id, to: newer.id, changes: diffManifests(manifest(older), manifest(newer)) };
  }

  /**
   * 2 つの版のファイルの内容(ID の小さい版が before、大きい版が after)。
   *
   * @param a - 版の ID
   * @param b - もう 1 つの版の ID
   * @param path - ファイルのパス(内部のパス)
   * @returns 古い版・新しい版の ID と、それぞれの内容(ないほうは null)
   * @throws AppError(NOT_FOUND) どちらかの版がないとき、どちらの版にもそのファイルがないとき
   */
  compareFile(a: number, b: number, path: string): { from: number; to: number; before: string | null; after: string | null } {
    const [older, newer] = this.pair(a, b);
    const before = manifest(older)[path];
    const after = manifest(newer)[path];
    if (before === undefined && after === undefined) throw notFound('ファイル');
    return {
      from: older.id,
      to: newer.id,
      before: before === undefined ? null : this.content(before),
      after: after === undefined ? null : this.content(after),
    };
  }

  /**
   * 2 つの版を読み、ID の小さい順に返す。
   *
   * @param a - 版の ID
   * @param b - もう 1 つの版の ID
   * @returns 古い版と新しい版(同じ ID なら同じ版)
   * @throws AppError(NOT_FOUND) どちらかの版がないとき
   */
  private pair(a: number, b: number): [AgentVersionRow, AgentVersionRow] {
    const x = this.repo.find(Math.min(a, b));
    const y = this.repo.find(Math.max(a, b));
    if (!x || !y) throw notFound('版');
    return [x, y];
  }

  /**
   * AGENT 設定の全体、1 つのファイル、または 1 つの SKILL を版の内容に戻し、戻したことを版として残す。
   *
   * @param id - 戻す版の ID
   * @param base - 画面が前提にしている最新の版の ID
   * @param userId - 操作した管理者
   * @param scope - 戻す範囲(ファイルのパスか SKILL の名前。省略時は全体)
   * @param scope.path - 戻すファイル(内部のパス)
   * @param scope.skill - 戻す SKILL の名前
   * @param show - エラーの文で内部のパスを表示するパスにする関数
   * @returns 残した版の ID(今と同じ内容で何も変わらなければ null)
   * @throws AppError(NOT_FOUND) 版がないとき
   * @throws AppError(CONFLICT) base が最新の版でないとき
   * @throws AppError(VALIDATION) その版にないファイル・SKILL を指定したとき、戻す内容に設定されていない番号のプレースホルダがあるとき
   */
  restore(id: number, base: number, userId: number, scope: { path?: string; skill?: string } = {}, show: (p: string) => string = (p) => p): number | null {
    const row = this.repo.find(id);
    if (!row) throw notFound('版');
    if (this.repo.latest()?.id !== base) throw new AppError('CONFLICT', 'ほかの変更が先に保存されました。一覧を読み直してから、もう一度戻してください');
    const target = manifest(row);
    const current = this.workspace.readConfigFiles();
    const { path, skill } = scope;
    const skillPrefix = skill === undefined ? null : `${SKILLS_PREFIX}${skill}/`;
    const inScope = (p: string): boolean => (path !== undefined ? p === path : skillPrefix !== null ? p.startsWith(skillPrefix) : true);
    const paths = Object.keys(target).filter(inScope);
    if (path !== undefined && !paths.length)
      throw new AppError('VALIDATION', 'この版にないファイルは戻せません', [{ path: 'path', message: 'この版にないファイルです' }]);
    if (skillPrefix !== null && !paths.length)
      throw new AppError('VALIDATION', 'この版にない SKILL は戻せません', [{ path: 'skill', message: 'この版にない SKILL です' }]);

    const writes = new Map<string, string>();
    const problems: Array<{ path: string; message: string }> = [];
    for (const p of paths) {
      const content = this.content(target[p]);
      if (current.get(p) === content) continue;
      const missing = this.workspace.missingVars(content);
      if (missing.length) problems.push({ path: show(p), message: `設定されていない環境変数のプレースホルダがあります: ${missing.join('、')}` });
      writes.set(p, content);
    }
    if (problems.length) {
      throw new AppError('VALIDATION', `設定されていない環境変数のプレースホルダがあるため戻せません: ${problems.map((x) => x.path).join('、')}`, problems);
    }
    const removes = path === undefined ? [...current.keys()].filter((p) => inScope(p) && !(p in target)) : [];
    this.workspace.writeConfigFiles(writes, removes);
    if (path !== undefined) return this.record(userId, 'file_restored', { from: id, path });
    if (skill !== undefined) return this.record(userId, 'skill_restored', { from: id, name: skill });
    return this.record(userId, 'restored', { from: id });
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
