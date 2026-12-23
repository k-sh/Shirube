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
  templateUrl: './thought-list.component.html',
  styleUrl: './thought-list.component.css',
})
export class ThoughtListComponent {
  /** 思考の過程(受け取った順) */
  readonly steps = input.required<ThoughtStep[]>();
  /** 生成中の表示か(高さを抑え、追加のたびに末尾までスクロールする) */
  readonly follow = input(false);
  /** どの調査のものかを各行に付けるか(組に分けて出すところでは付けない) */
  readonly tagged = input(false);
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
