import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, model, output, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { AgentFileChange, AgentLint, AgentPreview, AgentVersionSummary, KnowledgeBaseInfo, LintLevel, Skill } from '../../core/models';
import { IconComponent, type IconName } from '../../shared/icon.component';
import { DiffViewComponent } from './diff-view.component';
import { KnowledgeVarsComponent } from './knowledge-vars.component';

/** 編集エリアに出す、版の中のファイルの差分 */
export interface ConfigDiff {
  version: AgentVersionSummary;
  path: string;
  kind: AgentFileChange['kind'];
  /** 読み込み中は null */
  data: { before: string | null; after: string | null } | null;
  /** 版の操作の文言 */
  action: string;
  /** 2 つの版を比べた差分のとき、古い版と新しい版(version は開いている版) */
  compare?: { from: number; to: number };
  /** 未保存の変更の差分(保存済み → 作業中)のとき true。version は使わない */
  draft?: boolean;
}

/** 未保存の変更の差分に渡す版(使わない) */
export const DRAFT_VERSION: AgentVersionSummary = {
  id: 0,
  createdAt: '',
  userName: null,
  userDeleted: false,
  action: 'external',
  detail: null,
  changes: [],
  latest: false,
  previous: null,
  note: null,
};

/**
 * AGENT 設定の編集エリア。開いたファイルの編集欄と、版の中のファイルの差分を出す。
 * 差分を出している間は編集欄を隠すだけで、編集中の内容は保つ。
 */
