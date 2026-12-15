import { Component, computed, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { AgentFileChange, AgentVersionSummary, KnowledgeBaseInfo, Skill } from '../../core/models';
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
}

/**
 * AGENT 設定の編集エリア。開いたファイルの編集欄と、版の中のファイルの差分を出す。
 * 差分を出している間は編集欄を隠すだけで、編集中の内容は保つ。
 */
@Component({
  selector: 'app-config-editor',
  imports: [FormsModule, KnowledgeVarsComponent, DiffViewComponent],
  template: `
    @if (diff(); as d) {
      <div class="config-diff" data-testid="config-diff">
        <div class="config-editor-head">
          <div class="config-editor-title">
            <strong data-testid="diff-title">版 {{ d.version.id }} の <span class="config-editor-path">{{ d.path }}</span></strong>
            <span class="muted small">(版 {{ d.version.id }} の直前 → 版 {{ d.version.id }})・{{ d.action }}</span>
          </div>
          <div class="row">
            @if (d.kind === 'deleted') {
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
            <!-- 読み込めていない(空の)内容で上書きしないよう、読み込めるまで保存できない -->
            <button class="primary" type="button" (click)="save.emit()" [disabled]="!loaded() || generating()" data-testid="config-save">保存</button>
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
        <textarea
          class="code-editor config-textarea"
          [attr.aria-label]="p + ' の内容'"
          [ngModel]="content()"
          (ngModelChange)="content.set($event)"
          name="configContent"
          [disabled]="!loaded() || generating()"
          spellcheck="false"
          data-testid="config-content"
        ></textarea>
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
  readonly dirty = input(false);
  readonly busy = input(false);
  /** 保存済みの指示ファイルの、設定されていない番号のプレースホルダの環境変数の名前 */
  readonly missingVars = input<string[]>([]);
  /** 開いているファイルの SKILL */
  readonly skill = input<Skill | null>(null);
  /** プレースホルダの表に出すナレッジ */
  readonly bases = input<KnowledgeBaseInfo[]>([]);
  readonly diff = input<ConfigDiff | null>(null);
  readonly save = output<void>();
  readonly generate = output<void>();
  readonly restoreFile = output<void>();
  readonly closeDiff = output<void>();

  /** スキルの参照するナレッジ(例 `system1(KNOWLEDGE_DIR1)`。なければ「なし」) */
  readonly knowledgeLabel = computed(() => {
    const k = this.skill()?.knowledge ?? [];
    return k.length ? k.map((x) => (x.name ? `${x.name}(${x.variable})` : x.variable)).join('、') : 'なし';
  });
}
