import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { AgentConfigTree, AgentFileChange, AgentLint, AgentPreview, AgentVersionSummary, KnowledgeBaseInfo } from '../../core/models';
import { errorMessage } from '../../core/util';
import { actionLabel, HISTORY_PAGE } from './agent-labels';
import { ConfigEditorComponent, type ConfigDiff } from './config-editor.component';
import { ConfigHistoryComponent, type HistoryComparison } from './config-history.component';
import { ConfigTreeComponent, type TreeAction } from './config-tree.component';
import { ConfigTrialComponent } from './config-trial.component';

/** 編集が止まってから点検するまでの時間(ミリ秒) */
const LINT_DELAY_MS = 400;

/**
 * AGENT 設定の画面。左上にファイルツリー、左下に版の履歴、右に編集エリアを出す。
 * API の呼び出しと読み直しはここで行い、子は表示と入力だけを持つ。
 */
@Component({
  selector: 'app-agent-config',
  imports: [ConfigTreeComponent, ConfigHistoryComponent, ConfigEditorComponent, ConfigTrialComponent],
  template: `
    @if (error()) {
      <p class="error" role="alert" data-testid="config-error">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success small" role="status" data-testid="config-message">{{ message() }}</p>
    }
    <div class="config-layout" [class.trial-open]="trialOpen()" data-testid="agent-config">
      <section class="config-tree card" aria-label="ファイルツリー">
        @if (tree(); as t) {
          <app-config-tree [tree]="t" [open]="open()" (openFile)="openFile($event)" (action)="onAction($event)" />
        } @else {
          <p class="muted small" role="status">読み込み中…</p>
        }
      </section>
      <section class="config-history card" aria-label="履歴">
        <app-config-history
          [items]="items()"
          [total]="total()"
          [loading]="historyLoading()"
          [busy]="busy()"
          [instructions]="instructionsPath()"
          [selected]="diffSel()"
          [comparison]="comparison()"
          (more)="more()"
          (compare)="compare($event.version, $event.other)"
          (openCompared)="openCompared($event.version, $event.comparison, $event.change)"
          (openDiff)="openDiff($event.version, $event.change)"
          (restoreAll)="restoreAll($event)"
          (restoreSkill)="restoreSkill($event)"
        />
      </section>
      <section class="config-trial-card card" aria-labelledby="config-trial-title">
        <div class="config-trial-head">
          <h3 class="config-pane-title" id="config-trial-title">試し実行</h3>
          <button type="button" (click)="trialOpen.set(!trialOpen())" [attr.aria-expanded]="trialOpen()" aria-controls="config-trial-body" data-testid="trial-toggle">
            {{ trialOpen() ? '閉じる' : '開く' }}
          </button>
        </div>
        @if (trialOpen()) {
          <div id="config-trial-body">
            <app-config-trial [file]="loaded() ? open() : null" [content]="content()" [dirty]="dirty()" />
          </div>
        }
      </section>
      <section class="config-editor card" aria-label="編集エリア">
        <app-config-editor
          [path]="open()"
          [instructions]="isInstructions()"
          [(content)]="content"
          [loaded]="loaded()"
          [generating]="generating()"
          [dirty]="dirty()"
          [busy]="busy()"
          [missingVars]="missingVars()"
          [skill]="openSkill()"
          [bases]="bases()"
          [diff]="diff()"
          [view]="view()"
          [preview]="preview()"
          [lint]="lint()"
          (changeView)="view.set($event)"
          (save)="save()"
          (generate)="generate()"
          (restoreFile)="restoreDiffFile()"
          (closeDiff)="closeDiff()"
        />
      </section>
    </div>
  `,
})
export class AgentConfigComponent {
  private readonly admin = inject(AdminService);
  readonly tree = signal<AgentConfigTree | null>(null);
  readonly items = signal<AgentVersionSummary[]>([]);
  readonly total = signal(0);
  readonly historyLoading = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  /** 開いているファイルのパス(構成のパス) */
  readonly open = signal<string | null>(null);
  readonly content = signal('');
  /** 最後に読んだ・保存した内容 */
  private readonly saved = signal('');
  /** 開いているファイルを読み込めたか(読めるまで保存できない) */
  readonly loaded = signal(false);
  readonly generating = signal(false);
  /** 戻す操作の途中か */
  readonly busy = signal(false);
  /** 開いている指示ファイルの、設定されていない番号のプレースホルダの環境変数の名前 */
  readonly missingVars = signal<string[]>([]);
  readonly bases = signal<KnowledgeBaseInfo[]>([]);
  readonly diff = signal<ConfigDiff | null>(null);
  /** 履歴で開いた版と別の版を比べている状態 */
  readonly comparison = signal<HistoryComparison | null>(null);
  private compareSeq = 0;
  /** 編集エリアに出すのは編集欄か、AI に渡る内容のプレビューか */
  readonly view = signal<'edit' | 'preview'>('edit');
  /** プレビュー(読み込み中は data が null) */
  readonly preview = signal<{ data: AgentPreview | null; error: string }>({ data: null, error: '' });
  private previewSeq = 0;
  /** 開いているファイルの点検の結果(読み込み前は data が null) */
  readonly lint = signal<{ data: AgentLint | null; error: string }>({ data: null, error: '' });
  private lintSeq = 0;
  /** 点検の結果を出しているファイル */
  private lintPath: string | null = null;
  /** そのファイルをまだ一度も点検していないか(開いた直後はすぐ点検する) */
  private lintFirst = true;
  private lintTimer: ReturnType<typeof setTimeout> | undefined;
  /** 試し実行の欄を開いているか */
  readonly trialOpen = signal(false);
  /** ファイルを開く・差分を読む要求の連番(遅れて返った前の応答を捨てる) */
  private openSeq = 0;
  private diffSeq = 0;

