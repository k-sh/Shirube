import { Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormatRule, RuleFormat } from '../../core/models';

export const MAX_FORMAT_RULES = 100;

export const RULE_TYPES: Array<{ value: FormatRule['type']; label: string; placeholder: string }> = [
  { value: 'ext', label: '拡張子', placeholder: '.ddl' },
  { value: 'name', label: 'ファイル名', placeholder: 'Jenkinsfile' },
  { value: 'dir', label: 'ディレクトリ', placeholder: 'system1/sql' },
];

export const RULE_FORMAT_OPTIONS: Array<{ value: RuleFormat; label: string }> = [
  { value: 'plain', label: 'プレーンテキスト' },
  { value: 'c', label: 'C' },
  { value: 'makefile', label: 'Makefile' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'yaml', label: 'YAML' },
  { value: 'json', label: 'JSON' },
  { value: 'sql', label: 'SQL' },
  { value: 'xml', label: 'XML' },
  { value: 'shell', label: 'シェル' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'batch', label: 'Windows バッチ' },
  { value: 'csv', label: 'CSV' },
  { value: 'tsv', label: 'TSV' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'html', label: 'HTML' },
];

/** 表示形式の規則の編集。上の行から評価され、最初に一致した規則が使われる */
@Component({
  selector: 'app-format-rules',
  imports: [FormsModule],
  template: `
    <div class="format-rules" data-testid="format-rules">
      <p class="hint">上の行から順に評価し、最初に一致した規則を使います(画像・Excel は対象外)。ディレクトリはナレッジ内の相対パスです。</p>
      @if (rules().length) {
        <ol class="format-rule-list">
          @for (r of rules(); track $index; let i = $index, first = $first, last = $last) {
            <li class="format-rule" data-testid="format-rule">
              <span class="format-rule-no" aria-hidden="true">{{ i + 1 }}</span>
              <select [name]="'ruleType' + i" [(ngModel)]="r.type" [attr.aria-label]="i + 1 + ' 行目の条件'" data-testid="rule-type">
                @for (t of types; track t.value) {
                  <option [value]="t.value">{{ t.label }}</option>
                }
              </select>
              <input
                [name]="'ruleValue' + i"
                [(ngModel)]="r.value"
                [placeholder]="placeholder(r.type)"
                [attr.aria-label]="i + 1 + ' 行目の値'"
                [attr.aria-invalid]="errors()[i] ? 'true' : null"
                data-testid="rule-value"
              />
              <select [name]="'ruleFormat' + i" [(ngModel)]="r.format" [attr.aria-label]="i + 1 + ' 行目の表示形式'" data-testid="rule-format">
                @for (o of formats; track o.value) {
                  <option [value]="o.value">{{ o.label }}</option>
                }
              </select>
              <button type="button" class="icon" (click)="move(i, -1)" [disabled]="first" [attr.aria-label]="i + 1 + ' 行目を上へ'" data-testid="rule-up">↑</button>
              <button type="button" class="icon" (click)="move(i, 1)" [disabled]="last" [attr.aria-label]="i + 1 + ' 行目を下へ'" data-testid="rule-down">↓</button>
              <button type="button" class="icon" (click)="remove(i)" [attr.aria-label]="i + 1 + ' 行目を削除'" data-testid="rule-remove">✕</button>
              @if (errors()[i]) {
                <p class="field-error" role="alert" data-testid="rule-error">{{ errors()[i] }}</p>
              }
            </li>
          }
        </ol>
      } @else {
        <p class="muted" data-testid="format-rules-empty">規則はありません(既定の拡張子で判定します)</p>
      }
      <button type="button" (click)="add()" [disabled]="rules().length >= max" data-testid="rule-add">規則を追加</button>
    </div>
  `,
})
export class FormatRulesComponent {
  readonly rules = model<FormatRule[]>([]);
  /** 行番号 → エラーメッセージ */
  readonly errors = input<Record<number, string>>({});
  readonly types = RULE_TYPES;
  readonly formats = RULE_FORMAT_OPTIONS;
  readonly max = MAX_FORMAT_RULES;

  placeholder(type: FormatRule['type']): string {
    return (RULE_TYPES.find((t) => t.value === type) as (typeof RULE_TYPES)[number]).placeholder;
  }

  add(): void {
    this.rules.update((rs) => [...rs, { type: 'ext', value: '', format: 'sql' }]);
  }

  remove(i: number): void {
    this.rules.update((rs) => rs.filter((_, j) => j !== i));
  }

  move(i: number, delta: -1 | 1): void {
    this.rules.update((rs) => {
      const next = [...rs];
      [next[i], next[i + delta]] = [next[i + delta], next[i]];
      return next;
    });
  }
}

/**
 * API の検証エラーから、表示形式の規則の行ごとのメッセージを取り出す。
 *
 * @param details - API が返した項目ごとの誤り
 * @returns 行の番号(0 始まり)ごとの最初のメッセージ
 */
export function ruleErrors(details: Array<{ path: string; message: string }> | undefined): Record<number, string> {
  const out: Record<number, string> = {};
  for (const d of details ?? []) {
    const m = /^app\.formatRules\.(\d+)/.exec(d.path);
    if (m) out[Number(m[1])] ??= d.message;
  }
  return out;
}
