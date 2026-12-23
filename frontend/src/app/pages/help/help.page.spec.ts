import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { AdminService } from '../../core/admin.service';
import { guideUrl, HelpButtonComponent } from '../../shared/help-button.component';
import { MarkdownComponent } from '../../shared/markdown.component';
import { HelpPage } from './help.page';

const DOC = `# 題

## 章 A

[同じ](#章-b)・[もう一方](admin-guide.md#環境変数)・[外](https://example.com/)・[ほか](../README.md)

### 章 B
`;

const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('ガイドの画面(admin-view 要件 32.1・32.2)', () => {
  const scrolled: string[] = [];
  beforeAll(() => {
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.textContent as string);
    };
  });
  beforeEach(() => (scrolled.length = 0));

  const open = async (id: string, guide: () => Promise<string>, fragment: string | null = null) => {
    const admin = { guide: vi.fn(guide) };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ActivatedRoute, useValue: { snapshot: { fragment } } },
      ],
    });
    const f = TestBed.createComponent(HelpPage);
    f.componentRef.setInput('id', id);
    const update = async () => {
      f.detectChanges();
      await settle();
      const md = f.debugElement.query((d) => d.componentInstance instanceof MarkdownComponent).componentInstance as MarkdownComponent;
      await md.rendered;
      f.detectChanges();
    };
    await update();
    return { admin, f, el: f.nativeElement as HTMLElement, update };
  };
  const link = (el: HTMLElement, text: string) => Array.from(el.querySelectorAll('a')).find((a) => a.textContent === text)!;

  it('目次を作り、リンクを画面の行き先にする。ほかのファイルへのリンクは文字にする', async () => {
    const { admin, el, f, update } = await open('harness', async () => DOC, '%E7%AB%A0-a');
    expect(admin.guide).toHaveBeenCalledWith('harness');
    expect(Array.from(el.querySelectorAll('.help-toc li')).map((l) => [l.textContent!.trim(), l.className])).toEqual([
      ['章 A', ''],
      ['章 B', 'sub'],
    ]);
    // 開いたときは指定の章へ移る
    expect(scrolled).toEqual(['章 A']);
    expect(link(el, 'もう一方').getAttribute('href')).toBe(guideUrl('admin', '環境変数'));
    expect(link(el, '外').getAttribute('href')).toBe('https://example.com/');
    expect(link(el, 'ほか')).toBeUndefined();
    expect(el.textContent).toContain('ほか');
    // 文書の中のリンクと目次は、読み込み直さずに移る
    for (const a of [link(el, '同じ'), el.querySelector<HTMLAnchorElement>('.help-toc li.sub a')!]) {
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      a.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(true);
      // 新しいタブで開く操作は、そのまま通す(ここでは移動だけを止める)
      const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
      a.addEventListener('click', (e) => e.preventDefault(), { once: true });
      a.dispatchEvent(ctrl);
    }
    expect(scrolled.slice(1)).toEqual(['章 B', '章 B']);
    f.componentRef.setInput('id', 'admin');
    await update();
    expect(admin.guide).toHaveBeenLastCalledWith('admin');
    expect(el.querySelector('[data-testid="guide-other"]')!.textContent).toBe('ハーネス設計ガイド');
  });

  it('読めないときは案内を出す', async () => {
    const { el } = await open('other', async () => {
      throw new Error('x');
    });
    expect(el.querySelector('[data-testid="guide-error"]')!.textContent).toContain('読み込めませんでした');
  });
});

describe('「i」ボタン(admin-view 要件 32.4・32.5)', () => {
  it('押すと説明とリンクを開き、もう一度押す・Escape・外を押す・画面の大きさの変化で閉じる', () => {
    const f = TestBed.createComponent(HelpButtonComponent);
    f.componentRef.setInput('label', '履歴');
    f.componentRef.setInput('text', '説明です。');
    f.componentRef.setInput('anchor', '履歴');
    const el = f.nativeElement as HTMLElement;
    document.body.appendChild(el);
    f.detectChanges();
    const button = el.querySelector('button')!;
    const panel = () => el.querySelector('[data-testid="help-panel"]');
    const click = (target: Element) => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      f.detectChanges();
    };
    expect([button.getAttribute('aria-label'), button.getAttribute('aria-expanded'), panel()]).toEqual(['履歴 の説明', 'false', null]);
    click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel()!.textContent).toContain('説明です。');
    expect(panel()!.querySelector('a')!.getAttribute('href')).toBe(guideUrl('harness', '履歴'));
    // 説明の中を押しても閉じない
    click(panel()!);
    expect(panel()).not.toBeNull();
    click(button);
    expect(panel()).toBeNull();
    for (const close of [
      () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
      () => click(document.body),
      () => window.dispatchEvent(new Event('resize')),
      () => document.body.dispatchEvent(new Event('scroll')),
    ]) {
      click(button);
      close();
      f.detectChanges();
      expect(panel()).toBeNull();
    }
    // 説明の中で Escape を押すと、ボタンへ戻る
    click(button);
    panel()!.querySelector('a')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    f.detectChanges();
    expect(document.activeElement).toBe(button);
    f.destroy();
    el.remove();
    expect(guideUrl('admin')).toMatch(/\/help\/admin$/);
  });
});
