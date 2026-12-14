import { Component, effect, ElementRef, input, untracked, viewChild } from '@angular/core';
import type { ThoughtStep } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/**
 * 思考の過程(AI の思考の要約と、実行したコマンド)を受け取った順に表示する。種類はアイコン(考え: brain、実行: terminal)で示す。
 * 本文は補間(テキスト)でのみ表示し、Markdown・HTML として解釈しない。
 */
@Component({
  selector: 'app-thought-list',
  imports: [IconComponent],
  template: `
    <ol class="thought-list" [class.live]="follow()" #list data-testid="thought-list">
      @for (s of steps(); track $index) {
        <li class="thought-step" [class.command]="s.kind === 'command'" [class.reasoning]="s.kind === 'reasoning'" data-testid="thought-step">
          <!-- 種類はアイコンで示し、読み上げと tooltip には文言を使う -->
          <span class="thought-kind" [title]="s.kind === 'command' ? '実行したコマンド' : '考え'">
            <app-icon [name]="s.kind === 'command' ? 'terminal' : 'brain'" [size]="14" />
            <span class="sr-only">{{ s.kind === 'command' ? '実行' : '考え' }}</span>
          </span>
          @if (s.kind === 'command') {
            <code class="thought-text">{{ s.text }}</code>
          } @else {
            <span class="thought-text">{{ s.text }}</span>
          }
        </li>
      }
    </ol>
  `,
})
export class ThoughtListComponent {
  /** 思考の過程(受け取った順) */
  readonly steps = input.required<ThoughtStep[]>();
  /** 生成中の表示か(高さを抑え、追加のたびに末尾までスクロールする) */
  readonly follow = input(false);
  private readonly list = viewChild.required<ElementRef<HTMLOListElement>>('list');

  constructor() {
    effect(() => {
      this.steps();
      if (!untracked(() => this.follow())) return;
      const el = untracked(() => this.list().nativeElement);
      setTimeout(() => (el.scrollTop = el.scrollHeight), 0);
    });
  }
}
