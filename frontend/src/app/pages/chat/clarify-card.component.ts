import { Component, input, output } from '@angular/core';
import type { Clarify } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/** 対象を決めきれないときの問い返しと選択肢(chat-view 要件 8、DESIGN.md 9.14) */
@Component({
  selector: 'app-clarify-card',
  imports: [IconComponent],
  template: `
    <div class="clarify-card" role="group" [attr.aria-label]="'確認: ' + clarify().question" data-testid="clarify-card">
      <p class="clarify-question">{{ clarify().question }}</p>
      @if (clarify().reason) {
        <p class="clarify-reason">{{ clarify().reason }}</p>
      }
      <div class="clarify-options">
        @for (o of clarify().options; track o) {
          <button
            type="button"
            class="clarify-option"
            [class.chosen]="answered() === o"
            [disabled]="disabled() || answered() !== null"
            [attr.aria-pressed]="answered() === o"
            (click)="choose.emit(o)"
            data-testid="clarify-option"
          >
            @if (answered() === o) {
              <app-icon name="check" />
            }
            {{ o }}
          </button>
        }
      </div>
    </div>
  `,
})
export class ClarifyCardComponent {
  readonly clarify = input.required<Clarify>();
  /** 選ばれた選択肢。null なら未回答 */
  readonly answered = input<string | null>(null);
  readonly disabled = input(false);
  readonly choose = output<string>();
}
