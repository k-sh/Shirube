import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router, type ParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { ChatEvent, ChatSession, FileInfo, Message } from '../../core/models';
import { MermaidService } from '../../shared/mermaid.service';
import { ChatPage, routeLabel } from './chat.page';

const sess = (id: string, title = id, model: string | null = null, system: string | null = null): ChatSession => ({
  id,
  title,
  model,
  system,
  pinnedAt: null,
  createdAt: '',
  updatedAt: '',
});
const file = (id: string, extra: Partial<FileInfo> = {}): FileInfo => ({
  id,
  name: `${id}.txt`,
  mime: 'text/plain',
  size: 10,
  kind: 'upload',
  messageId: 1,
  expiresAt: '',
  expired: false,
  url: `/api/files/${id}/content`,
  ...extra,
});
const msg = (id: number, role: 'user' | 'assistant', extra: Partial<Message> = {}): Message => ({
  id,
  role,
  content: `m${id}`,
  status: 'ok',
  citations: [],
  model: null,
  durationMs: null,
  createdAt: '',
  files: [],
  ...extra,
});

describe('ChatPage', () => {
  let chat: Record<string, ReturnType<typeof vi.fn>>;
  let params: BehaviorSubject<ParamMap>;
  let router: Router;

  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({}));
    chat = {
      list: vi.fn().mockResolvedValue([sess('s1', 'one'), sess('s2', 'two')]),
      messages: vi.fn().mockResolvedValue({ messages: [], busy: false }),
      create: vi.fn().mockResolvedValue(sess('new', '新しいチャット')),
      rename: vi.fn(),
      remove: vi.fn().mockResolvedValue(undefined),
      upload: vi.fn(),
      ask: vi.fn().mockResolvedValue(undefined),
      models: vi.fn().mockResolvedValue({ models: ['base', 'fast', 'big'], defaultModel: 'base' }),
      setModel: vi.fn(async (id: string, model: string | null) => sess(id, id, model)),
      setSystem: vi.fn(async (id: string, system: string | null) => sess(id, id, null, system)),
      setPinned: vi.fn(),
      searchHistory: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ChatService, useValue: chat },
        { provide: ActivatedRoute, useValue: { paramMap: params } },
        { provide: AuthService, useValue: { config: signal({ title: 'QA', welcomeMessage: 'ようこそ' }) } },
        { provide: MermaidService, useValue: { render: vi.fn().mockResolvedValue('<svg></svg>') } },
      ],
    });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  async function create() {
    const f = TestBed.createComponent(ChatPage);
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  it('セッション一覧とウェルカムを表示、選択でメッセージを読み込む', async () => {
    const { f, c, el } = await create();
    expect(el.querySelectorAll('[data-testid=session-item]').length).toBe(2);
    expect(el.textContent).toContain('ようこそ');
    expect(el.querySelector('[data-testid=chat-title]')?.textContent).toBe('新しいチャット');
    chat['messages'].mockResolvedValue({ messages: [msg(1, 'user'), msg(2, 'assistant')], busy: true });
    params.next(convertToParamMap({ id: 's1' }));
    await f.whenStable();
    await c.loadMessages('s1');
    await f.whenStable();
    expect(chat['messages']).toHaveBeenCalledWith('s1');
    expect(c.messages().length).toBe(2);
    expect(c.progress()).toBe('別の画面で回答を生成中です…');
    c.progress.set('');
    chat['messages'].mockResolvedValue({ messages: [], busy: false });
    await c.loadMessages('s1');
    expect(c.progress()).toBe('');
    expect(el.querySelector('[data-testid=chat-title]')?.textContent).toBe('one');
    expect(el.querySelector('li.active')).not.toBeNull();
  });

  it('一覧・メッセージ取得の失敗を表示、古い応答は無視', async () => {
    chat['list'].mockRejectedValue(new Error('一覧失敗'));
    const { c, f, el } = await create();
    expect(c.error()).toBe('一覧失敗');
    await f.whenStable();
    expect(el.textContent).toContain('まだ会話はありません');
    chat['messages'].mockRejectedValue(new Error('取得失敗'));
    c.currentId.set('x');
    await c.loadMessages('x');
    expect(c.error()).toBe('取得失敗');
    // 別のセッションへ移った後に返った失敗は表示しない
    let reject!: (e: unknown) => void;
    chat['messages'].mockReturnValueOnce(new Promise((_r, j) => (reject = j)));
    const late = c.loadMessages('x');
    c.currentId.set('y');
    reject(new Error('遅れた失敗'));
    await late;
    expect(c.error()).toBe('');
    let resolve!: (v: unknown) => void;
    chat['messages'].mockReturnValue(new Promise((r) => (resolve = r)));
    c.currentId.set('a');
    const p = c.loadMessages('a');
    c.currentId.set('b');
    resolve({ messages: [msg(1, 'user')], busy: false });
    await p;
    expect(c.messages()).toEqual([]);
  });

  it('別の画面で生成中なら、終わるまで取り直して表示を更新し、別のセッションへは持ち越さない', async () => {
    const { c } = await create();
    c.pollIntervalMs = 5;
    chat['messages']
      .mockResolvedValueOnce({ messages: [msg(1, 'user')], busy: true })
      .mockResolvedValueOnce({ messages: [msg(1, 'user')], busy: true })
      .mockResolvedValueOnce({ messages: [msg(1, 'user'), msg(2, 'assistant')], busy: false });
    c.currentId.set('s1');
    await c.loadMessages('s1');
    expect(c.progress()).toBe('別の画面で回答を生成中です…');
    await vi.waitFor(() => expect(c.messages().length).toBe(2));
    expect(c.progress()).toBe('');
    expect(chat['messages']).toHaveBeenCalledTimes(3);

    // 生成中のセッションから別のセッションへ移ると、進捗の表示と確認は止める
    chat['messages'].mockResolvedValueOnce({ messages: [], busy: true }).mockResolvedValue({ messages: [], busy: false });
    await c.loadMessages('s1');
    expect(c.progress()).toBe('別の画面で回答を生成中です…');
    c.currentId.set('s2');
    await c.loadMessages('s2');
    expect(c.progress()).toBe('');
    const calls = chat['messages'].mock.calls.length;
    await new Promise((r) => setTimeout(r, 30));
    expect(chat['messages'].mock.calls.length).toBe(calls);
  });

  it('生成中に別のセッションへ移っても、その回答・進捗は今の画面に入れない(戻れば入る)', async () => {
    const { c } = await create();
    c.currentId.set('s1');
    let on!: (e: ChatEvent) => void;
    let finish!: () => void;
    chat['ask'].mockImplementation(async (_id: string, _q: string, _ids: string[], cb: (e: ChatEvent) => void) => {
      on = cb;
      await new Promise<void>((r) => (finish = r));
    });
    c.input = '質問';
    const sending = c.send();
    await vi.waitFor(() => expect(on).toBeDefined());
    on({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: '質問' } });
    expect(c.messages().map((m) => m.id)).toEqual([1]);
    // 上部の「チャット」などで新しいチャットへ移る
    c.currentId.set(null);
    await c.loadMessages(null);
    on({ type: 'progress', text: '検索中' });
    on({ type: 'route', agent: 'ops' });
    on({ type: 'assistant_message', message: msg(2, 'assistant') });
    c.onEvent({ type: 'user_message', message: msg(3, 'user'), session: { id: 's9', title: '別' } }, 's9');
    expect(c.messages()).toEqual([]);
    expect(c.sessions()[0].id).toBe('s9');
    expect(c.progress()).toBe('');
    expect(c.pendingAgents()).toEqual([]);
    // 生成中のセッションに戻ると「生成中」を示し、取り直した履歴に回答が重ならない
    chat['messages'].mockResolvedValue({ messages: [msg(1, 'user'), msg(2, 'assistant')], busy: false });
    c.currentId.set('s1');
    await c.loadMessages('s1');
    on({ type: 'assistant_message', message: msg(2, 'assistant') });
    expect(c.messages().map((m) => m.id)).toEqual([1, 2]);
    finish();
    await sending;
    expect(c.busy()).toBe(false);
  });

  it('生成中に移った先では、送信の終わりで進捗を消さない', async () => {
    const { c, f } = await create();
    c.currentId.set('s1');
    let finish!: () => void;
    chat['ask'].mockImplementation(() => new Promise<void>((r) => (finish = r)));
    c.input = '質問';
    const sending = c.send();
    await vi.waitFor(() => expect(finish).toBeDefined());
    chat['messages'].mockResolvedValue({ messages: [], busy: true });
    c.pollIntervalMs = 60_000;
    c.currentId.set('s2');
    await c.loadMessages('s2');
    finish();
    await sending;
    expect(c.progress()).toBe('別の画面で回答を生成中です…');
    // 画面を離れたら確認のタイマーを止める
    const calls = chat['messages'].mock.calls.length;
    c.pollIntervalMs = 5;
    await c.loadMessages('s2');
    f.destroy();
    await new Promise((r) => setTimeout(r, 30));
    expect(chat['messages'].mock.calls.length).toBe(calls + 1);
  });

  it('質問が受け付けられる前に失敗したら、入力と添付を戻す(受け付け後の失敗では戻さない)', async () => {
    const { c } = await create();
    c.currentId.set('s1');
    c.pendingFiles.set([file('f1')]);
    chat['ask'].mockRejectedValueOnce(new Error('回答の生成中です'));
    c.input = ' 質問 ';
    await c.send();
    expect(c.error()).toBe('回答の生成中です');
    expect(c.input).toBe('質問');
    expect(c.pendingFiles().map((f) => f.id)).toEqual(['f1']);
    // 受け付け後の失敗(質問は保存済み)では戻さない
    chat['ask'].mockImplementationOnce(async (_id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
      on({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: 't' } });
      throw new Error('切断');
    });
    await c.send();
    expect(c.input).toBe('');
    expect(c.pendingFiles()).toEqual([]);
    // セッションの作成に失敗したときも戻す
    c.currentId.set(null);
    chat['create'].mockRejectedValueOnce(new Error('作成失敗'));
    c.input = '別の質問';
    await c.send();
    expect(c.input).toBe('別の質問');
    // 失敗までに別のセッションへ移っていたら戻さない
    c.currentId.set('s1');
    let fail!: (e: unknown) => void;
    chat['ask'].mockImplementationOnce(() => new Promise((_r, j) => (fail = j)));
    const p = c.send();
    await vi.waitFor(() => expect(fail).toBeDefined());
    c.currentId.set('s2');
    fail(new Error('x'));
    await p;
    expect(c.input).toBe('');
  });

  describe('送信待ち', () => {
    /** 生成を止めたままにする ask(done で終わる・fail で失敗する) */
    const hold = () => {
      const h: { done: () => void; fail: (e: unknown) => void } = { done: () => undefined, fail: () => undefined };
      chat['ask'].mockImplementationOnce(() => new Promise<void>((r, j) => ((h.done = r), (h.fail = j))));
      return h;
    };

    it('中止: 受け付けた後、入力が空なら「中止」、入力があれば「+」。クリックと Esc で止め、送信待ちは止めて残す', async () => {
      const { c, f, el } = await create();
      c.currentId.set('s1');
      chat['stop'] = vi.fn().mockResolvedValue(undefined);
      let emit!: (e: ChatEvent) => void;
      let done!: () => void;
      chat['ask'].mockImplementationOnce(
        (_id: string, _c: string, _f: string[], on: (e: ChatEvent) => void) =>
          new Promise<void>((r) => {
            emit = on;
            done = r;
          }),
      );
      const stop = () => el.querySelector('[data-testid=stop]') as HTMLButtonElement | null;
      const esc = () => c.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
      c.input = '最初';
      const p = c.send();
      await vi.waitFor(() => expect(chat['ask']).toHaveBeenCalled());
      await f.whenStable();
      expect(stop()).toBeNull(); // 受け付ける前は止められない
      esc();
      emit({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: 't' } });
      await f.whenStable();
      expect(stop()!.getAttribute('aria-label')).toBe('中止');
      c.input = '次';
      await f.whenStable();
      expect(stop()).toBeNull();
      await c.send();
      await f.whenStable();
      // 「+」のダブルクリックの 2 回目では止めない
      stop()!.dispatchEvent(new MouseEvent('click', { detail: 2 }));
      expect(chat['stop']).not.toHaveBeenCalled();
      stop()!.click();
      esc();
      expect(chat['stop']).toHaveBeenCalledTimes(2);
      expect(chat['stop']).toHaveBeenCalledWith('s1', 1);
      chat['stop'].mockRejectedValueOnce(new Error('失敗'));
      await c.stop();
      expect(c.error()).not.toBe('');
      emit({ type: 'assistant_message', message: msg(2, 'assistant', { stopped: true, content: '回答の生成を中止しました' }) });
      done();
      await p;
      await f.whenStable();
      expect(c.queue()).toMatchObject({ items: ['次'], stopped: true });
      expect(chat['ask']).toHaveBeenCalledTimes(1);
      expect(el.querySelector('[data-testid=answer-stopped]')?.textContent).toBe('回答の生成を中止しました');
      expect(el.querySelector('[data-testid=copy-answer]')).toBeNull();
      expect(el.querySelector('app-feedback-bar')).toBeNull();
      expect(stop()).toBeNull();
    });

    it('送信ボタンを押すと送る(クリックの処理が送信を打ち消さない)', async () => {
      const { c, f, el } = await create();
      c.input = '押して送る';
      await f.whenStable();
      (el.querySelector('[data-testid=send]') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(chat['ask']).toHaveBeenCalled());
    });

    it('中止: 別の画面で生成中の会話も止められる', async () => {
      const { c, f, el } = await create();
      chat['stop'] = vi.fn().mockResolvedValue(undefined);
      chat['messages'].mockResolvedValue({ messages: [msg(7, 'user')], busy: true });
      c.pollIntervalMs = 100000;
      c.currentId.set('s1');
      await c.loadMessages('s1');
      await f.whenStable();
      (el.querySelector('[data-testid=stop]') as HTMLButtonElement).click();
      expect(chat['stop']).toHaveBeenCalledWith('s1', 7);
      // 入力しても、この画面からは送れない
      c.input = '次';
      await f.whenStable();
      expect((el.querySelector('[data-testid=send]') as HTMLButtonElement).disabled).toBe(true);
      await c.send();
      expect(chat['ask']).not.toHaveBeenCalled();
      // 履歴の取り直しに失敗したら、中止できる状態をやめる
      chat['messages'].mockRejectedValueOnce(new Error('x'));
      await c.loadMessages('s1');
      expect(c.stoppable()).toBe(false);
    });

    it('生成中も入力でき、送信ボタンは「送信待ちに追加」になる。入力を加えると入力欄が空になる(空・6 件目は加えない)', async () => {
      const { c, f, el } = await create();
      c.currentId.set('s1');
      const h = hold();
      c.input = '最初';
      const p = c.send();
      await vi.waitFor(() => expect(c.busy()).toBe(true));
      await f.whenStable();
      const ta = el.querySelector('[data-testid=chat-input]') as HTMLTextAreaElement;
      const send = () => el.querySelector('[data-testid=send]') as HTMLButtonElement;
      expect(ta.disabled).toBe(false);
      expect(ta.placeholder).toBe('回答の生成中も入力できます(Enter で送信待ちに追加)');
      expect(send().getAttribute('aria-label')).toBe('送信待ちに追加');
      expect(send().disabled).toBe(true); // 入力が空
      c.input = '  ';
      await c.send();
      expect(c.queue().items).toEqual([]);
      for (const q of ['q1', 'q2', 'q3', 'q4', 'q5']) {
        c.input = q;
        await c.send();
        expect(c.input).toBe('');
      }
      c.input = 'q6';
      await f.whenStable();
      expect(send().disabled).toBe(true); // 5 件で満杯
      await c.send();
      expect(c.queue().items).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
      expect(c.input).toBe('q6');
      expect(el.querySelector('[data-testid=send-queue-count]')?.textContent).toContain('5 件');
      expect(el.querySelector('[data-testid=send-queue-full]')).not.toBeNull();
      expect(el.querySelectorAll('[data-testid=send-queue-item]').length).toBe(5);
      h.fail(new Error('x'));
      await p;
    });

    it('回答が終わると、先頭から順に同じセッションへ送り、なくなると止まる', async () => {
      const { c } = await create();
      c.currentId.set('s1');
      const h = hold();
      c.input = '最初';
      const p = c.send();
      await vi.waitFor(() => expect(c.busy()).toBe(true));
      for (const q of ['q1', 'q2']) {
        c.input = q;
        await c.send();
      }
      c.input = '書きかけ';
      h.done();
      await p;
      expect(chat['ask'].mock.calls.map((x) => x[1])).toEqual(['最初', 'q1', 'q2']);
      expect(c.queue().items).toEqual([]);
      expect(c.input).toBe('書きかけ'); // 待っている間の入力は消さない
    });

    it('エラーの回答・送れなかったときは送信を止め、残りを残して、「続きを送る」で再開する', async () => {
      const { c } = await create();
      c.currentId.set('s1');
      // エラーの回答で終わる
      chat['ask'].mockImplementationOnce(async (_i: string, _q: string, _f: string[], on: (e: ChatEvent) => void) => {
        on({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: 't' } });
        on({ type: 'assistant_message', message: { ...msg(2, 'assistant'), status: 'error' } });
      });
      c.queue.set({ sessionId: 's1', items: ['q1', 'q2'], stopped: false });
      c.input = '最初';
      await c.send();
      expect(chat['ask']).toHaveBeenCalledTimes(1);
      expect(c.queue()).toEqual({ sessionId: 's1', items: ['q1', 'q2'], stopped: true });
      // 再開すると続きを送る
      await c.resumeQueue();
      expect(chat['ask'].mock.calls.map((x) => x[1])).toEqual(['最初', 'q1', 'q2']);
      expect(c.queue().items).toEqual([]);
      // 送れなかった(受け付け前の失敗)ときも止める。質問は入力欄に戻る
      chat['ask'].mockRejectedValueOnce(new Error('通信エラー'));
      c.queue.set({ sessionId: 's1', items: ['r1'], stopped: false });
      c.input = '次';
      await c.send();
      expect(c.queue()).toEqual({ sessionId: 's1', items: ['r1'], stopped: true });
      expect(c.input).toBe('次');
      // 生成中に再開しても、その場では送らない(回答の後に送る)
      const h = hold();
      c.input = '生成中';
      const p3 = c.send();
      await vi.waitFor(() => expect(c.busy()).toBe(true));
      c.queue.set({ sessionId: 's1', items: ['w1'], stopped: true });
      await c.resumeQueue();
      expect(c.queue()).toEqual({ sessionId: 's1', items: ['w1'], stopped: false });
      expect(chat['ask'].mock.calls.map((x) => x[1]).at(-1)).toBe('生成中');
      h.done();
      await p3;
      expect(chat['ask'].mock.calls.map((x) => x[1]).at(-1)).toBe('w1');
      // 止めている間・送信中は resumeQueue が何もしない
      c.queue.set({ sessionId: 's1', items: [], stopped: true });
      await c.resumeQueue();
      expect(c.queue().stopped).toBe(false);
    });

    it('取り消すと外れ、入力欄が空なら本文が戻る(範囲外は何もしない)', async () => {
      const { c } = await create();
      c.queue.set({ sessionId: null, items: ['a', 'b', 'c'], stopped: false });
      c.cancelQueued(9);
      expect(c.queue().items).toEqual(['a', 'b', 'c']);
      c.cancelQueued(1);
      expect(c.queue().items).toEqual(['a', 'c']);
      expect(c.input).toBe('b');
      c.cancelQueued(0); // 入力欄に文があるので戻さない
      expect(c.queue().items).toEqual(['c']);
      expect(c.input).toBe('b');
    });

    it('別のセッションを表示している間は送らずに隠し、戻ると出る。HTML として解釈しない', async () => {
      const { c, f, el } = await create();
      c.currentId.set('s1');
      c.queue.set({ sessionId: 's1', items: ['<b>x</b>'], stopped: false });
      await f.whenStable();
      expect(el.querySelector('[data-testid=send-queue-item]')?.textContent).toContain('<b>x</b>');
      expect(el.querySelector('[data-testid=send-queue-item] b')).toBeNull();
      c.currentId.set('s2');
      await f.whenStable();
      expect(c.queueVisible()).toBe(false);
      expect(el.querySelector('[data-testid=send-queue]')).toBeNull();
      c.input = '質問';
      await c.send(); // s2 の質問は送るが、s1 の送信待ちは送らず止める
      expect(chat['ask'].mock.calls.map((x) => x[1])).toEqual(['質問']);
      expect(c.queue()).toEqual({ sessionId: 's1', items: ['<b>x</b>'], stopped: true });
      c.currentId.set('s1');
      await f.whenStable();
      expect(el.querySelector('[data-testid=send-queue-resume]')).not.toBeNull();
      // セッションが決まる前に積んだ送信待ちは、最初の質問のセッションのものになる
      c.queue.set({ sessionId: null, items: ['q'], stopped: false });
      c.input = '先';
      await c.send();
      expect(c.queue().sessionId).toBe('s1');
    });
  });

  it('新規・選択(送信中は無効)', async () => {
    const { c } = await create();
    await c.newChat();
    expect(router.navigate).toHaveBeenCalledWith(['/chat']);
    await c.select('s2');
    expect(router.navigate).toHaveBeenCalledWith(['/chat', 's2']);
    c.busy.set(true);
    await c.newChat();
    await c.select('s1');
    expect(router.navigate).toHaveBeenCalledTimes(2);
  });

  it('名前変更(変更なし・空・成功・失敗)', async () => {
    const { c, f, el } = await create();
    const s1 = c.sessions()[0];
    c.startRename(s1);
    await f.whenStable();
    expect(el.querySelector('[data-testid=rename-input]')).not.toBeNull();
    await c.commitRename(s1);
    expect(chat['rename']).not.toHaveBeenCalled();
    c.startRename(s1);
    c.editTitle = '  ';
    await c.commitRename(s1);
    expect(chat['rename']).not.toHaveBeenCalled();
    chat['rename'].mockResolvedValue(sess('s1', '改名'));
    c.startRename(s1);
    c.editTitle = '改名';
    await c.commitRename(s1);
    expect(c.sessions()[0].title).toBe('改名');
    expect(c.sessions()[1].title).toBe('two');
    chat['rename'].mockRejectedValue(new Error('失敗'));
    c.editTitle = 'x';
    await c.commitRename(c.sessions()[0]);
    expect(c.error()).toBe('失敗');
    expect(c.editingId()).toBeNull();
  });

  it('削除(キャンセル・成功・現在のセッション・失敗)', async () => {
    const { c } = await create();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await c.remove(c.sessions()[0]);
    expect(chat['remove']).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    c.currentId.set('s1');
    await c.remove(c.sessions()[0]);
    expect(c.sessions().map((s) => s.id)).toEqual(['s2']);
    expect(router.navigate).toHaveBeenCalledWith(['/chat']);
    await c.remove(c.sessions()[0]);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    chat['remove'].mockRejectedValue(new Error('生成中'));
    c.sessions.set([sess('s3')]);
    await c.remove(c.sessions()[0]);
    expect(c.error()).toBe('生成中');
    confirmSpy.mockRestore();
  });

  it('添付: セッションを作成してアップロード、取り消し、失敗', async () => {
    const { c, f, el } = await create();
    chat['upload'].mockImplementation(async (_id: string, fl: File) => file(fl.name));
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [new File(['a'], 'a'), new File(['b'], 'b')] });
    await c.onFiles({ target: input } as unknown as Event);
    expect(chat['create']).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/chat', 'new'], { replaceUrl: true });
    expect(c.pendingFiles().map((x) => x.id)).toEqual(['a', 'b']);
    expect(c.sessions()[0].id).toBe('new');
    // 作成したセッションへの遷移では再読込しない(1 回だけスキップ)
    chat['messages'].mockClear();
    params.next(convertToParamMap({ id: 'new' }));
    expect(chat['messages']).not.toHaveBeenCalled();
    await f.whenStable();
    expect(el.querySelector('[data-testid=pending-files]')?.textContent).toContain('a.txt');
    c.removePending(c.pendingFiles()[0]);
    expect(c.pendingFiles().map((x) => x.id)).toEqual(['b']);

    await c.onFiles({ target: Object.defineProperty(document.createElement('input'), 'files', { value: [] }) } as unknown as Event);
    await c.onFiles({ target: Object.defineProperty(document.createElement('input'), 'files', { value: null }) } as unknown as Event);
    chat['upload'].mockRejectedValue(new Error('拡張子エラー'));
    await c.onFiles({ target: Object.defineProperty(document.createElement('input'), 'files', { value: [new File(['x'], 'x.exe')] }) } as unknown as Event);
    expect(c.error()).toBe('拡張子エラー');
    expect(c.uploading()).toBe(false);
    expect(chat['create']).toHaveBeenCalledTimes(1);
  });

  it('アップロード中の表示', async () => {
    const { c, f, el } = await create();
    c.uploading.set(true);
    await f.whenStable();
    expect(el.textContent).toContain('アップロード中');
  });

  it('Enter で送信、Shift+Enter・IME 変換中は送信しない', async () => {
    const { c } = await create();
    const send = vi.spyOn(c, 'send').mockResolvedValue();
    const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { cancelable: true, ...init });
    const e1 = ev({ key: 'Enter' });
    c.onKeydown(e1);
    expect(e1.defaultPrevented).toBe(true);
    c.onKeydown(ev({ key: 'Enter', shiftKey: true }));
    c.onKeydown(ev({ key: 'Enter', isComposing: true }));
    c.onKeydown(ev({ key: 'a' }));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('入力欄が空のとき ↑ で前の質問、↓ で次の質問を出す(書き換えたら止める。修飾キー・IME 変換中は扱わない)', async () => {
    const { c } = await create();
    const ta = document.createElement('textarea');
    const key = (k: string, init: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent('keydown', { cancelable: true, key: k, ...init });
      Object.defineProperty(e, 'target', { value: ta });
      c.onKeydown(e);
      ta.value = c.input;
      return e;
    };
    // 質問がなければ何もしない(カーソルの移動を止めない)
    c.messages.set([]);
    expect(key('ArrowUp').defaultPrevented).toBe(false);
    c.messages.set([msg(1, 'user', { content: '一つ目' }), msg(2, 'assistant'), msg(3, 'user', { content: '二つ目' }), msg(4, 'assistant')]);
    // 空でなければ扱わない。↓ も、出していないときは扱わない
    c.input = '書きかけ';
    expect(key('ArrowUp').defaultPrevented).toBe(false);
    c.input = '';
    expect(key('ArrowDown').defaultPrevented).toBe(false);
    // 修飾キー・IME 変換中は扱わない
    for (const init of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { isComposing: true }]) key('ArrowUp', init);
    expect(c.input).toBe('');
    // ↑ で新しい順に出し、いちばん古いところで止まる
    expect(key('ArrowUp').defaultPrevented).toBe(true);
    expect(c.input).toBe('二つ目');
    await new Promise((r) => setTimeout(r, 0));
    expect(ta.selectionStart).toBe('二つ目'.length);
    key('ArrowUp');
    expect(c.input).toBe('一つ目');
    expect(key('ArrowUp').defaultPrevented).toBe(true);
    expect(c.input).toBe('一つ目');
    // ↓ で新しい方へ戻り、最後は空になる
    key('ArrowDown');
    expect(c.input).toBe('二つ目');
    key('ArrowDown');
    expect(c.input).toBe('');
    // 書き換えたら、↑↓ は通常の動き(カーソルの移動)に戻る
    key('ArrowUp');
    c.input = '二つ目と追記';
    expect(key('ArrowUp').defaultPrevented).toBe(false);
    expect(c.input).toBe('二つ目と追記');
    // セッションを切り替えたら、最初から
    key('ArrowUp', {});
    c.input = '';
    await c.loadMessages(null);
    c.messages.set([msg(5, 'user', { content: '別のセッション' })]);
    key('ArrowUp');
    expect(c.input).toBe('別のセッション');
    // textarea 以外から呼ばれてもカーソルは触らない
    c.input = '';
    const e = new KeyboardEvent('keydown', { cancelable: true, key: 'ArrowUp' });
    c.onKeydown(e);
    expect(c.input).toBe('別のセッション');
  });

  it('送信: イベントを反映し、タイトル・一覧を更新', async () => {
    const { c, f, el } = await create();
    c.currentId.set('s2');
    c.pendingFiles.set([file('f1')]);
    chat['ask'].mockImplementation(async (_id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
      expect(c.busy()).toBe(true);
      on({ type: 'user_message', message: msg(1, 'user', { files: [file('f1')] }), session: { id: 's2', title: '質問タイトル' } });
      on({ type: 'progress', text: '検索中' });
      expect(c.progress()).toBe('検索中');
      on({
        type: 'assistant_message',
        message: msg(2, 'assistant', {
          content: '**答え**',
          files: [file('o1', { kind: 'output' }), file('o2', { expired: true })],
          citations: [{ path: 'a/b.md', original: 'a/b.xlsx', originalSheet: '2' }, { path: 'c.md' }, { path: 'd.md', original: 'd/手順.pdf' }],
        }),
      });
      on({ type: 'done' });
    });
    c.input = '  質問  ';
    await c.send();
    expect(chat['ask']).toHaveBeenCalledWith('s2', '質問', ['f1'], expect.any(Function));
    expect(c.input).toBe('');
    expect(c.pendingFiles()).toEqual([]);
    expect(c.busy()).toBe(false);
    expect(c.progress()).toBe('');
    expect(c.sessions().map((s) => s.title)).toEqual(['質問タイトル', 'one']);
    await f.whenStable();
    expect(el.querySelectorAll('[data-testid=file-link]').length).toBe(2);
    expect(el.textContent).toContain('(期限切れ)');
    expect(el.querySelectorAll('[data-testid=citation-link]').length).toBe(3);
    const originals = el.querySelectorAll('[data-testid=original-link]');
    expect(Array.from(originals).map((a) => a.textContent?.trim())).toEqual(['原本 Excel', '原本 PDF']);
    expect(originals[1].getAttribute('href')).not.toContain('sheet=');
    expect(el.querySelector('[data-testid=original-link]')?.getAttribute('href')).toContain('root=originals');
    expect(el.querySelector('[data-testid=original-link]')?.getAttribute('href')).toContain('sheet=2');
  });

  it('送信: 新規セッション作成・ブロック/エラー表示・例外', async () => {
    const { c, f, el } = await create();
    chat['ask'].mockImplementation(async (id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
      on({ type: 'user_message', message: msg(1, 'user'), session: { id, title: 't' } });
      on({ type: 'assistant_message', message: msg(2, 'assistant', { status: 'blocked', content: '遮断' }) });
      on({ type: 'assistant_message', message: msg(3, 'assistant', { status: 'error', content: 'エラー: x' }) });
    });
    c.input = 'q';
    await c.send();
    expect(chat['create']).toHaveBeenCalled();
    expect(c.sessions()[0]).toMatchObject({ id: 'new', title: 't' });
    await f.whenStable();
    expect(el.textContent).toContain('ガードレールにより遮断されました');
    expect(el.textContent).toContain('エラー');

    chat['ask'].mockRejectedValue(new Error('回答の生成中です'));
    c.input = 'q2';
    await c.send();
    expect(c.error()).toBe('回答の生成中です');
    await f.whenStable();
    expect(el.querySelector('[data-testid=chat-error]')?.textContent).toContain('生成中');
  });

  it('送信しない条件(空・送信中・アップロード中)', async () => {
    const { c } = await create();
    c.input = '   ';
    await c.send();
    c.input = 'q';
    c.busy.set(true);
    await c.send();
    c.busy.set(false);
    c.uploading.set(true);
    await c.send();
    expect(chat['ask']).not.toHaveBeenCalled();
  });

  it('進捗表示とスクロール(描画後にも再スクロール)', async () => {
    const { c, f, el } = await create();
    c.progress.set('考えています…');
    await f.whenStable();
    expect(el.querySelector('[data-testid=progress]')?.textContent).toContain('考えています');
    const scroller = el.querySelector('[data-testid=messages]') as HTMLElement;
    Object.defineProperty(scroller, 'scrollHeight', { value: 999, configurable: true });
    c.messages.set([msg(1, 'user')]);
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 450));
    expect(scroller.scrollTop).toBe(999);
  });

  it('モデル選択: 新規チャットでは作成時に渡し、既存セッションでは保存する', async () => {
    const { c, f, el } = await create();
    await f.whenStable();
    const select = () => el.querySelector('[data-testid=model-select]') as HTMLSelectElement;
    expect(Array.from(select().options).map((o) => o.textContent?.trim())).toEqual(['base(既定)', 'fast', 'big']);
    expect(c.selectedModel()).toBe('');
    // 新規チャット: 作成時に選択モデルを渡す
    select().value = 'fast';
    select().dispatchEvent(new Event('change'));
    await f.whenStable();
    expect(c.draftModel()).toBe('fast');
    expect(c.selectedModel()).toBe('fast');
    c.input = 'q';
    await c.send();
    expect(chat['create']).toHaveBeenCalledWith('fast', null);

    // 既存セッション: 変更を保存。既定を選ぶと null
    c.sessions.set([sess('s1', 'one', 'big'), sess('s2', 'two', 'removed')]);
    c.currentId.set('s1');
    expect(c.selectedModel()).toBe('big');
    await c.changeModel('');
    expect(chat['setModel']).toHaveBeenCalledWith('s1', null);
    expect(c.sessions()[0].model).toBeNull();
    // 管理者が外したモデルは既定として表示
    c.currentId.set('s2');
    expect(c.selectedModel()).toBe('');
    chat['setModel'].mockRejectedValue(new Error('選択できないモデルです'));
    await c.changeModel('fast');
    expect(c.error()).toBe('選択できないモデルです');
  });

  it('既定のモデルが未設定なら「未設定(既定)」と出す', async () => {
    const { c, f, el } = await create();
    c.modelChoices.set({ models: [], defaultModel: '' });
    await f.whenStable();
    const select = el.querySelector('[data-testid=model-select]') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual(['未設定(既定)']);
  });

  it('モデル一覧の取得失敗・回答に使ったモデルの表示', async () => {
    chat['models'].mockRejectedValue(new Error('取得失敗'));
    chat['messages'].mockResolvedValue({ messages: [msg(1, 'user'), msg(2, 'assistant', { model: 'fast' })], busy: false });
    params.next(convertToParamMap({ id: 's1' }));
    const { c, f, el } = await create();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(c.error()).toBe('取得失敗');
    expect(c.modelChoices()).toBeNull();
    expect(c.otherModels()).toEqual([]);
    expect(el.querySelector('[data-testid=model-select]')).toBeNull();
    expect(el.querySelector('[data-testid=answer-model]')?.textContent).toBe('fast');
  });

  it('質問の日時と回答時間を表示し、時間のない回答・読めない日時には出さない', async () => {
    const at = new Date(2026, 11, 14, 9, 5, 7).toISOString();
    chat['messages'].mockResolvedValue({
      messages: [
        msg(1, 'user', { createdAt: at }),
        msg(2, 'assistant', { durationMs: 65_400, model: 'fast', createdAt: at }),
        msg(3, 'user', { createdAt: 'bad' }),
        msg(4, 'assistant', { status: 'blocked' }),
        msg(5, 'assistant', { status: 'error', durationMs: 1234 }),
        // 古いサーバの応答など、durationMs のない回答
        msg(6, 'assistant', { durationMs: undefined as unknown as null }),
      ],
      busy: false,
    });
    params.next(convertToParamMap({ id: 's1' }));
    const { f, el } = await create();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    const times = el.querySelectorAll('[data-testid=message-time]');
    expect(times).toHaveLength(1);
    expect(times[0].textContent).toBe('2026/12/14 09:05');
    expect(times[0].getAttribute('datetime')).toBe(at);
    expect(times[0].getAttribute('title')).toBe('2026/12/14 09:05:07');
    const assistants = el.querySelectorAll('[data-testid=message-assistant]');
    expect(assistants[0].querySelector('[data-testid=answer-duration]')?.textContent).toBe('回答時間 1 分 05 秒');
    expect(assistants[0].querySelector('[data-testid=answer-model]')?.textContent).toBe('fast');
    // この機能より前の回答には出さない。回答には日時を出さない
    expect(assistants[1].querySelector('[data-testid=answer-duration]')).toBeNull();
    expect(assistants[2].querySelector('[data-testid=answer-duration]')?.textContent).toBe('回答時間 1.2 秒');
    expect(assistants[3].querySelector('[data-testid=answer-duration]')).toBeNull();
    expect(el.querySelectorAll('[data-testid=message-assistant] [data-testid=message-time]')).toHaveLength(0);
  });

  it('回答のコピー: Markdown 本文をコピーし、結果を 2 秒表示する(失敗時も表示)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('isSecureContext', true);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    chat['messages'].mockResolvedValue({
      messages: [msg(1, 'user'), msg(2, 'assistant', { content: '# 見出し\n\n- 項目' }), msg(3, 'assistant', { status: 'blocked', content: '遮断' })],
      busy: false,
    });
    params.next(convertToParamMap({ id: 's1' }));
    const { c, f, el } = await create();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    vi.useFakeTimers();
    try {
      const buttons = el.querySelectorAll<HTMLButtonElement>('[data-testid=copy-answer]');
      expect(buttons.length).toBe(2); // 利用者の質問にはコピーボタンを出さない
      expect(buttons[0].textContent?.trim()).toBe('コピー');
      buttons[0].click();
      await vi.advanceTimersByTimeAsync(0);
      f.detectChanges();
      expect(writeText).toHaveBeenCalledWith('# 見出し\n\n- 項目');
      expect(c.copied()).toEqual({ id: 2, ok: true });
      expect(buttons[0].classList.contains('done')).toBe(true);
      expect(buttons[0].textContent?.trim()).toBe('コピーしました');
      expect(buttons[1].textContent?.trim()).toBe('コピー');

      writeText.mockRejectedValue(new Error('denied'));
      Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
      buttons[1].click();
      await vi.advanceTimersByTimeAsync(1500);
      f.detectChanges();
      expect(c.copied()).toEqual({ id: 3, ok: false });
      expect(buttons[1].classList.contains('failed')).toBe(true);
      expect(buttons[1].textContent?.trim()).toBe('コピーできませんでした');
      expect(buttons[0].textContent?.trim()).toBe('コピー');
      await vi.advanceTimersByTimeAsync(400); // 最後のコピーから 1.9 秒: まだ表示中
      expect(c.copied()).toEqual({ id: 3, ok: false });
      await vi.advanceTimersByTimeAsync(100); // 2 秒で消える
      f.detectChanges();
      expect(c.copied()).toBeNull();
      expect(buttons[1].textContent?.trim()).toBe('コピー');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      delete (navigator as unknown as Record<string, unknown>)['clipboard'];
      delete (document as unknown as Record<string, unknown>)['execCommand'];
    }
  });

  it('思考の過程: 生成中は順に出し、回答で消して折りたたみで残す。別のセッションの分は出さず、コピーに含めない', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('isSecureContext', true);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { c, f, el } = await create();
    c.currentId.set('s1');
    const steps = [
      { kind: 'reasoning' as const, text: '対象を考える <b>太字</b>' },
      { kind: 'command' as const, text: 'rg 手順 ./knowledge/' },
    ];
    chat['ask'].mockImplementation(async (_id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
      on({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: 'one' } });
      on({ type: 'progress', text: '検索中' });
      on({ type: 'thought', step: steps[0] });
      f.detectChanges();
      let live = el.querySelectorAll('[data-testid=live-thoughts] [data-testid=thought-step]');
      expect(live).toHaveLength(1);
      on({ type: 'thought', step: steps[1] });
      f.detectChanges();
      live = el.querySelectorAll('[data-testid=live-thoughts] [data-testid=thought-step]');
      expect([...live].map((l) => l.textContent?.trim())).toEqual(['考え対象を考える <b>太字</b>', '実行rg 手順 ./knowledge/']);
      expect(live[1].classList.contains('command')).toBe(true);
      on({ type: 'assistant_message', message: msg(2, 'assistant', { content: '本文', thoughts: steps }) });
      expect(c.liveThoughts()).toEqual([]);
    });
    c.input = '質問';
    await c.send();
    await f.whenStable();
    expect(el.querySelector('[data-testid=live-thoughts]')).toBeNull();
    const details = el.querySelector('[data-testid=thoughts]') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('思考の過程(2 件)');
    expect(details.querySelectorAll('[data-testid=thought-step]')).toHaveLength(2);
    // コピーは本文だけ
    (el.querySelector('[data-testid=copy-answer]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('本文'));
    // 思考の過程のない回答には出さない。送信と画面の切り替えで生成中の一覧を空にする
    c.messages.set([msg(3, 'assistant')]);
    await f.whenStable();
    expect(el.querySelector('[data-testid=thoughts]')).toBeNull();
    c.liveThoughts.set(steps);
    await c.loadMessages(null);
    expect(c.liveThoughts()).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('思考の過程: 生成中のセッションを離れている間も集め、戻ると続きから出す。回答は離れていても一覧を空にする', async () => {
    const { c, f, el } = await create();
    c.currentId.set('s1');
    chat['messages'].mockResolvedValue({ messages: [], busy: true });
    let release!: () => void;
    chat['ask'].mockImplementation(async (_id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
      on({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: 'one' } });
      on({ type: 'thought', step: { kind: 'reasoning', text: 'a' } });
      // 別のセッションへ移る。その間に届いた分も集める
      c.currentId.set('s2');
      await c.loadMessages('s2');
      on({ type: 'thought', step: { kind: 'command', text: 'b' } });
      expect(c.liveThoughts()).toHaveLength(2);
      f.detectChanges();
      expect(el.querySelector('[data-testid=live-thoughts]')).toBeNull();
      // 生成中のセッションへ戻る: 集めた分を消さない
      c.currentId.set('s1');
      await c.loadMessages('s1');
      expect(c.liveThoughts()).toHaveLength(2);
      f.detectChanges();
      expect(el.querySelectorAll('[data-testid=live-thoughts] [data-testid=thought-step]')).toHaveLength(2);
      // 離れている間に回答が届いても一覧を空にする
      c.currentId.set('s2');
      on({ type: 'assistant_message', message: msg(2, 'assistant') });
      expect(c.liveThoughts()).toEqual([]);
      await new Promise<void>((r) => (release = r));
    });
    c.input = '質問';
    const sending = c.send();
    await vi.waitFor(() => expect(release).toBeDefined());
    release();
    await sending;
    expect(c.liveThoughts()).toEqual([]);
  });

  it('経路: route イベントで途中の経路を出し、確定した経路で置き換えて読み上げる', async () => {
    const { c, f, el } = await create();
    c.currentId.set('s1');
    vi.useFakeTimers();
    try {
      chat['ask'].mockImplementation(async (_id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
        on({ type: 'user_message', message: msg(1, 'user'), session: { id: 's1', title: 'one' } });
        on({ type: 'progress', text: '検索中' });
        f.detectChanges();
        expect(el.querySelector('[data-testid=route-pending]')?.textContent).toContain('見極め中');
        on({ type: 'route', agent: 'sys1-search' });
        on({ type: 'route', agent: 'sys1-search' });
        expect(c.pendingAgents()).toEqual(['sys1-search']);
        await vi.advanceTimersByTimeAsync(0);
        expect(c.announce()).toBe('sys1-search を選びました');
        f.detectChanges();
        expect(el.querySelector('[data-testid=route-pending]')?.textContent).toContain('sys1-search');
        on({
          type: 'assistant_message',
          message: msg(2, 'assistant', {
            routes: [
              { system: 'system1', environment: '本番', agent: 'sys1-search', reason: '理由' },
              { system: 'system2', agent: 'b' },
            ],
          }),
        });
      });
      c.input = '質問';
      await c.send();
      expect(c.pendingAgents()).toEqual([]);
      expect(c.announce()).toBe('');
      await vi.advanceTimersByTimeAsync(0);
      expect(c.announce()).toBe('system1・本番・sys1-search、system2・bを選びました');
      f.detectChanges();
      expect(el.querySelectorAll('[data-testid=route-line]').length).toBe(2);
      expect(el.querySelector('[data-testid=route-pending]')).toBeNull();
      expect(el.querySelector('[data-testid=announce]')?.getAttribute('aria-live')).toBe('polite');
      // 経路のない回答には経路を出さない
      c.messages.set([msg(3, 'assistant')]);
      f.detectChanges();
      expect(el.querySelector('[data-testid=route-trail]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('確認: 本文の代わりにカードを出し、選択肢を質問として送り、直後の質問が一致すれば回答済み', async () => {
    const { c, f, el } = await create();
    c.currentId.set('s1');
    const clarify = { question: 'どちら?', reason: '両方', options: ['system1', 'system2'] };
    vi.useFakeTimers();
    try {
      chat['ask'].mockImplementationOnce(async (_id: string, _q: string, _ids: string[], on: (e: ChatEvent) => void) => {
        on({ type: 'assistant_message', message: msg(2, 'assistant', { content: 'どちら?\n\n両方', clarify }) });
      });
      c.input = 'バッチは?';
      await c.send();
      await vi.advanceTimersByTimeAsync(0);
      expect(c.announce()).toBe('確認があります: どちら?');
      f.detectChanges();
      expect(el.querySelector('[data-testid=clarify-card]')).not.toBeNull();
      expect(el.querySelector('app-markdown')).toBeNull();
      expect(c.answeredOptions().size).toBe(0);
      chat['ask'].mockImplementationOnce(async (_id: string, q: string, _ids: string[], on: (e: ChatEvent) => void) => {
        expect(c.busy()).toBe(true);
        f.detectChanges();
        expect(el.querySelector<HTMLButtonElement>('[data-testid=clarify-option]')?.disabled).toBe(true);
        on({ type: 'user_message', message: msg(3, 'user', { content: q }), session: { id: 's1', title: 'one' } });
      });
      el.querySelectorAll<HTMLButtonElement>('[data-testid=clarify-option]')[1].click();
      await vi.advanceTimersByTimeAsync(0);
      expect(chat['ask']).toHaveBeenLastCalledWith('s1', 'system2', [], expect.any(Function));
      expect(c.answeredOptions().get(2)).toBe('system2');
      f.detectChanges();
      expect(el.querySelector('.clarify-option.chosen')?.textContent).toContain('system2');
      // 選択肢と一致しない質問・利用者以外が続く場合は未回答
      c.messages.set([msg(2, 'assistant', { clarify }), msg(3, 'user', { content: '自由入力' }), msg(4, 'assistant', { clarify }), msg(5, 'assistant')]);
      expect(c.answeredOptions().size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('フィードバック: 保存済みの評価とメモを出し、保存・取り消しを一覧に反映する', async () => {
    chat['setFeedback'] = vi.fn(async (_s: string, _id: number, f: unknown) => f);
    chat['deleteFeedback'] = vi.fn().mockResolvedValue(undefined);
    chat['messages'].mockResolvedValue({
      messages: [msg(1, 'user'), msg(2, 'assistant', { feedback: { rating: 'bad', memo: '別の場所も' } }), msg(3, 'assistant', { status: 'error' })],
      busy: false,
    });
    params.next(convertToParamMap({ id: 's1' }));
    const { f, c, el } = await create();
    await c.loadMessages('s1');
    await f.whenStable();
    const bars = el.querySelectorAll('[data-testid=feedback-bar]');
    expect(bars.length).toBe(1);
    expect(el.querySelector('[data-testid=feedback-bad]')?.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('[data-testid=feedback-memo-view]')?.textContent).toContain('メモ: 別の場所も');
    el.querySelector<HTMLElement>('[data-testid=feedback-good]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect(chat['setFeedback']).toHaveBeenCalledWith('s1', 2, { rating: 'good', memo: '別の場所も' });
    expect(c.messages()[1].feedback).toEqual({ rating: 'good', memo: '別の場所も' });
    c.setFeedback(2, null);
    expect(c.messages()[1]).not.toHaveProperty('feedback');
  });

  it('ウェルカムに案内できるシステムを表示する', async () => {
    const auth = TestBed.inject(AuthService) as unknown as { config: ReturnType<typeof signal<{ title: string; welcomeMessage: string; systems?: string[] }>> };
    auth.config.set({ title: 'QA', welcomeMessage: 'ようこそ', systems: ['system1', 'system2'] });
    const { el } = await create();
    expect(el.querySelectorAll('[data-testid=welcome-systems] li').length).toBe(2);
    auth.config.set({ title: 'QA', welcomeMessage: 'ようこそ', systems: [] });
    await TestBed.inject(Router).navigate([]);
  });

  it('routeLabel は環境がなければ省く', () => {
    expect(routeLabel({ system: 'a', agent: 'c' })).toBe('a・c');
    expect(routeLabel({ system: 'a', environment: 'b', agent: 'c' })).toBe('a・b・c');
  });

  it('スクロール対象が無くてもエラーにならない', async () => {
    const { c } = await create();
    expect(() => (c as unknown as { scrollToBottom(): void }).scrollToBottom.call({ scroller: () => undefined })).not.toThrow();
  });

  describe('対象システムの指定', () => {
    const setSystems = (systems?: string[]) =>
      (TestBed.inject(AuthService).config as ReturnType<typeof signal<object>>).set({ title: 'QA', welcomeMessage: 'ようこそ', systems });
    const select = (el: HTMLElement) => el.querySelector<HTMLSelectElement>('[data-testid=system-select]');
    async function choose(f: { whenStable: () => Promise<unknown> }, el: HTMLElement, value: string) {
      const s = select(el)!;
      s.value = value;
      s.dispatchEvent(new Event('change'));
      await f.whenStable();
    }

    it('案内できるシステムがなければ選択欄を出さない', async () => {
      const { el } = await create();
      expect(select(el)).toBeNull();
      setSystems([]);
      TestBed.tick();
      expect(select(el)).toBeNull();
    });

    it('選択欄は自動と案内できるシステム。新規チャットでは作成時に指定する', async () => {
      setSystems(['system1', 'system2']);
      const { f, c, el } = await create();
      const s = select(el)!;
      expect(s.getAttribute('aria-label')).toBe('対象システム');
      expect([...s.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
        ['', '自動(質問から判断)'],
        ['system1', 'system1'],
        ['system2', 'system2'],
      ]);
      await choose(f, el, 'system2');
      expect(c.draftSystem()).toBe('system2');
      expect(chat['setSystem']).not.toHaveBeenCalled();
      c.input = '質問';
      await c.send();
      expect(chat['create']).toHaveBeenCalledWith(null, 'system2');
    });

    it('既存のセッションでは保存し、失敗したらエラーを出して元に戻す。外されたシステムは自動', async () => {
      setSystems(['system1', 'system2']);
      chat['list'].mockResolvedValue([sess('s1', 'one', null, 'system1'), sess('s2', 'two', null, 'removed')]);
      params.next(convertToParamMap({ id: 's1' }));
      const { f, c, el } = await create();
      expect(select(el)!.value).toBe('system1');
      await choose(f, el, 'system2');
      expect(chat['setSystem']).toHaveBeenCalledWith('s1', 'system2');
      expect(c.selectedSystem()).toBe('system2');

      chat['setSystem'].mockRejectedValueOnce(new Error('保存できません'));
      await choose(f, el, '');
      expect(chat['setSystem']).toHaveBeenLastCalledWith('s1', null);
      expect(c.error()).toBe('保存できません');
      expect(select(el)!.value).toBe('system2');
      // 失敗した選択欄なしの呼び出し(ウェルカムのシステム)は、表示を変えない
      chat['setSystem'].mockRejectedValueOnce(new Error('x'));
      await c.changeSystem('system1');
      expect(c.selectedSystem()).toBe('system2');

      params.next(convertToParamMap({ id: 's2' }));
      await f.whenStable();
      expect(c.selectedSystem()).toBe('');
      expect(select(el)!.value).toBe(''); // 一覧にまだないセッション
      params.next(convertToParamMap({ id: 'unknown' }));
      await f.whenStable();
      expect(c.selectedSystem()).toBe('');
    });

    it('生成中は選べない', async () => {
      setSystems(['system1']);
      const { f, c, el } = await create();
      c.busy.set(true);
      await f.whenStable();
      expect(select(el)!.disabled).toBe(true);
      await c.changeSystem('system1');
      expect(c.draftSystem()).toBeNull();
    });

    it('指定した質問に対象システムを出す', async () => {
      chat['messages'].mockResolvedValue({ messages: [msg(1, 'user', { system: 'system1' }), msg(2, 'assistant'), msg(3, 'user')], busy: false });
      params.next(convertToParamMap({ id: 's1' }));
      const { el } = await create();
      const chips = el.querySelectorAll('[data-testid=question-system]');
      expect(chips.length).toBe(1);
      expect(chips[0].textContent?.replace(/\s+/g, ' ').trim()).toBe('対象システム: system1');
      expect(chips[0].getAttribute('title')).toBe('対象システム');
    });

    it('ウェルカムのシステムを押すと対象システムに選ぶ', async () => {
      setSystems(['system1', 'system2']);
      const { f, c, el } = await create();
      const chips = [...el.querySelectorAll<HTMLButtonElement>('.welcome-system-chip')];
      expect(chips.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
      chips[1].click();
      await f.whenStable();
      expect(c.draftSystem()).toBe('system2');
      expect(chips.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      expect(select(el)!.value).toBe('system2');
      expect(chips[1].title).toBe('自動(質問から判断)に戻す');
      // もう一度押すと自動に戻る
      chips[1].click();
      await f.whenStable();
      expect(c.draftSystem()).toBeNull();
      expect(chips.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    });

    it('新規チャットで選んだ後に外されたシステムは、作成時に送らない', async () => {
      setSystems(['system1', 'system2']);
      const { f, c, el } = await create();
      await choose(f, el, 'system1');
      setSystems(['system2']);
      await f.whenStable();
      expect(select(el)!.value).toBe('');
      c.input = '質問';
      await c.send();
      expect(chat['create']).toHaveBeenCalledWith(null, null);
    });

    it('送信は保存中の対象システム・モデルの変更が終わるのを待つ', async () => {
      setSystems(['system1', 'system2']);
      params.next(convertToParamMap({ id: 's1' }));
      let finish!: () => void;
      chat['setSystem'].mockImplementationOnce(
        (id: string, system: string | null) => new Promise((resolve) => (finish = () => resolve(sess(id, id, null, system)))),
      );
      const { f, c, el } = await create();
      void choose(f, el, 'system2');
      c.input = '質問';
      const sent = c.send();
      await new Promise((r) => setTimeout(r, 0));
      expect(chat['ask']).not.toHaveBeenCalled();
      finish();
      await sent;
      expect(chat['ask']).toHaveBeenCalled();
      expect(chat['setSystem'].mock.invocationCallOrder[0]).toBeLessThan(chat['ask'].mock.invocationCallOrder[0]);
    });
  });

  describe('セッションのピン留め', () => {
    const pinned = (id: string, at: string): ChatSession => ({ ...sess(id), pinnedAt: at });
    const titles = (el: HTMLElement, testid: string) => [...el.querySelectorAll(`[data-testid=${testid}] .session-title`)].map((b) => b.textContent?.trim());

    it('ピン留めがなければ欄を分けず、見出しも出さない', async () => {
      const { el } = await create();
      expect(el.querySelector('.session-group-label')).toBeNull();
      expect(el.querySelector('[data-testid=pinned-list]')).toBeNull();
      expect(titles(el, 'session-list')).toEqual(['one', 'two']);
      expect(el.querySelector('[data-testid=session-list]')?.getAttribute('aria-labelledby')).toBeNull();
      const btn = el.querySelector('[data-testid=pin-session]')!;
      expect(btn.getAttribute('aria-label')).toBe('ピン留め');
      expect(btn.getAttribute('title')).toBe('ピン留め');
      expect(el.querySelector('[data-testid=pin-mark]')).toBeNull();
    });

    it('ピン留めはピン留めした日時の新しい順に「ピン留め」の欄、残りは「最近」の欄に出し、印を付ける', async () => {
      chat['list'].mockResolvedValue([sess('r1'), pinned('p1', '2026-01-01'), sess('r2'), pinned('p2', '2026-02-01')]);
      const { el } = await create();
      expect([...el.querySelectorAll('.session-group-label')].map((h) => h.textContent)).toEqual(['ピン留め', '最近']);
      expect(titles(el, 'pinned-list')).toEqual(['p2', 'p1']);
      expect(titles(el, 'session-list')).toEqual(['r1', 'r2']);
      expect(el.querySelector('[data-testid=pinned-list]')?.getAttribute('aria-labelledby')).toBe('pinned-label');
      expect(el.querySelector('[data-testid=session-list]')?.getAttribute('aria-labelledby')).toBe('recent-label');
      expect(el.querySelectorAll('[data-testid=pinned-list] [data-testid=pin-mark]').length).toBe(2);
      expect(el.querySelectorAll('[data-testid=session-list] [data-testid=pin-mark]').length).toBe(0);
      const unpin = el.querySelector('[data-testid=pinned-list] [data-testid=pin-session]')!;
      expect(unpin.getAttribute('aria-label')).toBe('ピン留めを外す');
    });

    it('すべてピン留めなら「最近」の欄を出さない', async () => {
      chat['list'].mockResolvedValue([pinned('p1', '2026-01-01')]);
      const { el } = await create();
      expect([...el.querySelectorAll('.session-group-label')].map((h) => h.textContent)).toEqual(['ピン留め']);
      expect(el.querySelector('[data-testid=session-list]')).toBeNull();
    });

    it('押すとピン留め・解除して一覧を読み直す。失敗したらエラーで一覧は変えない。生成中も押せる', async () => {
      const { f, c, el } = await create();
      chat['setPinned'].mockResolvedValueOnce(pinned('s2', '2026-03-01'));
      chat['list'].mockResolvedValueOnce([pinned('s2', '2026-03-01'), sess('s1', 'one')]);
      c.busy.set(true);
      await f.whenStable();
      const btn = el.querySelectorAll<HTMLButtonElement>('[data-testid=pin-session]')[1];
      expect(btn.disabled).toBe(false);
      btn.click();
      await f.whenStable();
      expect(chat['setPinned']).toHaveBeenCalledWith('s2', true);
      expect(titles(el, 'pinned-list')).toEqual(['s2']);
      expect(titles(el, 'session-list')).toEqual(['one']);

      chat['setPinned'].mockResolvedValueOnce(sess('s2', 'two'));
      chat['list'].mockResolvedValueOnce([sess('s1', 'one'), sess('s2', 'two')]);
      await c.togglePin(c.sessions().find((s) => s.id === 's2')!);
      await f.whenStable();
      expect(chat['setPinned']).toHaveBeenLastCalledWith('s2', false);
      expect(el.querySelector('[data-testid=pinned-list]')).toBeNull();
      expect(titles(el, 'session-list')).toEqual(['one', 'two']);

      chat['setPinned'].mockRejectedValueOnce(new Error('保存できません'));
      const before = c.sessions();
      await c.togglePin(before[0]);
      expect(c.error()).toBe('保存できません');
      expect(c.sessions()).toBe(before);
    });

    it('二度押しは保存の完了まで受け付けない', async () => {
      const { f, c } = await create();
      let finish!: () => void;
      chat['setPinned'].mockImplementationOnce(() => new Promise((r) => (finish = () => r({ ...sess('s1', 'one'), pinnedAt: '2026-01-01' }))));
      const first = c.togglePin(c.sessions()[0]);
      await c.togglePin(c.sessions()[0]);
      expect(chat['setPinned']).toHaveBeenCalledTimes(1);
      finish();
      await first;
      await f.whenStable();
      expect(chat['setPinned']).toHaveBeenCalledWith('s1', true);
    });

    it('一覧にまだないセッションで質問しても、ピン留めとして扱わない', async () => {
      chat['list'].mockResolvedValue([pinned('p1', '2026-02-01'), pinned('p2', '2026-01-01')]);
      const { f, c, el } = await create();
      c.onEvent({ type: 'user_message', message: msg(1, 'user'), session: { id: 'new', title: '新しい' } }, 'new');
      await f.whenStable();
      expect(titles(el, 'pinned-list')).toEqual(['p1', 'p2']);
      expect(titles(el, 'session-list')).toEqual(['新しい']);
      expect(c.sessions()[0]).toMatchObject({ id: 'new', pinnedAt: null, model: null, system: null });
    });

    it('ピン留めしたセッションで質問しても「ピン留め」の欄の位置は変わらない', async () => {
      chat['list'].mockResolvedValue([pinned('p1', '2026-02-01'), pinned('p2', '2026-01-01'), sess('r1')]);
      params.next(convertToParamMap({ id: 'p2' }));
      const { f, c, el } = await create();
      c.onEvent({ type: 'user_message', message: msg(1, 'user'), session: { id: 'p2', title: 'p2' } }, 'p2');
      await f.whenStable();
      expect(titles(el, 'pinned-list')).toEqual(['p1', 'p2']);
      c.onEvent({ type: 'user_message', message: msg(2, 'user'), session: { id: 'r1', title: 'r1' } }, 'r1');
      await f.whenStable();
      expect(titles(el, 'session-list')).toEqual(['r1']);
    });
  });

  describe('サイドバーの開閉(chat-view 15)', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => localStorage.clear());
    const btn = (el: HTMLElement, id: 'sidebar-open' | 'sidebar-close'): HTMLButtonElement => el.querySelector(`[data-testid=${id}]`) as HTMLButtonElement;
    const rail = (el: HTMLElement): HTMLElement => el.querySelector('.sidebar-rail') as HTMLElement;
    const body = (el: HTMLElement): HTMLElement => el.querySelector('.sidebar-body') as HTMLElement;

    it('開いた状態では閉じるボタンを出し、押すと帯に畳んで開くボタンだけを出す。もう一方のボタンにフォーカスが移る', async () => {
      const { f, c, el } = await create();
      expect(c.sidebarOpen()).toBe(true);
      expect(btn(el, 'sidebar-close').getAttribute('aria-expanded')).toBe('true');
      expect(btn(el, 'sidebar-close').getAttribute('aria-label')).toBe('サイドバーを閉じる');
      expect(body(el).hidden).toBe(false);
      expect(rail(el).hidden).toBe(true);
      btn(el, 'sidebar-close').click();
      await f.whenStable();
      expect(c.sidebarOpen()).toBe(false);
      expect(el.querySelector('aside')?.classList).toContain('collapsed');
      expect(body(el).hidden).toBe(true);
      expect(rail(el).hidden).toBe(false);
      expect(btn(el, 'sidebar-open').getAttribute('aria-expanded')).toBe('false');
      expect(btn(el, 'sidebar-open').getAttribute('aria-label')).toBe('サイドバーを開く');
      await vi.waitFor(() => expect(document.activeElement).toBe(btn(el, 'sidebar-open')));
      expect(localStorage.getItem('knowledge-compass.sidebar.chat')).toBe('closed');
      btn(el, 'sidebar-open').click();
      await f.whenStable();
      expect(c.sidebarOpen()).toBe(true);
      expect(body(el).hidden).toBe(false);
      await vi.waitFor(() => expect(document.activeElement).toBe(btn(el, 'sidebar-close')));
    });

    it('閉じても質問履歴の検索の入力は残る(中身を DOM から外さない)', async () => {
      const { f, el } = await create();
      const input = el.querySelector('app-history-search input') as HTMLInputElement;
      input.value = '残る語';
      input.dispatchEvent(new Event('input'));
      btn(el, 'sidebar-close').click();
      await f.whenStable();
      btn(el, 'sidebar-open').click();
      await f.whenStable();
      expect((el.querySelector('app-history-search input') as HTMLInputElement).value).toBe('残る語');
    });

    it('保存した閉じた状態で始まる', async () => {
      localStorage.setItem('knowledge-compass.sidebar.chat', 'closed');
      const { c, el } = await create();
      expect(c.sidebarOpen()).toBe(false);
      expect(rail(el).hidden).toBe(false);
      expect(body(el).hidden).toBe(true);
    });
  });

  describe('質問履歴の検索', () => {
    const hits = {
      results: [
        {
          session: sess('s2', 'two'),
          titleRanges: [],
          matchCount: 1,
          matches: [{ messageId: 21, createdAt: '2026-01-01T00:00:00Z', text: 'm21', before: false, after: false, ranges: [[0, 3]] }],
        },
      ],
      truncated: false,
    };
    let scrolled: string[];
    beforeEach(() => {
      scrolled = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this.getAttribute('data-message-id') ?? '');
      };
      chat['searchHistory'].mockResolvedValue(hits);
    });
    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });
    const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

    async function search(f: { whenStable: () => Promise<unknown> }, el: HTMLElement, text: string) {
      const input = el.querySelector<HTMLInputElement>('[data-testid=history-search-input]')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      el.querySelector<HTMLFormElement>('form.history-search')!.dispatchEvent(new Event('submit'));
      await f.whenStable();
      await tick();
      await f.whenStable();
    }

    it('検索語がある間はセッション一覧の代わりに結果を出し、空にすると一覧に戻す', async () => {
      const { f, c, el } = await create();
      await search(f, el, 'm21');
      expect(c.searching()).toBe(true);
      expect(el.querySelectorAll('[data-testid=session-item]').length).toBe(0);
      expect(el.querySelectorAll('[data-testid=history-item]').length).toBe(1);
      el.querySelector<HTMLElement>('[data-testid=history-search-clear]')!.click();
      await f.whenStable();
      expect(c.searching()).toBe(false);
      expect(el.querySelectorAll('[data-testid=session-item]').length).toBe(2);
    });

    it('質問を選ぶとセッションを開き、その質問へスクロールして一時的に強調する。名前を選ぶと通常どおり開く', async () => {
      const { f, c, el } = await create();
      c.focusMs = 30;
      await search(f, el, 'm21');
      el.querySelector<HTMLElement>('[data-testid=history-match]')!.click();
      await f.whenStable();
      expect(router.navigate).toHaveBeenCalledWith(['/chat', 's2']);
      expect(c.focusMessageId()).toBe(21);
      chat['messages'].mockResolvedValue({ messages: [msg(20, 'assistant'), msg(21, 'user'), msg(22, 'assistant')], busy: false });
      params.next(convertToParamMap({ id: 's2' }));
      await f.whenStable();
      await tick();
      await f.whenStable();
      expect(scrolled).toContain('21');
      expect(el.querySelector('[data-message-id="21"]')?.classList.contains('message-focus')).toBe(true);
      expect(el.querySelector('[data-message-id="20"]')?.classList.contains('message-focus')).toBe(false);
      // 検索結果は開いたあとも残る
      expect(el.querySelectorAll('[data-testid=history-item]').length).toBe(1);
      expect(el.querySelector('[data-testid=history-item]')?.classList.contains('active')).toBe(true);
      // しばらくすると強調を外し、ふだんどおり末尾へスクロールする
      await tick(60);
      await f.whenStable();
      expect(c.focusMessageId()).toBeNull();
      expect(el.querySelector('.message-focus')).toBeNull();

      // 同じセッションの別の質問へは画面を移らずにスクロールする
      vi.mocked(router.navigate).mockClear();
      scrolled = [];
      await c.openHit('s2', 22);
      await tick();
      expect(router.navigate).not.toHaveBeenCalled();
      expect(scrolled).toEqual(['22']);

      // 名前を選ぶと通常どおり開き、強調を外す
      el.querySelector<HTMLElement>('[data-testid=history-title]')!.click();
      await f.whenStable();
      expect(router.navigate).toHaveBeenCalledWith(['/chat', 's2']);
      expect(c.focusMessageId()).toBeNull();
    });

    it('生成中は結果から開かない。新しいチャット・送信で強調を外す', async () => {
      const { c } = await create();
      c.busy.set(true);
      await c.openHit('s2', 21);
      expect(router.navigate).not.toHaveBeenCalled();
      expect(c.focusMessageId()).toBeNull();
      c.busy.set(false);
      await c.openHit('s2', 21);
      expect(c.focusMessageId()).toBe(21);
      await c.newChat();
      expect(c.focusMessageId()).toBeNull();
      await c.openHit('s2', 21);
      c.input = '質問';
      await c.send();
      expect(c.flashMessageId()).toBeNull();
    });

    it('強調する質問がまだ描画されていなければ何もしない。読み込みが遅くても、描画されてからその質問へ移る', async () => {
      const { f, c } = await create();
      c.focusMs = 600;
      let release!: (v: { messages: ReturnType<typeof msg>[]; busy: boolean }) => void;
      chat['messages'].mockReturnValueOnce(new Promise((r) => (release = r)));
      await c.openHit('s2', 21);
      params.next(convertToParamMap({ id: 's2' }));
      await f.whenStable();
      // 強調の時間より長く読み込みに掛かっても、移る先を忘れない
      await tick(700);
      expect(scrolled).toEqual([]);
      expect(c.focusMessageId()).toBe(21);
      expect(c.flashMessageId()).toBeNull();
      release({ messages: [msg(20, 'assistant'), msg(21, 'user')], busy: false });
      // 応答の反映 → 描画 → 描画後のスクロールの順に進める
      await tick();
      await f.whenStable();
      await tick();
      expect(scrolled).toContain('21');
      expect(c.flashMessageId()).toBe(21);
      // 描画後の 2 回目のスクロールでは、強調の時間を延ばさない
      await tick(450);
      expect(scrolled).toEqual(['21', '21']);
      expect(c.flashMessageId()).toBe(21);
      await tick(250);
      expect(c.focusMessageId()).toBeNull();
    });
  });

  it('/ でプロンプトの一覧を出し、キーで選んで入力欄に入れる', async () => {
    chat['prompts'] = vi.fn().mockResolvedValue([
      { command: '/incident', name: 'incident', knowledge: 'a', description: '障害' },
      { command: '/memo', name: 'memo', knowledge: 'b', description: '' },
    ]);
    const { c } = await create();
    const key = (k: string) => {
      const ev = new KeyboardEvent('keydown', { key: k, cancelable: true });
      c.onKeydown(ev);
      return ev.defaultPrevented;
    };
    const type = async (v: string) => {
      c.input = v;
      await c.onInput(v);
    };
    await type('/');
    expect(c.promptMatches().map((p) => p.command)).toEqual(['/incident', '/memo']);
    key('ArrowDown');
    expect(c.promptIndex()).toBe(1);
    key('ArrowUp');
    key('ArrowUp');
    expect(c.promptIndex()).toBe(1);
    expect(key('Tab')).toBe(true);
    expect(c.input).toBe('/memo ');
    expect(c.promptMatches()).toEqual([]);
    await type('/inc');
    expect(c.promptMatches()).toHaveLength(1);
    expect(key('Escape')).toBe(true);
    expect(c.promptMatches()).toEqual([]);
    await type('/inc');
    key('Enter');
    expect(c.input).toBe('/incident ');
    expect(chat['prompts']).toHaveBeenCalledTimes(1);
    // ふつうの入力の後は読み直し、失敗したら一覧を出さない
    await type('q');
    chat['prompts'].mockRejectedValue(new Error('x'));
    await type('/');
    expect(c.promptMatches()).toEqual([]);
  });

  it('ナレッジごとの調査の状態と、思考の過程の組、追加・失敗の印を出す', async () => {
    const { f, c, el } = await create();
    params.next(convertToParamMap({ id: 's1' }));
    await f.whenStable();
    c.busy.set(true);
    c.liveSession.set('s1');
    c.progress.set('送信しています…');
    c.onEvent({ type: 'research', knowledge: 'a', state: 'running' }, 's1');
    c.onEvent({ type: 'research', knowledge: 'b', state: 'waiting' }, 's1');
    c.onEvent({ type: 'progress', text: '読んでいます', knowledge: 'a' }, 's1');
    c.onEvent({ type: 'research', knowledge: 'b', state: 'running' }, 's1');
    c.onEvent({ type: 'research', knowledge: 'c', state: 'running', added: true }, 's1');
    c.onEvent({ type: 'progress', text: '回答をまとめています…', knowledge: 'まとめ' }, 's1');
    await f.whenStable();
    const rows = el.querySelector('[data-testid=research]')!.textContent!;
    expect(rows).toContain('調査中');
    expect(rows).toContain('読んでいます');
    expect(rows).toContain('追加: ');
    expect(el.querySelector('[data-testid=progress]')!.textContent).toContain('回答をまとめています');
    // 画面を離れている間も集める
    c.onEvent({ type: 'research', knowledge: 'a', state: 'done' }, 'other');
    expect(c.research()[0].state).toBe('done');
    c.busy.set(false);
    c.onEvent(
      {
        type: 'assistant_message',
        message: msg(2, 'assistant', {
          knowledge: { names: ['a', 'c'], added: ['c'], failed: ['b'], source: 'ai', reason: 'r' },
          thoughts: [
            { kind: 'reasoning', text: 'x', knowledge: 'a' },
            { kind: 'command', text: 'y', knowledge: 'まとめ' },
          ],
        }),
      },
      's1',
    );
    await f.whenStable();
    const chips = el.querySelector('[data-testid=answer-knowledge]')!.textContent!;
    expect(chips).toContain('c(追加で調査)');
    expect(chips).toContain('b(調べられませんでした)');
    const summaries = [...el.querySelectorAll('[data-testid=thoughts] summary')].map((x) => x.textContent!.trim());
    expect(summaries).toEqual(['思考の過程: a(1 件)', '思考の過程: まとめ(1 件)']);
  });
});