  readonly instructionsPath = computed(() => this.tree()?.instructions ?? 'AGENTS.md');
  readonly isInstructions = computed(() => this.open() !== null && this.open() === this.tree()?.instructions);
  readonly dirty = computed(() => this.loaded() && this.content() !== this.saved());
  readonly openSkill = computed(() => {
    const t = this.tree();
    const p = this.open();
    if (!t || !p || !p.startsWith(`${t.skillsDir}/`)) return null;
    const name = p.slice(t.skillsDir.length + 1).split('/')[0];
    return t.skills.find((s) => s.name === name) ?? null;
  });
  readonly diffSel = computed(() => {
    const d = this.diff();
    return d && { version: d.version.id, path: d.path };
  });

  constructor() {
    // 別のファイルを開いた・差分を出した(閉じた)ら編集欄に戻す
    effect(() => {
      this.open();
      this.diff();
      untracked(() => this.view.set('edit'));
    });
    // プレビュー中は、開いているファイルの今の内容で読み直す
    effect(() => {
      const path = this.open();
      const content = this.content();
      if (this.view() === 'preview' && path !== null) untracked(() => void this.loadPreview(path, content));
    });
    // 開いているファイルの今の内容を点検する(開いた直後はすぐ、編集中は止まってから)
    effect(() => {
      const path = this.open();
      const loaded = this.loaded();
      const content = this.content();
      untracked(() => this.scheduleLint(path, loaded, content));
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.lintTimer));
    void this.reload();
    void this.loadBases();
  }

  /**
   * 点検を予約する。別のファイルになったら前の結果を消す。
   *
   * @param path - 開いているファイルの構成のパス
   * @param loaded - 内容を読み込めたか
   * @param content - 編集欄の内容
   */
  private scheduleLint(path: string | null, loaded: boolean, content: string): void {
    clearTimeout(this.lintTimer);
    if (path !== this.lintPath) {
      this.lintPath = path;
      this.lintFirst = true;
      this.lintSeq++;
      this.lint.set({ data: null, error: '' });
    }
    if (path === null || !loaded) return;
    if (this.lintFirst) {
      this.lintFirst = false;
      void this.loadLint(path, content);
    } else {
      this.lintTimer = setTimeout(() => void this.loadLint(path, content), LINT_DELAY_MS);
    }
  }

  /**
   * 点検の結果を読む。遅れて返った前の応答は捨てる。読み込み中は前の結果を出したままにする。
   *
   * @param path - 構成のパス
   * @param content - 編集欄の内容
   * @returns 読み込みの完了
   */
  private async loadLint(path: string, content: string): Promise<void> {
    const seq = ++this.lintSeq;
    try {
      const data = await this.admin.agentLint(path, content);
      if (seq === this.lintSeq) this.lint.set({ data, error: '' });
    } catch (e) {
      if (seq === this.lintSeq) this.lint.set({ data: null, error: errorMessage(e) });
    }
  }

