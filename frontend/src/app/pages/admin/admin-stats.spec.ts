import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import type { UsageStats, VersionStat } from '../../core/models';
import { AdminStatsComponent, durationText, rateText, versionRows } from './admin-stats.component';

const stats = (extra: Partial<UsageStats> = {}): UsageStats => ({
  period: { days: 30, from: '2026-02-09T00:00:00.000Z', to: '2026-03-10T12:00:00.000Z', tzOffsetMinutes: -540 },
  summary: {
    questions: 12,
    users: 3,
    durationMs: { avg: 4200, median: 3100, p90: 9000, count: 10 },
    status: { ok: 8, clarify: 1, blocked: 2, error: 1 },
    feedback: { good: 3, bad: 1 },
  },
  daily: [],
  skills: [
    { name: 'knowledge-search', registered: true, uses: 8, avgDurationMs: 4000, good: 3, bad: 1 },
    { name: 'old-skill', registered: false, uses: 2, avgDurationMs: null, good: 0, bad: 0 },
    { name: 'unused', registered: true, uses: 0, avgDurationMs: null, good: 0, bad: 0 },
  ],
  subagents: [],
  noRoute: { uses: 1, good: 0, bad: 2 },
  systems: [{ name: 'system1', uses: 9 }],
  models: [{ name: 'm1', uses: 12, avgDurationMs: 4200 }],
  versions: [],
  instructions: 'AGENTS.md',
  ...extra,
});
const tick = () => new Promise((r) => setTimeout(r, 0));
const text = (el: HTMLElement, id: string) => {
  const root = el.querySelector(`[data-testid=${id}]`);
  if (!root) return undefined;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.textContent!.trim());
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ');
};

