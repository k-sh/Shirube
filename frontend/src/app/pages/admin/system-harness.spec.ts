import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { AgentConfigTree, AppSettings, SystemKnowledge } from '../../core/models';
import { SystemHarnessComponent } from './system-harness.component';

function setup(o: { systems?: string[]; saved?: Partial<SystemKnowledge>; knowledge?: string[] }) {
  const systemKnowledge = { unspecified: [], systems: {}, ...o.saved };
  const settings = { app: { systems: o.systems ?? [], systemKnowledge } } as unknown as AppSettings;
  const tree = { knowledge: o.knowledge } as unknown as AgentConfigTree;
  const admin = {
    settings: vi.fn(async () => ({ settings, allowMockAgent: false, runners: [] })),
    agentConfigTree: vi.fn(async () => tree),
    saveSettings: vi.fn(async () => settings),
  };
  TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: admin }] });
  const f = TestBed.createComponent(SystemHarnessComponent);
  f.detectChanges();
  return { admin, f, el: f.nativeElement as HTMLElement, cmp: f.componentInstance };
}

const settle = async (f: { whenStable(): Promise<unknown>; detectChanges(): void }) => {
  await new Promise((r) => setTimeout(r, 0));
  await f.whenStable();
  f.detectChanges();
};

const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`);
const box = (el: HTMLElement, label: string) => el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const how = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-testid="system-knowledge-how"]'), (e) => e.textContent);
const save = (el: HTMLElement) => q(el, 'system-knowledge-save') as HTMLButtonElement;

describe('SystemHarnessComponent(admin-view 要件 33)', () => {
  it('ナレッジが 1 つ以下なら、表の代わりに選ぶ必要がないことを示す', async () => {
    for (const knowledge of [undefined, ['a']]) {
      TestBed.resetTestingModule();
      const { f, el } = setup({ knowledge });
      await settle(f);
      expect(q(el, 'system-knowledge-single')?.textContent).toContain('選ぶ必要はありません');
      expect(q(el, 'system-knowledge')).toBeNull();
    }
  });

  it('指定なしと各システムの行で候補を選び、調べ方を示して保存する', async () => {
    const { admin, f, el } = setup({
      systems: ['s1', 's2', 'constructor'],
      knowledge: ['a', 'b', 'c'],
      saved: { unspecified: ['b', 'gone'], systems: { s1: ['c', 'a'], removed: ['a'] } },
    });
    await settle(f);
    expect(Array.from(el.querySelectorAll('tbody td.sys'), (e) => e.textContent)).toEqual(['指定なし', 's1', 's2', 'constructor']);
    expect(how(el)).toEqual(['b を調べる', '2 つから AI が選ぶ', 'すべてのナレッジから AI が選ぶ', 'すべてのナレッジから AI が選ぶ']);
    expect(save(el).disabled).toBe(true);
    box(el, '指定なし で a を調べる').click();
    box(el, 's1 で c を調べる').click();
    box(el, 's1 で a を調べる').click();
    await settle(f);
    expect(how(el).slice(0, 2)).toEqual(['2 つから AI が選ぶ', 'すべてのナレッジから AI が選ぶ']);
    expect(q(el, 'system-knowledge-dirty')).not.toBeNull();
    box(el, 's2 で c を調べる').click();
    await settle(f);
    save(el).click();
    f.detectChanges();
    // 保存中は変えられない
    expect(box(el, 's2 で c を調べる').disabled).toBe(true);
    await settle(f);
    expect(admin.saveSettings).toHaveBeenCalledWith({ app: { systemKnowledge: { unspecified: ['a', 'b'], systems: { s2: ['c'] } } } });
    expect(q(el, 'system-knowledge-saved')?.textContent).toBe('保存しました');
  });

  it('読み込みに失敗したら、エラーだけを出す', async () => {
    const { f, el, cmp } = setup({ knowledge: ['a', 'b'] });
    await settle(f);
    cmp.rows.set([]);
    cmp.knowledge.set([]);
    cmp.error.set('失敗');
    f.detectChanges();
    expect(q(el, 'system-knowledge-error')?.textContent).toBe('失敗');
    expect(q(el, 'system-knowledge-single')).toBeNull();
  });

  it('読み込みと保存の失敗は画面に出す', async () => {
    const { admin, f, el } = setup({ knowledge: ['a', 'b'] });
    await settle(f);
    admin.saveSettings.mockRejectedValueOnce(new Error('x'));
    box(el, '指定なし で a を調べる').click();
    await settle(f);
    save(el).click();
    await settle(f);
    expect(q(el, 'system-knowledge-error')).not.toBeNull();
    admin.settings.mockRejectedValueOnce(new Error('y'));
    await f.componentInstance.load();
    f.detectChanges();
    expect(q(el, 'system-knowledge-error')).not.toBeNull();
  });
});