  /**
   * AI に渡る内容のプレビューを読む。遅れて返った前の応答は捨てる。
   *
   * @param path - 構成のパス
   * @param content - 編集欄の内容
   * @returns 読み込みの完了
   */
  private async loadPreview(path: string, content: string): Promise<void> {
    const seq = ++this.previewSeq;
    this.preview.set({ data: null, error: '' });
    try {
      const data = await this.admin.agentPreview(path, content);
      if (seq === this.previewSeq) this.preview.set({ data, error: '' });
    } catch (e) {
      if (seq === this.previewSeq) this.preview.set({ data: null, error: errorMessage(e) });
    }
  }

  private async loadBases(): Promise<void> {
    try {
      this.bases.set((await this.admin.system()).knowledgeBases);
    } catch {
      // 表は補助の情報なので、読めなくても編集はできる
    }
  }

  /**
   * ファイルツリーと履歴を読み直す。
   *
   * @returns 読み込みの完了
   */
  async reload(): Promise<void> {
    await Promise.all([this.loadTree(), this.loadHistory()]);
  }

  private async loadTree(): Promise<void> {
    try {
      this.tree.set(await this.admin.agentConfigTree());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  private async loadHistory(): Promise<void> {
    this.historyLoading.set(true);
    try {
      const r = await this.admin.agentHistory(HISTORY_PAGE, 0);
      this.items.set(r.items);
      this.total.set(r.total);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.historyLoading.set(false);
    }
  }

  /**
   * 履歴の続きを読み込む。
   *
   * @returns 読み込みの完了
   */
  async more(): Promise<void> {
    this.historyLoading.set(true);
    try {
      const r = await this.admin.agentHistory(HISTORY_PAGE, this.items().length);
      this.items.update((xs) => [...xs, ...r.items.filter((v) => !xs.some((x) => x.id === v.id))]);
      this.total.set(r.total);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.historyLoading.set(false);
    }
  }

  /**
   * ファイルを編集エリアに開く。保存していない変更があれば、破棄してよいか確かめる。
   *
   * @param path - 構成のパス
   * @returns 読み込みの完了
   */
  async openFile(path: string): Promise<void> {
    if (path === this.open() && !this.diff()) return;
    if (path !== this.open() && this.dirty() && !confirm('編集欄に保存していない変更があります。破棄して開きますか?')) return;
    this.diff.set(null);
    await this.load(path);
  }

  /**
   * ファイルを読み、編集欄に入れる。
   *
   * @param path - 構成のパス
   * @returns 読み込みの完了
   */
  private async load(path: string): Promise<void> {
    const seq = ++this.openSeq;
    try {
      const f = await this.admin.agentConfigFile(path);
      if (seq !== this.openSeq) return;
      this.open.set(path);
      this.content.set(f.content);
      this.saved.set(f.content);
      this.missingVars.set(f.missingVars ?? []);
      this.loaded.set(true);
      this.error.set('');
    } catch (e) {
      if (seq === this.openSeq) this.error.set(errorMessage(e));
    }
  }

  private close(): void {
    this.openSeq++;
    this.open.set(null);
    this.content.set('');
    this.saved.set('');
    this.missingVars.set([]);
    this.loaded.set(false);
  }

  /**
   * 開いているファイルを保存する。失敗したら編集中の内容を残す。
   *
   * @returns 完了
   */
  async save(): Promise<void> {
    const path = this.open();
    if (!path || !this.loaded() || this.generating()) return;
    const content = this.content();
    this.message.set('');
    try {
      await this.admin.saveAgentConfigFile(path, content);
      this.saved.set(content);
      this.missingVars.set([]);
      this.error.set('');
      this.message.set(`${path} を保存しました`);
      await this.reload();
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 設定から組み立てた指示ファイルを編集欄に入れる。保存はしない。
   * 編集欄に内容があれば置き換えてよいか確かめ、取り消されたら何もしない。失敗したら編集欄は変えない。
   *
   * @returns 完了
   */
  async generate(): Promise<void> {
    if (!this.isInstructions() || !this.loaded() || this.generating()) return;
    if (this.content().trim() && !confirm('編集欄の内容を、設定から自動生成した内容に置き換えますか?保存するまで反映されません。')) return;
    this.message.set('');
    this.generating.set(true);
    try {
      this.content.set(await this.admin.generatedAgentsMd());
      this.error.set('');
      this.message.set('自動生成した内容を編集欄に入れました。確認して保存してください');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.generating.set(false);
    }
  }

  /**
   * 右クリックのメニューの操作を行い、ツリーと履歴を読み直す。
   *
   * @param a - 操作
   * @returns 完了
   */
  async onAction(a: TreeAction): Promise<void> {
    switch (a.type) {
      case 'create-skill': {
        const t = this.tree() as AgentConfigTree;
        if (await this.run(() => this.admin.createSkill(a.name, a.description), `SKILL「${a.name}」を作成しました`))
          await this.openFile(`${t.skillsDir}/${a.name}/SKILL.md`);
        break;
      }
      case 'create-file':
        if (await this.run(() => this.admin.createAgentConfigFile(a.path), `${a.path} を作成しました`)) {
          if (this.dirty() && !confirm('編集欄に保存していない変更があります。破棄して開きますか?')) return;
          this.diff.set(null);
          this.openSeq++;
          this.open.set(a.path);
          this.content.set('');
          this.saved.set('');
          this.missingVars.set([]);
          this.loaded.set(true);
        }
        break;
      case 'rename':
        if (await this.run(() => this.admin.renameAgentConfig(a.from, a.to), `${a.from} を ${a.to} に名前を変更しました`)) {
          const p = this.open();
          if (p === a.from || p?.startsWith(`${a.from}/`)) this.open.set(a.to + p.slice(a.from.length));
        }
        break;
      case 'delete':
        await this.remove(a);
        break;
    }
  }

  private async remove(a: Extract<TreeAction, { type: 'delete' }>): Promise<void> {
    const n = a.node;
    if (n.kind === 'skill') {
      if (!confirm(`SKILL「${n.name}」と、そのすべてのファイルを削除します。`)) return;
      await this.run(() => this.admin.deleteSkill(n.name), `SKILL「${n.name}」を削除しました`);
    } else {
      if (!confirm(n.kind === 'folder' ? `${n.path} と、その中の ${a.files.length} 個のファイルを削除します。` : `${n.path} を削除します。`)) return;
      // フォルダは中のファイルを順に削除する(1 つずつ版が残る)
      await this.run(async () => {
        for (const f of a.files) await this.admin.deleteAgentConfigFile(f);
      }, `${n.path} を削除しました`);
    }
    const p = this.open();
    if (p && !this.exists(p)) this.close();
  }

  /**
   * ツリーにファイルがあるか(読み直した後のツリーで確かめる)。
   *
   * @param path - 構成のパス
   * @returns あるか
   */
  private exists(path: string): boolean {
    const t = this.tree();
    return !!t && (path === t.instructions || t.files.some((f) => f.path === path));
  }

  /**
   * 操作を行い、結果を表示してツリーと履歴を読み直す。
   *
   * @param op - 操作
   * @param done - 成功したときの表示
   * @returns 成功したか
   */
  private async run(op: () => Promise<unknown>, done: string): Promise<boolean> {
    this.error.set('');
    this.message.set('');
    let ok = false;
    try {
      await op();
      this.message.set(done);
      ok = true;
    } catch (e) {
      this.error.set(errorMessage(e));
    }
    await this.reload();
    return ok;
  }

  /**
   * 版の中のファイルの差分を編集エリアに出す。
   *
   * @param v - 版
   * @param c - 変わったファイル
   * @returns 読み込みの完了
   */
  async openDiff(v: AgentVersionSummary, c: AgentFileChange): Promise<void> {
    const n = ++this.diffSeq;
    this.diff.set({ version: v, path: c.path, kind: c.kind, data: null, action: actionLabel(v, this.instructionsPath()) });
    try {
      const d = await this.admin.agentHistoryFile(v.id, c.path);
      if (n === this.diffSeq) this.diff.update((x) => x && { ...x, data: { before: d.before, after: d.after } });
    } catch (e) {
      if (n === this.diffSeq) this.error.set(errorMessage(e));
    }
  }

  /**
   * 履歴で開いた版と別の版を比べる(other が null なら直前の版に戻す)。
   *
   * @param v - 開いている版
   * @param other - 比べる版の ID
   * @returns 読み込みの完了
   */
  async compare(v: AgentVersionSummary, other: number | null): Promise<void> {
    const n = ++this.compareSeq;
    if (this.diff()?.compare) this.closeDiff();
    if (other === null) {
      this.comparison.set(null);
      return;
    }
    this.error.set('');
    this.comparison.set({ version: v.id, other, from: Math.min(v.id, other), to: Math.max(v.id, other), changes: null });
    try {
      const r = await this.admin.agentHistoryCompare(v.id, other);
      if (n === this.compareSeq) this.comparison.set({ version: v.id, other, from: r.from, to: r.to, changes: r.changes });
    } catch (e) {
      if (n === this.compareSeq) {
        this.comparison.set(null);
        this.error.set(errorMessage(e));
      }
    }
  }

  /**
   * 比べた一覧のファイルの、2 つの版の差分を編集エリアに出す。
   *
   * @param v - 開いている版
   * @param cmp - 比べている状態
   * @param c - 変わったファイル
   * @returns 読み込みの完了
   */
  async openCompared(v: AgentVersionSummary, cmp: HistoryComparison, c: AgentFileChange): Promise<void> {
    const n = ++this.diffSeq;
    this.diff.set({ version: v, path: c.path, kind: c.kind, data: null, action: '', compare: { from: cmp.from, to: cmp.to } });
    try {
      const d = await this.admin.agentHistoryCompareFile(v.id, cmp.other, c.path);
      if (n === this.diffSeq) this.diff.update((x) => x && { ...x, data: { before: d.before, after: d.after } });
    } catch (e) {
      if (n === this.diffSeq) this.error.set(errorMessage(e));
    }
  }

  /** 差分を閉じ、編集欄に戻る(編集中の内容は保たれている) */
  closeDiff(): void {
    this.diffSeq++;
    this.diff.set(null);
  }

  /**
   * 差分を出しているファイルを戻す(削除されたファイルは削除前の版から)。
   *
   * @returns 完了
   */
  async restoreDiffFile(): Promise<void> {
    const d = this.diff() as ConfigDiff;
    const deleted = d.kind === 'deleted' && !d.compare;
    const from = deleted ? (d.version.previous as number) : d.version.id;
    const head = deleted ? `${d.path} を、削除する前(版 ${from})の内容に戻します。` : `${d.path} を版 ${from} の内容に戻します。`;
    if (!confirm(head + this.lossNote(this.open() === d.path) + '今の内容は履歴に残ります。')) return;
    await this.restore(from, { path: d.path }, `${d.path} を版 ${from} の内容に戻しました`);
  }

  /**
   * 全体を版の状態に戻す。
   *
   * @param v - 版
   * @returns 完了
   */
  async restoreAll(v: AgentVersionSummary): Promise<void> {
    const msg = `指示ファイルとすべての SKILL を版 ${v.id} の状態に戻します。この版より後のすべてのファイルの変更が取り消されます。`;
    if (!confirm(msg + this.lossNote(true) + '今の内容は履歴に残ります。')) return;
    await this.restore(v.id, {}, `版 ${v.id} の状態に戻しました`);
  }

  /**
   * 削除した SKILL を、削除する前の版の内容に戻す。
   *
   * @param v - SKILL を削除した版
   * @returns 完了
   */
  async restoreSkill(v: AgentVersionSummary): Promise<void> {
    const name = v.detail?.name as string;
    const from = v.previous as number;
    if (
      !confirm(`SKILL「${name}」を、削除する前(版 ${from})の内容に戻します。` + this.lossNote(this.openSkill()?.name === name) + '今の内容は履歴に残ります。')
    )
      return;
    await this.restore(from, { skill: name }, `SKILL「${name}」を版 ${from} の内容に戻しました`);
  }

  /**
   * 開いているファイルが戻す対象で、保存していない変更があるときの注意。
   *
   * @param affected - 開いているファイルが戻す対象か
   * @returns 注意の文(なければ空)
   */
  private lossNote(affected: boolean): string {
    return affected && this.dirty() ? '保存していない編集欄の内容は失われます。' : '';
  }

  /**
   * 戻す操作を行い、ツリー・履歴・開いているファイルを読み直す。
   *
   * @param id - 戻す版の ID
   * @param scope - 戻す範囲
   * @param scope.path - ファイル
   * @param scope.skill - SKILL の名前
   * @param done - 成功したときの表示
   * @returns 完了
   */
  private async restore(id: number, scope: { path?: string; skill?: string }, done: string): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      const base = (await this.admin.agentHistory(1, 0)).items[0].id;
      const version = await this.admin.restoreAgentVersion(id, base, scope);
      this.message.set(version === null ? '今の内容と同じため、変更はありません' : done);
      this.compareSeq++;
      this.comparison.set(null);
      this.closeDiff();
      await this.reload();
      const p = this.open();
      if (p && this.exists(p)) await this.load(p);
      else if (p) this.close();
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 409) {
        this.error.set('ほかの変更が先に保存されました。履歴を読み直したので、もう一度戻してください');
        await this.loadHistory();
      } else {
        this.error.set(errorMessage(e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
