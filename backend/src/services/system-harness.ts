/** 設定の `app` のうち、システムごとの構成を決めるのに使う部分 */
export interface SystemHarnessApp {
  /** 案内できるシステム */
  systems: string[];
  /** システムごとに使う構成要素(今はスキルだけ。今後サブエージェント・フックを加える) */
  systemHarness: Record<string, { skills: string[] }>;
}

/**
 * 対象システムで使うスキルを返す。
 *
 * @param app - 設定の `app`
 * @param system - 対象システム(null は指定なし)
 * @param skills - AI に渡すスキルの名前
 * @returns そのシステムにチェックのあるスキル(`skills` の順)。指定なし・案内できるシステムにない・チェックのあるスキルが 1 つもないときは null(すべてのスキルから選べる)
 */
export function skillsForSystem(app: SystemHarnessApp, system: string | null, skills: string[]): string[] | null {
  if (system === null || !app.systems.includes(system)) return null;
  const checked = app.systemHarness[system]?.skills ?? [];
  const list = skills.filter((s) => checked.includes(s));
  return list.length > 0 ? list : null;
}

/**
 * スキルを使うシステムを返す。
 *
 * @param app - 設定の `app`
 * @param skill - スキル名
 * @returns 案内できるシステムのうち、そのスキルにチェックのあるもの(案内できるシステムの順)
 */
export function systemsForSkill(app: SystemHarnessApp, skill: string): string[] {
  return app.systems.filter((system) => app.systemHarness[system]?.skills.includes(skill));
}
