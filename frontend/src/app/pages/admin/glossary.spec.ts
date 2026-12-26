import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { AppSettings, GlossaryEntry } from '../../core/models';
import { GlossaryComponent, glossaryProblems, splitSynonyms } from './glossary.component';

const row = (term: string, synonyms = '', note = '') => ({ id: 0, term, synonyms, note });

function setup(glossary: GlossaryEntry[]) {
  const settings = { app: { glossary } } as unknown as AppSettings;
  const admin = {
    settings: vi.fn(async () => ({ settings, allowMockAgent: false, runners: [] })),
    saveSettings: vi.fn(async () => settings),
  };
  TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: admin }] });
  const f = TestBed.createComponent(GlossaryComponent);
  const el = f.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(id: string, i = 0): T => el.querySelectorAll(`[data-testid=${id}]`)[i] as T;
  const settle = async (): Promise<void> => {
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
  };
  const type = async (id: string, value: string, i = 0): Promise<void> => {
    const input = q<HTMLInputElement>(id, i);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const click = async (id: string, i = 0): Promise<void> => {
    q<HTMLButtonElement>(id, i).click();
    await settle();
  };
  return { f, el, q, admin, settle, type, click, cmp: f.componentInstance };
}

describe('用語辞書の検査', () => {
  it('同じ意味の言葉は読点とカンマで分け、空と重複を除く', () => {
    expect(splitSynonyms(' 月次クローズ、月締め, 月次クローズ，,')).toEqual(['月次クローズ', '月締め']);
  });

  it('保存できない行を、行番号と理由で示す', () => {
    expect(glossaryProblems([row('a', 'b'), row(''), row('', 'c'), row('d'), row('e', 'B')])).toEqual([
      '3 行目: 用語を入力してください',
      '4 行目: 同じ意味の言葉か説明を入力してください',
      '5 行目: 「b」は 1 行目にもあります',
    ]);
    const long = 'x'.repeat(51);
    const eleven = Array.from({ length: 11 }, (_, i) => `w${i}`).join(',');
    expect(glossaryProblems([row(long, 'y'), row('t', eleven), row('u', '', 'n'.repeat(201))])).toEqual([
      '1 行目: 言葉は 50 文字までです',
      '2 行目: 同じ意味の言葉は 10 個までです',
      '3 行目: 説明は 200 文字までです',
    ]);
    expect(glossaryProblems(Array.from({ length: 501 }, (_, i) => row(`t${i}`, '', 'n')))).toEqual(['辞書は 500 行までです']);
  });
});

describe('GlossaryComponent', () => {
  it('行を加える・直す・削除して、空の行を除いて保存する', async () => {
    const { q, admin, settle, type, click } = setup([{ term: '締め処理', synonyms: ['月次クローズ', '月締め'], note: '' }]);
    await settle();
    expect(q<HTMLInputElement>('glossary-synonyms').value).toBe('月次クローズ、月締め');
    expect(q<HTMLButtonElement>('glossary-save').disabled).toBe(true);
    await click('glossary-add');
    await type('glossary-term', 'OMS', 1);
    await type('glossary-note', '受注システム', 1);
    await click('glossary-add');
    await click('glossary-add');
    await click('glossary-remove', 3);
    await click('glossary-save');
    expect(admin.saveSettings).toHaveBeenCalledWith({
      app: {
        glossary: [
          { term: '締め処理', synonyms: ['月次クローズ', '月締め'], note: '' },
          { term: 'OMS', synonyms: [], note: '受注システム' },
        ],
      },
    });
    expect(q<HTMLButtonElement>('glossary-save').disabled).toBe(true);
  });

  it('問題のある行があれば保存しない。絞り込みは行番号を変えない', async () => {
    const { el, q, admin, settle, type, click } = setup([
      { term: 'a', synonyms: ['b'], note: '' },
      { term: 'c', synonyms: ['d'], note: '' },
    ]);
    await settle();
    await type('glossary-filter', 'b');
    await click('glossary-add');
    await type('glossary-term', 'z', 1);
    expect(el.querySelectorAll('[data-testid=glossary-row]')).toHaveLength(2);
    await click('glossary-remove', 1);
    await type('glossary-filter', 'D');
    expect([...el.querySelectorAll('[data-testid=glossary-row] td.no')].map((e) => e.textContent)).toEqual(['2']);
    await type('glossary-synonyms', 'b');
    await click('glossary-save');
    expect(admin.saveSettings).not.toHaveBeenCalled();
    expect(q('glossary-problems').textContent).toContain('2 行目: 「b」は 1 行目にもあります');
  });

  it('保存と読み込みの失敗を示す', async () => {
    const { q, admin, settle, type, click } = setup([]);
    await settle();
    expect(q('glossary-empty')).toBeDefined();
    await click('glossary-add');
    await type('glossary-term', 'a');
    await type('glossary-note', 'n');
    admin.saveSettings.mockRejectedValueOnce(new Error('x'));
    await click('glossary-save');
    expect(q('glossary-error')).toBeDefined();
    expect(q<HTMLButtonElement>('glossary-save').disabled).toBe(false);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: { settings: vi.fn(async () => Promise.reject(new Error('y'))) } }] });
    const f = TestBed.createComponent(GlossaryComponent);
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid=glossary-error]')).not.toBeNull();
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid=glossary-add]')).toBeNull();
  });
});