@Component({
  selector: 'app-config-editor',
  imports: [FormsModule, KnowledgeVarsComponent, DiffViewComponent, IconComponent],
  template: `
    @if (diff(); as d) {
      <div class="config-diff" data-testid="config-diff">
        <div class="config-editor-head">
          <div class="config-editor-title">
            @if (d.draft) {
              <strong data-testid="diff-title"><span class="config-editor-path">{{ d.path }}</span> の未保存の変更</strong>
              <span class="muted small">保存済み → 編集中</span>
            } @else if (d.compare; as c) {
              <strong data-testid="diff-title">版 {{ c.from }} → 版 {{ c.to }} の <span class="config-editor-path">{{ d.path }}</span></strong>
              <span class="muted small" data-testid="diff-compare-note">版 {{ d.version.id }} を開いて比べています</span>
            } @else {
              <strong data-testid="diff-title">版 {{ d.version.id }} の <span class="config-editor-path">{{ d.path }}</span></strong>
              <span class="muted small">(版 {{ d.version.id }} の直前 → 版 {{ d.version.id }})・{{ d.action }}</span>
            }
          </div>
          <div class="row">
            @if (d.draft) {
              <!-- 未保存の変更の差分には、戻すボタンはない(戻すのは変更の一覧の「元に戻す」) -->
            } @else if (d.compare) {
              @if (canRestoreCompared(d)) {
                <button type="button" (click)="restoreFile.emit()" [disabled]="busy()" data-testid="diff-restore">このファイルを版 {{ d.version.id }} に戻す</button>
              }
            } @else if (d.kind === 'deleted') {
              @if (d.version.previous !== null) {
                <button type="button" (click)="restoreFile.emit()" [disabled]="busy()" data-testid="diff-restore">このファイルを削除前に戻す</button>
              }
            } @else if (!d.version.latest) {
              <button type="button" (click)="restoreFile.emit()" [disabled]="busy()" data-testid="diff-restore">このファイルをこの版に戻す</button>
            }
            <button type="button" (click)="closeDiff.emit()" data-testid="diff-close">差分を閉じる</button>
          </div>
        </div>
        <div class="config-diff-body">
          @if (d.data; as data) {
            <app-diff-view [before]="data.before" [after]="data.after ?? ''" />
          } @else {
            <p class="muted small" role="status">読み込み中…</p>
          }
        </div>
      </div>
    }
    <div class="config-edit" [hidden]="!!diff()">
      @if (path(); as p) {
        <div class="config-editor-head">
          <div class="config-editor-title">
            <strong class="config-editor-path" data-testid="editor-path">{{ p }}</strong>
            @if (dirty()) {
              <span class="chip" data-testid="editor-dirty">未保存</span>
            }
          </div>
          <div class="row">
            <div class="view-switch" role="radiogroup" aria-label="表示">
              <label [class.active]="view() === 'edit'"
                ><input type="radio" name="configView" value="edit" [checked]="view() === 'edit'" (change)="changeView.emit('edit')" data-testid="view-edit" />編集</label
              >
              <label [class.active]="view() === 'preview'"
                ><input type="radio" name="configView" value="preview" [checked]="view() === 'preview'" (change)="changeView.emit('preview')" data-testid="view-preview" />AI に渡る内容</label
              >
            </div>
            @if (instructions()) {
              <button type="button" (click)="generate.emit()" [disabled]="!loaded() || generating()" data-testid="config-generate">設定から自動生成</button>
            }
          </div>
        </div>
        @if (instructions() && missingVars().length) {
          <p class="agents-md-missing" role="alert" data-testid="agents-md-missing">
            環境変数 {{ missingVars().join('、') }} が設定されていないため、このままでは質問に回答できません。プレースホルダを直して保存してください。
          </p>
        }
        @if (skill(); as s) {
          @if (s.missingVars.length) {
            <p class="skill-knowledge-missing small" role="alert" data-testid="skill-knowledge-missing">
              環境変数 {{ s.missingVars.join('、') }} が設定されていないため、このスキルは AI に渡されません
            </p>
          }
          <p class="skill-knowledge small" data-testid="skill-knowledge">SKILL「{{ s.name }}」の参照するナレッジ: {{ knowledgeLabel() }}</p>
        }
        <details class="config-help" data-testid="config-help">
          <summary>プレースホルダの説明</summary>
          @if (instructions()) {
            <p class="muted small">
              エージェントへの共通指示です。<code>{{ '{{KNOWLEDGE_DIR<番号>}}' }}</code> はその番号のナレッジの場所(下の表)、<code>{{ '{{KNOWLEDGE_ROOT}}' }}</code> はすべてのナレッジ、
              <code>{{ '{{KNOWLEDGE_LIST}}' }}</code> はナレッジの一覧と、それぞれを参照するスキル、<code>{{ '{{SYSTEMS}}' }}</code> は案内できるシステム、
              <code>{{ '{{OUTPUT_DIR}}' }}</code> は出力先に置換されます。設定されていない番号のプレースホルダは保存できません。
            </p>
          } @else {
            <p class="muted small">
              SKILL のファイルの <code>{{ '{{KNOWLEDGE_DIR<番号>}}' }}</code> は、その番号のナレッジの場所(下の表)、<code>{{ '{{KNOWLEDGE_ROOT}}' }}</code> はすべてのナレッジに置き換わります。
              書いた番号のナレッジ(<code>{{ '{{KNOWLEDGE_ROOT}}' }}</code> ならすべて)が、そのスキルの参照するナレッジになります。設定されていない番号のプレースホルダは保存できません。
            </p>
          }
          @if (bases().length) {
            <app-knowledge-vars [bases]="bases()" />
          }
        </details>
        @if (view() === 'preview') {
          <div class="config-preview-wrap" data-testid="config-preview-wrap">
            <p class="muted small">編集中の内容のプレースホルダを置き換えた姿です(保存していない変更を含みます)。</p>
            @if (preview().error; as err) {
              <p class="error" role="alert" data-testid="preview-error">{{ err }}</p>
            } @else if (preview().data; as d) {
                @if (d.skills; as sk) {
                  <p class="small" data-testid="preview-skills">
                    AI に渡す SKILL: {{ sk.passed.length ? sk.passed.join('、') : 'なし' }}
                    @if (sk.skipped.length) {
                      <br />設定されていない番号のため渡さない SKILL: {{ sk.skipped.join('、') }}
                    }
                  </p>
                }
                @if (d.missingVars.length) {
                  <p class="agents-md-missing small" role="alert" data-testid="preview-missing">
                    環境変数 {{ d.missingVars.join('、') }} が設定されていないため、置き換えずに残っています
                  </p>
                }
                <pre class="code-editor config-preview" tabindex="0" [attr.aria-label]="p + ' の AI に渡る内容'" data-testid="config-preview">{{ d.content }}</pre>
            } @else {
              <p class="muted small" role="status">読み込み中…</p>
            }
          </div>
        }
        <textarea
          #editor
          [hidden]="view() === 'preview'"
          class="code-editor config-textarea"
          [attr.aria-label]="p + ' の内容'"
          [ngModel]="content()"
          (ngModelChange)="content.set($event)"
          name="configContent"
          [disabled]="!loaded() || generating()"
          spellcheck="false"
          data-testid="config-content"
        ></textarea>
        <section class="config-lint" aria-label="点検" data-testid="config-lint">
          <div class="config-lint-head">
            <strong>点検</strong>
            <span class="muted small" data-testid="lint-counts">{{ lintCounts() }}</span>
          </div>
          @if (lint().error; as err) {
            <p class="error small" role="alert" data-testid="lint-error">{{ err }}</p>
          } @else if (lint().data; as l) {
            @if (l.findings.length) {
              <ul class="config-lint-list">
                @for (f of l.findings; track $index) {
                  <li>
                    @if (f.line !== null) {
                      <button type="button" class="config-lint-item" (click)="goToLine(f.line)" data-testid="lint-item">
                        <span class="lint-level lint-{{ f.level }}" role="img" [attr.aria-label]="levels[f.level].label"><app-icon [name]="levels[f.level].icon" [size]="14" /></span>
                        <span class="lint-line">{{ f.line }} 行</span>
                        <span>{{ f.message }}</span>
                      </button>
                    } @else {
                      <div class="config-lint-item" data-testid="lint-item">
                        <span class="lint-level lint-{{ f.level }}" role="img" [attr.aria-label]="levels[f.level].label"><app-icon [name]="levels[f.level].icon" [size]="14" /></span>
                        <span>{{ f.message }}</span>
                      </div>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="muted small" data-testid="lint-none">指摘はありません</p>
            }
          } @else {
            <p class="muted small" role="status">点検中…</p>
          }
        </section>
      } @else {
        <p class="muted config-empty" data-testid="editor-empty">左のファイルを選んでください</p>
      }
    </div>
  `,
})
export class ConfigEditorComponent {
  /** 開いているファイルのパス */
  readonly path = input<string | null>(null);
  /** 指示ファイルか */
  readonly instructions = input(false);
  readonly content = model('');
  readonly loaded = input(false);
  readonly generating = input(false);
  /** 開いているファイルに未保存の変更があるか */
  readonly dirty = input(false);
  readonly busy = input(false);
  /** 保存済みの指示ファイルの、設定されていない番号のプレースホルダの環境変数の名前 */
  readonly missingVars = input<string[]>([]);
  /** 開いているファイルの SKILL */
  readonly skill = input<Skill | null>(null);
  /** プレースホルダの表に出すナレッジ */
  readonly bases = input<KnowledgeBaseInfo[]>([]);
  readonly diff = input<ConfigDiff | null>(null);
  /** 編集欄か、AI に渡る内容のプレビューか */
  readonly view = input<'edit' | 'preview'>('edit');
  /** プレビュー(読み込み中は data が null) */
  readonly preview = input<{ data: AgentPreview | null; error: string }>({ data: null, error: '' });
  /** 点検の結果(読み込み前は data が null) */
  readonly lint = input<{ data: AgentLint | null; error: string }>({ data: null, error: '' });
  readonly changeView = output<'edit' | 'preview'>();
  readonly generate = output<void>();
  readonly restoreFile = output<void>();

