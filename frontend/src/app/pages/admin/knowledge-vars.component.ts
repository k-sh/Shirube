import { Component, input } from '@angular/core';
import type { KnowledgeBaseInfo } from '../../core/models';

/** ナレッジのプレースホルダ(`{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_ROOT}}`)と、環境変数・ナレッジの名前・置き換え後の値の表(AGENTS.md・SKILL タブ) */
@Component({
  selector: 'app-knowledge-vars',
  templateUrl: './knowledge-vars.component.html',
  styleUrl: './knowledge-vars.component.css',
})
export class KnowledgeVarsComponent {
  /** 登録されたナレッジ(`/api/admin/system` の `knowledgeBases`) */
  readonly bases = input.required<KnowledgeBaseInfo[]>();
}
