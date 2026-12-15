import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import type { KnowledgeBaseInfo, Skill } from '../../core/models';
import { errorMessage } from '../../core/util';
import { FileHistoryComponent } from './file-history.component';
import { KnowledgeVarsComponent } from './knowledge-vars.component';

@Component({
  selector: 'app-admin-skills',
  imports: [FormsModule, KnowledgeVarsComponent, FileHistoryComponent],
  template: `
    <p class="muted">GitHub Copilot 互換の Agent Skills 形式(<code>&lt;スキル名&gt;/SKILL.md</code>)で管理します。保存すると Codex に同期されます。</p>
    <p class="muted">
      SKILL のファイルの <code>{{ '{{KNOWLEDGE_DIR<番号>}}' }}</code> は、その番号のナレッジの場所(下の表)、<code>{{ '{{KNOWLEDGE_ROOT}}' }}</code> はすべてのナレッジに置き換わります。
      書いた番号のナレッジ(<code>{{ '{{KNOWLEDGE_ROOT}}' }}</code> ならすべて)が、そのスキルの参照するナレッジになります。設定されていない番号のプレースホルダは保存できません。
    </p>
    @if (bases().length) {
      <app-knowledge-vars [bases]="bases()" />
    }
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
              <div class="skill-knowledge small" data-testid="skill-knowledge">参照するナレッジ: {{ knowledgeLabel(s) }}</div>
              @if (s.missingVars.length) {
                <p class="skill-knowledge-missing small" role="alert" data-testid="skill-knowledge-missing">
                  環境変数 {{ s.missingVars.join('、') }} が設定されていないため、このスキルは AI に渡されません
                </p>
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
          <div class="editor-with-history">
          <div>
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
          </div>
          <app-file-history [path]="'skills/' + sel.skill + '/' + sel.path" [dirty]="dirty()" (restored)="reopen()" />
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
  readonly skills = signal<Skill[]>([]);
  readonly selected = signal<{ skill: string; path: string } | null>(null);
  readonly error = signal('');
  readonly message = signal('');
  readonly content = signal('');
  /** 最後に読み込んだ・保存した内容 */
  private readonly saved = signal('');
  /** 編集欄に保存していない変更があるか */
  readonly dirty = computed(() => this.content() !== this.saved());
  private readonly history = viewChild(FileHistoryComponent);
  /** ファイルを開く要求の連番(遅れて返った前のファイルの内容を使わない) */
  private openSeq = 0;
  newName = '';
  newDesc = '';
  /** プレースホルダの表に出すナレッジ(読めなければ表を出さない) */
  readonly bases = signal<KnowledgeBaseInfo[]>([]);

  constructor() {
    void this.load();
    void this.loadBases();
  }

  private async loadBases(): Promise<void> {
    try {
      this.bases.set((await this.admin.system()).knowledgeBases);
    } catch {
      // 表は補助の情報なので、読めなくてもスキルは編集できる
    }
  }

  /**
   * スキルの参照するナレッジの表示(例 `system1(KNOWLEDGE_DIR1)`)。
   *
   * @param s - スキル
   * @returns 参照するナレッジを「、」でつないだ文字列。なければ「なし」
   */
  knowledgeLabel(s: Skill): string {
    return s.knowledge.length ? s.knowledge.map((k) => (k.name ? `${k.name}(${k.variable})` : k.variable)).join('、') : 'なし';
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

  async open(skill: string, path: string): Promise<void> {
    const seq = ++this.openSeq;
    await this.run(async () => {
      const content = await this.admin.skillFile(skill, path);
      if (seq !== this.openSeq) return;
      this.content.set(content);
      this.saved.set(content);
      this.selected.set({ skill, path });
    }, '');
  }

  async save(): Promise<void> {
    const sel = this.selected() as { skill: string; path: string };
    const content = this.content();
    if (await this.run(() => this.admin.saveSkillFile(sel.skill, sel.path, content), '保存しました')) {
      this.saved.set(content);
      void this.history()?.reload();
    }
    await this.load();
  }

  /**
   * 履歴から戻したファイルを読み直す。
   *
   * @returns 読み込みの完了
   */
  async reopen(): Promise<void> {
    const sel = this.selected() as { skill: string; path: string };
    await this.load();
    await this.open(sel.skill, sel.path);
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
      this.saved.set('');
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
