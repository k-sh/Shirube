import { Component, input } from '@angular/core';
import type { KnowledgeBaseInfo } from '../../core/models';

/** ナレッジの環境変数・名前・実際のディレクトリと、AI から見える場所(`knowledge/<名前>/`)の表(AGENTS.md・SKILL タブ) */
@Component({
  selector: 'app-knowledge-vars',
  templateUrl: './knowledge-vars.component.html',
  styleUrl: './knowledge-vars.component.css',
})
export class KnowledgeVarsComponent {
  /** 登録されたナレッジ(`/api/admin/system` の `knowledgeBases`) */
  readonly bases = input.required<KnowledgeBaseInfo[]>();
}
