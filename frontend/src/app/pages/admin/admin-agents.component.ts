import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import type { KnowledgeBaseInfo } from '../../core/models';
import { errorMessage } from '../../core/util';
import { FileHistoryComponent } from './file-history.component';
import { KnowledgeVarsComponent } from './knowledge-vars.component';

@Component({
  selector: 'app-admin-agents',
  imports: [FormsModule, KnowledgeVarsComponent, FileHistoryComponent],
  template: `
    <p class="muted">
      エージェントへの共通指示です。<code>{{ '{{KNOWLEDGE_DIR<番号>}}' }}</code> はその番号のナレッジの場所(下の表)、<code>{{ '{{KNOWLEDGE_ROOT}}' }}</code> はすべてのナレッジ、
      <code>{{ '{{KNOWLEDGE_LIST}}' }}</code> はナレッジの一覧と、それぞれを参照するスキル、<code>{{ '{{SYSTEMS}}' }}</code> は案内できるシステム、
      <code>{{ '{{OUTPUT_DIR}}' }}</code> は出力先に置換されます。設定されていない番号のプレースホルダは保存できません。
    </p>
    @if (bases().length) {
      <app-knowledge-vars [bases]="bases()" />
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    @if (missingVars().length) {
      <p class="agents-md-missing" role="alert" data-testid="agents-md-missing">
        環境変数 {{ missingVars().join('、') }} が設定されていないため、このままでは質問に回答できません。プレースホルダを直して保存してください。
      </p>
    }
    <div class="editor-with-history">
      <div>
    <textarea class="code-editor" rows="24" [(ngModel)]="content" name="agentsMd" [disabled]="!loaded() || generating()" data-testid="agents-md"></textarea>
    <div class="row">
      <!-- 読み込めていない(空の)内容で上書きしないよう、読み込めるまで保存できない -->
      <button class="primary" type="button" (click)="save()" [disabled]="!loaded() || generating()" data-testid="save-agents-md">保存</button>
      <button type="button" (click)="generate()" [disabled]="!loaded() || generating()" data-testid="agents-md-generate">設定から自動生成</button>
      @if (!loaded() && error()) {
        <button type="button" (click)="load()" data-testid="reload-agents-md">再読み込み</button>
      }
      @if (message()) {
        <span class="success" role="status">{{ message() }}</span>
      }
    </div>
      </div>
      <app-file-history path="AGENTS.md" [dirty]="dirty()" (restored)="load()" />
    </div>
  `,
})
export class AdminAgentsComponent {
  private readonly admin = inject(AdminService);
  /** zoneless のため非同期読込後も確実に再描画されるよう signal で保持する */
  readonly content = signal('');
  readonly error = signal('');
  readonly message = signal('');
  /** 読み込みに成功したか */
  readonly loaded = signal(false);
  /** 保存済みの AGENTS.md の、設定されていない番号のプレースホルダの環境変数の名前 */
  readonly missingVars = signal<string[]>([]);
  /** 自動生成の取得中か */
  readonly generating = signal(false);
  /** 最後に読み込んだ・保存した内容 */
  private readonly saved = signal('');
  /** 編集欄に保存していない変更があるか */
  readonly dirty = computed(() => this.loaded() && this.content() !== this.saved());
  private readonly history = viewChild.required(FileHistoryComponent);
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
      // 表は補助の情報なので、読めなくても編集はできる
    }
  }

  async load(): Promise<void> {
    try {
      const md = await this.admin.agentsMd();
      this.content.set(md.content);
      this.saved.set(md.content);
      this.missingVars.set(md.missingVars);
      this.loaded.set(true);
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async save(): Promise<void> {
    // 自動生成の取得中は、編集・保存の内容が生成した内容で置き換わるため受け付けない
    if (!this.loaded() || this.generating()) return;
    this.message.set('');
    try {
      const content = this.content();
      await this.admin.saveAgentsMd(content);
      this.saved.set(content);
      void this.history().reload();
      this.error.set('');
      this.missingVars.set([]);
      this.message.set('保存しました');
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  /**
   * 登録されたナレッジ・スキル・システムから組み立てた AGENTS.md を編集欄に入れる。保存はしない。
   * 編集欄に内容があれば置き換えてよいか確かめ、取り消されたら何もしない。失敗したら編集欄は変えない。
   */
  async generate(): Promise<void> {
    if (!this.loaded() || this.generating()) return;
    if (this.content().trim() && !confirm('編集欄の内容を、設定から自動生成した内容に置き換えますか?保存するまで反映されません。')) return;
    this.message.set('');
    this.generating.set(true);
    try {
      this.content.set(await this.admin.generatedAgentsMd());
      this.error.set('');
      this.message.set('自動生成した内容を編集欄に入れました。確認して保存してください');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.generating.set(false);
    }
  }
}
