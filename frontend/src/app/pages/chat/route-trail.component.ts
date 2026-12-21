import { Component, input } from '@angular/core';
import type { RouteStep } from '../../core/models';

/**
 * 回答で選んだ経路(システム › 環境 › エージェント)を表示する。
 * routes が空で pending が指定されていれば、生成中の途中の経路(「見極め中」+ 受け取ったエージェント)を表示する。
 */
@Component({
  selector: 'app-route-trail',
  templateUrl: './route-trail.component.html',
  styleUrl: './route-trail.component.css',
})
export class RouteTrailComponent {
  /** 確定した経路(最大 3 件) */
  readonly routes = input<RouteStep[]>([]);
  /** 生成中に受け取ったエージェント。null なら途中の経路を表示しない */
  readonly pending = input<string[] | null>(null);
}
