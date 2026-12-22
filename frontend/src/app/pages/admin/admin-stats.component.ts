import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import type { StatsDays, UsageStats, VersionStat } from '../../core/models';
import { errorMessage, formatDuration } from '../../core/util';
import { actionLabel } from './agent-labels';
import { ChartPoint, StatsChartComponent } from './stats-chart.component';

/** 選べる期間(直近の日数) */
export const STATS_PERIODS: readonly StatsDays[] = [7, 30, 90];

/**
 * 時間の表示。記録がなければ「—」。
 *
 * @param ms - ミリ秒(null は記録なし)
 * @returns 表示する文字列
 */
export function durationText(ms: number | null): string {
  return ms === null ? '—' : formatDuration(ms);
}

/**
 * 役に立った率の表示(整数の %)。評価がなければ「—」。
 *
 * @param good - 役に立ったの数
 * @param bad - 役に立たなかったの数
 * @returns 表示する文字列
 */
export function rateText(good: number, bad: number): string {
  const n = good + bad;
  return n ? `${Math.round((good / n) * 100)}%` : '—';
}

/** 版ごとの表の 1 行 */
export interface VersionRow {
  stat: VersionStat;
  /** 「版 3」「版 2(削除済み)」「記録なし(この機能より前)」 */
  title: string;
  /** 操作の文言(削除済み・記録なしは「—」) */
  action: string;
  /** 次に古い、評価のある行との役に立った率の差(「+5 pt」。比べる行がなければ null) */
  diff: { text: string; sign: 'up' | 'down' | 'same' } | null;
}

/**
 * 版ごとの表の行を作る。
 *
 * @param versions - 版ごとの統計(新しい版から)
 * @param instructions - 指示ファイルのパス
 * @returns 表の行
 */
export function versionRows(versions: VersionStat[], instructions: string): VersionRow[] {
  const percent = (v: VersionStat): number => Math.round((v.good / (v.good + v.bad)) * 100);
  const rated = (v: VersionStat): boolean => v.good + v.bad > 0;
  return versions.map((v, i) => {
    const older = rated(v) ? versions.slice(i + 1).find(rated) : undefined;
    const delta = older ? percent(v) - percent(older) : null;
    return {
      stat: v,
      title: v.id === null ? '記録なし(この機能より前)' : v.deleted ? `版 ${v.id}(削除済み)` : `版 ${v.id}`,
      action: v.action ? actionLabel({ action: v.action, detail: v.detail }, instructions) : '—',
      diff:
        delta === null
          ? null
          : { text: delta > 0 ? `+${delta} pt` : delta < 0 ? `−${-delta} pt` : '±0 pt', sign: delta > 0 ? 'up' : delta < 0 ? 'down' : 'same' },
    };
  });
}

/**
 * 統計タブ。期間ごとの主な数値と、SKILL・システム・モデルごとの表を表示する。
 */
@Component({
  selector: 'app-admin-stats',
  imports: [FormsModule, DatePipe, StatsChartComponent],
  templateUrl: './admin-stats.component.html',
  styleUrl: './admin-stats.component.css',
})
export class AdminStatsComponent implements OnInit {
  private readonly admin = inject(AdminService);
  readonly periods = STATS_PERIODS;
  readonly days = signal<StatsDays>(30);
  readonly stats = signal<UsageStats | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly duration = durationText;
  readonly rate = rateText;
  readonly formatMs = formatDuration;
  readonly rowsOf = versionRows;
  readonly questionPoints = computed<ChartPoint[]>(() => (this.stats()?.daily ?? []).map((d) => ({ date: d.date, value: d.questions })));
  readonly durationPoints = computed<ChartPoint[]>(() => (this.stats()?.daily ?? []).map((d) => ({ date: d.date, value: d.avgDurationMs })));
  readonly ratingPoints = computed<ChartPoint[]>(() => (this.stats()?.daily ?? []).map((d) => ({ date: d.date, value: d.good, value2: d.bad })));
  /** 最後に送った要求の番号(遅れて返った古い応答を捨てる) */
  private seq = 0;

  ngOnInit(): void {
    void this.load();
  }

  /**
   * 選んだ期間の統計を読み込む。読み込み中は前の表示を残す。
   *
   * @returns 読み込みの完了
   */
  async load(): Promise<void> {
    const n = ++this.seq;
    this.loading.set(true);
    try {
      const s = await this.admin.stats(this.days(), new Date().getTimezoneOffset());
      if (n !== this.seq) return;
      this.stats.set(s);
      this.error.set('');
    } catch (e) {
      if (n !== this.seq) return;
      this.error.set(errorMessage(e));
    } finally {
      if (n === this.seq) this.loading.set(false);
    }
  }

  /**
   * SKILL の利用回数の棒の長さ(最も多い SKILL に対する割合)。
   *
   * @param uses - 利用回数
   * @returns 割合(%)
   */
  share(uses: number): number {
    const max = Math.max(0, ...(this.stats()?.skills.map((k) => k.uses) ?? []));
    return max ? (uses / max) * 100 : 0;
  }

  /**
   * サブエージェントの呼び出し回数の棒の長さ(最も多いものに対する割合)。
   *
   * @param calls - 呼び出し回数
   * @returns 割合(%)
   */
  callShare(calls: number): number {
    const max = Math.max(0, ...(this.stats()?.subagents.map((a) => a.calls) ?? []));
    return max ? (calls / max) * 100 : 0;
  }
}