  /**
   * 比べた差分のファイルを、開いている版に戻せるか(開いている版が最新でなく、その版にファイルがあるとき)。
   *
   * @param d - 比べた差分
   * @returns 戻せるなら true
   */
  canRestoreCompared(d: ConfigDiff): boolean {
    if (!d.compare || !d.data || d.version.latest) return false;
    return (d.version.id === d.compare.to ? d.data.after : d.data.before) !== null;
  }
  readonly closeDiff = output<void>();

  private readonly injector = inject(Injector);
  private readonly editor = viewChild<ElementRef<HTMLTextAreaElement>>('editor');
  /** 指摘の重さの印と読み上げ */
  readonly levels: Record<LintLevel, { icon: IconName; label: string }> = {
    error: { icon: 'circle-x', label: 'エラー' },
    warning: { icon: 'warning', label: '警告' },
    info: { icon: 'info', label: '情報' },
  };

  /** 重さごとの件数(例「エラー 1・警告 2」。0 の重さは出さない) */
  readonly lintCounts = computed(() => {
    const findings = this.lint().data?.findings ?? [];
    return (['error', 'warning', 'info'] as const)
      .map((l) => [l, findings.filter((f) => f.level === l).length] as const)
      .filter(([, n]) => n > 0)
      .map(([l, n]) => `${this.levels[l].label} ${n}`)
      .join('・');
  });

  /**
   * 編集欄のその行を選択して、編集欄に移る。プレビュー中は編集に戻してから移る。
   *
   * @param line - 1 から数える行
   */
  goToLine(line: number): void {
    if (this.view() === 'edit') {
      this.selectLine(line);
      return;
    }
    this.changeView.emit('edit');
    afterNextRender(() => this.selectLine(line), { injector: this.injector });
  }

  private selectLine(line: number): void {
    const ta = (this.editor() as ElementRef<HTMLTextAreaElement>).nativeElement;
    const lines = ta.value.split('\n');
    const index = Math.min(line, lines.length) - 1;
    const start = lines.slice(0, index).reduce((n, l) => n + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(start, start + lines[index].length);
    const height = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    ta.scrollTop = Math.max(0, height * index - ta.clientHeight / 3);
  }

  /** スキルの参照するナレッジ(例 `system1(KNOWLEDGE_DIR1)`。なければ「なし」) */
  readonly knowledgeLabel = computed(() => {
    const k = this.skill()?.knowledge ?? [];
    return k.length ? k.map((x) => (x.name ? `${x.name}(${x.variable})` : x.variable)).join('、') : 'なし';
  });
}
