import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSidebarState, toggleSidebarWithFocus } from './sidebar-state';

describe('createSidebarState', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('保存がなければ開いていて、開閉を反転して保存する', () => {
    const s = createSidebarState('chat');
    expect(s.open()).toBe(true);
    s.toggle();
    expect(s.open()).toBe(false);
    expect(localStorage.getItem('knowledge-compass.sidebar.chat')).toBe('closed');
    s.toggle();
    expect(s.open()).toBe(true);
    expect(localStorage.getItem('knowledge-compass.sidebar.chat')).toBe('open');
  });

  it('保存した状態を復元し、画面ごとに別々に保つ。不正な値は開く', () => {
    localStorage.setItem('knowledge-compass.sidebar.chat', 'closed');
    localStorage.setItem('knowledge-compass.sidebar.knowledge', 'xyz');
    expect(createSidebarState('chat').open()).toBe(false);
    expect(createSidebarState('knowledge').open()).toBe(true);
    expect(createSidebarState('other').open()).toBe(true);
  });

  it('保存先が使えなくても開いた状態で始まり、この画面の中では開閉できる', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const s = createSidebarState('chat');
    expect(s.open()).toBe(true);
    s.toggle();
    expect(s.open()).toBe(false);
  });
});

describe('toggleSidebarWithFocus', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('開閉して、描画が終わってからもう一方のボタンにフォーカスを移す。ボタンがなくても失敗しない', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<button class="sidebar-close"></button><button class="sidebar-open"></button>';
    document.body.append(host);
    const injector = TestBed.inject(Injector);
    const state = createSidebarState('t');
    toggleSidebarWithFocus(state, host, injector);
    expect(state.open()).toBe(false);
    TestBed.tick();
    expect(document.activeElement).toBe(host.querySelector('.sidebar-open'));
    toggleSidebarWithFocus(state, host, injector);
    TestBed.tick();
    expect(document.activeElement).toBe(host.querySelector('.sidebar-close'));
    toggleSidebarWithFocus(state, document.createElement('div'), injector);
    expect(() => TestBed.tick()).not.toThrow();
  });
});
