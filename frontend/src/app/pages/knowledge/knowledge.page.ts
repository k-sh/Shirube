import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { KnowledgeService } from '../../core/knowledge.service';
import type { KnowledgeFile, KnowledgeRoot, TreeEntry } from '../../core/models';
import { errorMessage, formatBytes, knowledgeQuery } from '../../core/util';
import { ExcelViewComponent } from '../../shared/excel-view.component';
import { MarkdownComponent } from '../../shared/markdown.component';

interface TreeNode extends TreeEntry {
  depth: number;
  expanded: boolean;
  loaded: boolean;
}

const KIND_ICON: Record<string, string> = { markdown: '📝', text: '📄', image: '🖼', excel: '📊', other: '📦' };

@Component({
  selector: 'app-knowledge-page',
  imports: [RouterLink, MarkdownComponent, ExcelViewComponent],
  templateUrl: './knowledge.page.html',
})
export class KnowledgePage {
  private readonly svc = inject(KnowledgeService);
  private readonly route = inject(ActivatedRoute);

  readonly nodes = signal<TreeNode[]>([]);
  readonly file = signal<KnowledgeFile | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly treeError = signal('');
  readonly selected = signal<{ root: KnowledgeRoot; path: string } | null>(null);
  /** URL の sheet(原本 Excel で最初に表示するシート) */
  readonly sheet = signal<string | null>(null);
  /** ナレッジファイルのディレクトリ(Markdown の相対リンク解決用) */
  readonly baseDir = computed(() => {
    const f = this.file();
    return f && f.root === 'knowledge' ? f.path.split('/').slice(0, -1).join('/') : null;
  });
  readonly formatBytes = formatBytes;
  readonly knowledgeQuery = knowledgeQuery;
  readonly icon = (n: TreeEntry): string => (n.type === 'dir' ? '📁' : KIND_ICON[n.kind ?? 'other']);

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
    this.route.queryParamMap.subscribe((q) => {
      const path = q.get('path');
      const root: KnowledgeRoot = q.get('root') === 'originals' ? 'originals' : 'knowledge';
      this.sheet.set(q.get('sheet'));
      if (path) void this.open(root, path);
      else {
        this.file.set(null);
        this.selected.set(null);
      }
    });
  }

  /** ディレクトリを展開/折りたたみ */
  async toggle(node: TreeNode): Promise<void> {
    if (node.type !== 'dir') return;
    if (node.expanded) {
      this.nodes.update((list) => {
        const idx = list.indexOf(node);
        let end = idx + 1;
        while (end < list.length && list[end].path.startsWith(node.path + '/')) end++;
        const copy = [...list];
        copy.splice(idx + 1, end - idx - 1);
        copy[idx] = { ...node, expanded: false };
        return copy;
      });
      return;
    }
    try {
      const children = await this.svc.tree(node.path);
      this.nodes.update((list) => {
        const idx = list.findIndex((n) => n.path === node.path);
        const copy = [...list];
        copy.splice(idx, 1, { ...node, expanded: true, loaded: true }, ...children.map((c) => ({ ...c, depth: node.depth + 1, expanded: false, loaded: false })));
        return copy;
      });
    } catch (e) {
      this.treeError.set(errorMessage(e));
    }
  }

  /** ツリー上で祖先ディレクトリを展開する */
  private async revealInTree(path: string): Promise<void> {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      const node = this.nodes().find((n) => n.path === dir && n.type === 'dir');
      if (!node) return;
      if (!node.expanded) await this.toggle(node);
    }
  }

  async open(root: KnowledgeRoot, path: string): Promise<void> {
    this.selected.set({ root, path });
    this.loading.set(true);
    this.error.set('');
    this.file.set(null);
    if (root === 'knowledge') void this.revealInTree(path);
    try {
      const f = await this.svc.file(root, path);
      const sel = this.selected();
      if (sel?.root === root && sel.path === path) this.file.set(f);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  download(f: KnowledgeFile): string {
    return this.svc.rawUrl(f.root, f.path, true);
  }

  isSelected(n: TreeNode): boolean {
    const s = this.selected();
    return !!s && s.root === 'knowledge' && s.path === n.path;
  }
}
