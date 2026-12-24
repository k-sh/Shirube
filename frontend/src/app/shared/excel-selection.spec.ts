import { TestBed } from '@angular/core/testing';
import type { SheetView } from '../core/models';
import { makeSheet } from '../testing-sheet';
import { buildGrid } from './excel-grid';
import { cellMap, copyData, findCells, move, selectionRect } from './excel-selection';
import { ExcelShapeComponent } from './excel-shape.component';
import { ExcelViewComponent } from './excel-view.component';

const rows = [
  ['a', 'b', 'c'],
  ['結合', '', 'f'],
  ['g', 'h\n"i"', '<x>'],
];
const sheet = (extra: Partial<SheetView> = {}): SheetView => makeSheet('S', rows, { merges: [{ row: 1, col: 0, rowSpan: 1, colSpan: 2 }], ...extra });

describe('excel-selection', () => {
  const map = cellMap(buildGrid(sheet()));

  it('結合に掛かる選択は結合全体まで広げ、移動は結合を 1 つのセルとして越える', () => {
    expect(selectionRect(map, { anchor: { r: 0, c: 1 }, focus: { r: 1, c: 1 } })).toEqual({ top: 0, left: 0, bottom: 1, right: 1 });
    expect(move(map, { r: 1, c: 0 }, 0, 1)).toEqual({ r: 1, c: 2 });
    expect(move(map, { r: 1, c: 2 }, 0, -1)).toEqual({ r: 1, c: 1 });
    expect(move(map, { r: 1, c: 1 }, 1, 0)).toEqual({ r: 2, c: 1 });
    expect(move(map, { r: 1, c: 1 }, -1, 0)).toEqual({ r: 0, c: 1 });
    expect(move(map, { r: 0, c: 0 }, -1, 0)).toEqual({ r: 0, c: 0 });
  });

  it('コピー: タブ区切りと HTML(結合・改行・引用符・記号)', () => {
    const data = copyData(map, { top: 1, left: 0, bottom: 2, right: 2 });
    expect(data.text).toBe('結合\t\tf\ng\t"h\n""i"""\t<x>');
    expect(data.html).toContain('<td colspan="2" style="">結合</td>');
    expect(data.html).toContain('h<br style="mso-data-placement:same-cell">&quot;i&quot;');
    expect(data.html).toContain('<table><col width="64"><col width="64"><col width="64"><tr>');
    expect(data.html).toContain('&lt;x&gt;');
    const rich = cellMap(buildGrid(sheet({ runs: { '0:0': [{ text: 'a', bold: true, color: '#ff0000', size: 22, underline: true }] } })));
    expect(copyData(rich, { top: 0, left: 0, bottom: 0, right: 0 }).html).toContain(
      '<span style="font-weight:bold;font-style:normal;text-decoration:underline;color:#ff0000;font-size:22pt">a</span>',
    );
  });

  it('検索: 開始シートから順に、非表示と結合で隠れたセルを除く', () => {
    const other = makeSheet('T', [['xAx', 'a']], { colWidths: [64, 0] });
    const hidden = makeSheet('U', [['a']], { rowHeights: [0] });
    expect(findCells([sheet(), other, hidden], 'A', 1)).toEqual([
      { sheet: 1, row: 0, col: 0 },
      { sheet: 0, row: 0, col: 0 },
    ]);
    expect(findCells([sheet()], '', 0)).toEqual([]);
    const merged = makeSheet('M', [['x', 'x']], { merges: [{ row: 0, col: 0, rowSpan: 1, colSpan: 2 }] });
    expect(findCells([merged], 'x', 0)).toHaveLength(1);
  });
});

