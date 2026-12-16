import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { AgentTrialEvent, AgentTrialRequest } from '../../core/models';
import { ConfigTrialComponent } from './config-trial.component';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('試し実行の欄', () => {
  let admin: { agentTrial: ReturnType<typeof vi.fn> };
  let chat: { models: ReturnType<typeof vi.fn> };
  let config: ReturnType<typeof signal<{ systems?: string[] }>>;
  beforeEach(() => {
    admin = { agentTrial: vi.fn().mockResolvedValue(undefined) };
    chat = { models: vi.fn().mockResolvedValue({ models: ['base', 'fast'], defaultModel: 'base' }) };
    config = signal<{ systems?: string[] }>({ systems: ['sys1', 'sys2'] });
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ChatService, useValue: chat },
        { provide: AuthService, useValue: { config } },
      ],
    });
  });

  async function create(inputs: { file?: string | null; content?: string; dirty?: boolean } = {}) {
    const f = TestBed.createComponent(ConfigTrialComponent);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    const settle = async () => {
      await f.whenStable();
      await tick();
      await f.whenStable();
    };
    await settle();
    const el = f.nativeElement as HTMLElement;
    const q = <E extends Element = HTMLElement>(s: string) => el.querySelector(s) as E;
    const type = async (text: string) => {
      const t = q<HTMLTextAreaElement>('[data-testid=trial-question]');
      t.value = text;
      t.dispatchEvent(new Event('input'));
      await settle();
    };
    return { f, c: f.componentInstance, el, q, settle, type };
  }
  const sent = (i = 0) => admin.agentTrial.mock.calls[i][0] as AgentTrialRequest;

  it('モデル・対象システムの選択肢と説明を出す。システムがなければ選択欄を出さない', async () => {
    const { q, el } = await create();
    expect(el.textContent).toContain('結果は会話・統計・フィードバックに残りません');
    const model = q<HTMLSelectElement>('[data-testid=trial-model]');
    expect([...model.options].map((o) => o.value)).toEqual(['base', 'fast']);
    expect(model.value).toBe('base');
    expect([...q<HTMLSelectElement>('[data-testid=trial-system]').options].map((o) => o.textContent)).toEqual(['指定なし', 'sys1', 'sys2']);
    config.set({});
    const second = await create();
    expect(second.q('[data-testid=trial-system]')).toBeNull();
  });

  it('モデルを読めなければエラーを出す', async () => {
    chat.models.mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: 'モデルの失敗' } } }));
    const { q, type } = await create();
    expect(q('[data-testid=trial-error]').textContent).toContain('モデルの失敗');
    // モデルを選べなければ既定のモデルで(null を送る)
    await type('q');
    q('[data-testid=trial-run]').click();
    await tick();
    expect(sent()).toMatchObject({ model: null });
  });

  it('「編集中の内容で試す」は保存していない変更があるときだけ選べ、既定で選ぶ。選べば編集中の内容を送る', async () => {
    const { f, q, settle, type } = await create({ file: 'AGENTS.md', content: 'draft', dirty: false });
    const box = () => q<HTMLInputElement>('[data-testid=trial-use-draft]');
    expect(box().disabled).toBe(true);
    expect(box().checked).toBe(false);
    f.componentRef.setInput('dirty', true);
    await settle();
    expect(box().disabled).toBe(false);
    expect(box().checked).toBe(true);
    await type('  質問  ');
    q<HTMLSelectElement>('[data-testid=trial-model]').value = 'fast';
    q('[data-testid=trial-model]').dispatchEvent(new Event('change'));
    q<HTMLSelectElement>('[data-testid=trial-system]').value = 'sys2';
    q('[data-testid=trial-system]').dispatchEvent(new Event('change'));
    await settle();
    q('[data-testid=trial-run]').click();
    await settle();
    expect(sent()).toEqual({ question: '質問', model: 'fast', system: 'sys2', changes: [{ path: 'AGENTS.md', content: 'draft' }] });
    expect(q('[data-testid=trial-used]').textContent).toContain('AGENTS.md の編集中の内容で実行');
    // チェックを外せば保存済みの設定で
    box().click();
    await settle();
    q('[data-testid=trial-run]').click();
    await settle();
    expect(sent(1).changes).toEqual([]);
    expect(q('[data-testid=trial-used]').textContent).toContain('保存済みの設定で実行');
  });

  it('ファイルを開いていなければ保存済みの設定で実行し、システムの指定なしは null', async () => {
    const { q, type } = await create({ file: null, dirty: true });
    expect(q<HTMLInputElement>('[data-testid=trial-use-draft]').disabled).toBe(true);
    await type('q');
    q('[data-testid=trial-run]').click();
    await tick();
    expect(sent()).toEqual({ question: 'q', model: 'base', system: null, changes: [] });
  });

  it('空の質問では実行できず、Ctrl+Enter・⌘+Enter で実行する', async () => {
    const { q, c, type, settle } = await create();
    expect(q<HTMLButtonElement>('[data-testid=trial-run]').disabled).toBe(true);
    await c.run();
    expect(admin.agentTrial).not.toHaveBeenCalled();
    await type('q');
    const t = q('[data-testid=trial-question]');
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(admin.agentTrial).not.toHaveBeenCalled();
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(admin.agentTrial).toHaveBeenCalledTimes(2);
  });

  it('経過を逐次出し、結果に経路・確認・回答・出力・時間とモデルを出す。実行中は実行できない', async () => {
    let emit!: (e: AgentTrialEvent) => void;
    let finish!: () => void;
    admin.agentTrial.mockImplementation((_req: AgentTrialRequest, onEvent: (e: AgentTrialEvent) => void) => {
      emit = onEvent;
      return new Promise<void>((r) => (finish = r));
    });
    const { q, c, el, settle, type } = await create();
    await type('q');
    q('[data-testid=trial-run]').click();
    await settle();
    expect(q<HTMLButtonElement>('[data-testid=trial-run]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-testid=trial-stop]').disabled).toBe(false);
    expect(q('[data-testid=trial-progress]').textContent).toContain('送信しています');
    await c.run();
    expect(admin.agentTrial).toHaveBeenCalledTimes(1);
    emit({ type: 'progress', text: '検索中' });
    emit({ type: 'route', agent: 'faq' });
    emit({ type: 'route', agent: 'faq' });
    emit({ type: 'thought', step: { kind: 'command', text: 'rg x' } });
    await settle();
    expect(q('[data-testid=trial-progress]').textContent).toContain('検索中');
    expect(el.querySelectorAll('[data-testid=thought-step]').length).toBe(1);
    expect(el.querySelector('.config-trial-thoughts')?.hasAttribute('open')).toBe(true);
    expect(el.textContent).toContain('faq');
    emit({
      type: 'trial_result',
      content: '**答え**',
      routes: [{ system: 'sys1', agent: 'faq' }],
      clarify: { question: 'どちら?', options: ['sys1', 'sys2'] },
      durationMs: 1234,
      model: 'base',
      outputs: ['a.csv', 'b.txt'],
      changes: 0,
    });
    finish();
    await settle();
    expect(q('[data-testid=trial-progress]')).toBeNull();
    expect(q('[data-testid=trial-result] strong')?.textContent).toBeTruthy();
    expect(q('[data-testid=trial-result]').innerHTML).toContain('<strong>答え</strong>');
    expect(q('[data-testid=trial-clarify]').textContent).toContain('確認: どちら?');
    expect(q('[data-testid=trial-clarify]').textContent).toContain('sys2');
    expect(q('[data-testid=trial-outputs]').textContent).toContain('a.csv、b.txt');
    expect(q('[data-testid=trial-meta]').textContent).toContain('1.2 秒・base');
    expect(el.querySelector('.config-trial-thoughts')?.hasAttribute('open')).toBe(false);
    expect(q<HTMLButtonElement>('[data-testid=trial-stop]').disabled).toBe(true);
  });

  it('回答の本文・経路・出力のない結果', async () => {
    admin.agentTrial.mockImplementation(async (_req: AgentTrialRequest, onEvent: (e: AgentTrialEvent) => void) => {
      onEvent({ type: 'trial_result', content: '', routes: [], clarify: null, durationMs: 0, model: 'm', outputs: [], changes: 0 });
    });
    const { q, type, settle } = await create();
    await type('q');
    q('[data-testid=trial-run]').click();
    await settle();
    expect(q('[data-testid=trial-meta]').textContent).toContain('0.0 秒・m');
    expect(q('[data-testid=trial-outputs]')).toBeNull();
    expect(q('[data-testid=trial-clarify]')).toBeNull();
    expect(q('app-markdown')).toBeNull();
  });

  it('error イベントと、実行前の拒否をエラーとして出し、経過は残す', async () => {
    admin.agentTrial.mockImplementationOnce(async (_req: AgentTrialRequest, onEvent: (e: AgentTrialEvent) => void) => {
      onEvent({ type: 'thought', step: { kind: 'reasoning', text: '考え' } });
      onEvent({ type: 'error', message: 'AI が応答しません' });
    });
    const { q, el, type, settle } = await create();
    await type('q');
    q('[data-testid=trial-run]').click();
    await settle();
    expect(q('[data-testid=trial-error]').textContent).toContain('AI が応答しません');
    expect(el.querySelectorAll('[data-testid=thought-step]').length).toBe(1);
    admin.agentTrial.mockRejectedValueOnce(new Error('試し実行の実行中です'));
    q('[data-testid=trial-run]').click();
    await settle();
    expect(q('[data-testid=trial-error]').textContent).toContain('試し実行の実行中です');
    expect(el.querySelectorAll('[data-testid=thought-step]').length).toBe(0);
  });

  it('止めると中止し、エラーを出さずに「止めました」を出す。破棄でも止める', async () => {
    const signals: AbortSignal[] = [];
    admin.agentTrial.mockImplementation(
      (_req: AgentTrialRequest, _on: unknown, signal: AbortSignal) =>
        new Promise<void>((_r, rej) => {
          signals.push(signal);
          signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        }),
    );
    const { f, q, c, type, settle } = await create();
    c.stop();
    await type('q');
    q('[data-testid=trial-run]').click();
    await settle();
    q('[data-testid=trial-stop]').click();
    await settle();
    expect(signals[0].aborted).toBe(true);
    expect(q('[data-testid=trial-stopped]').textContent).toContain('止めました');
    expect(q('[data-testid=trial-error]')).toBeNull();
    expect(q<HTMLButtonElement>('[data-testid=trial-run]').disabled).toBe(false);
    q('[data-testid=trial-run]').click();
    await settle();
    expect(q('[data-testid=trial-stopped]')).toBeNull();
    f.destroy();
    expect(signals[1].aborted).toBe(true);
  });
});
