import { afterNextRender, signal, type Injector, type Signal } from '@angular/core';

/** サイドバーの開閉の状態 */
export interface SidebarState {
  /** 開いているか */
  readonly open: Signal<boolean>;
  /** 開閉を反転し、ブラウザに保存する */
  toggle(): void;
}

const PREFIX = 'knowledge-compass.sidebar.';

/**
 * サイドバーの開閉の状態を作る。状態はブラウザ(localStorage)に保存し、次に開いたときも同じにする。
 * 保存先が使えない・値が不正なときは開いた状態にする(保存の失敗は無視し、その画面の中では開閉できる)。
 *
 * @param key - 画面ごとの名前(画面ごとに別々に保存する)
 * @returns 開閉の状態
 */
export function createSidebarState(key: string): SidebarState {
  const storageKey = PREFIX + key;
  const saved = ((): string | null => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  })();
  const open = signal(saved !== 'closed');
  return {
    open: open.asReadonly(),
    toggle: () => {
      open.update((v) => !v);
      try {
        localStorage.setItem(storageKey, open() ? 'open' : 'closed');
      } catch {
        // 保存できなくても、この画面の中では開閉できる
      }
    },
  };
}

/**
 * サイドバーを開閉し、描画が終わってから、もう一方のボタン(`.sidebar-close` / `.sidebar-open`)にフォーカスを移す。
 *
 * @param state - 開閉の状態
 * @param host - ボタンを含む要素(画面の要素)
 * @param injector - afterNextRender の実行に使う Injector
 */
export function toggleSidebarWithFocus(state: SidebarState, host: HTMLElement, injector: Injector): void {
  state.toggle();
  afterNextRender(() => host.querySelector<HTMLElement>(state.open() ? '.sidebar-close' : '.sidebar-open')?.focus(), { injector });
}
