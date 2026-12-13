import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { KnowledgeService } from '../../core/knowledge.service';
import { IconComponent, type IconName } from '../../shared/icon.component';
import type { KnowledgeFile, KnowledgeRoot, TreeEntry } from '../../core/models';
import { errorMessage, formatBytes, knowledgeQuery } from '../../core/util';
import { ExcelViewComponent } from '../../shared/excel-view.component';
import { MarkdownComponent } from '../../shared/markdown.component';
import { CsvViewComponent } from './csv-view.component';
import { FORMAT_LABELS, TextViewComponent } from './text-view.component';
import { HtmlViewComponent } from './html-view.component';
import { OfficeViewComponent } from './office-view.component';
import { KIND_ICON } from './kind-icon';
import { headingIndexAt, KnowledgeSearchComponent } from './knowledge-search.component';

interface TreeNode extends TreeEntry {
  depth: number;
  expanded: boolean;
  loaded: boolean;
}

@Component({
  selector: 'app-knowledge-page',
  imports: [
    RouterLink,
    MarkdownComponent,
    ExcelViewComponent,
    IconComponent,
    TextViewComponent,
    CsvViewComponent,
    HtmlViewComponent,
    OfficeViewComponent,
    KnowledgeSearchComponent,
  ],
  templateUrl: './knowledge.page.html',
})
export class KnowledgePage {
  private readonly svc = inject(KnowledgeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly markdown = viewChild(MarkdownComponent);
  private readonly viewer = viewChild.required<ElementRef<HTMLElement>>('viewer');
  /** 最後に開いたファイルの指定(章の指定だけが変わったときは開き直さない) */
  private openedKey: string | null = null;

  readonly nodes = signal<TreeNode[]>([]);
  readonly file = signal<KnowledgeFile | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly treeError = signal('');
  readonly selected = signal<{ root: KnowledgeRoot; path: string } | null>(null);
  /** URL の sheet(原本 Excel で最初に表示するシート) */
  readonly sheet = signal<string | null>(null);
  /** URL の line(検索結果から開いたときの該当行。1 始まり) */
  readonly line = signal<number | null>(null);
  /** 同じ行の選び直しの連番(テキスト・CSV・HTML の表示に渡す) */
  readonly jumpSeq = signal(0);
  /** URL のフラグメント(章の名前。Router がデコード済み) */
  readonly fragment = signal<string | null>(null);
  /** ナレッジファイルのディレクトリ(Markdown の相対リンク解決用) */
  readonly baseDir = computed(() => {
    const f = this.file();
    return f && f.root === 'knowledge' ? f.path.split('/').slice(0, -1).join('/') : null;
  });
  readonly formatBytes = formatBytes;
  readonly knowledgeQuery = knowledgeQuery;
  readonly formatLabels = FORMAT_LABELS;
  /** ファイル情報の行に出す種類の表示名(HTML・Word・PowerPoint) */
  readonly kindLabels: Partial<Record<string, string>> = { html: 'HTML', word: 'Word', powerpoint: 'PowerPoint' };
  readonly icon = (n: TreeEntry & { expanded?: boolean }): IconName =>
    n.type === 'dir' ? (n.expanded ? 'folder-open' : 'folder') : KIND_ICON[n.kind ?? 'other'];

  constructor() {
    void this.init();
  }

  private async init(): Promise<void> {
    try {
      const entries = await this.svc.tree('');
      this.nodes.set(entries.map((e) => ({ ...e, depth: 0, expanded: false, loaded: false })));
    } catch (e) {
      this.treeError.set(errorMessage(e));
    }
    this.route.fragment.subscribe((fragment) => {
      this.fragment.set(fragment);
      // 表示中のファイル内で章だけが変わったときはスクロールのみ(開き直す場合は描画完了後にスクロールする)
      if (this.file() && !this.loading()) this.scrollToFragment();
    });
    this.route.queryParamMap.subscribe((q) => {
      const path = q.get('path');
      const root: KnowledgeRoot = q.get('root') === 'originals' ? 'originals' : 'knowledge';
      const n = Number(q.get('line'));
      const line = Number.isInteger(n) && n > 0 ? n : null;
      const lineChanged = line !== this.line();
      this.line.set(line);
      const key = `${root}\0${path}\0${q.get('sheet')}`;
      if (key === this.openedKey) {
        // 該当行だけが変わった: Markdown は見出しへ移動する(テキスト系は各表示が line で移動する)
        if (lineChanged && this.file()?.kind === 'markdown' && !this.loading()) this.scrollToFragment();
        return;
      }
      this.openedKey = key;
      this.sheet.set(q.get('sheet'));
      if (path) void this.open(root, path);
      else {
        // 読み込み中のファイルがあれば、その結果は使わない
        this.openSeq++;
        this.file.set(null);
        this.selected.set(null);
        this.loading.set(false);
        this.error.set('');
      }
    });
  }

  /** 子の一覧を読み込み中のディレクトリ(パス → 展開の処理)。続けて押したとき・自動展開と重なったときに二重に入れない */
  private readonly expanding = new Map<string, Promise<void>>();

  /**
   * ディレクトリを展開する、または折りたたむ。
   *
   * @param node - ツリーの項目(ファイルなら何もしない)
   * @returns 展開(子の読み込み)の完了。読み込み中に呼ばれたら、その読み込みの完了
   */
  async toggle(node: TreeNode): Promise<void> {
    if (node.type !== 'dir') return;
    const pending = this.expanding.get(node.path);
    if (pending) return pending;
    if (node.expanded) {
      this.nodes.update((list) => {
        const idx = list.findIndex((n) => n.path === node.path);
        let end = idx + 1;
        while (end < list.length && list[end].path.startsWith(node.path + '/')) end++;
        const copy = [...list];
        copy.splice(idx + 1, end - idx - 1);
        copy[idx] = { ...list[idx], expanded: false };
        return copy;
      });
      return;
    }
    const p = this.expand(node).finally(() => this.expanding.delete(node.path));
    this.expanding.set(node.path, p);
    return p;
  }

  private async expand(node: TreeNode): Promise<void> {
    try {
      const children = await this.svc.tree(node.path);
      this.nodes.update((list) => {
        const idx = list.findIndex((n) => n.path === node.path);
        // 読み込みの間に親が畳まれて一覧から消えていたら入れない
        if (idx < 0) return list;
        const copy = [...list];
        copy.splice(
          idx,
          1,
          { ...list[idx], expanded: true, loaded: true },
          ...children.map((c) => ({ ...c, depth: node.depth + 1, expanded: false, loaded: false })),
        );
        return copy;
      });
      this.treeError.set('');
    } catch (e) {
      this.treeError.set(errorMessage(e));
    }
  }

  /**
   * ツリー上で祖先ディレクトリを展開する。
   *
   * @param path - ナレッジ内のファイルのパス
   */
  private async revealInTree(path: string): Promise<void> {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      const node = this.nodes().find((n) => n.path === dir && n.type === 'dir');
      if (!node) return;
      // 展開の読み込み中なら、toggle はその完了を待つ(子を二重に入れない)
      if (!node.expanded) await this.toggle(node);
    }
  }

