import { Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, afterNextRender } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { DraftChange } from '../../core/agent-config-draft.service';
import type { AgentConfigTree } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';
import type { ExtraKind } from './config-extras';

import { HelpButtonComponent } from '../../shared/help-button.component';
/** ツリーの節。パスは構成のパス */
export interface TreeNode {
  name: string;
  path: string;
  /**
   * instructions: 指示ファイル / root: SKILL のディレクトリ / skill: SKILL のフォルダ / folder: SKILL の中のフォルダ / file: SKILL の中のファイル /
   * agents-root・hooks-root: サブエージェント・フックのディレクトリ / extra: その中のファイル
   */
  kind: 'instructions' | 'root' | 'skill' | 'folder' | 'file' | 'agents-root' | 'hooks-root' | 'rules-root' | 'prompts-root' | 'extra';
  /** ナレッジのフォルダのものだけ(読み取り専用) */
  readonly?: boolean;
  /** まだないファイル(ナレッジの指示ファイル) */
  missing?: boolean;
  /** 属する SKILL の名前 */
  skill: string | null;
  depth: number;
  children: TreeNode[];
}

/** 右クリックのメニューで選んだ操作 */
export type TreeAction =
  | { type: 'create-skill'; name: string; description: string }
  | { type: 'create-file'; path: string }
  | { type: 'create-extra'; kind: ExtraKind | 'rule' | 'prompt'; name: string; description: string }
  | { type: 'create-instructions' }
  | { type: 'rename'; from: string; to: string }
  | { type: 'delete'; node: TreeNode; files: string[] }
  | { type: 'undelete'; node: TreeNode; files: string[] }
  | { type: 'import'; x: number; y: number }
  | { type: 'export'; skill: string | null };

type MenuItem =
  | 'new-skill'
  | 'new-subagent'
  | 'new-hook'
  | 'new-rule'
  | 'new-prompt'
  | 'new-instructions'
  | 'new-file'
  | 'rename'
  | 'delete'
  | 'undelete'
  | 'import'
  | 'export-all'
  | 'export';

const MENU_LABEL: Record<MenuItem, string> = {
  'new-skill': '新しい SKILL',
  'new-subagent': '新しいサブエージェント',
  'new-hook': '新しいフック',
  'new-rule': '新しい指示',
  'new-prompt': '新しいプロンプト',
  'new-instructions': '指示ファイルを作る',
  'new-file': '新しいファイル',
  rename: '名前の変更',
  delete: '削除',
  undelete: '削除を取り消す',
  import: 'zip から取り込む',
  'export-all': 'すべての SKILL を zip で書き出す',
  export: 'zip で書き出す',
};

/** 変更の種類の印の文字 */
const MARK_LETTER: Record<DraftChange['kind'], string> = { modified: 'M', added: 'A', renamed: 'R', deleted: 'D' };

/** 変更の種類の説明 */
const MARK_LABEL: Record<DraftChange['kind'], string> = { modified: '変更', added: '追加', renamed: '名前の変更', deleted: '削除' };

/** ツリーの行に付ける印 */
export interface TreeMark {
  /** 変更の種類(フォルダの中の変更だけなら 'inside') */
  kind: DraftChange['kind'] | 'inside';
  letter: string;
  /** 補足と読み上げ */
  label: string;
}

/** メニューと名前の入力(誤りの説明を含む)のおよその高さ。画面の下にはみ出さない位置を決める */
const MENU_HEIGHT = 160;
const POPUP_HEIGHT = 340;

/**
 * 画面の下にはみ出さない縦の位置にする。
 *
 * @param y - 出したい位置
 * @param height - 出すものの高さ
 * @returns 位置
 */
function inView(y: number, height: number): number {
  return Math.max(0, Math.min(y, window.innerHeight - height));
}

/**
 * ファイルの一覧から木を組み立てる。根は指示ファイルと SKILL のディレクトリ。フォルダが先、名前の順。
 *
 * @param tree - ファイルの一覧
 * @returns 根の節
 */
