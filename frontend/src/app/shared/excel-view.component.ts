import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, input, linkedSignal, signal, viewChild } from '@angular/core';
import { AppUrlPipe } from '../core/base-path';
import type { SheetImage, SheetView } from '../core/models';
import { buildGrid, COL_HEAD_HEIGHT, ROW_HEAD_WIDTH } from './excel-grid';
import { cellMap, copyData, findCells, move, selectionRect, type Match, type Pos, type Rect, type Selection } from './excel-selection';
import { ExcelShapeComponent } from './excel-shape.component';

/**
 * シートの指定を、シートの並びでの位置に変換する。
 *
 * @param sheets - ブックのシート
 * @param sheet - シートの指定(シート名、または 1 始まりの番号)。未指定は null
 * @returns シートの位置(0 始まり)。該当なし・未指定は先頭(0)
 */
export function sheetIndex(sheets: SheetView[], sheet: string | null): number {
  if (!sheet) return 0;
  const byName = sheets.findIndex((s) => s.name === sheet);
  if (byName >= 0) return byName;
  if (/^\d+$/.test(sheet)) {
    const n = Number(sheet) - 1;
    if (n >= 0 && n < sheets.length) return n;
  }
  return 0;
}

/**
 * Excel のシートを、列幅・行の高さ・非表示・結合・書式を反映した表として表示する(参照専用)。
 * 画像と図形は表と同じ大きさのレイヤに、ファイルで配置されたセル位置と大きさで重ねる。
 * Excel と同じように、マウスとキーボードでセルを選択してコピーでき、シート内を検索できる。
 */
@Component({
  selector: 'app-excel-view',
  imports: [AppUrlPipe, ExcelShapeComponent],
  templateUrl: './excel-view.component.html',
  styleUrl: './excel-view.component.css',
  host: {
    '(document:pointerup)': 'release()',
    '(document:copy)': 'copy($event)',
    '(document:click)': 'closeMenu()',
    '(document:keydown.escape)': 'onEscape()',
    '(window:resize)': 'closeMenu()',
  },
})
export class ExcelViewComponent {
  readonly sheets = input<SheetView[]>([]);
  /** 最初に表示するシート(1 始まりの番号またはシート名。原本のフロントマター sheet) */
  readonly initialSheet = input<string | null>(null);
  /** 表示中のシート。sheets / initialSheet が変わると指定シートに戻る */
  readonly active = linkedSignal(() => sheetIndex(this.sheets(), this.initialSheet()));
  readonly current = computed(() => this.sheets()[Math.min(this.active(), this.sheets().length - 1)]);
  readonly grid = computed(() => buildGrid(this.current()));
  /** 読み込みに失敗した画像(シート番号:画像番号)。sheets が変わると空に戻る */
  readonly failed = linkedSignal<SheetView[], Set<string>>({ source: this.sheets, computation: () => new Set() });
  readonly headWidth = ROW_HEAD_WIDTH;
  readonly headHeight = COL_HEAD_HEIGHT;

