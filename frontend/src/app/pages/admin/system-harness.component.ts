import { Component, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { SystemKnowledge } from '../../core/models';
import { errorMessage } from '../../core/util';
import { HelpButtonComponent } from '../../shared/help-button.component';

/** 表の 1 行(対象システムの指定がないとき、またはシステム 1 つ) */
export interface KnowledgeRow {
  /** システム名。null は指定なし */
  system: string | null;
  /** 候補にチェックしたナレッジ */
  on: string[];
}

/**
 * システムごとの構成タブ。行を「指定なし」と案内できるシステム、列を登録したナレッジにした表で、調べるナレッジの候補を選ぶ。
 * 候補が 2 つ以上なら、その中から AI が質問に合わせて選ぶ。
 */
@Component({
  imports: [HelpButtonComponent],
  selector: 'app-system-harness',
  templateUrl: './system-harness.component.html',
  styleUrl: './system-harness.component.css',
})
export class SystemHarnessComponent {
  private readonly admin = inject(AdminService);

  readonly loading = signal(true);
  /** 登録しているナレッジの名前 */
  readonly knowledge = signal<string[]>([]);
  readonly rows = signal<KnowledgeRow[]>([]);
  readonly dirty = signal(false);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly error = signal('');

  constructor() {
    void this.load();
  }

  /** 設定と登録したナレッジを読み込む。登録されていないナレッジと、案内できなくなったシステムは除いて読む */
  async load(): Promise<void> {
    try {
      const [{ settings }, tree] = await Promise.all([this.admin.settings(), this.admin.agentConfigTree()]);
      const names = tree.knowledge ?? [];
      const saved = settings.app.systemKnowledge;
      const known = (list: string[]): string[] => names.filter((n) => list.includes(n));
      this.knowledge.set(names);
      this.rows.set([
        { system: null, on: known(saved.unspecified) },
        ...settings.app.systems.map((system) => ({ system, on: known(Object.hasOwn(saved.systems, system) ? saved.systems[system] : []) })),
      ]);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 行の候補で、どう調べるかの説明。
   *
   * @param on - 候補にチェックしたナレッジ
   * @returns 説明
   */
  how(on: string[]): string {
    if (on.length === 0) return 'すべてのナレッジから AI が選ぶ';
    return on.length === 1 ? `${on[0]} を調べる` : `${on.length} つから AI が選ぶ`;
  }

  /**
   * チェックを切り替える(保存するまで反映しない)。
   *
   * @param system - システム名(null は指定なし)
   * @param name - ナレッジの名前
   * @param checked - 入れるなら true
   */
  toggle(system: string | null, name: string, checked: boolean): void {
    this.rows.update((rows) =>
      rows.map((r) => (r.system === system ? { system, on: this.knowledge().filter((n) => (n === name ? checked : r.on.includes(n))) } : r)),
    );
    this.dirty.set(true);
    this.message.set('');
  }

  /** 候補を保存する */
  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      const next: SystemKnowledge = { unspecified: [], systems: {} };
      for (const r of this.rows()) {
        if (r.system === null) next.unspecified = r.on;
        else if (r.on.length > 0) next.systems[r.system] = r.on;
      }
      await this.admin.saveSettings({ app: { systemKnowledge: next } });
      this.dirty.set(false);
      this.message.set('保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }
}
