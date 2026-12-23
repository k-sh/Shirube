import { Component, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { SystemHarnessEntry } from '../../core/models';
import { errorMessage } from '../../core/util';

import { HelpButtonComponent } from '../../shared/help-button.component';
/** 対応づけの種類 */
export type HarnessKind = 'skills' | 'subagents' | 'hooks';

/** 表の 1 行(スキル・サブエージェント・フックのどれか 1 つ) */
export interface HarnessItem {
  name: string;
  description: string;
}

/** 種類ごとの表の見出しと説明 */
export const HARNESS_KINDS: Array<{ id: HarnessKind; title: string; note: string }> = [
  { id: 'skills', title: 'スキル', note: 'チェックのあるスキルが 1 つもないシステムは、全スキルから選びます。' },
  {
    id: 'subagents',
    title: 'サブエージェント',
    note: '対象システムを選んだ質問では、チェックのあるサブエージェントから選ぶよう AI に指示します。指定がない・チェックがないときは、すべてから選べます。',
  },
  {
    id: 'hooks',
    title: 'フック',
    note: '対象システムを選んだ質問では、チェックのあるフックだけを実行ごとにまとめます。指定がない・チェックがないときは、すべてのフックを使います。',
  },
];

/**
 * システムごとの構成タブ。種類(スキル・サブエージェント・フック)ごとに、行を保存済みのもの、列を案内できるシステムにした表で、
 * どのシステムで使うかを選ぶ。1 つの「保存」で、すべての種類の対応づけをまとめて保存する。
 */
@Component({
  imports: [HelpButtonComponent],
  selector: 'app-system-harness',
  templateUrl: './system-harness.component.html',
  styleUrl: './system-harness.component.css',
})
export class SystemHarnessComponent {
  private readonly admin = inject(AdminService);
  readonly kinds = HARNESS_KINDS;

  readonly loading = signal(true);
  readonly systems = signal<string[]>([]);
  /** 種類ごとの、保存済みの行 */
  readonly items = signal<Record<HarnessKind, HarnessItem[]>>({ skills: [], subagents: [], hooks: [] });
  /** チェックを入れたもの(種類 → システム名 → 名前) */
  readonly checked = signal<Record<HarnessKind, Record<string, string[]>>>({ skills: {}, subagents: {}, hooks: {} });
  readonly dirty = signal(false);
  /** 登録しているナレッジの名前 */
  readonly knowledge = signal<string[]>([]);
  /** 共通のスキルが参照するナレッジ */
  private skillKnowledge = new Map<string, string[]>();
  readonly saving = signal(false);
  readonly message = signal('');
  readonly error = signal('');

  constructor() {
    void this.load();
  }

  /** 設定と、スキル・サブエージェント・フックを読み込む。存在しないものと、案内できなくなったシステムは除いて読む */
  async load(): Promise<void> {
    try {
      const [{ settings }, tree] = await Promise.all([this.admin.settings(), this.admin.agentConfigTree()]);
      const items: Record<HarnessKind, HarnessItem[]> = {
        skills: [...tree.skills.map((s) => ({ name: s.name, description: s.description })), ...(tree.knowledgeItems?.skills ?? [])],
        subagents: [...tree.agents.map((a) => ({ name: a.name, description: a.description })), ...(tree.knowledgeItems?.agents ?? [])],
        hooks: tree.hooks.map((h) => ({ name: h.name, description: h.description })),
      };
      this.knowledge.set(tree.knowledge ?? []);
      this.skillKnowledge = new Map(tree.skills.map((s) => [s.name, s.knowledge.flatMap((k) => k.name ?? [])]));
      this.systems.set(settings.app.systems);
      this.items.set(items);
      const checked: Record<HarnessKind, Record<string, string[]>> = { skills: {}, subagents: {}, hooks: {} };
      for (const kind of HARNESS_KINDS) {
        const names = new Set(items[kind.id].map((i) => i.name));
        for (const sys of settings.app.systems) {
          const entry: Partial<SystemHarnessEntry> | undefined = Object.hasOwn(settings.app.systemHarness, sys) ? settings.app.systemHarness[sys] : undefined;
          checked[kind.id][sys] = (entry?.[kind.id] ?? []).filter((n) => names.has(n));
        }
      }
      this.checked.set(checked);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 表を出す種類か(スキルは常に、サブエージェント・フックはあるときだけ)。
   *
   * @param kind - 種類
   * @returns 出すなら true
   */
  shown(kind: HarnessKind): boolean {
    return kind === 'skills' || this.items()[kind].length > 0;
  }

  /**
   * チェックが入っているか。
   *
   * @param kind - 種類
   * @param system - システム名
   * @param name - 名前
   * @returns 入っていれば true
   */
  isChecked(kind: HarnessKind, system: string, name: string): boolean {
    return this.checked()[kind][system]?.includes(name) ?? false;
  }

  /**
   * 対象システムを選んだ質問で調べるナレッジ(サーバの `knowledgeForSystem` と同じ決め方。未保存のチェックを含む)。
   *
   * @param system - システム名
   * @returns ナレッジの名前
   */
  searched(system: string): string[] {
    const skills = this.checked().skills[system] ?? [];
    const subagents = this.checked().subagents[system] ?? [];
    const found = new Set([
      ...skills.flatMap((n) => this.skillKnowledge.get(n) ?? []),
      ...[...skills, ...subagents].filter((n) => n.includes('/')).map((n) => n.split('/')[0]),
    ]);
    return this.knowledge().filter((k) => found.has(k));
  }

  /**
   * チェックを切り替える(保存するまで反映しない)。
   *
   * @param kind - 種類
   * @param system - システム名
   * @param name - 名前
   * @param on - 入れるなら true
   */
  toggle(kind: HarnessKind, system: string, name: string, on: boolean): void {
    const cur = (this.checked()[kind][system] ?? []).filter((n) => n !== name);
    this.checked.update((c) => ({ ...c, [kind]: { ...c[kind], [system]: on ? [...cur, name] : cur } }));
    this.dirty.set(true);
    this.message.set('');
  }

  /**
   * どのシステムにもチェックのないものの名前(対象システムを指定しない質問でだけ使われる。スキルの案内に使う)。
   *
   * @param kind - 種類
   * @returns 名前の一覧
   */
  unlinked(kind: HarnessKind): string[] {
    const all = Object.values(this.checked()[kind]).flat();
    return this.items()
      [kind].map((i) => i.name)
      .filter((n) => !all.includes(n));
  }

  /** 対応づけを保存する(案内できなくなったシステムの分は捨てる) */
  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      const next: Record<string, SystemHarnessEntry> = {};
      for (const sys of this.systems()) {
        const entry: SystemHarnessEntry = { skills: [], subagents: [], hooks: [] };
        for (const kind of HARNESS_KINDS) {
          entry[kind.id] = this.items()
            [kind.id].map((i) => i.name)
            .filter((n) => this.isChecked(kind.id, sys, n));
        }
        if (entry.skills.length + entry.subagents.length + entry.hooks.length > 0) next[sys] = entry;
      }
      await this.admin.saveSettings({ app: { systemHarness: next } });
      this.dirty.set(false);
      this.message.set('保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }
}
