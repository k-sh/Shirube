import { Component, inject, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { EvalCase, EvalCaseInput, EvalResult, EvalRun, EvalRunStatus, EvalRunSummary } from '../../core/models';
import { errorMessage, formatDateTime, formatDuration } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';
import { MarkdownComponent } from '../../shared/markdown.component';
import { RouteTrailComponent } from '../chat/route-trail.component';

/** 実行中の実行を読み直す間隔(ミリ秒) */
export const EVAL_POLL_MS = 2000;

/** 実行の状態の表示名 */
const STATUS_LABELS: Record<EvalRunStatus, string> = { running: '実行中', done: '完了', aborted: '中止', interrupted: '中断' };

/** 入力欄の内容 */
interface EvalForm {
  /** 編集する質問の ID。追加なら null */
  id: number | null;
  question: string;
  system: string;
  skills: string[];
  /** 1 行に 1 つ */
  phrases: string;
  memo: string;
}

/**
 * 実行の状態の表示名を返す。
 *
 * @param s - 状態
 * @returns 表示名
 */
export function evalStatusLabel(s: EvalRunStatus): string {
  return STATUS_LABELS[s];
}

/**
 * 版の表示名を返す。
 *
 * @param v - 版(記録がなければ null)
 * @returns 表示名
 */
function versionLabel(v: number | null): string {
  return v === null ? '版 記録なし' : `版 ${v}`;
}

/**
 * 実行の見出し(日時・版・モデル・状態)を返す。
 *
 * @param r - 実行の概要
 * @returns 見出し
 */
export function evalRunTitle(r: EvalRunSummary): string {
  return `${formatDateTime(r.createdAt)}・${versionLabel(r.agentVersion)}・${r.model}・${evalStatusLabel(r.status)}`;
}

/**
 * 入力欄の語句(1 行に 1 つ)を語句の一覧にする(空の行と重複を除く)。
 *
 * @param text - 入力欄の内容
 * @returns 語句
 */
export function splitPhrases(text: string): string[] {
  return [
    ...new Set(
      text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * 確認用の質問集。AGENT 設定を変えても答えられるべき質問を登録し、まとめて実行して合否を確かめる。
 * 実行中は 2 秒ごとに経過を読み直し、破棄されたら読み直しをやめる(実行はサーバで続く)。
 */
@Component({
  selector: 'app-admin-eval',
  imports: [FormsModule, IconComponent, MarkdownComponent, RouteTrailComponent],
  template: `
    <p class="muted">
      AGENT 設定を変えたあとも答えられるべき質問を登録しておき、保存済みの設定でまとめて実行します。選ばれるはずの SKILL と、回答に含まれるはずの語句で合否を決めます。結果は会話・統計・フィードバックに残りません。
    </p>
    @if (error()) {
      <p class="error" role="alert" data-testid="eval-error">{{ error() }}</p>
    }
    @if (notice()) {
      <p class="success small" role="status" data-testid="eval-notice">{{ notice() }}</p>
    }

    <section class="eval-section">
      <div class="row eval-head">
        <h3>質問({{ cases().length }})</h3>
        <button type="button" (click)="add()" [disabled]="form() !== null" data-testid="eval-add">質問を追加</button>
      </div>
      @if (form(); as f) {
        <form class="card eval-form" (ngSubmit)="save()" data-testid="eval-form">
          <h4>{{ f.id === null ? '質問を追加' : '質問を編集' }}</h4>
          <label class="stack"
            >質問
            <textarea rows="3" name="question" [ngModel]="f.question" (ngModelChange)="patch({ question: $event })" required data-testid="eval-question"></textarea>
          </label>
          @if (systems().length) {
            <label
              >対象システム
              <select name="system" [ngModel]="f.system" (ngModelChange)="patch({ system: $event })" data-testid="eval-system">
                <option value="">指定なし</option>
                @for (s of systems(); track s) {
                  <option [value]="s">{{ s }}</option>
                }
              </select>
            </label>
          }
          <fieldset class="eval-skills" data-testid="eval-skills">
            <legend>選ばれるはずの SKILL</legend>
            @for (s of skillOptions(); track s.name) {
              <label class="checkbox"
                ><input type="checkbox" [checked]="f.skills.includes(s.name)" (change)="toggleSkill(s.name, $any($event.target).checked)" [attr.data-skill]="s.name" />
                <code>{{ s.name }}</code>
                @if (s.deleted) {
                  (削除済み)
                }
              </label>
            } @empty {
              <span class="muted small">SKILL がありません</span>
            }
          </fieldset>
          <label class="stack"
            >回答に含まれるはずの語句(1 行に 1 つ。大文字と小文字は区別しません)
            <textarea rows="3" name="phrases" [ngModel]="f.phrases" (ngModelChange)="patch({ phrases: $event })" data-testid="eval-phrases"></textarea>
          </label>
          <label class="stack"
            >メモ
            <input type="text" name="memo" [ngModel]="f.memo" (ngModelChange)="patch({ memo: $event })" data-testid="eval-memo" />
          </label>
          @if (formError()) {
            <p class="error" role="alert" data-testid="eval-form-error">{{ formError() }}</p>
          }
          <div class="row">
            <button class="primary" type="submit" [disabled]="saving() || !f.question.trim()" data-testid="eval-save">保存</button>
            <button type="button" (click)="cancel()" data-testid="eval-cancel">取り消し</button>
          </div>
        </form>
      }
      @if (cases().length) {
        <table class="grid small eval-cases" data-testid="eval-cases">
          <thead>
            <tr><th>質問</th><th>システム</th><th>SKILL</th><th>語句</th><th>メモ</th><th>最新の結果</th><th>操作</th></tr>
          </thead>
          <tbody>
            @for (c of cases(); track c.id) {
              <tr data-testid="eval-case-row">
                <td [title]="c.question"><div class="eval-question">{{ c.question }}</div></td>
                <td>{{ c.system ?? '—' }}</td>
                <td>
                  @for (s of c.skills; track s) {
                    <code>{{ s }}</code>{{ ' ' }}
                  }
                </td>
                <td>{{ quote(c.phrases) }}</td>
                <td>{{ c.memo }}</td>
                <td class="nowrap" data-testid="eval-case-latest">
                  @switch (latestResult(c.id)?.passed) {
                    @case (true) {
                      <span class="eval-pass"><app-icon name="check" [size]="14" />合格</span>
                    }
                    @case (false) {
                      <span class="eval-fail"><app-icon name="circle-x" [size]="14" />不合格</span>
                    }
                    @default {
                      <span class="muted">未実行</span>
                    }
                  }
                </td>
                <td class="nowrap">
                  <button type="button" (click)="edit(c)" [disabled]="form() !== null" data-testid="eval-edit">編集</button>
                  <button type="button" class="danger" (click)="remove(c)" data-testid="eval-delete">削除</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else if (loaded()) {
        <p class="muted" data-testid="eval-cases-empty">
          確認用の質問はまだありません。「質問を追加」から、AGENT 設定を変えても答えられるべき質問を登録してください。
        </p>
      }
    </section>

    <section class="eval-section">
      <h3>実行</h3>
      <div class="row">
        <label class="eval-inline"
          >モデル
          <select [ngModel]="model()" (ngModelChange)="model.set($event)" data-testid="eval-model">
            @for (m of models(); track m) {
              <option [value]="m">{{ m }}</option>
            }
          </select>
        </label>
        <button class="primary" type="button" (click)="start()" [disabled]="running() || starting() || !cases().length" data-testid="eval-run">すべて実行</button>
        <button type="button" (click)="stop()" [disabled]="!running()" data-testid="eval-stop">止める</button>
      </div>
      @if (running() && latest(); as r) {
        <div class="progress" role="status" data-testid="eval-progress">
          <span class="progress-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          @if (r.current; as cur) {
            {{ cur.index + 1 }} / {{ r.total }} 件目: {{ cur.question }}
          } @else {
            {{ r.done }} / {{ r.total }} 件
          }
        </div>
      }
      @if (runs().length) {
        <label
          >過去の実行
          <select [ngModel]="selectedId()" (ngModelChange)="select(+$event)" data-testid="eval-runs">
            @for (r of runs(); track r.id) {
              <option [value]="r.id">{{ runOption(r) }}</option>
            }
          </select>
        </label>
      } @else if (loaded()) {
        <p class="muted" data-testid="eval-runs-empty">まだ実行していません</p>
      }
      @if (run(); as r) {
        <div class="eval-summary" data-testid="eval-summary">
          <strong>{{ title(r) }}</strong>
          <span>合格 {{ r.passed }} / {{ r.total }}</span>
        </div>
        <ul class="eval-results">
          @for (x of r.results; track x.caseId + '-' + $index) {
            <li data-testid="eval-result-row" [class.passed]="x.passed">
              <div class="eval-result-head">
                @if (x.passed) {
                  <span class="eval-pass" data-testid="eval-result-mark"><app-icon name="check" [size]="14" />合格</span>
                } @else {
                  <span class="eval-fail" data-testid="eval-result-mark"><app-icon name="circle-x" [size]="14" />不合格</span>
                }
                <span class="eval-result-question">{{ x.question }}</span>
                <span class="muted small">{{ duration(x.durationMs) }}</span>
              </div>
              @if (x.error) {
                <p class="error small" data-testid="eval-result-error">エラー: {{ x.error }}</p>
              }
              @if (x.missingSkills.length && !x.error) {
                <p class="small" data-testid="eval-missing-skills">選ばれなかった SKILL: {{ x.missingSkills.join('、') }}</p>
              }
              @if (x.missingPhrases.length && !x.error) {
                <p class="small" data-testid="eval-missing-phrases">含まれなかった語句: {{ quote(x.missingPhrases) }}</p>
              }
              @if (x.routes.length) {
                <app-route-trail [routes]="x.routes" />
              }
              @if (!x.error) {
                <details>
                  <summary>回答を見る</summary>
                  @if (x.clarify; as c) {
                    <div class="config-trial-clarify">
                      <strong>確認: {{ c.question }}</strong>
                      <ul>
                        @for (o of c.options; track o) {
                          <li>{{ o }}</li>
                        }
                      </ul>
                    </div>
                  }
                  @if (x.content) {
                    <app-markdown [content]="x.content" />
                  }
                </details>
              }
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class AdminEvalComponent implements OnDestroy {
  private readonly admin = inject(AdminService);
  private readonly chat = inject(ChatService);
  private readonly auth = inject(AuthService);

  readonly cases = signal<EvalCase[]>([]);
  readonly runs = signal<EvalRunSummary[]>([]);
  /** 表示している実行 */
  readonly run = signal<EvalRun | null>(null);
  readonly selectedId = signal<number | null>(null);
  /** 最新の実行(質問の一覧の「最新の結果」に使う) */
  readonly latest = signal<EvalRun | null>(null);
  readonly skillNames = signal<string[]>([]);
  readonly models = signal<string[]>([]);
  readonly model = signal('');
  readonly form = signal<EvalForm | null>(null);
  readonly formError = signal('');
  readonly saving = signal(false);
  readonly starting = signal(false);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  private timer: ReturnType<typeof setInterval> | null = null;
  private loadSeq = 0;

  constructor() {
    void this.load();
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }

  /**
   * 案内できるシステム。
   *
   * @returns システムの名前
   */
  systems(): string[] {
    return this.auth.config().systems ?? [];
  }

  /**
   * 最新の実行が実行中か。
   *
   * @returns 実行中なら true
   */
  running(): boolean {
    return this.latest()?.status === 'running';
  }

  /**
   * 入力欄の SKILL の選択肢(登録済みの SKILL と、登録されていないが選ばれている名前)。
   *
   * @returns 名前と、削除済みか
   */
  skillOptions(): Array<{ name: string; deleted: boolean }> {
    const known = this.skillNames();
    const extra = (this.form()?.skills ?? []).filter((s) => !known.includes(s));
    return [...known.map((name) => ({ name, deleted: false })), ...extra.map((name) => ({ name, deleted: true }))];
  }

  /**
   * 最新の実行での、質問の結果を返す。
   *
   * @param caseId - 質問の ID
   * @returns 結果(なければ undefined)
   */
  latestResult(caseId: number): EvalResult | undefined {
    return this.latest()?.results.find((r) => r.caseId === caseId);
  }

  title(r: EvalRunSummary): string {
    return evalRunTitle(r);
  }

  runOption(r: EvalRunSummary): string {
    return `${formatDateTime(r.createdAt)}・${versionLabel(r.agentVersion)}・合格 ${r.passed} / ${r.total}(${evalStatusLabel(r.status)})`;
  }

  quote(xs: string[]): string {
    return xs.map((x) => `「${x}」`).join('');
  }

  duration(ms: number): string {
    return formatDuration(ms);
  }

  /** 質問・実行・SKILL・モデルを読み込み、最新の実行を出す(実行中なら読み直しを始める) */
  async load(): Promise<void> {
    this.error.set('');
    try {
      const [cases, runs] = await Promise.all([this.admin.evalCases(), this.admin.evalRuns()]);
      this.cases.set(cases);
      this.runs.set(runs);
      if (runs.length) await this.show(runs[0].id, true);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loaded.set(true);
    }
    try {
      this.skillNames.set((await this.admin.agentConfigTree()).skills.map((s) => s.name));
      const m = await this.chat.models();
      this.models.set(m.models);
      this.model.set(m.defaultModel);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 過去の実行を選ぶ。
   *
   * @param id - 実行の ID
   */
  async select(id: number): Promise<void> {
    this.error.set('');
    try {
      await this.show(id, id === this.runs()[0]?.id);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 実行を読み込んで出す。最新の実行なら最新の結果も更新し、実行中なら読み直しを始める。
   *
   * @param id - 実行の ID
   * @param isLatest - 最新の実行か
   */
  private async show(id: number, isLatest: boolean): Promise<void> {
    const seq = ++this.loadSeq;
    this.selectedId.set(id);
    const run = await this.admin.evalRun(id);
    if (seq !== this.loadSeq) return;
    this.run.set(run);
    if (isLatest) {
      this.latest.set(run);
      if (run.status === 'running') this.startPolling(id);
    }
  }

  add(): void {
    this.formError.set('');
    this.form.set({ id: null, question: '', system: '', skills: [], phrases: '', memo: '' });
  }

  edit(c: EvalCase): void {
    this.formError.set('');
    this.form.set({ id: c.id, question: c.question, system: c.system ?? '', skills: [...c.skills], phrases: c.phrases.join('\n'), memo: c.memo });
  }

  cancel(): void {
    this.form.set(null);
  }

  patch(p: Partial<EvalForm>): void {
    this.form.update((f) => (f ? { ...f, ...p } : f));
  }

  toggleSkill(name: string, checked: boolean): void {
    this.form.update((f) => (f ? { ...f, skills: checked ? [...f.skills, name] : f.skills.filter((s) => s !== name) } : f));
  }

  /** 入力欄の内容を保存する(400 は入力欄に出す) */
  async save(): Promise<void> {
    const f = this.form();
    if (!f || !f.question.trim()) return;
    const input: EvalCaseInput = { question: f.question, system: f.system || null, skills: f.skills, phrases: splitPhrases(f.phrases), memo: f.memo };
    this.saving.set(true);
    this.formError.set('');
    try {
      if (f.id === null) await this.admin.createEvalCase(input);
      else await this.admin.updateEvalCase(f.id, input);
      this.form.set(null);
      this.notice.set(f.id === null ? '質問を追加しました' : '質問を保存しました');
      this.cases.set(await this.admin.evalCases());
    } catch (e) {
      this.formError.set(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * 質問を削除する(過去の実行の結果は残る)。
   *
   * @param c - 質問
   */
  async remove(c: EvalCase): Promise<void> {
    if (!confirm(`この質問を削除します。よろしいですか?\n${c.question}`)) return;
    this.error.set('');
    try {
      await this.admin.deleteEvalCase(c.id);
      this.notice.set('質問を削除しました');
      this.cases.set(await this.admin.evalCases());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /** 登録した質問をまとめて実行し始める */
  async start(): Promise<void> {
    if (this.running() || this.starting()) return;
    this.starting.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const r = await this.admin.startEvalRun(this.model() || null);
      this.runs.set(await this.admin.evalRuns());
      await this.show(r.id, true);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.starting.set(false);
    }
  }

  /** 実行中の実行を止める(止まったことは読み直しで分かる) */
  async stop(): Promise<void> {
    const r = this.latest();
    if (!r || r.status !== 'running') return;
    try {
      await this.admin.stopEvalRun(r.id);
      await this.poll(r.id);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  private startPolling(id: number): void {
    this.stopPolling();
    this.timer = setInterval(() => void this.poll(id), EVAL_POLL_MS);
  }

  private stopPolling(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * 実行中の実行を読み直す。終わったら読み直しをやめ、実行の一覧も読み直す。
   *
   * @param id - 実行の ID
   */
  private async poll(id: number): Promise<void> {
    try {
      const run = await this.admin.evalRun(id);
      if (this.latest()?.id !== id) return;
      this.latest.set(run);
      if (this.selectedId() === id) this.run.set(run);
      if (run.status !== 'running') {
        this.stopPolling();
        this.runs.set(await this.admin.evalRuns());
      }
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }
}
