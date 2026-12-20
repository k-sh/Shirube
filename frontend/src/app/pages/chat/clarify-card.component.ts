import { Component, input, output } from '@angular/core';
import type { Clarify } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/** 対象を決めきれないときの問い返しと選択肢 */
@Component({
  selector: 'app-clarify-card',
  imports: [IconComponent],
  templateUrl: './clarify-card.component.html',
  styleUrl: './clarify-card.component.css',
})
export class ClarifyCardComponent {
  readonly clarify = input.required<Clarify>();
  /** 選ばれた選択肢。null なら未回答 */
  readonly answered = input<string | null>(null);
  readonly disabled = input(false);
  readonly choose = output<string>();
}