export function buildTree(tree: AgentConfigTree): TreeNode[] {
  const shown = (path: string): string => (tree.prefix ? path.slice(tree.prefix.length) : path);
  const root: TreeNode = { name: shown(tree.skillsDir), path: tree.skillsDir, kind: 'root', skill: null, depth: 0, children: [] };
  const skillNode = (name: string): TreeNode => {
    let n = root.children.find((c) => c.name === name);
    if (!n) {
      n = { name, path: `${tree.skillsDir}/${name}`, kind: 'skill', skill: name, depth: 1, children: [] };
      root.children.push(n);
    }
    return n;
  };
  for (const s of tree.skills) skillNode(s.name);
  for (const f of tree.files) {
    if (!f.skill) continue;
    let parent = skillNode(f.skill);
    const parts = f.path.slice(parent.path.length + 1).split('/');
    parts.forEach((name, i) => {
      const last = i === parts.length - 1;
      const path = `${parent.path}/${name}`;
      let n = parent.children.find((c) => c.path === path);
      if (!n) {
        n = { name, path, kind: last ? 'file' : 'folder', skill: f.skill, depth: parent.depth + 1, children: [] };
        parent.children.push(n);
      }
      parent = n;
    });
  }
  const sort = (n: TreeNode): void => {
    n.children.sort((a, b) => Number(b.kind !== 'file') - Number(a.kind !== 'file') || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    n.children.forEach(sort);
  };
  sort(root);
  // サブエージェント・フックのディレクトリ(まだファイルがなくても出す。右クリックで作る場所)
  const extraRoot = (dir: string, kind: 'agents-root' | 'hooks-root' | 'rules-root' | 'prompts-root'): TreeNode => {
    const node: TreeNode = { name: shown(dir), path: dir, kind, skill: null, depth: 0, children: [] };
    for (const f of tree.files) {
      if (f.skill || !f.path.startsWith(`${dir}/`)) continue;
      node.children.push({ name: f.path.slice(dir.length + 1), path: f.path, kind: 'extra', skill: null, depth: 1, children: [] });
    }
    node.children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return node;
  };
  const instructions: TreeNode = { name: shown(tree.instructions), path: tree.instructions, kind: 'instructions', skill: null, depth: 0, children: [] };
  const agents = extraRoot(tree.agentsDir, 'agents-root');
  if (!tree.prefix) return [instructions, root, agents, extraRoot(tree.hooksDir, 'hooks-root')];
  instructions.missing = !tree.files.some((f) => f.path === tree.instructions);
  const roots = [instructions, extraRoot(tree.rulesDir!, 'rules-root'), extraRoot(tree.promptsDir!, 'prompts-root'), agents, root];
  const mark = (n: TreeNode): void => {
    n.children.forEach(mark);
    const files = filesUnder(n);
    n.readonly = files.length > 0 && !n.missing && files.every((p) => tree.readonly?.has(p));
  };
  roots.forEach(mark);
  return roots;
}

/**
 * 節の下のすべてのファイルのパス。
 *
 * @param n - 節
 * @returns ファイルのパス
 */
export function filesUnder(n: TreeNode): string[] {
  return n.kind === 'file' || n.kind === 'instructions' || n.kind === 'extra' ? [n.path] : n.children.flatMap(filesUnder);
}

/**
 * サブエージェント・フック・指示・プロンプトのディレクトリか。
 *
 * @param n - 節
 * @returns ディレクトリなら true
 */
function isDirRoot(n: TreeNode): boolean {
  return n.kind === 'agents-root' || n.kind === 'hooks-root' || n.kind === 'rules-root' || n.kind === 'prompts-root';
}

/**
 * 開閉できる節か。
 *
 * @param n - 節
 * @returns SKILL・サブエージェント・フックのディレクトリ、SKILL のフォルダ・SKILL の中のフォルダなら true
 */
function isFolder(n: TreeNode): boolean {
  return n.kind === 'root' || n.kind === 'skill' || n.kind === 'folder' || isDirRoot(n);
}

/**
 * AGENT 設定のファイルツリー。左クリックで開き、右クリック(メニューキー・Shift+F10)で場所に応じた操作のメニューを出す。
 * 操作は入力を受けて親へ伝えるだけで、API は親が呼ぶ。
 */
@Component({
  selector: 'app-config-tree',
  imports: [HelpButtonComponent, FormsModule, IconComponent],
  templateUrl: './config-tree.component.html',
  styleUrl: './config-tree.component.css',
  host: { '(document:pointerdown)': 'onOutside($event)' },
})
export class ConfigTreeComponent {
  readonly tree = input.required<AgentConfigTree>();
  /** 開いているファイルのパス */
  readonly open = input<string | null>(null);
  /** 未保存の変更(パス → 変更)。印と、削除したファイルの取り消し線に使う */
  readonly draft = input<ReadonlyMap<string, DraftChange>>(new Map());
  /** 名前の入力を確かめる関数(誤りの説明か null)。誤りは入力の中に出し、操作は親へ伝えない */
  readonly check = input<(a: TreeAction) => string | null>(() => null);
  readonly openFile = output<string>();
  readonly action = output<TreeAction>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly label = MENU_LABEL;
  readonly folder = isFolder;
  readonly roots = computed(() => buildTree(this.tree()));
  /** 開いているフォルダのパス(SKILL のディレクトリは最初から開く) */
  readonly expanded = signal(new Set<string>());
  /** キーボードの操作の対象(Tab で入る項目) */
  readonly focusPath = signal<string | null>(null);
  readonly menu = signal<{ node: TreeNode; items: MenuItem[]; x: number; y: number } | null>(null);
  readonly popup = signal<{
    node: TreeNode;
    type: 'new-skill' | 'new-subagent' | 'new-hook' | 'new-rule' | 'new-prompt' | 'new-file' | 'rename';
    x: number;
    y: number;
  } | null>(null);
  readonly popupError = signal('');
  nameInput = '';
  descInput = '';

  /** 開いているフォルダの中だけを並べた項目 */
  readonly visible = computed(() => {
    const out: TreeNode[] = [];
    const walk = (ns: TreeNode[]): void => {
      for (const n of ns) {
        out.push(n);
        if (this.expanded().has(n.path)) walk(n.children);
      }
    };
    walk(this.roots());
    return out;
  });

  /** Tab で入る項目(対象が見えていなければ最初の項目) */
  readonly tabPath = computed(() => {
    const f = this.focusPath();
    const list = this.visible();
    return list.some((n) => n.path === f) ? f : list[0]?.path;
  });

  constructor() {
    effect(() => {
      const t = this.tree();
      untracked(() => this.expanded.update((s) => new Set([...s, t.skillsDir, t.agentsDir, t.hooksDir, ...(t.prefix ? [t.rulesDir!, t.promptsDir!] : [])])));
    });
    // 開いたファイルの上のフォルダを開き、そのファイルをキーボードの対象にする
    effect(() => {
      const p = this.open();
      if (!p) return;
      untracked(() => {
        const parts = p.split('/');
        const up = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('/'));
        this.expanded.update((s) => new Set([...s, ...up]));
        this.focusPath.set(p);
      });
    });
  }

  /**
   * 節に添える説明(SKILL のフォルダは説明)。
   *
   * @param n - 節
   * @returns 説明。なければ null
   */
  hint(n: TreeNode): string | null {
    return n.kind === 'skill' ? (this.tree().skills.find((s) => s.name === n.skill)?.description ?? null) : null;
  }

  /**
   * 節の下のファイルがすべて削除されているか(削除したファイルは取り消し線で出し、開かない)。
   *
   * @param n - 節
   * @returns すべて削除なら true
   */
  isDeleted(n: TreeNode): boolean {
    const files = filesUnder(n);
    return files.length > 0 && files.every((p) => this.draft().get(p)?.kind === 'deleted');
  }

  /**
   * 節に付ける変更の印。ファイルはそのファイルの変更、フォルダは削除か、中にある変更。
   *
   * @param n - 節
   * @returns 印(変更がなければ null)
   */
  mark(n: TreeNode): TreeMark | null {
    if (n.kind === 'file' || n.kind === 'instructions' || n.kind === 'extra') {
      const c = this.draft().get(n.path);
      if (!c) return null;
      const label = c.kind === 'renamed' ? `${c.from} から名前を変更` : MARK_LABEL[c.kind];
      return { kind: c.kind, letter: MARK_LETTER[c.kind], label };
    }
    if (n.kind === 'root' || isDirRoot(n)) return null;
    if (this.isDeleted(n)) return { kind: 'deleted', letter: MARK_LETTER.deleted, label: MARK_LABEL.deleted };
    return filesUnder(n).some((p) => this.draft().has(p)) ? { kind: 'inside', letter: '●', label: '中に未保存の変更があります' } : null;
  }

  /**
   * 左クリック・Enter: ファイルなら開き、フォルダなら開閉する。削除したファイルは開かない。
   *
   * @param n - 節
   */
  activate(n: TreeNode): void {
    this.focusPath.set(n.path);
    if (isFolder(n)) this.toggle(n);
    else if (!this.isDeleted(n) && !n.missing) this.openFile.emit(n.path);
  }

  private toggle(n: TreeNode, open = !this.expanded().has(n.path)): void {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (open) next.add(n.path);
      else next.delete(n.path);
      return next;
    });
  }

  /**
   * ツリーのキーボード操作(↑↓ 移動・→← 開閉・Enter 開く・メニューキー / Shift+F10 メニュー)。
   *
   * @param e - キーの入力
   * @param n - 節
   */
  onKey(e: KeyboardEvent, n: TreeNode): void {
    const list = this.visible();
    const i = list.findIndex((x) => x.path === n.path);
    const move = (to: TreeNode | undefined): void => {
      if (!to) return;
      e.preventDefault();
      this.focusPath.set(to.path);
      this.focusItem(to.path);
    };
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      this.showMenu(n, r.left + 16, r.bottom);
    } else if (e.key === 'ArrowDown') move(list[i + 1]);
    else if (e.key === 'ArrowUp') move(list[i - 1]);
    else if (e.key === 'ArrowRight' && isFolder(n)) {
      e.preventDefault();
      if (!this.expanded().has(n.path)) this.toggle(n, true);
      else move(n.children[0]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (isFolder(n) && this.expanded().has(n.path)) this.toggle(n, false);
      else move(list.find((x) => x.children.includes(n)));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.activate(n);
    }
  }

  /**
   * 右クリックのメニューを出す。
   *
   * @param e - マウスの操作
   * @param n - 節
   */
  onContextMenu(e: MouseEvent, n: TreeNode): void {
    e.preventDefault();
    this.focusPath.set(n.path);
    this.showMenu(n, e.clientX, e.clientY);
  }

  /**
   * 節で使える操作。指示ファイルと SKILL.md には出さない。
   *
   * @param n - 節
   * @returns 操作
   */
  menuItems(n: TreeNode): MenuItem[] {
    if (n.kind !== 'root' && !isDirRoot(n) && this.isDeleted(n)) return ['undelete'];
    const knowledge = !!this.tree().prefix;
    if (n.missing) return ['new-instructions'];
    // ナレッジのフォルダのものは変えられない(ディレクトリには加えられる)
    if (n.readonly && (n.kind === 'extra' || n.kind === 'file' || n.kind === 'instructions')) return [];
    if (n.readonly && (n.kind === 'skill' || n.kind === 'folder')) return ['new-file'];
    switch (n.kind) {
      case 'root':
        return knowledge ? ['new-skill', 'import'] : ['new-skill', 'import', 'export-all'];
      case 'rules-root':
        return ['new-rule'];
      case 'prompts-root':
        return ['new-prompt'];
      case 'agents-root':
        return ['new-subagent'];
      case 'hooks-root':
        return ['new-hook'];
      case 'extra':
        return ['rename', 'delete'];
      case 'skill':
        return this.isSaved(n) && !knowledge ? ['new-file', 'rename', 'delete', 'export'] : ['new-file', 'rename', 'delete'];
      case 'folder':
        return ['new-file', 'rename', 'delete'];
      case 'file':
        return n.depth === 2 && n.name === 'SKILL.md' ? [] : ['rename', 'delete'];
      default:
        return [];
    }
  }

  /**
   * SKILL が保存済みにあるか(保存していない新しい SKILL は、zip で書き出せない)。
   *
   * @param n - SKILL の節
   * @returns 保存済みのファイルが 1 つでもあれば true
   */
  private isSaved(n: TreeNode): boolean {
    return filesUnder(n).some((p) => {
      const kind = this.draft().get(p)?.kind;
      return kind === undefined || kind === 'modified';
    });
  }

  private showMenu(n: TreeNode, x: number, y: number): void {
    this.popup.set(null);
    const items = this.menuItems(n);
    if (!items.length) {
      this.menu.set(null);
      return;
    }
    this.menu.set({ node: n, items, x, y: inView(y, MENU_HEIGHT) });
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.context-menu [role="menuitem"]')?.focus(), { injector: this.injector });
  }

  /**
   * メニューのキーボード操作(↑↓ 移動・Esc / Tab 閉じる)。
   *
   * @param e - キーの入力
   */
  onMenuKey(e: KeyboardEvent): void {
    const items = [...this.host.nativeElement.querySelectorAll<HTMLElement>('.context-menu [role="menuitem"]')];
    const i = items.indexOf(e.target as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      this.closeMenu(true);
    }
  }

  /**
   * メニューの項目を選ぶ。削除はすぐ親へ伝え、ほかは名前の入力を出す。
   *
   * @param item - 操作
   */
  choose(item: MenuItem): void {
    const m = this.menu() as NonNullable<ReturnType<typeof this.menu>>;
    this.menu.set(null);
    if (item === 'new-instructions') {
      this.action.emit({ type: 'create-instructions' });
      this.focusItem(m.node.path);
      return;
    }
    if (item === 'delete' || item === 'undelete') {
      this.action.emit({ type: item, node: m.node, files: filesUnder(m.node) });
      this.focusItem(m.node.path);
      return;
    }
    if (item === 'import' || item === 'export-all' || item === 'export') {
      this.action.emit(item === 'import' ? { type: 'import', x: m.x, y: m.y } : { type: 'export', skill: item === 'export' ? m.node.skill : null });
      this.focusItem(m.node.path);
      return;
    }
    this.popupError.set('');
    this.nameInput = item === 'rename' ? m.node.name : '';
    this.descInput = '';
    this.popup.set({ node: m.node, type: item, x: m.x, y: inView(m.y, POPUP_HEIGHT) });
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('.context-popup input')?.select(), { injector: this.injector });
  }

  /** 名前の入力を確定する(空・変わらない名前は何もしない)。誤りがあれば入力の中に出して閉じない */
  submit(): void {
    const p = this.popup() as NonNullable<ReturnType<typeof this.popup>>;
    const name = this.nameInput.trim().replace(/^\/+|\/+$/g, '');
    let action: TreeAction | null = null;
    if (name) {
      if (p.type === 'new-skill') action = { type: 'create-skill', name, description: this.descInput.trim() };
      else if (p.type === 'new-subagent' || p.type === 'new-hook')
        action = { type: 'create-extra', kind: p.type === 'new-subagent' ? 'agent' : 'hook', name, description: this.descInput.trim() };
      else if (p.type === 'new-rule' || p.type === 'new-prompt')
        action = { type: 'create-extra', kind: p.type === 'new-rule' ? 'rule' : 'prompt', name, description: this.descInput.trim() };
      else if (p.type === 'new-file') action = { type: 'create-file', path: `${p.node.path}/${name}` };
      else if (name !== p.node.name) action = { type: 'rename', from: p.node.path, to: `${p.node.path.slice(0, -p.node.name.length)}${name}` };
    }
    const error = action && this.check()(action);
    if (error) {
      this.popupError.set(error);
      return;
    }
    this.popupError.set('');
    this.popup.set(null);
    this.focusItem(p.node.path);
    if (action) this.action.emit(action);
  }

  /** 名前の入力を取り消す */
  cancel(): void {
    const p = this.popup();
    this.popupError.set('');
    this.popup.set(null);
    if (p) this.focusItem(p.node.path);
  }

  /**
   * メニュー・入力の外を押したら閉じる。
   *
   * @param e - ポインタの操作
   */
  onOutside(e: Event): void {
    const t = e.target as Node;
    if (this.menu() && !this.host.nativeElement.querySelector('.context-menu')?.contains(t)) this.closeMenu(false);
    if (this.popup() && !this.host.nativeElement.querySelector('.context-popup')?.contains(t)) {
      this.popupError.set('');
      this.popup.set(null);
    }
  }

  private closeMenu(refocus: boolean): void {
    const m = this.menu();
    this.menu.set(null);
    if (refocus && m) this.focusItem(m.node.path);
  }

  private focusItem(path: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[role="treeitem"][data-path="${CSS.escape(path)}"]`)?.focus(), {
      injector: this.injector,
    });
  }
}
