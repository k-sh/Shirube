import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { AgentConfigTree, AppSettings, ExtraSummary, Skill, SystemHarnessEntry } from '../../core/models';
import { SystemHarnessComponent } from './system-harness.component';

const skill = (name: string): Skill => ({ name, description: `${name} の説明`, files: ['SKILL.md'], knowledge: [] });
const extra = (name: string, ext: string, description = ''): ExtraSummary => ({ name, file: `${name}${ext}`, description });

interface Setup {
  systems?: string[];
  harness?: Record<string, Partial<SystemHarnessEntry>>;
  skills?: Skill[];
  agents?: ExtraSummary[];
  hooks?: ExtraSummary[];
}

function setup(o: Setup) {
  const settings = { app: { systems: o.systems ?? [], systemHarness: o.harness ?? {} } } as unknown as AppSettings;
  const tree = { skills: o.skills ?? [skill('a'), skill('b')], agents: o.agents ?? [], hooks: o.hooks ?? [] } as unknown as AgentConfigTree;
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

describe('SystemHarnessComponent', () => {
  it('システムがないときは表の代わりに案内を出す', async () => {
    const { f, el } = setup({ systems: [] });
    await settle(f);
    expect(q(el, 'system-skills-empty')?.textContent).toContain('案内できるシステムが設定されていません');
    expect(q(el, 'system-skills')).toBeNull();
  });

  it('何もないときは案内を出す。スキルだけあるときはスキルの表だけを出す', async () => {
    const none = setup({ systems: ['s1'], skills: [] });
    await settle(none.f);
    expect(q(none.el, 'system-skills-no-skills')?.textContent).toContain('スキルがありません');
    TestBed.resetTestingModule();
    const only = setup({ systems: ['s1'] });
    await settle(only.f);
    expect(q(only.el, 'system-skills')).not.toBeNull();
    expect(q(only.el, 'system-subagents')).toBeNull();
    expect(q(only.el, 'system-hooks')).toBeNull();
  });

  it('サブエージェント・フックがあるときは、スキルの下に同じ形の表を並べる', async () => {
    const { f, el } = setup({ systems: ['s1', 's2'], agents: [extra('helper', '.md', '調べる')], hooks: [extra('audit', '.json')] });
    await settle(f);
    expect([...el.querySelectorAll('section.sys-kind h3')].map((h) => h.textContent)).toEqual(['スキル', 'サブエージェント', 'フック']);
    expect(el.querySelectorAll('[data-testid="system-subagents"] tbody tr')).toHaveLength(1);
    expect(q(el, 'system-subagents-row-helper')?.textContent).toContain('調べる');
    expect(q(el, 'system-hooks-row-audit')).not.toBeNull();
  });

  it('保存済みの紐付けを表に出す。存在しないものは除き、チェックのないスキルを案内する', async () => {
    const { f, el, cmp } = setup({
      systems: ['s1', 's2'],
      harness: { s1: { skills: ['a', 'gone'], subagents: ['helper', 'gone'] }, removed: { skills: ['b'] }, s2: {} },
      agents: [extra('helper', '.md')],
    });
    await settle(f);
    expect(cmp.isChecked('skills', 's1', 'a')).toBe(true);
    expect(cmp.isChecked('skills', 's1', 'gone')).toBe(false);
    expect(cmp.isChecked('skills', 's2', 'a')).toBe(false);
    expect(cmp.isChecked('subagents', 's1', 'helper')).toBe(true);
    expect(cmp.isChecked('hooks', 's1', 'x')).toBe(false);
    expect(cmp.unlinked('skills')).toEqual(['b']);
    expect(el.querySelector('.sys-skill-all')?.textContent).toContain('(b)');
    expect((q(el, 'system-skills-save') as HTMLButtonElement).disabled).toBe(true);
  });

  it('継承したプロパティ名のシステムは、紐付けなしとして読む', async () => {
    const { f, cmp } = setup({ systems: ['constructor'], harness: {} });
    await settle(f);
    expect(cmp.isChecked('skills', 'constructor', 'a')).toBe(false);
  });

  it('チェックを変えると未保存と表示し、保存ですべての種類を送る(案内できなくなったシステムの分は捨てる)', async () => {
    const { f, el, admin, cmp } = setup({
      systems: ['s1', 's2'],
      harness: { s1: { skills: ['a'], hooks: ['audit'] }, removed: { skills: ['b'] } },
      agents: [extra('helper', '.md')],
      hooks: [extra('audit', '.json')],
    });
    await settle(f);
    const boxes = el.querySelectorAll<HTMLInputElement>('[data-testid="system-skills"] tbody input');
    // 行 a: s1(済) s2 / 行 b: s1 s2
    boxes[0].click();
    boxes[3].click();
    boxes[2].click();
    el.querySelector<HTMLInputElement>('[data-testid="system-subagents"] tbody input')!.click();
    await settle(f);
    expect(q(el, 'system-skills-dirty')?.textContent).toContain('変更はまだ保存していません');
    (q(el, 'system-skills-save') as HTMLButtonElement).click();
    await settle(f);
    expect(admin.saveSettings).toHaveBeenCalledWith({
      app: {
        systemHarness: {
          s1: { skills: ['b'], subagents: ['helper'], hooks: ['audit'] },
          s2: { skills: ['b'], subagents: [], hooks: [] },
        },
      },
    });
    expect(cmp.dirty()).toBe(false);
    expect(q(el, 'system-skills-saved')?.textContent).toContain('保存しました');
  });

  it('保存に失敗したら、エラーを出して未保存のまま', async () => {
    const { f, el, admin, cmp } = setup({ systems: ['s1'] });
    await settle(f);
    admin.saveSettings.mockRejectedValueOnce(new Error('NG'));
    cmp.toggle('skills', 's1', 'a', true);
    await cmp.save();
    await settle(f);
    expect(q(el, 'system-skills-error')?.textContent).toContain('NG');
    expect(cmp.dirty()).toBe(true);
  });

  it('読み込みに失敗したらエラーを出す', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: { settings: vi.fn().mockRejectedValue(new Error('読めない')), agentConfigTree: vi.fn(async () => ({})) } },
      ],
    });
    const f = TestBed.createComponent(SystemHarnessComponent);
    f.detectChanges();
    await settle(f);
    expect(q(f.nativeElement as HTMLElement, 'system-skills-error')?.textContent).toContain('読めない');
  });
});
