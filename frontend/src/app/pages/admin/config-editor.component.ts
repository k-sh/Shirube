import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, model, output, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { AgentFileChange, AgentLint, AgentPreview, AgentVersionSummary, KnowledgeBaseInfo, LintLevel, Skill } from '../../core/models';
import { IconComponent, type IconName } from '../../shared/icon.component';
import { DiffViewComponent } from './diff-view.component';
import { KnowledgeVarsComponent } from './knowledge-vars.component';

import { HelpButtonComponent } from '../../shared/help-button.component';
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
  imports: [HelpButtonComponent, FormsModule, KnowledgeVarsComponent, DiffViewComponent, IconComponent],
  templateUrl: './config-editor.component.html',
  styleUrl: './config-editor.component.css',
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
  /** 開いているファイルの SKILL */
  /** ナレッジのフォルダのファイル(読み取り専用) */
  readonly readonly = input(false);
  readonly copyFile = output<void>();
  readonly skill = input<Skill | null>(null);
  /** 開いているファイルがサブエージェント・フックのとき、その種類と構成の情報 */
  readonly extra = input<{ kind: 'agent' | 'hook'; layout: string; runner: string; hooksTarget: string; ext: string } | null>(null);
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
