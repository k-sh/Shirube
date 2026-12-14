import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Clarify, RouteStep, ThoughtStep } from '../../core/models';
import { ClarifyCardComponent } from './clarify-card.component';
import { RouteTrailComponent } from './route-trail.component';
import { ThoughtListComponent } from './thought-list.component';

describe('RouteTrailComponent', () => {
  @Component({ imports: [RouteTrailComponent], template: '<app-route-trail [routes]="routes()" [pending]="pending()" />' })
  class Host {
    readonly routes = signal<RouteStep[]>([]);
    readonly pending = signal<string[] | null>(null);
  }

  it('経路を段ごとに並べ、環境がない段を省き、エージェントだけを強調する', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.routes.set([
      { system: 'system1', environment: '本番', agent: 'sys1-search', reason: '「本番」から選びました' },
      { system: 'system2', agent: 'sys2-search' },
    ]);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const lines = el.querySelectorAll('[data-testid=route-line]');
    expect(lines.length).toBe(2);
    expect([...lines[0].querySelectorAll('.route-step')].map((s) => s.textContent?.trim())).toEqual(['system1', '本番', 'sys1-search']);
    expect([...lines[1].querySelectorAll('.route-step')].map((s) => s.textContent?.trim())).toEqual(['system2', 'sys2-search']);
    expect(lines[0].querySelectorAll('.route-step.agent').length).toBe(1);
    // 順序付きリスト・区切りは読み上げない
    expect(lines[0].querySelector('ol')?.getAttribute('aria-label')).toBe('選んだ経路');
    expect([...lines[0].querySelectorAll('.route-sep')].every((s) => s.getAttribute('aria-hidden') === 'true')).toBe(true);
    // 理由は既定で閉じ、開くと読める
    const details = lines[0].querySelector<HTMLDetailsElement>('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('選んだ理由');
    details.open = true;
    expect(details.querySelector('p')?.textContent).toBe('「本番」から選びました');
    expect(lines[1].querySelector('details')).toBeNull();
    expect(el.querySelector('[data-testid=route-pending]')).toBeNull();
  });

  it('確定前は「見極め中」と受け取ったエージェントを表示し、指定がなければ何も出さない', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=route-line], [data-testid=route-pending]')).toBeNull();
    f.componentInstance.pending.set([]);
    await f.whenStable();
    expect(el.querySelector('[data-testid=route-pending]')?.textContent?.trim()).toBe('見極め中');
    f.componentInstance.pending.set(['a', 'b']);
    await f.whenStable();
    expect([...el.querySelectorAll('[data-testid=route-pending] .route-step')].map((s) => s.textContent?.trim())).toEqual(['見極め中', 'a', 'b']);
  });
});

describe('ClarifyCardComponent', () => {
  @Component({
    imports: [ClarifyCardComponent],
    template: '<app-clarify-card [clarify]="clarify()" [answered]="answered()" [disabled]="disabled()" (choose)="chosen.push($event)" />',
  })
  class Host {
    readonly clarify = signal<Clarify>({ question: 'どのシステム?', reason: '両方にあります', options: ['system1', 'system2', 'どちらも調べる'] });
    readonly answered = signal<string | null>(null);
    readonly disabled = signal(false);
    readonly chosen: string[] = [];
  }

  it('問い・理由・同じ重さの選択肢を出し、押した選択肢を通知する', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.clarify-question')?.textContent).toBe('どのシステム?');
    expect(el.querySelector('.clarify-reason')?.textContent).toBe('両方にあります');
    expect(el.querySelector('[data-testid=clarify-card]')?.getAttribute('aria-label')).toBe('確認: どのシステム?');
    const buttons = el.querySelectorAll<HTMLButtonElement>('[data-testid=clarify-option]');
    expect(buttons.length).toBe(3);
    expect([...buttons].every((b) => b.className === 'clarify-option' && !b.disabled)).toBe(true);
    expect(el.querySelector('button.primary')).toBeNull();
    buttons[2].click();
    expect(f.componentInstance.chosen).toEqual(['どちらも調べる']);
  });

  it('回答済みは読み取り専用で印を付け、無効のときは押せない。理由がなければ出さない', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.clarify.set({ question: 'Q', options: ['a', 'b'] });
    f.componentInstance.disabled.set(true);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.clarify-reason')).toBeNull();
    expect([...el.querySelectorAll<HTMLButtonElement>('[data-testid=clarify-option]')].every((b) => b.disabled)).toBe(true);
    f.componentInstance.disabled.set(false);
    f.componentInstance.answered.set('b');
    await f.whenStable();
    const buttons = el.querySelectorAll<HTMLButtonElement>('[data-testid=clarify-option]');
    expect([...buttons].map((b) => b.disabled)).toEqual([true, true]);
    expect(buttons[1].classList.contains('chosen')).toBe(true);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].querySelector('app-icon')).not.toBeNull();
    expect(buttons[0].querySelector('app-icon')).toBeNull();
  });
});

describe('ThoughtListComponent', () => {
  @Component({ imports: [ThoughtListComponent], template: '<app-thought-list [steps]="steps()" [follow]="follow()" />' })
  class Host {
    readonly steps = signal<ThoughtStep[]>([]);
    readonly follow = signal(false);
  }

  it('考えとコマンドに印を付け、コマンドは等幅で、HTML として解釈しない', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.steps.set([
      { kind: 'reasoning', text: '<img src=x onerror="window.__x=1">考える' },
      { kind: 'command', text: 'rg x' },
    ]);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const items = el.querySelectorAll('[data-testid=thought-step]');
    expect([...items].map((i) => i.querySelector('.thought-kind .sr-only')?.textContent)).toEqual(['考え', '実行']);
    expect([...items].map((i) => i.querySelector('.thought-kind')?.getAttribute('title'))).toEqual(['考え', '実行したコマンド']);
    // 種類はアイコンで示す(アイコン自体は読み上げない)
    expect([...items].map((i) => i.querySelectorAll('.thought-kind app-icon svg').length)).toEqual([1, 1]);
    expect(items[0].querySelector('app-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(items[0].querySelector('img')).toBeNull();
    expect(items[0].querySelector('.thought-text')?.textContent).toBe('<img src=x onerror="window.__x=1">考える');
    expect(items[1].querySelector('code.thought-text')?.textContent).toBe('rg x');
    expect(el.querySelector('.thought-list')?.classList.contains('live')).toBe(false);
  });

  it('生成中の表示は追加のたびに末尾までスクロールする', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.follow.set(true);
    f.componentInstance.steps.set([{ kind: 'reasoning', text: 'a' }]);
    await f.whenStable();
    const list = (f.nativeElement as HTMLElement).querySelector('.thought-list') as HTMLOListElement;
    expect(list.classList.contains('live')).toBe(true);
    Object.defineProperty(list, 'scrollHeight', { value: 500, configurable: true });
    f.componentInstance.steps.set([
      { kind: 'reasoning', text: 'a' },
      { kind: 'command', text: 'b' },
    ]);
    await f.whenStable();
    await vi.waitFor(() => expect(list.scrollTop).toBe(500));
  });
});
