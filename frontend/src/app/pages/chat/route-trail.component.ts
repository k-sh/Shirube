import { Component, input } from '@angular/core';
import type { RouteStep } from '../../core/models';

/**
 * 回答で選んだ経路(システム › 環境 › エージェント)を表示する(chat-view 要件 7、DESIGN.md 9.13)。
 * routes が空で pending が指定されていれば、生成中の途中の経路(「見極め中」+ 受け取ったエージェント)を表示する。
 */
@Component({
  selector: 'app-route-trail',
  template: `
    <div class="route-trail" data-testid="route-trail">
      @for (r of routes(); track $index) {
        <div class="route-line" data-testid="route-line">
          <span class="route-marker" aria-hidden="true"></span>
          <ol class="route-steps" aria-label="選んだ経路">
            <li><span class="route-step">{{ r.system }}</span></li>
            @if (r.environment) {
              <li><span class="route-sep" aria-hidden="true">›</span><span class="route-step">{{ r.environment }}</span></li>
            }
            <li><span class="route-sep" aria-hidden="true">›</span><span class="route-step agent">{{ r.agent }}</span></li>
          </ol>
          @if (r.reason) {
            <details class="route-reason" data-testid="route-reason">
              <summary>選んだ理由</summary>
              <p>{{ r.reason }}</p>
            </details>
          }
        </div>
      } @empty {
        @if (pending(); as agents) {
          <div class="route-line pending" data-testid="route-pending">
            <span class="route-marker" aria-hidden="true"></span>
            <ol class="route-steps" aria-label="選んだ経路">
              <li><span class="route-step pending">見極め中</span></li>
              @for (a of agents; track a) {
                <li><span class="route-sep" aria-hidden="true">›</span><span class="route-step agent">{{ a }}</span></li>
              }
            </ol>
          </div>
        }
      }
    </div>
  `,
})
export class RouteTrailComponent {
  /** 確定した経路(最大 3 件) */
  readonly routes = input<RouteStep[]>([]);
  /** 生成中に受け取ったエージェント。null なら途中の経路を表示しない */
  readonly pending = input<string[] | null>(null);
}
