import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { AdminService } from '../../core/admin.service';
import { AgentConfigDraftService, type DraftChange } from '../../core/agent-config-draft.service';
import type {
  AgentConfigTree,
  AgentFileChange,
  AgentLint,
  AgentPreview,
  AgentVersionSummary,
  ArchiveSkill,
  ArchiveSkipped,
  KnowledgeConfigInfo,
  KnowledgeBaseInfo,
} from '../../core/models';
import { errorMessage } from '../../core/util';
import { actionLabel, HISTORY_PAGE } from './agent-labels';
import { checkMove, checkMoveExtra, checkNewExtra, checkNewFile, checkNewSkill } from './config-draft-rules';
import { agentTemplate, extraKindOf, hookTemplate, promptTemplate, ruleTemplate } from './config-extras';
import { ConfigDraftBarComponent, type EditConflict } from './config-draft-bar.component';
import { ConfigEditorComponent, DRAFT_VERSION, type ConfigDiff } from './config-editor.component';
import { ConfigHistoryComponent, type HistoryComparison } from './config-history.component';
import { ConfigImportComponent, type ImportRow } from './config-import.component';
import { ConfigTreeComponent, type TreeAction } from './config-tree.component';
import { ConfigTrialComponent } from './config-trial.component';

import { HelpButtonComponent } from '../../shared/help-button.component';
/** 編集が止まってから点検するまでの時間(ミリ秒) */
const LINT_DELAY_MS = 400;
/** ほかの画面の保存を確かめる間隔(ミリ秒) */
const CHECK_INTERVAL_MS = 30_000;

/**
 * AGENT 設定の画面。左上にファイルツリー、左下に版の履歴、右に編集エリアを出す。
 * API の呼び出しと読み直しはここで行い、子は表示と入力だけを持つ。
 */
@Component({
  selector: 'app-agent-config',
  imports: [
    HelpButtonComponent,
    ConfigTreeComponent,
    ConfigHistoryComponent,
    ConfigEditorComponent,
    ConfigTrialComponent,
    ConfigDraftBarComponent,
    ConfigImportComponent,
  ],
  templateUrl: './agent-config.component.html',
  styleUrl: './agent-config.component.css',
  encapsulation: ViewEncapsulation.None,
})
export class AgentConfigComponent {
  /** フィードバックを対応済みにした(自動の改善案の数を読み直す) */
  readonly feedbackDone = output<void>();
  private readonly admin = inject(AdminService);
  readonly draft = inject(AgentConfigDraftService);
  readonly tree = signal<AgentConfigTree | null>(null);
  readonly items = signal<AgentVersionSummary[]>([]);
  readonly total = signal(0);
  readonly historyLoading = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  private readonly zipInput = viewChild.required<ElementRef<HTMLInputElement>>('zipInput');
  /** 取り込む SKILL の確かめ(zip を読んだ後、「未保存の変更に加える」までの間) */
  readonly importing = signal<{ fileName: string; x: number; y: number; rows: ImportRow[]; skipped: ArchiveSkipped[]; skills: ArchiveSkill[] } | null>(null);
  /** zip を選んだときのポップアップの位置 */
  private importAt = { x: 0, y: 0 };
  /** 未保存の変更の一覧を開いているか */
  readonly draftListOpen = signal(false);
  /** 開いているファイルのパス(構成のパス) */
  readonly open = signal<string | null>(null);
  readonly content = signal('');
  /** 開いているファイルの元の保存済みの内容(新しいファイルは null)。同じ内容に戻ったら変更なしに戻すために使う */
  private readonly original = signal<string | null>(null);
  /** 開いているファイルを読み込めたか(読めるまで保存できない) */
  readonly loaded = signal(false);
  readonly generating = signal(false);
  /** 戻す操作の途中か */
  readonly busy = signal(false);
  /** まとめての保存の途中か */
  readonly saving = signal(false);
  /** ほかの画面の保存と未保存の変更が重なっているとき */
  readonly conflict = signal<EditConflict | null>(null);
  private checking = false;
  /** まとめての保存・変更の一覧の操作の失敗(帯の下に出す) */
  readonly draftError = signal('');
  /** 開いている指示ファイルの、設定されていない番号のプレースホルダの環境変数の名前 */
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