  private readonly wrap = viewChild<ElementRef<HTMLElement>>('wrap');
  private readonly injector = inject(Injector);
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private readonly menuBox = viewChild<ElementRef<HTMLElement>>('menuBox');
  readonly map = computed(() => cellMap(this.grid()));
  /** 選択。シートを開くと左上のセルを選ぶ */
  readonly selection = linkedSignal<SheetView | undefined, Selection>({
    source: this.current,
    computation: () => ({ anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 } }),
  });
  /** 列と行の境目の位置(px) */
  private readonly offsets = computed(() => {
    const sum = (sizes: number[]): number[] => sizes.reduce((list, v) => [...list, list[list.length - 1] + v], [0]);
    return { x: sum(this.grid().cols.map((c) => c.width)), y: sum(this.grid().rows.map((r) => r.height)) };
  });
  /** 選択の範囲と起点のセル。表にセルがなければ null */
  readonly selected = computed(() => {
    const map = this.map();
    const sel = this.selection();
    const cell = map.at[sel.anchor.r]?.[sel.anchor.c];
    if (!cell) return null;
    const rect = selectionRect(map, sel);
    const active = map.spans.get(cell)!;
    const box = this.boxOf(rect);
    const inner = this.boxOf(active);
    // 起点のセルを除いた部分に色を付ける
    const tints = [
      { left: box.left, top: box.top, width: box.width, height: inner.top - box.top },
      { left: box.left, top: inner.top + inner.height, width: box.width, height: box.top + box.height - inner.top - inner.height },
      { left: box.left, top: inner.top, width: inner.left - box.left, height: inner.height },
      { left: inner.left + inner.width, top: inner.top, width: box.left + box.width - inner.left - inner.width, height: inner.height },
    ].filter((t) => t.width > 0 && t.height > 0);
    const address = `${this.grid().cols[active.left].letter}${this.grid().rows[active.top].label}`;
    return { rect, box, active: inner, tints, address };
  });

  /** 右クリックのメニューの位置。閉じているときは null */
  readonly menu = signal<{ top: number; left: number } | null>(null);
  /** コピーしたことの表示。選択を変えると消える */
  readonly copied = linkedSignal({ source: this.selection, computation: () => false });
  readonly query = signal('');
  /** 検索を始めたシート */
  private readonly searchStart = signal(0);
  readonly matches = computed(() => findCells(this.sheets(), this.query(), this.searchStart()));
  readonly matchIndex = signal(0);

  /**
   * 範囲の位置と大きさを計算する。
   *
   * @param rect - 範囲
   * @returns 位置と大きさ(px。見出しを含む表の左上から)
   */
  private boxOf(rect: Rect): { left: number; top: number; width: number; height: number } {
    const { x, y } = this.offsets();
    return {
      left: ROW_HEAD_WIDTH + x[rect.left],
      top: COL_HEAD_HEIGHT + y[rect.top],
      width: x[rect.right + 1] - x[rect.left],
      height: y[rect.bottom + 1] - y[rect.top],
    };
  }

  /**
   * 押された要素のセルや見出しを、格子の位置にする。
   *
   * @param target - 押された要素
   * @returns 位置。セルでも見出しでもなければ null
   */
  private hit(target: EventTarget | null): { pos: Pos; rows?: true; cols?: true } | null {
    const el = (target as HTMLElement).closest<HTMLElement>('[data-cell],[data-row],[data-col],.corner');
    if (!el) return null;
    const grid = this.grid();
    if (el.classList.contains('corner')) return { pos: { r: 0, c: 0 }, rows: true, cols: true };
    if (el.dataset['row'] !== undefined) return { pos: { r: Number(el.dataset['row']), c: 0 }, rows: true };
    if (el.dataset['col'] !== undefined) return { pos: { r: 0, c: Number(el.dataset['col']) }, cols: true };
    const [row, col] = el.dataset['cell']!.split(':').map(Number);
    const r = grid.rows.findIndex((x) => x.index === row);
    const c = grid.cols.findIndex((x) => x.index === col);
    return { pos: { r, c } };
  }

  private dragging: { rows?: true; cols?: true } | null = null;

  /**
   * 押したセルを選ぶ。Shift を押していれば、起点からそこまでを選ぶ。
   *
   * @param event - 操作のイベント
   */
  press(event: MouseEvent): void {
    // Mac の Control+クリックは右クリックと同じ。選択は変えず、メニューに任せる
    if (event.ctrlKey && navigator.platform.startsWith('Mac')) return;
    const hit = event.button === 0 ? this.hit(event.target) : null;
    if (!hit) return;
    // 文字の選択ではなく、セルの選択にする。ほかで選んだ文字が残ると、コピーがそちらになる
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    this.wrap()!.nativeElement.focus({ preventScroll: true });
    this.dragging = { rows: hit.rows, cols: hit.cols };
    const anchor = event.shiftKey ? this.selection().anchor : hit.pos;
    this.selection.set({ anchor, focus: this.extend(hit.pos) });
  }

  /**
   * ドラッグしている間、範囲を広げる。
   *
   * @param event - 操作のイベント
   */
  drag(event: MouseEvent): void {
    if (!this.dragging || !(event.buttons & 1)) return;
    const hit = this.hit(event.target);
    if (hit) this.selection.update((s) => ({ anchor: s.anchor, focus: this.extend(hit.pos) }));
  }

  /**
   * 行番号・列名を選んでいるときは、行・列の端まで広げる。
   *
   * @param pos - 指している位置
   * @returns 選択の端の位置
   */
  private extend(pos: Pos): Pos {
    const grid = this.grid();
    return { r: this.dragging?.cols ? grid.rows.length - 1 : pos.r, c: this.dragging?.rows ? grid.cols.length - 1 : pos.c };
  }

  /**
   * 矢印・Enter・Tab でセルを移り、Shift+矢印で範囲を広げる。
   *
   * @param event - 操作のイベント
   */
  key(event: KeyboardEvent): void {
    const mod = event.ctrlKey || event.metaKey;
    const map = this.map();
    if (mod && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.searchBox()!.nativeElement.select();
      return;
    }
    if (!this.selected()) return;
    if (mod && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      this.selection.set({ anchor: { r: 0, c: 0 }, focus: { r: map.at.length - 1, c: map.at[0].length - 1 } });
      return;
    }
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      Enter: [event.shiftKey ? -1 : 1, 0],
      Tab: [0, event.shiftKey ? -1 : 1],
    };
    const step = mod ? undefined : steps[event.key];
    if (!step) return;
    const sel = this.selection();
    const expand = event.shiftKey && event.key.startsWith('Arrow');
    const from = expand ? sel.focus : sel.anchor;
    const to = move(map, from, ...step);
    // 端の Tab は、次の部品へ移れるようにする
    if (event.key === 'Tab' && to === from) return;
    event.preventDefault();
    this.selection.set(expand ? { anchor: sel.anchor, focus: to } : { anchor: to, focus: to });
    this.reveal(to);
  }

  constructor() {
    // 表や画面がスクロールしたら、メニューを閉じる
    const close = (): void => this.closeMenu();
    document.addEventListener('scroll', close, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', close, true));
  }

  /**
   * 表を操作しているときのコピーは、選択範囲をクリップボードに入れる。
   * ブラウザによってはコピーのイベントが表の要素に届かないため、document で受ける。
   *
   * @param event - コピーのイベント
   */
  copy(event: ClipboardEvent): void {
    // シートがないときは表もない
    if (!this.wrap()) return;
    const selected = this.selected();
    if (!selected || !this.wrap()!.nativeElement.contains(document.activeElement)) return;
    const data = copyData(this.map(), selected.rect);
    event.clipboardData!.setData('text/plain', data.text);
    event.clipboardData!.setData('text/html', data.html);
    event.preventDefault();
    this.copied.set(true);
  }

  /** ボタンやメニューから、選択範囲をコピーする(HTTP で配信していても使える方法) */
  copySelection(): void {
    this.closeMenu();
    this.wrap()!.nativeElement.focus({ preventScroll: true });
    document.execCommand('copy');
  }

  /**
   * 右クリックで「コピー」のメニューを出す。選択の外のセルを押したら、そのセルを選ぶ。
   *
   * @param event - 操作のイベント
   */
  openMenu(event: MouseEvent): void {
    const selected = this.selected();
    if (!selected) return;
    event.preventDefault();
    const hit = this.hit(event.target);
    if (hit) {
      const { top, bottom, left, right } = selected.rect;
      // 列名は列全体、行番号は行全体(左上の角はシート全体)が選ばれているときだけ、選択の中とみなす
      const map = this.map();
      const rowsIn = hit.cols ? top === 0 && bottom === map.at.length - 1 : hit.pos.r >= top && hit.pos.r <= bottom;
      const colsIn = hit.rows ? left === 0 && right === map.at[0].length - 1 : hit.pos.c >= left && hit.pos.c <= right;
      const inside = rowsIn && colsIn;
      if (!inside) {
        this.dragging = { rows: hit.rows, cols: hit.cols };
        this.selection.set({ anchor: hit.pos, focus: this.extend(hit.pos) });
        this.dragging = null;
      }
    }
    this.wrap()!.nativeElement.focus({ preventScroll: true });
    this.menu.set({ top: event.clientY, left: event.clientX });
    // キーボードからも操作できるようにメニューへ移り、画面の外にはみ出さない位置にする
    afterNextRender(() => this.placeMenu(), { injector: this.injector });
  }

  /** 開いたメニューを画面の中に収めて、「コピー」にフォーカスする */
  private placeMenu(): void {
    const el = this.menuBox()?.nativeElement;
    const at = this.menu();
    if (!el || !at) return;
    const { width, height } = el.getBoundingClientRect();
    this.menu.set({ top: Math.max(0, Math.min(at.top, window.innerHeight - height - 4)), left: Math.max(0, Math.min(at.left, window.innerWidth - width - 4)) });
    el.querySelector('button')!.focus({ preventScroll: true });
  }

  /** Escape で閉じる。メニューにいたときは表へ戻る */
  onEscape(): void {
    if (this.menuBox()?.nativeElement.contains(document.activeElement)) this.wrap()!.nativeElement.focus({ preventScroll: true });
    this.closeMenu();
  }

  /** 右クリックのメニューを閉じる */
  closeMenu(): void {
    this.menu.set(null);
  }

  /**
   * 検索する文字を変えて、最初の一致を選ぶ。
   *
   * @param query - 探す文字
   */
  search(query: string): void {
    this.searchStart.set(this.active());
    this.query.set(query);
    this.matchIndex.set(0);
    this.show(this.matches()[0]);
  }

  /**
   * 次(step が負なら前)の一致を選ぶ。
   *
   * @param step - 進める数(1 か -1)
   */
  next(step: number): void {
    const count = this.matches().length;
    if (!count) return;
    this.matchIndex.update((i) => (i + step + count) % count);
    this.show(this.matches()[this.matchIndex()]);
  }

  /** ドラッグを終える */
  release(): void {
    this.dragging = null;
  }

  /**
   * 検索欄のキー操作。Enter で次、Shift+Enter で前、Esc で表に戻る。
   *
   * @param event - キー操作のイベント
   */
  searchKey(event: KeyboardEvent): void {
    // 日本語入力の変換を確定する Enter や、取り消す Esc は扱わない
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.next(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      this.wrap()!.nativeElement.focus({ preventScroll: true });
    }
  }

  /**
   * 一致したセルのシートを開いて選ぶ。
   *
   * @param match - 一致。なければ何もしない
   */
  private show(match: Match | undefined): void {
    if (!match) return;
    this.active.set(match.sheet);
    const grid = this.grid();
    const r = grid.rows.findIndex((x) => x.index === match.row);
    const c = grid.cols.findIndex((x) => x.index === match.col);
    this.selection.set({ anchor: { r, c }, focus: { r, c } });
    // 別のシートを開いた直後は前のシートの大きさのままのため、描き直してからスクロールする
    afterNextRender(() => this.reveal({ r, c }), { injector: this.injector });
  }

  /**
   * セルが見える位置までスクロールする。
   *
   * @param pos - セルの位置
   */
  private reveal(pos: Pos): void {
    const wrap = this.wrap()!.nativeElement;
    const box = this.boxOf(this.map().spans.get(this.map().at[pos.r][pos.c])!);
    const adjust = (start: number, size: number, scroll: number, view: number, head: number): number => {
      if (start - head < scroll) return start - head;
      return start + size > scroll + view ? Math.min(start + size - view, start - head) : scroll;
    };
    wrap.scrollTop = adjust(box.top, box.height, wrap.scrollTop, wrap.clientHeight, COL_HEAD_HEIGHT);
    wrap.scrollLeft = adjust(box.left, box.width, wrap.scrollLeft, wrap.clientWidth, ROW_HEAD_WIDTH);
  }

  imageKey(img: SheetImage): string {
    return `${this.active()}:${img.index}`;
  }

  markFailed(img: SheetImage): void {
    this.failed.update((s) => new Set(s).add(this.imageKey(img)));
  }
}