describe('AdminStatsComponent', () => {
  let admin: { stats: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    admin = { stats: vi.fn().mockResolvedValue(stats()) };
    TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: admin }] });
  });
  async function create() {
    const f = TestBed.createComponent(AdminStatsComponent);
    await f.whenStable();
    await tick();
    await f.whenStable();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }

  it('既定の 30 日と時差で読み込み、注記・主な数値を出す', async () => {
    const { el } = await create();
    expect(admin.stats).toHaveBeenCalledWith(30, new Date().getTimezoneOffset());
    expect(text(el, 'stats-note')).toContain('記録は会話やアカウントを削除しても残ります');
    expect(text(el, 'stats-note')).toContain('評価はフィードバックを付けた日で数えます');
    expect(text(el, 'kpi-questions')).toBe('質問 12 回答の数');
    expect(text(el, 'kpi-users')).toBe('利用者 3 質問したアカウント');
    expect(text(el, 'kpi-duration')).toBe('平均応答時間 4.2 秒 中央値 3.1 秒 / 90% 9.0 秒');
    expect(text(el, 'kpi-rate')).toBe('役に立った率 75% 評価 4 件');
    expect(text(el, 'kpi-problems')).toBe('遮断・エラー 3 遮断 2 / エラー 1');
    expect(el.querySelector('[data-testid=stats-empty]')).toBeNull();
  });

  it('サブエージェントの表: 呼び出し回数の棒・登録なし・0 回。なければ出さない', async () => {
    const none = await create();
    expect(none.el.querySelector('[data-testid=stats-subagents]')).toBeNull();
    expect(none.c.callShare(3)).toBe(0);
    admin.stats.mockResolvedValue(
      stats({
        subagents: [
          { name: 'reviewer', registered: true, calls: 4, answers: 3, avgDurationMs: 4000, good: 1, bad: 1 },
          { name: 'general-purpose', registered: false, calls: 1, answers: 1, avgDurationMs: null, good: 0, bad: 0 },
          { name: 'idle', registered: true, calls: 0, answers: 0, avgDurationMs: null, good: 0, bad: 0 },
        ],
      }),
    );
    const { el, c } = await create();
    const rows = [...el.querySelectorAll<HTMLTableRowElement>('[data-testid=stats-subagent-row]')];
    expect([...rows[0].cells].slice(1).map((x) => x.textContent?.trim())).toEqual(['4', '3', '1', '1', '50%', '4.0 秒']);
    expect([...el.querySelectorAll<HTMLElement>('[data-testid=subagent-bar]')].map((b) => b.style.width)).toEqual(['100%', '25%', '0%']);
    expect(rows[1].querySelector('[data-testid=subagent-unregistered]')?.textContent).toBe('登録なし');
    expect(rows[0].querySelector('[data-testid=subagent-unregistered]')).toBeNull();
    expect(rows[2].classList).toContain('muted');
    expect(c.callShare(0)).toBe(0);
  });

  it('SKILL の表: 並び・棒・削除済み・0 回・経路なし、システム・モデルの表', async () => {
    const { el } = await create();
    const rows = [...el.querySelectorAll<HTMLTableRowElement>('[data-testid=stats-skill-row]')];
    expect(rows.map((r) => r.querySelector('code')?.textContent)).toEqual(['knowledge-search', 'old-skill', 'unused']);
    expect([...rows[0].cells].slice(1).map((c) => c.textContent?.trim())).toEqual(['8', '3', '1', '75%', '4.0 秒']);
    expect([...rows[1].cells].slice(4).map((c) => c.textContent?.trim())).toEqual(['—', '—']);
    const bars = [...el.querySelectorAll<HTMLElement>('[data-testid=skill-bar]')].map((b) => b.style.width);
    expect(bars).toEqual(['100%', '25%', '0%']);
    expect(rows[1].querySelector('[data-testid=skill-deleted]')?.textContent).toBe('削除済み');
    expect(rows[0].querySelector('[data-testid=skill-deleted]')).toBeNull();
    expect(rows[2].classList.contains('muted')).toBe(true);
    expect(rows[0].classList.contains('muted')).toBe(false);
    const noRoute = el.querySelector<HTMLTableRowElement>('[data-testid=stats-noroute-row]')!;
    expect([...noRoute.cells].map((c) => c.textContent?.trim())).toEqual(['(経路なし)', '1', '0', '2', '0%', '—']);
    expect(text(el, 'stats-systems')).toBe('システム 回答 system1 9');
    expect(text(el, 'stats-models')).toBe('モデル 回答 平均応答時間 m1 12 4.2 秒');
  });

  const ver = (over: Partial<VersionStat>): VersionStat => ({
    id: 1,
    // 表示は端末の時刻なので、現地の 3/9 10:02 にする
    createdAt: new Date(2026, 2, 9, 10, 2).toISOString(),
    action: 'agents_md_saved',
    detail: null,
    note: null,
    deleted: false,
    answers: 0,
    clarify: 0,
    error: 0,
    avgDurationMs: null,
    good: 0,
    bad: 0,
    ...over,
  });

  it('版ごとの表: 新しい版から。版・操作・件数・時間・評価・率と、次に古い評価のある版との差。削除済み・記録なし・注記', async () => {
    admin.stats.mockResolvedValue(
      stats({
        instructions: 'CLAUDE.md',
        versions: [
          ver({ id: 5, answers: 4, clarify: 1, error: 1, avgDurationMs: 3000, good: 3, bad: 1 }),
          ver({ id: 4, action: 'skill_created', detail: { name: 'faq' }, note: '参照を整理', answers: 2, good: 0, bad: 0 }),
          ver({ id: 3, deleted: true, createdAt: null, action: null, answers: 1, good: 1, bad: 1 }),
          ver({ id: null, createdAt: null, action: null, answers: 7, good: 1, bad: 3 }),
        ],
      }),
    );
    const { el } = await create();
    const rows = [...el.querySelectorAll<HTMLTableRowElement>('[data-testid=stats-version-row]')];
    const cells = (r: HTMLTableRowElement) => [...r.cells].map((c) => c.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells(rows[0])).toEqual(['版 5', '03-09 10:02', 'CLAUDE.md を保存', '4', '1', '1', '3.0 秒', '3', '1', '75% +25 pt']);
    expect(cells(rows[1])).toEqual(['版 4', '03-09 10:02', 'SKILL「faq」を作成 参照を整理', '2', '0', '0', '—', '0', '0', '—']);
    expect(cells(rows[2])).toEqual(['版 3(削除済み)', '—', '—', '1', '0', '0', '—', '1', '1', '50% +25 pt']);
    expect(cells(rows[3])).toEqual(['記録なし(この機能より前)', '—', '—', '7', '0', '0', '—', '1', '3', '25%']);
    expect([...el.querySelectorAll('[data-testid=stats-version-diff]')].map((d) => d.className.match(/diff-\w+/)?.[0])).toEqual(['diff-up', 'diff-up']);
    expect([...el.querySelectorAll('[data-testid=stats-version-note]')].map((n) => n.getAttribute('title'))).toEqual(['参照を整理']);
    expect(el.querySelector('[data-testid=stats-versions-empty]')).toBeNull();
    expect(el.textContent).toContain('回答は質問の処理を始めたときの版で、評価はその回答の版で数えます(遮断した回答は数えません)');
  });

  it('版ごとの差の計算: 下がる・同じ・評価のない版を飛ばす・比べる版がない', () => {
    const rows = versionRows([ver({ id: 4, good: 1, bad: 3 }), ver({ id: 3 }), ver({ id: 2, good: 1, bad: 1 }), ver({ id: 1, good: 2, bad: 2 })], 'AGENTS.md');
    expect(rows.map((r) => r.diff)).toEqual([{ text: '−25 pt', sign: 'down' }, null, { text: '±0 pt', sign: 'same' }, null]);
    expect(rows.map((r) => r.title)).toEqual(['版 4', '版 3', '版 2', '版 1']);
  });

  it('版ごとの記録がなければ表の代わりに「この期間の記録はありません」を出す', async () => {
    const { el } = await create();
    expect(el.querySelector('[data-testid=stats-versions]')).toBeNull();
    expect(text(el, 'stats-versions-empty')).toBe('この期間の記録はありません');
  });

  it('システム・モデル・SKILL の記録がなければその旨を出す', async () => {
    admin.stats.mockResolvedValue(stats({ systems: [], models: [], skills: [] }));
    const { el } = await create();
    expect(el.querySelector('[data-testid=stats-systems]')).toBeNull();
    expect(el.querySelector('[data-testid=stats-models]')).toBeNull();
    expect(el.textContent).toContain('システムを案内した回答はありません');
    expect(el.textContent).toContain('モデルの記録はありません');
    expect(el.querySelectorAll('[data-testid=stats-skill-row]')).toHaveLength(0);
  });

  it('期間を選び直すと読み直し、遅れて返った古い応答は捨てる', async () => {
    const { f, c, el } = await create();
    let resolveOld!: (v: UsageStats) => void;
    admin.stats.mockReturnValueOnce(new Promise<UsageStats>((r) => (resolveOld = r)));
    admin.stats.mockResolvedValueOnce(stats({ period: { ...stats().period, days: 90 }, summary: { ...stats().summary, questions: 90 } }));
    const select = el.querySelector<HTMLSelectElement>('[data-testid=stats-days]')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual(['直近 7 日', '直近 30 日', '直近 90 日']);
    select.selectedIndex = 0;
    select.dispatchEvent(new Event('change'));
    expect(c.days()).toBe(7);
    expect(admin.stats).toHaveBeenLastCalledWith(7, expect.any(Number));
    expect(c.loading()).toBe(true);
    c.days.set(90);
    await c.load();
    resolveOld(stats({ summary: { ...stats().summary, questions: 7 } }));
    await tick();
    await f.whenStable();
    expect(text(el, 'kpi-questions')).toContain('90');
    expect(c.loading()).toBe(false);
  });

  it('遅れて失敗した古い要求のエラーは出さない', async () => {
    const { c } = await create();
    let rejectOld!: (e: unknown) => void;
    admin.stats.mockReturnValueOnce(new Promise((_r, j) => (rejectOld = j)));
    const old = c.load();
    await c.load();
    rejectOld(new Error('古い'));
    await old;
    expect(c.error()).toBe('');
  });

  it('空の期間は「この期間の記録はありません」で、グラフと表は出さない', async () => {
    admin.stats.mockResolvedValue(
      stats({
        summary: { ...stats().summary, questions: 0, users: 0, durationMs: { avg: null, median: null, p90: null, count: 0 }, feedback: { good: 0, bad: 0 } },
      }),
    );
    const { el } = await create();
    expect(text(el, 'stats-empty')).toBe('この期間の記録はありません');
    expect(text(el, 'kpi-duration')).toBe('平均応答時間 — 中央値 — / 90% —');
    expect(text(el, 'kpi-rate')).toBe('役に立った率 — 評価 0 件');
    expect(el.querySelector('[data-testid=stats-skills]')).toBeNull();
  });

  it('失敗はエラーを出し、成功したら消す。前の表示は残す', async () => {
    const { f, c, el } = await create();
    admin.stats.mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { code: 'X', message: '失敗しました' } } }));
    (el.querySelector('.stats-filters button') as HTMLButtonElement).click();
    await tick();
    await f.whenStable();
    expect(text(el, 'stats-error')).toBe('失敗しました');
    expect(text(el, 'kpi-questions')).toContain('12');
    await c.load();
    await f.whenStable();
    expect(el.querySelector('[data-testid=stats-error]')).toBeNull();
  });

  it('時間・率の表示', () => {
    expect(durationText(null)).toBe('—');
    expect(durationText(61000)).toBe('1 分 01 秒');
    expect(rateText(0, 0)).toBe('—');
    expect(rateText(2, 1)).toBe('67%');
  });
});