  /** 編集の対象('' は共通、ほかはナレッジの名前) */
  readonly target = signal('');
  /** 選んだナレッジの設定(読み込み中・共通は null) */
  readonly info = signal<KnowledgeConfigInfo | null>(null);
  private infoSeq = 0;
  /** ツリーに出す、対象のファイルだけの作業中のツリー */
  readonly viewTree = computed<AgentConfigTree | null>(() => {
    const t = this.workTree();
    const info = this.info();
    if (!t) return null;
    if (!this.target()) return { ...t, files: t.files.filter((f) => !f.path.startsWith('knowledge/')) };
    if (info?.name !== this.target()) return null;
    const own = t.files.map((f) => f.path).filter((p) => p.startsWith(info.prefix) && p !== info.descriptionPath);
    const folder = info.folderFiles.filter((p) => !own.includes(p));
    const files = [...own, ...folder].map((path) => ({
      path,
      skill: path.startsWith(`${info.skillsDir}/`) ? path.slice(info.skillsDir.length + 1).split('/')[0] : null,
    }));
    const { instructions, skillsDir, agentsDir, rulesDir, promptsDir, ruleExt, promptExt, prefix } = info;
    return {
      ...t,
      instructions,
      skillsDir,
      agentsDir,
      rulesDir,
      promptsDir,
      ruleExt,
      promptExt,
      prefix,
      hooksDir: '',
      files,
      skills: [],
      readonly: new Set(folder),
    };
  });
  /** 開いているのがナレッジのフォルダのファイル(読み取り専用) */
  readonly readonlyFile = computed(() => {
    const p = this.open();
    this.draft.marks();
    return p !== null && !this.draft.entry(p) && !!this.info()?.folderFiles.includes(p);
  });
  /** 説明の欄の内容(未保存の変更があればそれ) */
  readonly description = computed(() => {
    const info = this.info();
    if (!info) return '';
    this.draft.marks();
    return this.draft.entry(info.descriptionPath)?.content ?? info.description ?? '';
  });
  readonly instructionsPath = computed(() => this.tree()?.instructions ?? 'AGENTS.md');
  readonly isInstructions = computed(() => this.open() !== null && this.open() === this.tree()?.instructions);
  /** 開いているファイルに未保存の変更があるか */
  readonly openChanged = computed(() => {
    const p = this.open();
    return p !== null && this.draft.marks().has(p);
  });
  /** 試し実行に重ねる未保存の変更 */
  readonly trialChanges = computed(() => this.draft.toChanges());
  /** 未保存の変更を反映したファイルツリー(削除したファイルも、取り消し線で出すために残す) */
  readonly workTree = computed<AgentConfigTree | null>(() => {
    const t = this.tree();
    if (!t) return null;
    const files = [...this.draft.files(), ...this.draft.deleted()].map((path) => ({
      path,
      skill: path.startsWith(`${t.skillsDir}/`) ? path.slice(t.skillsDir.length + 1).split('/')[0] : null,
    }));
    const names = new Set(files.map((f) => f.skill));
    return { ...t, files, skills: t.skills.filter((s) => names.has(s.name)) };
  });
  readonly openSkill = computed(() => {
    const t = this.tree();
    const p = this.open();
    if (!t || !p || !p.startsWith(`${t.skillsDir}/`)) return null;
    const name = p.slice(t.skillsDir.length + 1).split('/')[0];
    return t.skills.find((s) => s.name === name) ?? null;
  });
  /** 開いているファイルがサブエージェント・フックなら、その種類と、構成の説明に使う情報 */
  readonly openExtra = computed(() => {
    const t = this.tree();
    const p = this.open();
    const kind = t && p ? extraKindOf(t, p) : null;
    return t && kind ? { kind, layout: t.layout, runner: t.runner, hooksTarget: t.hooksTarget, ext: t.agentExt } : null;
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
    // 未保存の変更がなくなったら、警告は要らない(相手の保存を作業の元にする)
    effect(() => {
      const c = this.conflict();
      if (c && this.draft.changes().length === 0) {
        untracked(() => {
          this.draft.base.set(c.version.id);
          this.conflict.set(null);
        });
      }
    });
    const timer = setInterval(() => void this.checkLatest(), CHECK_INTERVAL_MS);
    const onShow = (): void => {
      if (!document.hidden) void this.checkLatest();
    };
    window.addEventListener('focus', onShow);
    document.addEventListener('visibilitychange', onShow);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.lintTimer);
      clearInterval(timer);
      window.removeEventListener('focus', onShow);
      document.removeEventListener('visibilitychange', onShow);
    });
    void this.reload().then(() => this.applyFocus());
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
    await Promise.all([this.loadTree(), this.loadHistory(), this.loadInfo()]);
  }

  /** 選んでいるナレッジの設定を読む(共通なら何もしない)。遅れて返った前の応答は捨てる */
  private async loadInfo(): Promise<void> {
    const name = this.target();
    const seq = ++this.infoSeq;
    if (!name) {
      this.info.set(null);
      return;
    }
    try {
      const info = await this.admin.knowledgeConfig(name);
      if (seq === this.infoSeq) this.info.set(info);
    } catch (e) {
      if (seq === this.infoSeq) this.error.set(errorMessage(e));
    }
  }

  /**
   * 編集の対象を切り替える(開いているファイルは閉じる。未保存の変更は保つ)。
   *
   * @param name - ナレッジの名前('' は共通)
   * @returns 読み込みの完了
   */
  async selectTarget(name: string): Promise<void> {
    if (name === this.target()) return;
    this.target.set(name);
    this.info.set(null);
    this.closeDiff();
    this.close();
    await this.loadInfo();
  }

  /**
   * ナレッジの説明の変更を、未保存の変更にする。
   *
   * @param value - 説明
   */
  onDescription(value: string): void {
    const info = this.info();
    if (!info) return;
    const path = info.descriptionPath;
    if (!this.draft.entry(path)) this.draft.add(path, value);
    else if (value === '' && info.description === null) this.draft.remove(path);
    else this.draft.edit(path, value, info.description);
  }

  /** 開いているフォルダのファイルを、管理画面の登録(上書き用の写し)にする */
  copyToRegistered(): void {
    const p = this.open();
    if (p !== null && this.readonlyFile()) this.draft.add(p, this.content());
  }

  private async loadTree(): Promise<void> {
    try {
      const t = await this.admin.agentConfigTree();
      this.tree.set(t);
      this.draft.start(t.files.map((f) => f.path));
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
      // 未保存の変更がなければ、最新の版が作業の元(あるときは、始めたときの版を保つ)
      if (this.draft.base() === null || this.draft.changes().length === 0) this.draft.base.set(r.items[0]?.id ?? null);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.historyLoading.set(false);
    }
  }

  /**
   * ほかの画面で AGENT 設定が保存されていないか確かめる。なければ何もしない。
   * 未保存の変更がなければ読み直し、重ならなければ取り込み、重なれば警告を出す。
   *
   * @returns 完了
   */
  async checkLatest(): Promise<void> {
    if (this.checking || this.saving() || this.busy()) return;
    this.checking = true;
    try {
      const latest = (await this.admin.agentHistory(1, 0)).items[0];
      const base = this.draft.base();
      if (!latest || base === null || latest.id <= base || this.conflict()?.version.id === latest.id) return;
      let overlap: string[] = [];
      if (this.draft.changes().length > 0) {
        const mine = new Set(this.draft.changes().flatMap((c) => (c.from === null ? [c.path] : [c.path, c.from])));
        try {
          const r = await this.admin.agentHistoryCompare(base, latest.id);
          overlap = r.changes.map((c) => c.path).filter((p) => mine.has(p));
        } catch {
          // 作業の元の版が履歴から消えているときは、すべて重なるとする
          overlap = this.draft.changes().map((c) => c.path);
        }
      }
      const dirty = this.draft.changes().length > 0;
      await this.reload();
      if (dirty && overlap.length > 0 && this.draft.changes().length > 0) {
        this.conflict.set({ version: latest, paths: overlap });
        return;
      }
      this.conflict.set(null);
      this.draft.base.set(latest.id);
      this.message.set(`ほかの画面で保存された版 ${latest.id} を${dirty ? '取り込みました' : '読み込みました'}`);
      await this.reopenCurrent();
    } catch {
      // 確かめられなかったときは何も言わず、次の機会にもう一度確かめる
    } finally {
      this.checking = false;
    }
  }

  /** 開いているファイルを読み直す(編集した内容があればそれを保つ。なくなっていたら閉じる) */
  private async reopenCurrent(): Promise<void> {
    const p = this.open();
    if (!p || this.diff()) return;
    if (this.draft.entry(p)) await this.load(p);
    else this.close();
  }

  /**
   * 重なるファイルの、作業の元の版から最新の版への差分を出す。
   *
   * @param path - 重なるファイルのパス
   * @returns 読み込みの完了
   */
  async openConflictFile(path: string): Promise<void> {
    const c = this.conflict();
    const base = this.draft.base();
    if (!c || base === null) return;
    const n = ++this.diffSeq;
    this.diff.set({ version: c.version, path, kind: 'modified', data: null, action: '', compare: { from: base, to: c.version.id } });
    try {
      const d = await this.admin.agentHistoryCompareFile(base, c.version.id, path);
      if (n === this.diffSeq) this.diff.update((x) => x && { ...x, data: { before: d.before, after: d.after } });
    } catch (e) {
      if (n === this.diffSeq) this.error.set(errorMessage(e));
    }
  }

  /** 重なりを承知で、作業の元を最新の版にして警告を消す(保存すると未保存の変更の内容になる) */
  continueAnyway(): void {
    const c = this.conflict();
    if (!c) return;
    this.draft.base.set(c.version.id);
    this.conflict.set(null);
    if (this.diff()?.compare) this.closeDiff();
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
   * ファイルを編集エリアに開く。編集中の内容は未保存の変更として保たれているため、破棄の確認はしない。
   *
   * @param path - 構成のパス(作業中のファイル)
   * @returns 読み込みの完了
   */
  async openFile(path: string): Promise<void> {
    // 変更の一覧などから、別の対象のファイルを開くときは対象を切り替える
    const target = path.startsWith('knowledge/') ? path.split('/')[1] : '';
    await this.selectTarget(target);
    if (path === this.open() && !this.diff()) return;
    this.diff.set(null);
    await this.load(path);
  }

  /**
   * ファイルを編集欄に入れる。編集した内容があればそれを、なければ元の保存済みのファイルをサーバから読む。
   *
   * @param path - 構成のパス(作業中のファイル)
   * @returns 読み込みの完了
   */
  private async load(path: string): Promise<void> {
    const entry = this.draft.entry(path) ?? (this.info()?.folderFiles.includes(path) ? { from: path, content: null } : undefined);
    if (!entry) return;
    const seq = ++this.openSeq;
    try {
      const f = entry.from === null ? null : await this.admin.agentConfigFile(entry.from);
      if (seq !== this.openSeq) return;
      this.open.set(path);
      this.original.set(f?.content ?? null);
      this.content.set(entry.content ?? f?.content ?? '');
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
    this.original.set(null);
    this.loaded.set(false);
  }

  /**
   * 編集欄の内容の変更を、未保存の変更として作業中のファイルに反映する。
   *
   * @param value - 編集欄の内容
   */
  onEdit(value: string): void {
    this.content.set(value);
    const path = this.open();
    if (path !== null && this.loaded()) this.draft.edit(path, value, this.original());
  }

  /**
   * 設定から組み立てた指示ファイルを編集欄に入れる(未保存の変更になる)。
   * 編集欄に内容があれば置き換えてよいか確かめ、取り消されたら何もしない。失敗したら編集欄は変えない。
   *
   * @returns 完了
   */
  async generate(): Promise<void> {
    if (!this.isInstructions() || !this.loaded() || this.generating()) return;
    if (this.content().trim() && !confirm('編集欄の内容を、設定から自動生成した内容に置き換えますか?')) return;
    this.message.set('');
    this.generating.set(true);
    try {
      this.onEdit(await this.admin.generatedAgentsMd());
      this.error.set('');
      this.message.set('自動生成した内容を編集欄に入れました。確認して「変更を保存」を押してください');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.generating.set(false);
    }
  }

  /**
   * 名前の入力を確かめる(作業中のファイル群に対して。誤りの説明か null)。
   *
   * @param a - 右クリックのメニューの操作
   * @returns 誤りの説明(正しければ null)
   */
  readonly checkAction = (a: TreeAction): string | null => {
    const t = this.viewTree() as AgentConfigTree;
    // ナレッジのフォルダのファイルも「ある」とする(雛形で気づかずに上書きしない)
    const files = [...this.draft.files(), ...(this.info()?.folderFiles ?? [])];
    const skillOf = (p: string): string => p.slice(t.skillsDir.length + 1).split('/')[0];
    switch (a.type) {
      case 'create-extra': {
        const [dir, ext] = this.extraPlace(t, a.kind);
        return checkNewExtra(a.name, dir, ext, files);
      }
      case 'create-skill':
        return checkNewSkill(a.name, t.skillsDir, files);
      case 'create-file': {
        const folder = `${t.skillsDir}/${skillOf(a.path)}`;
        return checkNewFile(folder, a.path.slice(folder.length + 1), files);
      }
      case 'rename': {
        const doc = [
          [t.rulesDir, t.ruleExt],
          [t.promptsDir, t.promptExt],
        ].find(([dir]) => dir && a.from.startsWith(`${dir}/`));
        if (doc) return checkMoveExtra(a.from, a.to, doc[0]!, [doc[1]!], files);
        const kind = extraKindOf(t, a.from);
        if (kind) return checkMoveExtra(a.from, a.to, kind === 'agent' ? t.agentsDir : t.hooksDir, kind === 'agent' ? ['.md', '.toml'] : ['.json'], files);
        return checkMove(a.from, a.to, a.from === `${t.skillsDir}/${skillOf(a.from)}` ? 'skill' : 'file', t.skillsDir, skillOf(a.from), files);
      }
      default:
        return null;
    }
  };

  /**
   * 右クリックのメニューの操作を、未保存の変更として作業中のファイルに反映する(API は呼ばない)。
   *
   * @param a - 操作
   * @returns 完了
   */
  async onAction(a: TreeAction): Promise<void> {
    this.error.set('');
    this.message.set('');
    this.draftError.set('');
    switch (a.type) {
      case 'create-skill': {
        const t = this.viewTree() as AgentConfigTree;
        const path = `${t.skillsDir}/${a.name}/SKILL.md`;
        this.draft.add(path, `---\nname: ${a.name}\ndescription: ${a.description}\n---\n\n# ${a.name}\n\n手順を記述してください。\n`);
        await this.openFile(path);
        break;
      }
      case 'create-extra': {
        const t = this.viewTree() as AgentConfigTree;
        const [dir, ext] = this.extraPlace(t, a.kind);
        const path = `${dir}/${a.name}${ext}`;
        const content =
          a.kind === 'agent'
            ? agentTemplate(t.agentExt, a.name, a.description)
            : a.kind === 'hook'
              ? hookTemplate(t.runner)
              : a.kind === 'rule'
                ? ruleTemplate(ext, dir)
                : promptTemplate(a.name, a.description);
        this.draft.add(path, content);
        await this.openFile(path);
        break;
      }
      case 'create-instructions': {
        const path = (this.viewTree() as AgentConfigTree).instructions;
        this.draft.add(path, '# 指示\n\nこのナレッジの調べ方を書いてください。\n');
        await this.openFile(path);
        break;
      }
      case 'create-file':
        this.draft.add(a.path, '');
        await this.openFile(a.path);
        break;
      case 'rename': {
        this.draft.rename(a.from, a.to);
        const p = this.open();
        if (p === a.from || p?.startsWith(`${a.from}/`)) this.open.set(a.to + p.slice(a.from.length));
        break;
      }
      case 'delete': {
        this.draft.remove(a.node.path);
        const p = this.open();
        if (p && !this.draft.entry(p)) this.close();
        break;
      }
      case 'import':
        this.importAt = { x: a.x, y: a.y };
        this.importing.set(null);
        this.zipInput().nativeElement.click();
        break;
      case 'export':
        this.exportZip(a.skill);
        break;
      case 'undelete':
        for (const f of a.files) {
          const c = this.draft.marks().get(f);
          if (c?.kind === 'deleted' && !this.draft.revert(c)) this.draftError.set(`${f} と同じ名前のファイルがあるため、削除を取り消せません`);
        }
        break;
    }
  }

  /**
   * サブエージェント・フック・指示・プロンプトを置くディレクトリと拡張子。
   *
   * @param t - 対象のツリー
   * @param kind - 種類
   * @returns ディレクトリと拡張子
   */
  private extraPlace(t: AgentConfigTree, kind: 'agent' | 'hook' | 'rule' | 'prompt'): [string, string] {
    if (kind === 'agent') return [t.agentsDir, t.agentExt];
    if (kind === 'hook') return [t.hooksDir, '.json'];
    return kind === 'rule' ? [t.rulesDir!, t.ruleExt!] : [t.promptsDir!, t.promptExt!];
  }

  /**
   * SKILL を zip でダウンロードする(保存済みの内容)。未保存の変更があれば、含まれないことを確かめる。
   *
   * @param skill - SKILL の名前(null ですべて)
   */
  private exportZip(skill: string | null): void {
    const dir = `${(this.tree() as AgentConfigTree).skillsDir}/${skill ?? ''}`;
    const touched = [...this.draft.marks().keys()].some((p) => p.startsWith(skill === null ? dir : `${dir}/`));
    if (touched && !confirm('未保存の変更は書き出しに含まれません。保存済みの内容を書き出しますか?')) return;
    const a = document.createElement('a');
    a.href = this.admin.agentConfigExportUrl(skill ?? undefined);
    a.download = '';
    a.click();
  }

  /**
   * 選んだ zip を読み、取り込む SKILL を確かめるポップアップを出す(何も加えない)。
   *
   * @param e - ファイルの選択
   * @returns 完了
   */
  async onImportFile(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set('');
    this.message.set('');
    try {
      const r = await this.admin.importSkills(file);
      const dir = (this.viewTree() as AgentConfigTree).skillsDir;
      const files = this.draft.files();
      this.importing.set({
        fileName: file.name,
        ...this.importAt,
        rows: r.skills.map((s) => ({ name: s.name, replace: files.some((p) => p.startsWith(`${dir}/${s.name}/`)), files: s.files.length })),
        skipped: r.skipped,
        skills: r.skills,
      });
    } catch (err) {
      this.error.set(`${file.name} を取り込めません: ${errorMessage(err)}`);
    }
  }

  /**
   * 確かめた SKILL を未保存の変更に加える。置き換えは、同じパスを編集し、zip にないファイルを削除し、ないパスを追加する。
   * 未保存の変更がある SKILL は、確かめてから置き換える。
   *
   * @returns 完了
   */
  async applyImport(): Promise<void> {
    const im = this.importing() as NonNullable<ReturnType<typeof this.importing>>;
    const dir = (this.viewTree() as AgentConfigTree).skillsDir;
    const touched = im.rows.filter((r) => r.replace && [...this.draft.marks().keys()].some((p) => p.startsWith(`${dir}/${r.name}/`))).map((r) => r.name);
    if (touched.length && !confirm(`次の SKILL には未保存の変更があります。取り込む内容で置き換えますか?\n${touched.map((n) => `・${n}`).join('\n')}`)) return;
    this.importing.set(null);
    try {
      // 先に保存済みの内容をすべて読み、途中で失敗したら何も加えない
      const saved = new Map<string, string>();
      for (const s of im.skills) {
        for (const f of s.files) {
          const p = `${dir}/${s.name}/${f.path}`;
          const from = this.draft.entry(p)?.from;
          if (from) saved.set(p, (await this.admin.agentConfigFile(from)).content);
        }
      }
      for (const s of im.skills) {
        const prefix = `${dir}/${s.name}/`;
        const incoming = new Set(s.files.map((f) => prefix + f.path));
        for (const p of this.draft.files()) if (p.startsWith(prefix) && !incoming.has(p)) this.draft.remove(p);
        for (const f of s.files) {
          const p = prefix + f.path;
          if (this.draft.entry(p)) this.draft.edit(p, f.content, saved.get(p) ?? null);
          else this.draft.add(p, f.content);
        }
      }
    } catch (err) {
      this.error.set(`${im.fileName} を取り込めません: ${errorMessage(err)}`);
      return;
    }
    if (!this.draft.note()) this.draft.note.set(`取り込み: ${im.skills.map((s) => s.name).join(', ')}`.slice(0, 200));
    this.draft.focus.set({
      path: `${dir}/${im.skills[0].name}/SKILL.md`,
      message: `${im.skills.length} 個の SKILL を取り込みました。確かめて「変更を保存」を押してください`,
    });
    await this.applyFocus();
  }

  /**
   * ツリーにファイルがあるか(読み直した後のツリーで確かめる)。
   *
   * @param path - 構成のパス
   * @returns あるか
   */
  private exists(path: string): boolean {
    const t = this.tree();
    return !!t && (path === t.instructions || t.files.some((f) => f.path === path) || !!this.info()?.folderFiles.includes(path));
  }

  /**
   * 未保存の変更とメモをまとめて保存し、1 つの版にする。失敗したら変更とメモを保つ。
   *
   * @returns 完了
   */
  async commit(): Promise<void> {
    const n = this.draft.changes().length;
    if (this.saving() || n === 0 || this.conflict()) return;
    this.saving.set(true);
    this.draftError.set('');
    this.error.set('');
    this.message.set('');
    try {
      const feedbackIds = this.draft.feedbackIds();
      const base = this.draft.base() ?? this.items()[0]?.id ?? (await this.admin.agentHistory(1, 0)).items[0].id;
      const version = await this.admin.commitAgentConfig(base, this.draft.toChanges(), this.draft.note());
      this.draft.clear();
      this.message.set(version === null ? '今の内容と同じため、変更はありません' : `${n} 件の変更を保存しました(版 ${version})`);
      this.compareSeq++;
      this.comparison.set(null);
      this.closeDiff();
      await this.reload();
      const p = this.open();
      if (p && this.exists(p)) await this.load(p);
      else if (p) this.close();
      if (feedbackIds.length) await this.markFeedbackDone(feedbackIds);
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 409) {
        const before = this.draft.base();
        await this.loadHistory();
        this.saving.set(false);
        await this.checkLatest();
        if (this.conflict()) this.draftError.set('');
        else if (this.draft.base() !== before) this.draftError.set('ほかの画面の変更を取り込みました。もう一度「変更を保存」を押してください');
        else this.draftError.set('ほかの管理者の変更が先に保存されています。履歴で確かめてから、もう一度保存してください');
      } else {
        this.draftError.set(errorMessage(e));
      }
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * 仮適用した改善案に使ったフィードバックを対応済みにし、完了のメッセージに足す。
   *
   * @param ids - フィードバックの ID
   */
  private async markFeedbackDone(ids: number[]): Promise<void> {
    try {
      await this.admin.setFeedbackStatus(ids, 'done');
      this.message.set(`${this.message()}。フィードバック ${ids.length} 件を対応済みにしました`);
      this.feedbackDone.emit();
    } catch (e) {
      this.error.set(`変更は保存しましたが、フィードバックを対応済みにできませんでした: ${errorMessage(e)}`);
    }
  }

  /** 改善案の仮適用のあとで、最初のファイルと変更の一覧を開く */
  private async applyFocus(): Promise<void> {
    const f = this.draft.focus();
    if (!f) return;
    this.draft.focus.set(null);
    this.draftListOpen.set(true);
    this.message.set(f.message);
    await this.openFile(f.path);
  }

  /**
   * 未保存の変更とメモをすべて破棄する(確認あり)。
   */
  discardAll(): void {
    const n = this.draft.changes().length;
    if (n === 0 || !confirm(`未保存の変更 ${n} 件と、メモを破棄します。`)) return;
    this.draft.clear();
    this.draftError.set('');
    this.afterDiscard();
  }

  /**
   * 1 つの変更を元に戻す。元のパスに別のファイルがあれば戻せないため、説明を出す。
   *
   * @param c - 変更
   * @returns 完了
   */
  async revert(c: DraftChange): Promise<void> {
    if (!this.draft.revert(c)) {
      this.draftError.set(`${c.from} と同じ名前のファイルがあるため、元に戻せません`);
      return;
    }
    this.draftError.set('');
    if (this.diff()?.draft && this.diff()?.path === c.path) this.closeDiff();
    if (this.open() === c.path) await this.reopen([c.path, ...(c.from === null ? [] : [c.from])]);
  }

  /**
   * 破棄の後、開いていたファイルを保存済みの内容から読み直す(なくなっていたら閉じる)。
   */
  private afterDiscard(): void {
    this.closeDiff();
    const p = this.open();
    if (p === null) return;
    if (this.draft.entry(p)) void this.load(p);
    else this.close();
  }

  /**
   * 開いているファイルを、作業中のファイルにある最初の候補で開き直す(なければ閉じる)。
   *
   * @param candidates - 開き直す候補のパス(先のものから)
   * @returns 読み込みの完了
   */
  private async reopen(candidates: string[]): Promise<void> {
    const target = candidates.find((p) => this.draft.entry(p));
    if (target) await this.load(target);
    else this.close();
  }

  /**
   * 未保存の変更の差分(保存済み → 作業中)を編集エリアに出す。
   *
   * @param c - 変更
   * @returns 読み込みの完了
   */
  async openDraftDiff(c: DraftChange): Promise<void> {
    const n = ++this.diffSeq;
    this.diff.set({ version: DRAFT_VERSION, path: c.path, kind: c.kind === 'renamed' ? 'modified' : c.kind, data: null, action: '', draft: true });
    try {
      const before = c.from === null ? null : (await this.admin.agentConfigFile(c.from)).content;
      const entry = this.draft.entry(c.path);
      const after = c.kind === 'deleted' ? null : (entry?.content ?? before);
      if (n === this.diffSeq) this.diff.update((x) => x && { ...x, data: { before, after } });
    } catch (e) {
      if (n === this.diffSeq) this.error.set(errorMessage(e));
    }
  }

  /**
   * ブラウザを閉じる・再読み込みするときに、未保存の変更があれば警告する。
   *
   * @param e - ブラウザのイベント
   */
  /**
   * 版のメモを保存し、一覧のその版のメモを差し替える(履歴は読み直さない)。
   *
   * @param version - 版
   * @param note - メモ(空なら消す)
   * @param done - 結果を履歴の欄に返す関数(失敗の説明か、成功なら null)
   */
  async saveNote(version: AgentVersionSummary, note: string, done: (error: string | null) => void): Promise<void> {
    try {
      const saved = await this.admin.setAgentVersionNote(version.id, note);
      this.items.update((xs) => xs.map((x) => (x.id === version.id ? { ...x, note: saved } : x)));
      done(null);
    } catch (e) {
      done(errorMessage(e));
    }
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(e: BeforeUnloadEvent): void {
    if (this.draft.changes().length) e.preventDefault();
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
    if (!confirm(head + this.lossNote() + '今の内容は履歴に残ります。')) return;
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
    if (!confirm(msg + this.lossNote() + '今の内容は履歴に残ります。')) return;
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
    if (!confirm(`SKILL「${name}」を、削除する前(版 ${from})の内容に戻します。` + this.lossNote() + '今の内容は履歴に残ります。')) return;
    await this.restore(from, { skill: name }, `SKILL「${name}」を版 ${from} の内容に戻しました`);
  }

  /**
   * 戻すと未保存の変更がすべて破棄されることの注意。
   *
   * @returns 注意の文(未保存の変更がなければ空)
   */
  private lossNote(): string {
    const n = this.draft.changes().length;
    return n ? `未保存の変更 ${n} 件は破棄されます。` : '';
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
      this.draft.clear();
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
