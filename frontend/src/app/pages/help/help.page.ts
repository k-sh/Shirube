import { Component, computed, type ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { AdminService } from '../../core/admin.service';
import { safeDecode } from '../../core/util';
import { type GuideId, guideUrl } from '../../shared/help-button.component';
import { MarkdownComponent } from '../../shared/markdown.component';

/** ガイドのファイル名 → 画面の ID */
const FILES: Record<string, GuideId> = { 'harness-guide.md': 'harness', 'admin-guide.md': 'admin' };
const TITLES: Record<GuideId, string> = { harness: 'ハーネス設計ガイド', admin: '運用・管理ガイド' };

/** 管理者向けのガイド(docs/ の Markdown)を、目次を付けて表示する */
@Component({
  selector: 'app-help',
  imports: [MarkdownComponent],
  templateUrl: './help.page.html',
  styleUrl: './help.page.css',
})
export class HelpPage {
  /** ルートの ID */
  readonly id = input.required<string>();
  readonly guide = computed<GuideId>(() => (this.id() === 'admin' ? 'admin' : 'harness'));
  readonly title = computed(() => TITLES[this.guide()]);
  readonly other = computed<GuideId>(() => (this.guide() === 'admin' ? 'harness' : 'admin'));
  readonly otherTitle = computed(() => TITLES[this.other()]);
  readonly otherHref = computed(() => guideUrl(this.other()));
  readonly content = signal('');
  readonly error = signal('');
  /** 目次(見出し 2・3) */
  readonly toc = signal<Array<{ anchor: string; text: string; sub: boolean; href: string }>>([]);

  private readonly admin = inject(AdminService);
  private readonly route = inject(ActivatedRoute);
  private readonly markdown = viewChild.required(MarkdownComponent);
  private readonly article = viewChild.required<ElementRef<HTMLElement>>('article');

  constructor() {
    toObservable(this.guide)
      .pipe(takeUntilDestroyed())
      .subscribe((g) => void this.load(g));
  }

  private async load(guide: GuideId): Promise<void> {
    this.content.set('');
    this.toc.set([]);
    this.error.set('');
    try {
      this.content.set(await this.admin.guide(guide));
    } catch {
      this.error.set('ガイドを読み込めませんでした');
    }
  }

  /** 描画の後に、目次を作り、リンクを画面の中の行き先に直して、指定の章へ移る */
  onRendered(): void {
    const host = this.article().nativeElement.querySelector('app-markdown') as HTMLElement;
    this.toc.set(
      Array.from(host.querySelectorAll<HTMLElement>('h2, h3')).map((h) => {
        const anchor = h.getAttribute('data-anchor') as string;
        return { anchor, text: h.textContent as string, sub: h.tagName === 'H3', href: guideUrl(this.guide(), anchor) };
      }),
    );
    for (const a of Array.from(host.querySelectorAll('a[href]'))) this.fixLink(a);
    this.scrollTo(safeDecode(this.route.snapshot.fragment ?? ''));
  }

  /**
   * 文書の中と 2 つのガイドの間のリンクは画面のリンクにし、ほかのファイルへのリンクは文字だけにする。
   *
   * @param a - リンク
   */
  private fixLink(a: Element): void {
    const href = a.getAttribute('href') as string;
    if (/^https?:/i.test(href)) return;
    const [file, anchor = ''] = href.split('#');
    const target = file === '' ? this.guide() : FILES[file];
    if (!target) {
      a.replaceWith(...Array.from(a.childNodes));
      return;
    }
    a.setAttribute('href', guideUrl(target, safeDecode(anchor)));
    // 同じ文書の中のリンクは、読み込み直さずに移る
    if (target === this.guide()) a.addEventListener('click', (e) => this.jump(e, safeDecode(anchor)));
  }

  /**
   * 文書の中の章へ移る。
   *
   * @param event - クリック
   * @param anchor - 章の名前
   */
  jump(event: Event, anchor: string): void {
    // 新しいタブで開く操作は、ブラウザに任せる
    const { ctrlKey, metaKey, shiftKey } = event as MouseEvent;
    if (ctrlKey || metaKey || shiftKey) return;
    event.preventDefault();
    this.scrollTo(anchor);
  }

  private scrollTo(anchor: string): void {
    if (anchor) this.markdown().findAnchor(anchor)?.scrollIntoView();
  }
}
