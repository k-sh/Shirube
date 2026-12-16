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
  template: `
    <p class="muted" data-testid="stats-note">
      統計は回答ごとの記録から数えます。記録は会話やアカウントを削除しても残ります(この機能を入れる前に削除された会話は含まれません)。評価はフィードバックを付けた日で数えます
    </p>
    <div class="row stats-filters">
      <label
        >期間
        <select [ngModel]="days()" (ngModelChange)="days.set($event); load()" name="days" data-testid="stats-days">
          @for (d of periods; track d) {
            <option [ngValue]="d">直近 {{ d }} 日</option>
          }
        </select>
      </label>
      <button type="button" (click)="load()">更新</button>
      @if (loading()) {
        <span class="muted small" role="status">読み込み中…</span>
      }
    </div>
    @if (error()) {
      <p class="error" role="alert" data-testid="stats-error">{{ error() }}</p>
    }
    @if (stats(); as s) {
      <div class="stats-kpis" data-testid="stats-kpis">
        <div class="stats-kpi" data-testid="kpi-questions">
          <span class="stats-kpi-label">質問</span>
          <span class="stats-kpi-value">{{ s.summary.questions }}</span>
          <span class="stats-kpi-sub">回答の数</span>
        </div>
        <div class="stats-kpi" data-testid="kpi-users">
          <span class="stats-kpi-label">利用者</span>
          <span class="stats-kpi-value">{{ s.summary.users }}</span>
          <span class="stats-kpi-sub">質問したアカウント</span>
        </div>
        <div class="stats-kpi" data-testid="kpi-duration">
          <span class="stats-kpi-label">平均応答時間</span>
          <span class="stats-kpi-value">{{ duration(s.summary.durationMs.avg) }}</span>
          <span class="stats-kpi-sub">中央値 {{ duration(s.summary.durationMs.median) }} / 90% {{ duration(s.summary.durationMs.p90) }}</span>
        </div>
        <div class="stats-kpi" data-testid="kpi-rate">
          <span class="stats-kpi-label">役に立った率</span>
          <span class="stats-kpi-value">{{ rate(s.summary.feedback.good, s.summary.feedback.bad) }}</span>
          <span class="stats-kpi-sub">評価 {{ s.summary.feedback.good + s.summary.feedback.bad }} 件</span>
        </div>
        <div class="stats-kpi" data-testid="kpi-problems">
          <span class="stats-kpi-label">遮断・エラー</span>
          <span class="stats-kpi-value">{{ s.summary.status.blocked + s.summary.status.error }}</span>
          <span class="stats-kpi-sub">遮断 {{ s.summary.status.blocked }} / エラー {{ s.summary.status.error }}</span>
        </div>
      </div>
      @if (!s.summary.questions) {
        <p class="muted" data-testid="stats-empty">この期間の記録はありません</p>
      } @else {
        <section class="card">
          <h3>日ごとの推移</h3>
          <div class="stats-charts">
            <app-stats-chart kind="bar" label="質問の数" [names]="['質問']" [points]="questionPoints()" data-testid="chart-questions" />
            <app-stats-chart kind="line" label="平均応答時間" [names]="['平均応答時間']" [points]="durationPoints()" [format]="formatMs" data-testid="chart-duration" />
            <app-stats-chart kind="diverging" label="評価" [names]="['役に立った', '役に立たなかった']" [points]="ratingPoints()" data-testid="chart-rating" />
          </div>
        </section>
        <section class="card">
          <h3>SKILL ごと</h3>
          <table class="grid small stats-table" data-testid="stats-skills">
            <thead>
              <tr>
                <th>SKILL</th>
                <th class="stats-uses-col">利用回数</th>
                <th class="num">役に立った</th>
                <th class="num">役に立たなかった</th>
                <th class="num">役に立った率</th>
                <th class="num">平均応答時間</th>
              </tr>
            </thead>
            <tbody>
              @for (k of s.skills; track k.name) {
                <tr [class.muted]="!k.uses" data-testid="stats-skill-row">
                  <td>
                    <code>{{ k.name }}</code>
                    @if (!k.registered) {
                      <span class="chip" data-testid="skill-deleted">削除済み</span>
                    }
                  </td>
                  <td>
                    <span class="stats-bar-cell">
                      <span class="stats-bar" [style.width.%]="share(k.uses)" data-testid="skill-bar"></span>
                      <span class="num">{{ k.uses }}</span>
                    </span>
                  </td>
                  <td class="num">{{ k.good }}</td>
                  <td class="num">{{ k.bad }}</td>
                  <td class="num">{{ rate(k.good, k.bad) }}</td>
                  <td class="num">{{ duration(k.avgDurationMs) }}</td>
                </tr>
              }
              <tr data-testid="stats-noroute-row">
                <td>(経路なし)</td>
                <td><span class="num">{{ s.noRoute.uses }}</span></td>
                <td class="num">{{ s.noRoute.good }}</td>
                <td class="num">{{ s.noRoute.bad }}</td>
                <td class="num">{{ rate(s.noRoute.good, s.noRoute.bad) }}</td>
                <td class="num">—</td>
              </tr>
            </tbody>
          </table>
          <p class="muted small">1 つの回答で複数の SKILL を使ったときは、それぞれに数えます。評価は回答の経路に記録された SKILL に数えます</p>
        </section>
        <section class="card">
          <h3>AGENT 設定の版ごと</h3>
          @if (s.versions.length) {
            <table class="grid small stats-table" data-testid="stats-versions">
              <thead>
                <tr>
                  <th>版</th>
                  <th>日時</th>
                  <th>操作</th>
                  <th class="num">回答</th>
                  <th class="num">確認</th>
                  <th class="num">エラー</th>
                  <th class="num">平均応答時間</th>
                  <th class="num">役に立った</th>
                  <th class="num">役に立たなかった</th>
                  <th class="num">役に立った率</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rowsOf(s.versions, s.instructions); track $index) {
                  <tr data-testid="stats-version-row">
                    <td>{{ r.title }}</td>
                    <td>{{ r.stat.createdAt ? (r.stat.createdAt | date: 'MM-dd HH:mm') : '—' }}</td>
                    <td>
                      {{ r.action }}
                      @if (r.stat.note) {
                        <span class="stats-version-note" [attr.title]="r.stat.note" data-testid="stats-version-note">{{ r.stat.note }}</span>
                      }
                    </td>
                    <td class="num">{{ r.stat.answers }}</td>
                    <td class="num">{{ r.stat.clarify }}</td>
                    <td class="num">{{ r.stat.error }}</td>
                    <td class="num">{{ duration(r.stat.avgDurationMs) }}</td>
                    <td class="num">{{ r.stat.good }}</td>
                    <td class="num">{{ r.stat.bad }}</td>
                    <td class="num">
                      {{ rate(r.stat.good, r.stat.bad) }}
                      @if (r.diff; as d) {
                        <span class="stats-version-diff" [class]="'diff-' + d.sign" data-testid="stats-version-diff">{{ d.text }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="muted small" data-testid="stats-versions-empty">この期間の記録はありません</p>
          }
          <p class="muted small">回答は質問の処理を始めたときの版で、評価はその回答の版で数えます(遮断した回答は数えません)。「役に立った率」の横の差は、次に古い、評価のある版との差です</p>
        </section>
        <div class="stats-pair">
          <section class="card">
            <h3>システムごと</h3>
            @if (s.systems.length) {
              <table class="grid small stats-table" data-testid="stats-systems">
                <thead>
                  <tr><th>システム</th><th class="num">回答</th></tr>
                </thead>
                <tbody>
                  @for (x of s.systems; track x.name) {
                    <tr><td>{{ x.name }}</td><td class="num">{{ x.uses }}</td></tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="muted small">システムを案内した回答はありません</p>
            }
          </section>
          <section class="card">
            <h3>モデルごと</h3>
            @if (s.models.length) {
              <table class="grid small stats-table" data-testid="stats-models">
                <thead>
                  <tr><th>モデル</th><th class="num">回答</th><th class="num">平均応答時間</th></tr>
                </thead>
                <tbody>
                  @for (x of s.models; track x.name) {
                    <tr><td><code>{{ x.name }}</code></td><td class="num">{{ x.uses }}</td><td class="num">{{ duration(x.avgDurationMs) }}</td></tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="muted small">モデルの記録はありません</p>
            }
          </section>
        </div>
      }
    }
  `,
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
}
