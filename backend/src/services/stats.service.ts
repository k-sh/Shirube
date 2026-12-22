import type { AnswerStatRow, AnswerStatsRepository } from '../repositories/answer-stats.repository';
import type { FeedbackRepository } from '../repositories/feedback.repository';
import type { AgentChangeAction, AgentChangeDetail } from './agent-history.service';
import type { RouteStep } from './route.service';

/** 統計の期間(直近の日数) */
export const STATS_DAYS = [7, 30, 90] as const;
export type StatsDays = (typeof STATS_DAYS)[number];
/** 時差の範囲(分。`getTimezoneOffset()` の値 = UTC − 現地) */
export const STATS_TZ_MAX = 14 * 60;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DurationSummary {
  avg: number | null;
  median: number | null;
  p90: number | null;
  /** 時間の記録がある回答の数 */
  count: number;
}

export interface DailyStat {
  /** YYYY-MM-DD(指定の時差) */
  date: string;
  questions: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}

export interface SkillStat {
  name: string;
  /** 登録済みのスキルか(false は削除済み) */
  registered: boolean;
  uses: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}

export interface SubagentStat {
  name: string;
  /** 保存済みのサブエージェントか(false は CLI の組み込み・削除済み) */
  registered: boolean;
  /** 呼び出した回数 */
  calls: number;
  /** 呼び出した回答の数 */
  answers: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}

/** AGENT 設定の版ごとの統計(id が null の行は版の記録がないもの) */
export interface VersionStat {
  id: number | null;
  /** 版の日時(削除済み・記録なしは null) */
  createdAt: string | null;
  action: AgentChangeAction | null;
  /** 対象(内部のパス。画面へ返す前に構成のパスにする) */
  detail: AgentChangeDetail | null;
  /** 版のメモ(なければ・版が残っていなければ null) */
  note: string | null;
  /** 古い版を消したために残っていない */
  deleted: boolean;
  /** 回答の数(正常・確認・エラー。遮断は含まない) */
  answers: number;
  clarify: number;
  error: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}

export interface UsageStats {
  period: { days: StatsDays; from: string; to: string; tzOffsetMinutes: number };
  summary: {
    questions: number;
    users: number;
    durationMs: DurationSummary;
    status: { ok: number; clarify: number; blocked: number; error: number };
    feedback: { good: number; bad: number };
  };
  daily: DailyStat[];
  skills: SkillStat[];
  /** 呼び出し回数の多い順(保存済みのものは 0 回も含む) */
  subagents: SubagentStat[];
  /** 経路のない回答(正常・確認) */
  noRoute: { uses: number; good: number; bad: number };
  systems: Array<{ name: string; uses: number }>;
  models: Array<{ name: string; uses: number; avgDurationMs: number | null }>;
  /** AGENT 設定の版ごと(新しい版から。記録なしは最後) */
  versions: VersionStat[];
}

export interface StatsDeps {
  answerStats: AnswerStatsRepository;
  feedback: FeedbackRepository;
  /** 登録済みのスキルの名前 */
  skillNames: () => string[];
  /** 保存済みのサブエージェントの名前 */
  subagentNames: () => string[];
  /** 版の ID から、残っている版の日時・操作・対象を引く(消えた版は含まれない) */
  versionInfo: (ids: number[]) => Map<number, { createdAt: string; action: AgentChangeAction; detail: AgentChangeDetail | null; note: string | null }>;
  /** 現在時刻 */
  now: () => Date;
}

/**
 * 経路の JSON を読む。
 *
 * @param json - RouteStep[] の JSON(null は経路なし)
 * @returns 経路(読めなければ空)
 */
function parseRoutes(json: string | null): RouteStep[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v as RouteStep[]) : [];
  } catch {
    return [];
  }
}

/**
 * サブエージェントの呼び出しの JSON を読む。
 *
 * @param json - {"名前": 回数} の JSON(null は呼び出しなし)
 * @returns 名前と回数(読めなければ空)
 */
function parseSubagents(json: string | null): Array<[string, number]> {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    if (typeof v !== 'object' || v === null) return [];
    return Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number');
  } catch {
    return [];
  }
}

/**
 * 経路から、重複を除いた値を取り出す。
 *
 * @param routes - 経路
 * @param key - 取り出す項目
 * @returns 重複を除いた値(空文字は除く)
 */
function unique(routes: RouteStep[], key: 'agent' | 'system'): string[] {
  return [...new Set(routes.map((r) => r[key]).filter((v): v is string => typeof v === 'string' && v !== ''))];
}

/**
 * 時間の記録の平均・中央値・90 パーセンタイルを求める。
 *
 * @param values - 時間(ミリ秒)
 * @returns 要約(記録がなければ null)
 */
