import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { AppSettings, Skill } from '../../core/models';
import { SystemSkillsComponent } from './system-skills.component';

const skill = (name: string): Skill => ({ name, description: `${name} の説明`, files: ['SKILL.md'], knowledge: [] });

function setup(app: Partial<AppSettings['app']>, skills: Skill[] = [skill('a'), skill('b')]) {
  const admin = {
    settings: vi.fn(async () => ({ settings: { app: { systems: [], systemHarness: {}, ...app } }, allowMockAgent: false, runners: [] })),
    skills: vi.fn(async () => skills),
    saveSettings: vi.fn(async (p: { app: Partial<AppSettings['app']> }) => ({ app: { systems: app.systems ?? [], ...p.app } })),
  };
  TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: admin }] });
  const f = TestBed.createComponent(SystemSkillsComponent);
  f.detectChanges();
  return { admin, f, el: f.nativeElement as HTMLElement, cmp: f.componentInstance };
}

const settle = async (f: { whenStable(): Promise<unknown>; detectChanges(): void }) => {
  await new Promise((r) => setTimeout(r, 0));
  await f.whenStable();
  f.detectChanges();
};

describe('SystemSkillsComponent', () => {
  it('システムがないときは表の代わりに案内を出す', async () => {
    const { f, el } = setup({ systems: [] });
    await settle(f);
    expect(el.querySelector('[data-testid="system-skills-empty"]')?.textContent).toContain('案内できるシステムが設定されていません');
    expect(el.querySelector('[data-testid="system-skills"]')).toBeNull();
  });

  it('スキルがないときは案内を出す', async () => {
    const { f, el } = setup({ systems: ['s1'] }, []);
    await settle(f);
    expect(el.querySelector('[data-testid="system-skills-no-skills"]')?.textContent).toContain('スキルがありません');
  });

  it('保存済みの紐付けを表に出す。存在しないスキルは除き、チェックのないスキルを案内する', async () => {
    const { f, el, cmp } = setup({ systems: ['s1', 's2'], systemHarness: { s1: { skills: ['a', 'gone'] }, removed: { skills: ['b'] } } });
    await settle(f);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(cmp.isChecked('s1', 'a')).toBe(true);
    expect(cmp.isChecked('s1', 'gone')).toBe(false);
    expect(cmp.isChecked('s2', 'a')).toBe(false);
    expect(cmp.unlinked()).toEqual(['b']);
    expect(el.querySelector('.sys-skill-all')?.textContent).toContain('(b)');
    expect((el.querySelector('[data-testid="system-skills-save"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('チェックを変えると未保存と表示し、保存で送る(案内できなくなったシステムの分は捨てる)', async () => {
    const { f, el, admin, cmp } = setup({ systems: ['s1', 's2'], systemHarness: { s1: { skills: ['a'] }, removed: { skills: ['b'] } } });
    await settle(f);
    const boxes = el.querySelectorAll<HTMLInputElement>('tbody input');
    // 行 a: s1(済) s2 / 行 b: s1 s2
    boxes[0].click();
    boxes[3].click();
    boxes[2].click();
    await settle(f);
    expect(el.querySelector('[data-testid="system-skills-dirty"]')?.textContent).toContain('変更はまだ保存していません');
    el.querySelector<HTMLButtonElement>('[data-testid="system-skills-save"]')!.click();
    await settle(f);
    expect(admin.saveSettings).toHaveBeenCalledWith({ app: { systemHarness: { s1: { skills: ['b'] }, s2: { skills: ['b'] } } } });
    expect(cmp.dirty()).toBe(false);
    expect(el.querySelector('[data-testid="system-skills-saved"]')?.textContent).toContain('保存しました');
  });

  it('保存に失敗したら、エラーを出して未保存のまま', async () => {
    const { f, el, admin, cmp } = setup({ systems: ['s1'] });
    await settle(f);
    admin.saveSettings.mockRejectedValueOnce(new Error('NG'));
    cmp.toggle('s1', 'a', true);
    await cmp.save();
    await settle(f);
    expect(el.querySelector('[data-testid="system-skills-error"]')?.textContent).toContain('NG');
    expect(cmp.dirty()).toBe(true);
  });

  it('読み込みに失敗したらエラーを出す', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: AdminService, useValue: { settings: vi.fn().mockRejectedValue(new Error('読めない')), skills: vi.fn(async () => []) } }],
    });
    const f = TestBed.createComponent(SystemSkillsComponent);
    f.detectChanges();
    await settle(f);
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid="system-skills-error"]')?.textContent).toContain('読めない');
  });
});