describe('ExcelViewComponent の操作(要件 13)', () => {
  function create(sheets: SheetView[]) {
    const f = TestBed.createComponent(ExcelViewComponent);
    f.componentRef.setInput('sheets', sheets);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const c = f.componentInstance;
    const q = <T extends HTMLElement>(sel: string): T => el.querySelector<T>(sel)!;
    const address = (): string => {
      f.detectChanges();
      return q('[data-testid=sheet-address]').textContent!.trim();
    };
    const key = (k: string, extra: KeyboardEventInit = {}): KeyboardEvent => {
      const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra });
      q('[data-testid=sheet-grid]').dispatchEvent(e);
      return e;
    };
    const mouse = (target: string, type: string, extra: MouseEventInit = {}): void => {
      q(target).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, ...extra }));
    };
    return { f, el, c, q, address, key, mouse };
  }

  it('開くと A1 を選び、キーで移動・範囲の拡張・全選択をする', () => {
    const t = create([sheet()]);
    expect(t.address()).toBe('A1');
    t.key('ArrowRight');
    expect(t.address()).toBe('B1');
    t.key('Enter');
    expect(t.address()).toBe('A2');
    t.key('Enter', { shiftKey: true });
    t.key('Tab');
    expect(t.address()).toBe('C1');
    t.key('Tab', { shiftKey: true });
    t.key('ArrowDown', { shiftKey: true });
    t.key('ArrowRight', { shiftKey: true });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 1, right: 2 });
    expect(t.address()).toBe('B1');
    t.key('a', { ctrlKey: true });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    // 端の Tab と、ほかの修飾キーは、そのまま通す
    t.key('ArrowLeft');
    expect(t.key('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(t.key('ArrowDown', { metaKey: true }).defaultPrevented).toBe(false);
    expect(t.key('x').defaultPrevented).toBe(false);
    t.f.detectChanges();
    expect(t.el.querySelector('th.col-head.selected')!.textContent).toBe('A');
  });

  it('クリック・Shift+クリック・ドラッグ・見出しで選ぶ', () => {
    const t = create([sheet()]);
    t.mouse('td[data-cell="2:1"]', 'mousedown');
    expect(t.address()).toBe('B3');
    t.mouse('td[data-cell="0:0"]', 'mousedown', { shiftKey: true });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 1 });
    t.mouse('td[data-cell="0:0"]', 'mousedown');
    t.mouse('td[data-cell="2:2"]', 'pointerover');
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    // ボタンを離した後は広げない
    t.mouse('td[data-cell="0:0"]', 'pointerover', { buttons: 0 });
    expect(t.c.selected()!.rect.bottom).toBe(2);
    t.mouse('.sheet-table colgroup', 'mouseover');
    t.mouse('th[data-col="1"]', 'mousedown');
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 1 });
    t.mouse('th[data-row="2"]', 'mousedown');
    expect(t.c.selected()!.rect).toEqual({ top: 2, left: 0, bottom: 2, right: 2 });
    t.mouse('th.corner', 'mousedown');
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    t.mouse('th[data-col="1"]', 'mousedown', { button: 2 });
    expect(t.c.selected()!.rect.right).toBe(2);
    t.mouse('.sheet-table colgroup', 'mousedown');
  });

  it('コピーでクリップボードに入れる', () => {
    const t = create([sheet()]);
    const data = new Map<string, string>();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData: (k: string, v: string) => data.set(k, v) } });
    document.body.appendChild(t.f.nativeElement);
    // 表を操作していないときは、ブラウザのコピーのままにする
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    t.q('[data-testid=sheet-grid]').focus();
    // ブラウザによっては body に届く
    document.body.dispatchEvent(event);
    t.f.detectChanges();
    expect(t.q('[data-testid=sheet-copied]').textContent).toBe('コピーしました');
    expect(data.get('text/plain')).toBe('a');
    expect(data.get('text/html')).toContain('<table>');
    expect(event.defaultPrevented).toBe(true);
    t.f.nativeElement.remove();
  });

  it('メニューは開くと「コピー」に移り、Escape で表へ戻る。シートがないブックのコピーは何もしない', async () => {
    const t = create([sheet()]);
    document.body.appendChild(t.f.nativeElement);
    t.mouse('td[data-cell="0:0"]', 'contextmenu', { button: 2, clientX: 5000, clientY: 5000 });
    t.f.detectChanges();
    await t.f.whenStable();
    expect(document.activeElement!.getAttribute('role')).toBe('menuitem');
    expect(t.c.menu()).toEqual({ top: window.innerHeight - 4, left: window.innerWidth - 4 });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(t.q('[data-testid=sheet-grid]'));
    t.f.nativeElement.remove();
    const none = create([]);
    const event = new Event('copy', { bubbles: true, cancelable: true });
    none.f.nativeElement.dispatchEvent(event);
    expect(() => none.c.copy(event as ClipboardEvent)).not.toThrow();
  });

  it('コピーのボタンと、右クリックのメニュー', () => {
    const t = create([sheet()]);
    const exec = vi.fn(() => true);
    document.execCommand = exec;
    t.q('[data-testid=sheet-copy]').click();
    expect(exec).toHaveBeenLastCalledWith('copy');
    const menu = () => t.f.nativeElement.querySelector('[data-testid=sheet-menu]') as HTMLElement | null;
    // 選択の外を右クリックすると、そのセルを選んでメニューを出す
    t.mouse('td[data-cell="2:2"]', 'contextmenu', { button: 2 });
    expect(t.address()).toBe('C3');
    menu()!.querySelector('button')!.click();
    t.f.detectChanges();
    expect(exec).toHaveBeenCalledTimes(2);
    expect(menu()).toBeNull();
    // 選択の中を右クリックしたときは、選択を変えない
    t.mouse('th.corner', 'mousedown');
    t.mouse('td[data-cell="2:2"]', 'contextmenu', { button: 2 });
    t.mouse('th[data-row="1"]', 'contextmenu', { button: 2 });
    t.mouse('th[data-col="1"]', 'contextmenu', { button: 2 });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    for (const close of [
      () => document.body.click(),
      () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
      () => window.dispatchEvent(new Event('resize')),
      () => document.body.dispatchEvent(new Event('scroll')),
    ]) {
      t.mouse('.sheet-canvas', 'contextmenu');
      t.f.detectChanges();
      expect(menu()).not.toBeNull();
      close();
      t.f.detectChanges();
      expect(menu()).toBeNull();
    }
    // 列名・行番号・角は、その全体が選ばれていなければ選び直す
    t.mouse('td[data-cell="2:2"]', 'mousedown');
    t.mouse('th[data-col="2"]', 'contextmenu', { button: 2 });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 2, bottom: 2, right: 2 });
    t.mouse('th[data-row="2"]', 'contextmenu', { button: 2 });
    expect(t.c.selected()!.rect).toEqual({ top: 2, left: 0, bottom: 2, right: 2 });
    t.mouse('th.corner', 'contextmenu', { button: 2 });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    // Mac の Control+クリックは選択を変えない
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    t.mouse('td[data-cell="0:0"]', 'mousedown', { ctrlKey: true });
    expect(t.c.selected()!.rect).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    platform.mockRestore();
    const empty = create([makeSheet('E', [])]);
    empty.mouse('.sheet-canvas', 'contextmenu');
    expect(empty.f.nativeElement.querySelector('[data-testid=sheet-menu]')).toBeNull();
  });

  it('検索: 一致を選び、前後へ移り、別のシートも開く', () => {
    const t = create([sheet(), makeSheet('T', [['', 'zz', 'a']])]);
    const box = t.q<HTMLInputElement>('[data-testid=sheet-search]');
    const type = (value: string): void => {
      box.value = value;
      box.dispatchEvent(new Event('input'));
    };
    expect(t.key('f', { metaKey: true }).defaultPrevented).toBe(true);
    type('a');
    expect(t.address()).toBe('A1');
    const enter = (shiftKey: boolean): void => {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true }));
    };
    enter(false);
    expect(t.address()).toBe('C1');
    expect(t.c.active()).toBe(1);
    enter(true);
    expect(t.address()).toBe('A1');
    expect(t.c.active()).toBe(0);
    expect(t.q('[data-testid=sheet-matches]').textContent).toContain('1 / 2 件');
    type('どこにもない');
    t.c.next(1);
    t.f.detectChanges();
    expect(t.q('[data-testid=sheet-matches]').textContent).toContain('見つかりません');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });

  it('変換の確定の Enter は扱わず、離した後はドラッグを続けない。別のシートの一致は描き直してからスクロールする', async () => {
    const t = create([sheet(), makeSheet('T', [['zz']])]);
    const box = t.q<HTMLInputElement>('[data-testid=sheet-search]');
    box.value = 'zz';
    box.dispatchEvent(new Event('input'));
    await t.f.whenStable();
    expect(t.c.active()).toBe(1);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    expect(t.c.matchIndex()).toBe(0);
    t.c.active.set(0);
    t.f.detectChanges();
    t.mouse('td[data-cell="0:0"]', 'mousedown');
    document.dispatchEvent(new Event('pointerup'));
    t.mouse('td[data-cell="2:2"]', 'pointerover');
    expect(t.c.selected()!.rect.bottom).toBe(0);
  });

  it('空のシートでは、選択とコピーをしない', () => {
    const t = create([makeSheet('E', [])]);
    expect(t.address()).toBe('');
    t.key('ArrowRight');
    const event = new Event('copy', { bubbles: true, cancelable: true });
    t.q('[data-testid=sheet-grid]').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('一部の書式、条件付き書式の印、選択範囲内で中央、図形、印刷範囲の番地', () => {
    const t = create([
      makeSheet(
        'P',
        [
          ['題', '', ''],
          ['10', '20', 'rich'],
        ],
        {
          firstRow: 1,
          firstCol: 1,
          printArea: true,
          styles: [
            { across: true, hAlign: 'center' },
            { strike: true, size: 22 },
          ],
          styleIds: [
            [0, 0, 0],
            [-1, -1, 1],
          ],
          runs: { '1:2': [{ text: 'ri' }, { text: 'ch', strike: true, italic: true }] },
          marks: { '1:0': { bar: { ratio: 0.5, color: '#00ff00' }, icon: { char: '↑', color: '#00ff00' } }, '1:1': { hideValue: true } },
          shapes: [{ kind: 'rect', left: 0, top: 0, width: 10, height: 10 }],
        },
      ),
    ]);
    expect(t.address()).toBe('B2');
    expect(t.q('td[data-cell="0:0"] .xl-centered')).not.toBeNull();
    expect(t.q('td[data-cell="1:0"] .xl-bar').style.width).toBe('50%');
    expect(t.q('td[data-cell="1:0"] .xl-icon').textContent).toBe('↑');
    expect(t.q('td[data-cell="1:1"]').textContent!.trim()).toBe('');
    expect(t.el.querySelectorAll('td[data-cell="1:2"] b')).toHaveLength(2);
    expect(t.q('td[data-cell="1:2"]').style.textDecoration).toBe('');
    expect(t.el.querySelector('app-excel-shape')).not.toBeNull();
    expect(t.el.querySelectorAll('th.col-head')).toHaveLength(3);
  });
});

