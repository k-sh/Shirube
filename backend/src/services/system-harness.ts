/** システムごとの対応づけの 1 つ分(今はスキル・サブエージェント・フック。名前の一覧) */
export interface HarnessEntry {
  skills: string[];
  subagents?: string[];
  hooks?: string[];
}

/** 対応づけの種類 */
export type HarnessKind = 'skills' | 'subagents' | 'hooks';

/** 設定の `app` のうち、システムごとの構成を決めるのに使う部分 */
export interface SystemHarnessApp {
  /** 案内できるシステム */
  systems: string[];
  /** システムごとに使う構成要素 */
  systemHarness: Record<string, HarnessEntry>;
}

/**
 * システムの対応づけを読む(`constructor` などの継承したプロパティは拾わない)。
 *
 * @param app - 設定の `app`
 * @param system - システム名
 * @param kind - 種類
 * @returns チェックのある名前(ないときは空)
 */
function checked(app: SystemHarnessApp, system: string, kind: HarnessKind): string[] {
  return Object.hasOwn(app.systemHarness, system) ? (app.systemHarness[system][kind] ?? []) : [];
}

/**
 * 対象システムで使うものを返す。
 *
 * @param app - 設定の `app`
 * @param system - 対象システム(null は指定なし)
 * @param kind - 種類
 * @param names - 実際にある名前(AI に渡すスキル、保存済みのサブエージェント・フックの名前)
 * @returns そのシステムにチェックのあるもの(`names` の順)。指定なし・案内できるシステムにない・チェックのあるものが 1 つもないときは null(すべてから選べる)
 */
export function selectForSystem(app: SystemHarnessApp, system: string | null, kind: HarnessKind, names: string[]): string[] | null {
  if (system === null || !app.systems.includes(system)) return null;
  const on = checked(app, system, kind);
  const list = names.filter((n) => on.includes(n));
  return list.length > 0 ? list : null;
}

/**
 * 対象システムで使うスキルを返す。
 *
 * @param app - 設定の `app`
 * @param system - 対象システム(null は指定なし)
 * @param skills - AI に渡すスキルの名前
 * @returns `selectForSystem` と同じ
 */
export function skillsForSystem(app: SystemHarnessApp, system: string | null, skills: string[]): string[] | null {
  return selectForSystem(app, system, 'skills', skills);
}

/**
 * ものを使うシステムを返す。
 *
 * @param app - 設定の `app`
 * @param kind - 種類
 * @param name - 名前
 * @returns 案内できるシステムのうち、そのものにチェックのあるもの(案内できるシステムの順)
 */
export function systemsFor(app: SystemHarnessApp, kind: HarnessKind, name: string): string[] {
  return app.systems.filter((system) => checked(app, system, kind).includes(name));
}

/**
 * スキルを使うシステムを返す。
 *
 * @param app - 設定の `app`
 * @param skill - スキル名
 * @returns 案内できるシステムのうち、そのスキルにチェックのあるもの(案内できるシステムの順)
 */
export function systemsForSkill(app: SystemHarnessApp, skill: string): string[] {
  return systemsFor(app, 'skills', skill);
}
