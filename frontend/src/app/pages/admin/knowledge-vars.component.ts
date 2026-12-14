import { Component, computed, input } from '@angular/core';
import type { KnowledgeBaseInfo } from '../../core/models';

/** ナレッジのプレースホルダ(`{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_ROOT}}`)と、環境変数・ナレッジの名前・置き換え後の値の表(AGENTS.md・SKILL タブ) */
@Component({
  selector: 'app-knowledge-vars',
  template: `
    <table class="grid small knowledge-vars" data-testid="knowledge-vars">
      <thead>
        <tr>
          <th>プレースホルダ</th>
          <th>環境変数</th>
          @if (nested()) {
            <th>ナレッジの名前</th>
          }
          <th>置き換え後</th>
        </tr>
      </thead>
      <tbody>
        @for (b of bases(); track b.index) {
          <tr>
            <td>
              <code>{{ b.placeholder }}</code>
              @if (b.index === 1) {
                <span class="muted">(<code>{{ '{{KNOWLEDGE_DIR}}' }}</code> も同じ)</span>
              }
            </td>
            <td><code>{{ b.dirVar }}</code></td>
            @if (nested()) {
              <td>{{ b.name }}</td>
            }
            <td><code>{{ b.workspacePath }}</code></td>
          </tr>
        }
        <tr data-testid="knowledge-root">
          <td><code>{{ '{{KNOWLEDGE_ROOT}}' }}</code></td>
          <td>—</td>
          @if (nested()) {
            <td>すべてのナレッジ</td>
          }
          <td><code>knowledge/</code></td>
        </tr>
      </tbody>
    </table>
  `,
})
export class KnowledgeVarsComponent {
  /** 登録されたナレッジ(`/api/admin/system` の `knowledgeBases`) */
  readonly bases = input.required<KnowledgeBaseInfo[]>();
  /** 複数構成(名前のあるナレッジ)なら true(ナレッジの名前の列を出す) */
  readonly nested = computed(() => this.bases().some((b) => b.name !== null));
}