describe('ExcelShapeComponent', () => {
  it('形ごとに描き、色は #rrggbb だけを使う', () => {
    const f = TestBed.createComponent(ExcelShapeComponent);
    const el = f.nativeElement as HTMLElement;
    const draw = (shape: object): HTMLElement => {
      f.componentRef.setInput('shape', { left: 0, top: 0, width: 100, height: 40, ...shape });
      f.detectChanges();
      return el;
    };
    expect(draw({ kind: 'unsupported', label: 'グラフ' }).textContent).toContain('表示できないグラフ');
    expect(draw({ kind: 'rect', fill: 'url(x)', line: 'red' }).querySelector('rect')!.getAttribute('fill')).toBe('none');
    expect(draw({ kind: 'roundRect', fill: '#ff0000', line: '#000000', dashed: true }).querySelector('rect')!.getAttribute('rx')).toBe('8');
    expect(draw({ kind: 'ellipse' }).querySelector('ellipse')).not.toBeNull();
    for (const kind of ['diamond', 'triangle', 'rightArrow', 'leftArrow', 'upArrow', 'downArrow'])
      expect(draw({ kind }).querySelector('polygon')).not.toBeNull();
    const line = draw({ kind: 'line', line: '#000000', lineWidth: 2, flipH: true, flipV: true, headArrow: true, tailArrow: true, rotation: 90 });
    expect(line.querySelector('path')!.getAttribute('d')).toBe('M100 40L0 0');
    expect(line.querySelectorAll('polygon')).toHaveLength(2);
    expect(line.querySelector<HTMLElement>('.shape')!.style.transform).toBe('rotate(90deg)');
    expect(draw({ kind: 'line' }).querySelectorAll('polygon')).toHaveLength(0);
    const text = draw({
      kind: 'rect',
      vAlign: 'middle',
      paragraphs: [{ align: 'center', runs: [{ text: '<b>', bold: true, italic: true, size: 22, color: '#123456' }, { text: 'x' }] }],
    });
    expect(text.querySelector('.shape-text.middle span')!.textContent).toBe('<b>');
    expect(text.querySelector('b')).toBeNull();
    expect(draw({ kind: 'rect', vAlign: 'bottom', paragraphs: [{ align: 'left', runs: [] }] }).querySelector('.shape-text.bottom')).not.toBeNull();
  });
});