describe('AdminStatsComponent のグラフ', () => {
  it('日ごとの値を 3 つのグラフに渡す', async () => {
    const daily = [
      { date: '2026-03-09', questions: 2, avgDurationMs: 1500, good: 1, bad: 0 },
      { date: '2026-03-10', questions: 0, avgDurationMs: null, good: 0, bad: 2 },
    ];
    TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: { stats: vi.fn().mockResolvedValue(stats({ daily })) } }] });
    const f = TestBed.createComponent(AdminStatsComponent);
    await f.whenStable();
    await tick();
    await f.whenStable();
    const c = f.componentInstance;
    expect(c.questionPoints()).toEqual([
      { date: '2026-03-09', value: 2 },
      { date: '2026-03-10', value: 0 },
    ]);
    expect(c.durationPoints().map((p) => p.value)).toEqual([1500, null]);
    expect(c.ratingPoints().map((p) => [p.value, p.value2])).toEqual([
      [1, 0],
      [0, 2],
    ]);
    const el = f.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('app-stats-chart figcaption')].map((x) => x.textContent)).toEqual(['質問の数', '平均応答時間', '評価']);
    expect(el.querySelector('[data-testid=chart-duration] [data-testid=chart-table] tbody tr')?.textContent).toContain('1.5 秒');
  });
});

describe('AdminStatsComponent の読み込み前', () => {
  it('統計がなければグラフの値は空、棒は 0。SKILL がすべて 0 回なら棒は 0', async () => {
    let resolve!: (v: UsageStats) => void;
    TestBed.configureTestingModule({ providers: [{ provide: AdminService, useValue: { stats: vi.fn(() => new Promise((r) => (resolve = r))) } }] });
    const f = TestBed.createComponent(AdminStatsComponent);
    await f.whenStable();
    const c = f.componentInstance;
    expect(c.questionPoints()).toEqual([]);
    expect(c.durationPoints()).toEqual([]);
    expect(c.ratingPoints()).toEqual([]);
    expect(c.share(3)).toBe(0);
    resolve(stats({ skills: [{ name: 'a', registered: true, uses: 0, avgDurationMs: null, good: 0, bad: 0 }] }));
    await tick();
    expect(c.share(0)).toBe(0);
  });
});
