import { Component, DestroyRef, ElementRef, inject, input, signal } from '@angular/core';
import { basePath } from '../core/base-path';
import { IconComponent } from './icon.component';

/** ガイドの種類 */
export type GuideId = 'harness' | 'admin';

/**
 * ガイドを開く URL(公開しているサブパスを含む)。
 *
 * @param id - ガイドの種類
 * @param anchor - 見出しの章の名前
 * @returns URL
 */
export function guideUrl(id: GuideId, anchor = ''): string {
  return `${basePath()}/help/${id}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`;
}

/** 使い方が分かりにくい項目の横に置く「i」ボタン。押すと短い説明と、ハーネス設計ガイドへのリンクを開く */
@Component({
  selector: 'app-help-button',
  imports: [IconComponent],
  templateUrl: './help-button.component.html',
  styleUrl: './help-button.component.css',
  host: {
    '(document:click)': 'onOutside($event)',
    '(document:keydown.escape)': 'onEscape()',
    '(window:resize)': 'close()',
  },
})
export class HelpButtonComponent {
  /** 何の説明か */
  readonly label = input.required<string>();
  /** 説明(2 文まで) */
  readonly text = input.required<string>();
  /** ハーネス設計ガイドの見出しの章の名前 */
  readonly anchor = input('');
  /** 開いている説明の位置(閉じていれば null)。親の枠で切れないよう、画面に対して置く */
  readonly position = signal<{ top: number; left: number } | null>(null);

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // 説明は画面に対して置くため、どこかがスクロールしたらボタンから離れないように閉じる
    const close = (): void => this.close();
    document.addEventListener('scroll', close, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', close, true));
  }

  /** Escape で閉じる。説明の中にいたときは、ボタンへ戻す */
  onEscape(): void {
    if (this.position() && this.el.nativeElement.contains(document.activeElement)) this.el.nativeElement.querySelector('button')!.focus();
    this.close();
  }

  /**
   * 説明の「詳しく」の行き先。
   *
   * @returns URL
   */
  href(): string {
    return guideUrl('harness', this.anchor());
  }

  /**
   * 開閉を切り替える。
   *
   * @param event - ボタンを押した操作
   */
  toggle(event: Event): void {
    event.preventDefault();
    if (this.position()) {
      this.close();
      return;
    }
    const r = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.position.set({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 328)) });
  }

  /** 閉じる */
  close(): void {
    this.position.set(null);
  }

  /**
   * 説明の外を押したら閉じる。
   *
   * @param event - 画面を押した操作
   */
  onOutside(event: Event): void {
    if (!this.el.nativeElement.contains(event.target as Node)) this.close();
  }
}
