/** 対象システムごとの、調べるナレッジの候補(設定の `app.systemKnowledge`) */
export interface SystemKnowledge {
  /** 対象システムの指定がないときの候補 */
  unspecified: string[];
  /** システム名 → 候補 */
  systems: Record<string, string[]>;
}

/**
 * 対象システムの候補を返す(`constructor` などの継承したプロパティは拾わない)。
 *
 * @param setting - 設定の `app.systemKnowledge`
 * @param systems - 案内できるシステム
 * @param system - 対象システム(null は指定なし)
 * @param names - 登録されているナレッジ
 * @returns 候補(登録順)。案内できるシステムにない・候補を決めていないときは空
 */
export function knowledgeCandidates(setting: SystemKnowledge, systems: string[], system: string | null, names: string[]): string[] {
  let on = setting.unspecified;
  if (system !== null) on = systems.includes(system) && Object.hasOwn(setting.systems, system) ? setting.systems[system] : [];
  return names.filter((n) => on.includes(n));
}
