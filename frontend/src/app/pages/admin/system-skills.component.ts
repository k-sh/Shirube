import { Component, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { Skill } from '../../core/models';
import { errorMessage } from '../../core/util';

/**
 * システムとスキルの紐付けタブ。行は保存済みのスキル、列は案内できるシステム。
 * 対象システムを選んだ質問では、そのシステムにチェックのあるスキルの中から選ぶよう AI に指示する。
 * 今後、サブエージェント・フックも同じ形で種類ごとの表を足せる。
 */
@Component({
  selector: 'app-system-skills',
  templateUrl: './system-skills.component.html',
  styleUrl: './system-skills.component.css',
})
export class SystemSkillsComponent {
  private readonly admin = inject(AdminService);

  readonly loading = signal(true);
  readonly systems = signal<string[]>([]);
  readonly skills = signal<Skill[]>([]);
  /** チェックを入れたスキル(システム名ごと) */
  readonly checked = signal<Record<string, string[]>>({});
  readonly dirty = signal(false);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  /** 保存済みの紐付け(今の画面にないシステムの分も、保存し直すときに残す) */
  private stored: Record<string, { skills: string[] }> = {};

  constructor() {
    void this.load();
  }

  /** 設定とスキルを読み込む。存在しないスキルと、案内できなくなったシステムは除いて読む */
  async load(): Promise<void> {
    try {
      const [{ settings }, skills] = await Promise.all([this.admin.settings(), this.admin.skills()]);
      const names = new Set(skills.map((s) => s.name));
      this.systems.set(settings.app.systems);
      this.skills.set(skills);
      this.stored = settings.app.systemHarness;
      const checked: Record<string, string[]> = {};
      for (const sys of settings.app.systems) checked[sys] = (this.stored[sys]?.skills ?? []).filter((n) => names.has(n));
      this.checked.set(checked);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * チェックが入っているか。
   *
   * @param system - システム名
   * @param skill - スキル名
   * @returns 入っていれば true
   */
  isChecked(system: string, skill: string): boolean {
    return this.checked()[system]?.includes(skill) ?? false;
  }

  /**
   * チェックを切り替える(保存するまで反映しない)。
   *
   * @param system - システム名
   * @param skill - スキル名
   * @param on - 入れるなら true
   */
  toggle(system: string, skill: string, on: boolean): void {
    const cur = (this.checked()[system] ?? []).filter((n) => n !== skill);
    this.checked.update((c) => ({ ...c, [system]: on ? [...cur, skill] : cur }));
    this.dirty.set(true);
    this.message.set('');
  }

  /**
   * どのシステムにもチェックのないスキルの名前(対象システムを指定しない質問でだけ使われる)。
   *
   * @returns スキル名の一覧
   */
  unlinked(): string[] {
    const all = Object.values(this.checked()).flat();
    return this.skills()
      .map((s) => s.name)
      .filter((n) => !all.includes(n));
  }

  /** 紐付けを保存する */
  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      const next: Record<string, { skills: string[] }> = {};
      for (const [sys, v] of Object.entries(this.stored)) if (!this.systems().includes(sys)) next[sys] = v;
      for (const sys of this.systems()) {
        const names = this.skills()
          .map((s) => s.name)
          .filter((n) => this.isChecked(sys, n));
        if (names.length > 0) next[sys] = { skills: names };
      }
      const saved = await this.admin.saveSettings({ app: { systemHarness: next } });
      this.stored = saved.app.systemHarness;
      this.dirty.set(false);
      this.message.set('保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }
}