export function summarizeDurations(values: number[]): DurationSummary {
  if (!values.length) return { avg: null, median: null, p90: null, count: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  // 順位法: 昇順で ⌈p·n⌉ 番目
  const rank = (p: number): number => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
  return { avg: average(sorted), median: rank(0.5), p90: rank(0.9), count: sorted.length };
}

/**
 * 平均を四捨五入したミリ秒で返す。
 *
 * @param values - 値
 * @returns 平均(値がなければ null)
 */
function average(values: number[]): number | null {
  return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

/**
 * 日時を、指定の時差での日付にする。
 *
 * @param ms - 日時(エポックからのミリ秒)
 * @param tz - 時差(分。UTC − 現地)
 * @returns YYYY-MM-DD
 */
function localDate(ms: number, tz: number): string {
  return new Date(ms - tz * 60_000).toISOString().slice(0, 10);
}

/** 期間の利用状況を集計する(管理者向け) */
export class StatsService {
  constructor(private readonly d: StatsDeps) {}

  /**
   * 期間の統計を求める。
   *
   * @param days - 期間(直近の日数)
   * @param tz - 時差(分。ブラウザの `getTimezoneOffset()` の値)
   * @returns 統計
   */
  compute(days: StatsDays, tz: number): UsageStats {
    const now = this.d.now();
    // 指定の時差での今日の 0 時から days − 1 日さかのぼる
    const today = Date.parse(`${localDate(now.getTime(), tz)}T00:00:00.000Z`);
    const fromLocal = today - (days - 1) * DAY_MS;
    const from = new Date(fromLocal + tz * 60_000).toISOString();

    const daily = new Map<string, DailyStat & { durations: number[] }>();
    for (let i = 0; i < days; i++) {
      const date = new Date(fromLocal + i * DAY_MS).toISOString().slice(0, 10);
      daily.set(date, { date, questions: 0, avgDurationMs: null, good: 0, bad: 0, durations: [] });
    }
    const dayOf = (iso: string) => daily.get(localDate(Date.parse(iso), tz));

    const rows = this.d.answerStats.listSince(from);
    const users = new Set<number>();
    const status = { ok: 0, clarify: 0, blocked: 0, error: 0 };
    const durations: number[] = [];
    const skills = new Map<string, { uses: number; durations: number[]; good: number; bad: number }>();
    const skill = (name: string) => {
      let s = skills.get(name);
      if (!s) {
        s = { uses: 0, durations: [], good: 0, bad: 0 };
        skills.set(name, s);
      }
      return s;
    };
    for (const name of this.d.skillNames()) skill(name);
    const subagents = new Map<string, { calls: number; answers: number; durations: number[]; good: number; bad: number }>();
    const subagent = (name: string) => {
      let s = subagents.get(name);
      if (!s) {
        s = { calls: 0, answers: 0, durations: [], good: 0, bad: 0 };
        subagents.set(name, s);
      }
      return s;
    };
    const savedSubagents = new Set(this.d.subagentNames());
    savedSubagents.forEach(subagent);
    const noRoute = { uses: 0, good: 0, bad: 0 };
    const systems = new Map<string, number>();
    const models = new Map<string, number[]>();
    const modelUses = new Map<string, number>();

    const byVersion = new Map<number | null, { answers: number; clarify: number; error: number; durations: number[]; good: number; bad: number }>();
    const version = (id: number | null) => {
      let v = byVersion.get(id);
      if (!v) {
        v = { answers: 0, clarify: 0, error: 0, durations: [], good: 0, bad: 0 };
        byVersion.set(id, v);
      }
      return v;
    };
    for (const r of rows) {
      this.addAnswer(r, { users, status, durations, dayOf, skill, noRoute, systems, models, modelUses });
      for (const [name, calls] of parseSubagents(r.subagents)) {
        const s = subagent(name);
        s.calls += calls;
        s.answers++;
        if (r.duration_ms !== null) s.durations.push(r.duration_ms);
      }
      if (r.status === 'blocked') continue;
      const v = version(r.agent_version);
      v.answers++;
      if (r.status === 'error') v.error++;
      else if (r.clarify) v.clarify++;
      if (r.duration_ms !== null) v.durations.push(r.duration_ms);
    }

    const feedback = { good: 0, bad: 0 };
    for (const f of this.d.feedback.listSince(from)) {
      feedback[f.rating]++;
      version(f.agent_version)[f.rating]++;
      const day = dayOf(f.created_at);
      if (day) day[f.rating]++;
      const agents = unique(parseRoutes(f.routes), 'agent');
      if (!agents.length) noRoute[f.rating]++;
      for (const a of agents) skill(a)[f.rating]++;
      for (const [name] of parseSubagents(f.subagents)) subagent(name)[f.rating]++;
    }

    const ids = [...byVersion.keys()].filter((id): id is number => id !== null);
    const info = this.d.versionInfo(ids);
    const versions: VersionStat[] = [...byVersion.entries()]
      // 記録なし(null)は最後
      .map(([id, v]) => ({ key: id ?? 0, id, v }))
      .sort((a, b) => b.key - a.key)
      .map(({ id, v }) => {
        const i = id === null ? undefined : info.get(id);
        return {
          id,
          createdAt: i?.createdAt ?? null,
          action: i?.action ?? null,
          detail: i?.detail ?? null,
          note: i?.note ?? null,
          deleted: id !== null && !i,
          answers: v.answers,
          clarify: v.clarify,
          error: v.error,
          avgDurationMs: average(v.durations),
          good: v.good,
          bad: v.bad,
        };
      });

    const registered = new Set(this.d.skillNames());
    const byUsesThenName = <T extends { name: string; uses: number }>(a: T, b: T): number => b.uses - a.uses || a.name.localeCompare(b.name);
    return {
      period: { days, from, to: now.toISOString(), tzOffsetMinutes: tz },
      summary: { questions: rows.length, users: users.size, durationMs: summarizeDurations(durations), status, feedback },
      daily: [...daily.values()].map(({ durations: d, ...rest }) => ({ ...rest, avgDurationMs: average(d) })),
      skills: [...skills.entries()]
        .map(([name, s]) => ({ name, registered: registered.has(name), uses: s.uses, avgDurationMs: average(s.durations), good: s.good, bad: s.bad }))
        .sort(byUsesThenName),
      subagents: [...subagents.entries()]
        .map(([name, s]) => ({
          name,
          registered: savedSubagents.has(name),
          calls: s.calls,
          answers: s.answers,
          avgDurationMs: average(s.durations),
          good: s.good,
          bad: s.bad,
        }))
        .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)),
      noRoute,
      systems: [...systems.entries()].map(([name, uses]) => ({ name, uses })).sort(byUsesThenName),
      models: [...modelUses.entries()].map(([name, uses]) => ({ name, uses, avgDurationMs: average(models.get(name)!) })).sort(byUsesThenName),
      versions,
    };
  }

  /**
   * 1 件の回答を集計に加える。
   *
   * @param r - 回答の記録
   * @param acc - 集計中の値
   * @param acc.users - 質問した利用者
   * @param acc.status - 状態ごとの件数
   * @param acc.durations - 時間の記録
   * @param acc.dayOf - 日時から日ごとの欄を引く
   * @param acc.skill - スキルの欄を引く(なければ作る)
   * @param acc.noRoute - 経路のない回答
   * @param acc.systems - システムごとの回数
   * @param acc.models - モデルごとの時間の記録
   * @param acc.modelUses - モデルごとの回数
   */
  private addAnswer(
    r: AnswerStatRow,
    acc: {
      users: Set<number>;
      status: UsageStats['summary']['status'];
      durations: number[];
      dayOf: (iso: string) => (DailyStat & { durations: number[] }) | undefined;
      skill: (name: string) => { uses: number; durations: number[] };
      noRoute: { uses: number };
      systems: Map<string, number>;
      models: Map<string, number[]>;
      modelUses: Map<string, number>;
    },
  ): void {
    if (r.user_id !== null) acc.users.add(r.user_id);
    if (r.status === 'ok') acc.status[r.clarify ? 'clarify' : 'ok']++;
    else acc.status[r.status]++;
    const ms = r.duration_ms;
    if (ms !== null) acc.durations.push(ms);
    const day = acc.dayOf(r.created_at);
    if (day) {
      day.questions++;
      if (ms !== null) day.durations.push(ms);
    }
    const routes = parseRoutes(r.routes);
    const agents = unique(routes, 'agent');
    for (const a of agents) {
      const s = acc.skill(a);
      s.uses++;
      if (ms !== null) s.durations.push(ms);
    }
    if (!agents.length && r.status === 'ok') acc.noRoute.uses++;
    for (const sys of unique(routes, 'system')) acc.systems.set(sys, (acc.systems.get(sys) ?? 0) + 1);
    if (r.model) {
      acc.modelUses.set(r.model, (acc.modelUses.get(r.model) ?? 0) + 1);
      const list = acc.models.get(r.model) ?? [];
      if (ms !== null) list.push(ms);
      acc.models.set(r.model, list);
    }
  }
}