  async open(root: KnowledgeRoot, path: string): Promise<void> {
    // 続けて開いたとき、古い読み込みの結果(内容・エラー・読み込み中の解除)は使わない
    const seq = ++this.openSeq;
    this.selected.set({ root, path });
    this.loading.set(true);
    this.error.set('');
    this.file.set(null);
    if (root === 'knowledge') void this.revealInTree(path);
    try {
      const f = await this.svc.file(root, path);
      if (seq === this.openSeq) this.file.set(f);
    } catch (e) {
      if (seq !== this.openSeq) return;
      const notFound = e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
      this.error.set(notFound ? 'ファイルが見つかりません' : errorMessage(e));
    } finally {
      if (seq === this.openSeq) this.loading.set(false);
    }
  }
  private openSeq = 0;

  /** Markdown の描画(図を含む)が終わったら、URL の章までスクロールする */
  onRendered(): void {
    this.scrollToFragment();
  }

  /**
   * 同じファイル内の章リンク: URL に章を残してスクロールする(ファイルは開き直さない)。
   *
   * @param name - 章の目印の名前
   */
  async onAnchorClick(name: string): Promise<void> {
    await this.router.navigate([], { relativeTo: this.route, queryParamsHandling: 'preserve', fragment: name });
    this.scrollToFragment(name);
  }

  /**
   * 章の目印までスクロールする。章の指定が無く該当行の指定があれば、その行の直前の見出しへ移動する。
   * 見つからないときは先頭を表示する(エラーにしない)。
   *
   * @param name - 章の目印の名前。省略時は URL の章
   */
  private scrollToFragment(name = this.fragment()): void {
    this.scrollToHeading(name ? this.markdown()?.findAnchor(name) : this.lineHeading());
  }

  /**
   * 見出しまでスクロールする(無ければ先頭を表示する)。
   *
   * @param target - 見出しの要素
   */
  private scrollToHeading(target: HTMLElement | null | undefined): void {
    if (target) target.scrollIntoView({ block: 'start' });
    else this.viewer().nativeElement.scrollTop = 0;
  }

  /**
   * 検索結果で、開いているファイルの表示中の行をもう一度選んだとき(URL が変わらず開き直さない)は、もう一度その行へ移動する。
   * 別の行・ファイルなら URL の変化で移動するため何もしない。
   *
   * @param j - 選んだ一致行(ファイルのパスと行番号)
   */
  rejump(j: { path: string; line: number }): void {
    const f = this.file();
    if (this.loading() || f?.root !== 'knowledge' || f.path !== j.path || this.line() !== j.line) return;
    // 選んだのは行なので、URL に残っている章(この後の遷移で消える)より行を優先する
    if (f.kind === 'markdown') this.scrollToHeading(this.lineHeading());
    // テキスト系は各表示に連番を渡す(CSV の「表」・HTML の「表示」に切り替えていてもテキスト / ソースに戻して移動する)
    else this.jumpSeq.update((n) => n + 1);
  }

  /**
   * URL で指定された行の直前の見出しを探す。
   *
   * @returns 見出しの要素。Markdown でない、行の指定がない、見出しがないときは null
   */
  private lineHeading(): HTMLElement | null {
    const line = this.line();
    const f = this.file();
    if (!line || f?.kind !== 'markdown') return null;
    // Markdown の表示用データは常に content を持つ
    return this.markdown()?.headingAt(headingIndexAt(f.content as string, line)) ?? null;
  }

  download(f: KnowledgeFile): string {
    return this.svc.rawUrl(f.root, f.path, true);
  }

  isSelected(n: TreeNode): boolean {
    const s = this.selected();
    return !!s && s.root === 'knowledge' && s.path === n.path;
  }
}
