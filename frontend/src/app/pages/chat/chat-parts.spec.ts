import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ChatService } from '../../core/chat.service';
import type { Clarify, Feedback, HistorySearchResult, Message, RouteStep, ThoughtStep } from '../../core/models';
import { ClarifyCardComponent } from './clarify-card.component';
import { FeedbackBarComponent } from './feedback-bar.component';
import { HistorySearchComponent, type HistoryHit } from './history-search.component';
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

describe('FeedbackBarComponent', () => {
  const base: Message = {
    id: 7,
    role: 'assistant',
    content: '答え',
    status: 'ok',
    citations: [],
    model: null,
    durationMs: 10,
    createdAt: '2026-01-01T00:00:00Z',
    files: [],
  };
  @Component({
    imports: [FeedbackBarComponent],
    template: '<div class="answer-footer"><app-feedback-bar sessionId="s1" [message]="message()" (changed)="onChanged($event)" /></div>',
  })
  class Host {
    readonly message = signal<Message>(base);
    readonly changes: Array<Feedback | null> = [];
    onChanged(f: Feedback | null): void {
      this.changes.push(f);
      this.message.update((m) => ({ ...m, feedback: f ?? undefined }));
    }
  }
  let calls: string[];
  let fail: boolean;
  let release: (() => void) | null;
  const api = {
    setFeedback: async (sid: string, id: number, f: Feedback): Promise<Feedback> => {
      calls.push(`PUT ${sid} ${id} ${f.rating} ${f.memo}`);
      if (release !== null) await new Promise<void>((r) => (release = r));
      if (fail) throw new Error('保存できません');
      return f;
    },
    deleteFeedback: async (sid: string, id: number): Promise<void> => {
      calls.push(`DELETE ${sid} ${id}`);
      if (fail) throw new Error('取り消せません');
    },
  };
  beforeEach(() => {
    calls = [];
    fail = false;
    release = null;
    TestBed.configureTestingModule({ providers: [{ provide: ChatService, useValue: api }] });
  });
  const q = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid=${id}]`);
  const click = async (f: { whenStable: () => Promise<unknown> }, el: HTMLElement, id: string) => {
    q(el, id)!.click();
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
  };

  it('正常・確認の回答にだけ評価のボタンを出す(遮断・エラーには出さない)', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const good = q(el, 'feedback-good')!;
    expect(good.getAttribute('aria-label')).toBe('役に立った');
    expect(good.title).toBe('役に立った');
    expect(good.getAttribute('aria-pressed')).toBe('false');
    expect(q(el, 'feedback-bad')!.getAttribute('aria-label')).toBe('役に立たなかった');
    expect(q(el, 'feedback-bar')!.getAttribute('aria-label')).toBe('この回答の評価');
    for (const status of ['blocked', 'error'] as const) {
      f.componentInstance.message.set({ ...base, status });
      await f.whenStable();
      expect(q(el, 'feedback-bar')).toBeNull();
    }
    f.componentInstance.message.set({ ...base, clarify: { question: '?', options: ['a'] } });
    await f.whenStable();
    expect(q(el, 'feedback-bar')).not.toBeNull();
  });

  it('押すとすぐ保存して選択状態にし、メモ欄を開く。メモを保存すると下に出て、編集できる', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    await click(f, el, 'feedback-bad');
    expect(calls).toEqual(['PUT s1 7 bad ']);
    expect(q(el, 'feedback-bad')!.getAttribute('aria-pressed')).toBe('true');
    expect(q(el, 'feedback-bad')!.classList).toContain('selected');
    expect(q(el, 'feedback-form')!.querySelector('label')!.textContent).toBe('どう調べるとよかったか(任意)');
    const memo = q(el, 'feedback-memo') as HTMLTextAreaElement;
    expect(memo.placeholder).toContain('system2 の運用手順書');
    expect(memo.getAttribute('maxlength')).toBe('2000');
    expect(q(el, 'feedback-form')!.textContent).toContain('管理者に共有されます(会話を削除しても残ります)');
    memo.value = '  運用手順書も見て ';
    memo.dispatchEvent(new Event('input'));
    await click(f, el, 'feedback-save');
    expect(calls.at(-1)).toBe('PUT s1 7 bad 運用手順書も見て');
    expect(q(el, 'feedback-form')).toBeNull();
    expect(q(el, 'feedback-memo-view')!.textContent).toContain('メモ: 運用手順書も見て');
    // 編集: 保存済みのメモが入った欄が開く。評価を変えてもメモは保つ
    await click(f, el, 'feedback-edit');
    expect((q(el, 'feedback-memo') as HTMLTextAreaElement).value).toBe('運用手順書も見て');
    await click(f, el, 'feedback-good');
    expect(calls.at(-1)).toBe('PUT s1 7 good 運用手順書も見て');
    expect(q(el, 'feedback-form')!.querySelector('label')!.textContent).toBe('メモ(任意)');
    expect((q(el, 'feedback-memo') as HTMLTextAreaElement).placeholder).toBe('');
    await click(f, el, 'feedback-close');
    expect(q(el, 'feedback-form')).toBeNull();
    expect(f.componentInstance.changes.length).toBe(3);
  });

  it('選択中をもう一度押すと取り消す', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.message.set({ ...base, feedback: { rating: 'good', memo: '' } });
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(q(el, 'feedback-good')!.getAttribute('aria-pressed')).toBe('true');
    expect(q(el, 'feedback-memo-view')).toBeNull();
    await click(f, el, 'feedback-good');
    expect(calls).toEqual(['DELETE s1 7']);
    expect(f.componentInstance.changes).toEqual([null]);
    expect(q(el, 'feedback-good')!.getAttribute('aria-pressed')).toBe('false');
    expect(q(el, 'feedback-form')).toBeNull();
  });

  it('保存中は選択状態を先に出してボタンを無効にし、失敗したら元に戻してエラーを出す', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.message.set({ ...base, feedback: { rating: 'good', memo: 'メモ' } });
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    release = () => undefined;
    fail = true;
    q(el, 'feedback-bad')!.click();
    await f.whenStable();
    expect(q(el, 'feedback-bad')!.getAttribute('aria-pressed')).toBe('true');
    expect((q(el, 'feedback-good') as HTMLButtonElement).disabled).toBe(true);
    release!();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(q(el, 'feedback-good')!.getAttribute('aria-pressed')).toBe('true');
    expect(q(el, 'feedback-error')!.textContent).toContain('保存できません');
    expect(q(el, 'feedback-form')).toBeNull();
    // 取り消しの失敗も同じ。次の操作の前にエラーを消す
    release = null;
    await click(f, el, 'feedback-good');
    expect(q(el, 'feedback-error')!.textContent).toContain('取り消せません');
    expect(q(el, 'feedback-good')!.getAttribute('aria-pressed')).toBe('true');
    // メモの保存の失敗では欄を開いたままにする
    fail = false;
    await click(f, el, 'feedback-edit');
    expect(q(el, 'feedback-error')).toBeNull();
    fail = true;
    await click(f, el, 'feedback-save');
    expect(q(el, 'feedback-form')).not.toBeNull();
    expect(q(el, 'feedback-error')).not.toBeNull();
    expect(f.componentInstance.changes).toEqual([]);
  });
});

describe('HistorySearchComponent', () => {
  @Component({
    imports: [HistorySearchComponent],
    template:
      '<app-history-search [disabled]="disabled()" [currentId]="current()" (activeChange)="active.push($event)" (openSession)="opened.push($event)" (openMessage)="hits.push($event)" />',
  })
  class Host {
    readonly disabled = signal(false);
    readonly current = signal<string | null>(null);
    readonly active: boolean[] = [];
    readonly opened: string[] = [];
    readonly hits: HistoryHit[] = [];
  }
  const session = (id: string, title: string) => ({ id, title, model: null, system: null, pinnedAt: null, createdAt: '', updatedAt: '' });
  const result: HistorySearchResult = {
    results: [
      {
        session: session('s1', '夜間バッチの調査'),
        titleRanges: [[0, 2]],
        matchCount: 5,
        matches: [
          { messageId: 11, createdAt: '2026-01-02T03:04:00Z', text: '前の文 夜間 の <b>処理</b>', before: true, after: true, ranges: [[4, 6]] },
          { messageId: 10, createdAt: '2026-01-01T00:00:00Z', text: '夜間', before: false, after: false, ranges: [[0, 2]] },
        ],
      },
      { session: session('s2', '<i>夜間</i>メモ'), titleRanges: [[3, 5]], matchCount: 0, matches: [] },
    ],
    truncated: false,
  };
  let calls: string[];
  let pending: Map<string, { resolve: (r: HistorySearchResult) => void; reject: (e: unknown) => void }>;
  const api = {
    searchHistory: (q: string) => {
      calls.push(q);
      return new Promise<HistorySearchResult>((resolve, reject) => pending.set(q, { resolve, reject }));
    },
  };
  beforeEach(() => {
    calls = [];
    pending = new Map();
    TestBed.configureTestingModule({ providers: [{ provide: ChatService, useValue: api }] });
  });
  const q = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid=${id}]`);
  const all = (el: HTMLElement, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-testid=${id}]`)];
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  async function create() {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const cmp = f.debugElement.children[0].componentInstance as HistorySearchComponent;
    cmp.delayMs = 5;
    const type = async (text: string) => {
      const input = q(el, 'history-search-input') as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await f.whenStable();
    };
    const settle = async () => {
      await tick();
      await f.whenStable();
    };
    return { f, el, cmp, type, settle };
  }

  it('検索欄を出し、入力が止まってから検索して、名前と一致した質問を強調して出す', async () => {
    const { f, el, type, settle } = await create();
    const input = q(el, 'history-search-input') as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('質問履歴を検索');
    expect(input.placeholder).toBe('質問履歴を検索');
    expect(q(el, 'history-results')).toBeNull();
    expect(q(el, 'history-search-clear')).toBeNull();

    await type('夜');
    await type('夜間');
    expect(f.componentInstance.active).toEqual([true]);
    expect(q(el, 'history-loading')?.textContent).toBe('検索しています…');
    expect(calls).toEqual([]);
    await tick(20);
    // 打ち終わるまで待ち、最後の語だけで検索する
    expect(calls).toEqual(['夜間']);
    pending.get('夜間')!.resolve(result);
    await settle();

    expect(q(el, 'history-count')?.textContent).toBe('検索結果(2 件)');
    const items = all(el, 'history-item');
    expect(items).toHaveLength(2);
    const title = items[0].querySelector('[data-testid=history-title]')!;
    expect(title.textContent).toBe('夜間バッチの調査');
    expect([...title.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['夜間']);
    const matches = all(items[0], 'history-match');
    expect(matches).toHaveLength(2);
    const text = matches[0].querySelector('.history-match-text')!;
    expect(text.textContent).toBe('…前の文 夜間 の <b>処理</b>…');
    expect(text.querySelector('b')).toBeNull();
    expect(text.querySelector('mark')?.textContent).toBe('夜間');
    expect(matches[0].querySelector('time')?.getAttribute('datetime')).toBe('2026-01-02T03:04:00Z');
    expect(matches[1].querySelector('.history-match-text')?.textContent).toBe('夜間');
    expect(q(items[0], 'history-more')?.textContent).toBe('ほか 3 件');
    // 名前だけの一致。HTML として解釈しない
    expect(items[1].querySelector('i')).toBeNull();
    expect(items[1].querySelector('[data-testid=history-title]')?.textContent).toBe('<i>夜間</i>メモ');
    expect(items[1].querySelector('mark')?.textContent).toBe('夜間');
    expect(all(items[1], 'history-match')).toHaveLength(0);
    expect(q(items[1], 'history-more')).toBeNull();
    expect(q(el, 'history-truncated')).toBeNull();

    // 選ぶと開く
    (title as HTMLElement).click();
    matches[1].click();
    expect(f.componentInstance.opened).toEqual(['s1']);
    expect(f.componentInstance.hits).toEqual([{ sessionId: 's1', messageId: 10 }]);
    // 表示中のセッションに印
    f.componentInstance.current.set('s2');
    await f.whenStable();
    expect(all(el, 'history-item').map((i) => i.classList.contains('active'))).toEqual([false, true]);
  });

  it('Enter ですぐ検索し、前の検索の遅れた結果・失敗で上書きしない', async () => {
    const { el, type, settle } = await create();
    const submit = () => (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    for (const w of ['古い', '途中', '新しい']) {
      await type(w);
      submit();
    }
    expect(calls).toEqual(['古い', '途中', '新しい']);
    pending.get('新しい')!.resolve({ results: [], truncated: false });
    await settle();
    pending.get('古い')!.resolve(result);
    pending.get('途中')!.reject(new Error('x'));
    await settle();
    expect(q(el, 'history-empty')?.textContent).toBe('一致する質問はありません');
    expect(all(el, 'history-item')).toHaveLength(0);
    expect(q(el, 'history-error')).toBeNull();
  });

  it('前後の空白は除き、空白だけなら検索しない', async () => {
    const { f, el, type } = await create();
    await type('  ');
    await tick(20);
    expect(calls).toEqual([]);
    expect(q(el, 'history-results')).toBeNull();
    expect(f.componentInstance.active).toEqual([]);
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    expect(calls).toEqual([]);
    await type(' 語 ');
    await tick(20);
    expect(calls).toEqual(['語']);
  });

  it('打ち切りを示し、30 件を超えた旨を出す', async () => {
    const { el, type, settle } = await create();
    await type('語');
    await tick(20);
    pending.get('語')!.resolve({ ...result, truncated: true });
    await settle();
    expect(q(el, 'history-truncated')?.textContent).toBe('新しい 30 件を表示しています');
  });

  it('クリア・Esc・空にすると一覧に戻し、結果を消す', async () => {
    const { f, el, cmp, type, settle } = await create();
    await type('語');
    await tick(20);
    pending.get('語')!.resolve(result);
    await settle();
    q(el, 'history-search-clear')!.click();
    await f.whenStable();
    expect((q(el, 'history-search-input') as HTMLInputElement).value).toBe('');
    expect(q(el, 'history-results')).toBeNull();
    expect(document.activeElement).toBe(q(el, 'history-search-input'));
    expect(f.componentInstance.active).toEqual([true, false]);

    await type('語');
    q(el, 'history-search-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await f.whenStable();
    expect(cmp.q()).toBe('');
    expect(q(el, 'history-results')).toBeNull();
    // 待っていた検索は送らない
    await tick(20);
    expect(calls).toEqual(['語']);

    await type('語');
    await type('');
    expect(q(el, 'history-results')).toBeNull();
    expect(f.componentInstance.active).toEqual([true, false, true, false, true, false]);
  });

  it('失敗したらエラーを出して検索語を残し、次の成功で消す', async () => {
    const { el, type, settle } = await create();
    await type('語');
    await tick(20);
    pending.get('語')!.reject(new Error('検索できません'));
    await settle();
    expect(q(el, 'history-error')?.textContent).toBe('検索できません');
    expect(q(el, 'history-error')?.getAttribute('role')).toBe('alert');
    expect((q(el, 'history-search-input') as HTMLInputElement).value).toBe('語');
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    pending.get('語')!.resolve(result);
    await settle();
    expect(q(el, 'history-error')).toBeNull();
    expect(all(el, 'history-item')).toHaveLength(2);
  });

  it('生成中は結果から開けない(検索はできる)', async () => {
    const { f, el, type, settle } = await create();
    f.componentInstance.disabled.set(true);
    await type('語');
    await tick(20);
    expect(calls).toEqual(['語']);
    pending.get('語')!.resolve(result);
    await settle();
    expect(all(el, 'history-title').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(all(el, 'history-match').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect((q(el, 'history-search-input') as HTMLInputElement).disabled).toBe(false);
  });
});
