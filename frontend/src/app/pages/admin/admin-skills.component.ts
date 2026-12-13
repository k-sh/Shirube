import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import type { Skill } from '../../core/models';
import { errorMessage } from '../../core/util';

@Component({
  selector: 'app-admin-skills',
  imports: [FormsModule],
  template: `
    <p class="muted">GitHub Copilot 互換の Agent Skills 形式(<code>&lt;スキル名&gt;/SKILL.md</code>)で管理します。保存すると Codex に同期されます。</p>
    <p class="muted">
      SKILL のファイルの <code>{{ '{{KNOWLEDGE_DIR}}' }}</code> は、参照するナレッジの場所(例 <code>knowledge/system1/</code>。すべてのナレッジなら
      <code>knowledge/</code>)に置き換わります。
    </p>
    @if (error()) {
      <p class="error" role="alert" data-testid="skills-error">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success" role="status">{{ message() }}</p>
    }
    <div class="skills-layout">
      <aside class="card">
        <form class="stack" (ngSubmit)="create()">
          <input name="newName" [(ngModel)]="newName" placeholder="スキル名(英小文字・数字・-)" data-testid="skill-name" />
          <input name="newDesc" [(ngModel)]="newDesc" placeholder="説明(いつ使うか)" data-testid="skill-desc" />
          <button class="primary" type="submit" [disabled]="!newName" data-testid="create-skill">スキルを追加</button>
        </form>
        <ul class="skill-list" data-testid="skill-list">
          @for (s of skills(); track s.name) {
            <li>
              <div class="skill-name">{{ s.name }}</div>
              <div class="muted small">{{ s.description }}</div>
              <div class="skill-knowledge">
                <label [for]="'skill-knowledge-' + s.name">参照するナレッジ</label>
                <select [id]="'skill-knowledge-' + s.name" [disabled]="!nested()" (change)="setKnowledge(s, $any($event.target))" data-testid="skill-knowledge">
                  <option value="" [selected]="s.knowledge === null">すべてのナレッジ</option>
                  @for (n of kbNames(); track n) {
                    <option [value]="n" [selected]="s.knowledge === n">{{ n }}</option>
                  }
                </select>
              </div>
              @if (s.knowledgeMissing) {
                <p class="skill-knowledge-missing small" data-testid="skill-knowledge-missing">設定されたナレッジが見つからないため、すべてのナレッジとして扱っています</p>
              }
              <ul>
                @for (p of s.files; track p) {
                  <li>
                    <button type="button" class="link" [class.active]="selected()?.skill === s.name && selected()?.path === p" (click)="open(s.name, p)" data-testid="skill-file">{{ p }}</button>
                  </li>
                }
              </ul>
              <div class="row">
                <button type="button" (click)="newFile(s)">+ ファイル</button>
                <button type="button" class="danger" (click)="removeSkill(s)" data-testid="delete-skill">削除</button>
              </div>
            </li>
          }
        </ul>
      </aside>
      <section class="editor">
        @if (selected(); as sel) {
          <div class="row">
            <strong>{{ sel.skill }}/{{ sel.path }}</strong>
          </div>
          <textarea class="code-editor" rows="24" [(ngModel)]="content" name="skillContent" data-testid="skill-content"></textarea>
          <div class="row">
            <button class="primary" type="button" (click)="save()" data-testid="save-skill-file">保存</button>
            @if (sel.path !== 'SKILL.md') {
              <button type="button" class="danger" (click)="removeFile()" data-testid="delete-skill-file">ファイル削除</button>
            }
          </div>
        } @else {
          <p class="muted">ファイルを選択してください</p>
        }
      </section>
    </div>
  `,
})
export class AdminSkillsComponent {
  private readonly admin = inject(AdminService);
  private readonly auth = inject(AuthService);
  /** 複数構成なら true(単一構成ではスキルごとに選び分ける意味がないため、選択欄を無効にする) */
  readonly nested = computed(() => !!this.auth.config().knowledge?.nested);
  /** 選択欄に出すナレッジの名前(登録順。単一構成では出さない) */
  readonly kbNames = computed(() => {
    const k = this.auth.config().knowledge;
    return k?.nested ? k.names : [];
  });
  readonly skills = signal<Skill[]>([]);
  readonly selected = signal<{ skill: string; path: string } | null>(null);
  readonly error = signal('');
  readonly message = signal('');
  readonly content = signal('');
  /** ファイルを開く要求の連番(遅れて返った前のファイルの内容を使わない) */
  private openSeq = 0;
  newName = '';
  newDesc = '';

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.skills.set(await this.admin.skills());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<boolean> {
    this.error.set('');
    this.message.set('');
    try {
      await action();
      this.message.set(done);
      return true;
    } catch (e) {
      this.error.set(errorMessage(e));
      return false;
    }
  }

  async create(): Promise<void> {
    const name = this.newName.trim();
    const ok = await this.run(() => this.admin.createSkill(name, this.newDesc), `スキル ${name} を追加しました`);
    if (!ok) return;
    this.newName = this.newDesc = '';
    await this.load();
    await this.open(name, 'SKILL.md');
  }

  /**
   * スキルが参照するナレッジをその場で保存する。失敗したら選択を元に戻す。
   *
   * @param s - スキル
   * @param select - 選んだ選択欄(値が空なら「すべてのナレッジ」)
   */
  async setKnowledge(s: Skill, select: HTMLSelectElement): Promise<void> {
    const knowledge = select.value || null;
    const label = knowledge ?? 'すべてのナレッジ';
    const ok = await this.run(
      async () => this.skills.set(await this.admin.setSkillKnowledge(s.name, knowledge)),
      `スキル ${s.name} の参照するナレッジを「${label}」にしました`,
    );
    if (!ok) select.value = s.knowledge ?? '';
  }

  async open(skill: string, path: string): Promise<void> {
    const seq = ++this.openSeq;
    await this.run(async () => {
      const content = await this.admin.skillFile(skill, path);
      if (seq !== this.openSeq) return;
      this.content.set(content);
      this.selected.set({ skill, path });
    }, '');
  }

  async save(): Promise<void> {
    const sel = this.selected() as { skill: string; path: string };
    await this.run(() => this.admin.saveSkillFile(sel.skill, sel.path, this.content()), '保存しました');
    await this.load();
  }

  async newFile(s: Skill): Promise<void> {
    const path = prompt('追加するファイルのパス(例: references/guide.md)');
    if (!path) return;
    // 既にあるパスは上書きしない(サーバが 409 を返す)
    const ok = await this.run(() => this.admin.createSkillFile(s.name, path), `${path} を追加しました`);
    await this.load();
    if (ok) {
      this.openSeq++;
      this.content.set('');
      this.selected.set({ skill: s.name, path });
    }
  }

  async removeFile(): Promise<void> {
    const sel = this.selected() as { skill: string; path: string };
    if (!confirm(`${sel.path} を削除しますか?`)) return;
    if (await this.run(() => this.admin.deleteSkillFile(sel.skill, sel.path), '削除しました')) this.selected.set(null);
    await this.load();
  }

  async removeSkill(s: Skill): Promise<void> {
    if (!confirm(`スキル ${s.name} を削除しますか?`)) return;
    if (await this.run(() => this.admin.deleteSkill(s.name), `スキル ${s.name} を削除しました`)) {
      if (this.selected()?.skill === s.name) this.selected.set(null);
    }
    await this.load();
  }
}
