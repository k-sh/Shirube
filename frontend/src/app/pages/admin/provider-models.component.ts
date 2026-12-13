import { Component, computed, inject, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { errorMessage, fromLines, toLines } from '../../core/util';

/**
 * 接続先のモデル一覧からの選択。取得は押したときだけ行い、画面を開くたびには接続先へ問い合わせない。
 * 既定のモデルと選択可能モデル(1 行 1 件の文字列)を親の入力欄と双方向に結び、選んだ結果を入力欄に反映する。手入力の欄はそのまま残す。
 */
@Component({
  selector: 'app-provider-models',
  imports: [FormsModule],
  template: `
    <div class="provider-models" data-testid="provider-models">
      <p class="hint">
        <button type="button" (click)="fetch()" [disabled]="loading()" data-testid="provider-models-fetch">接続先からモデルを取得</button>
        保存済みの接続先から取得します。ベース URL・API キーを変えたら、先に保存してください。
      </p>
      @if (loading()) {
        <p class="muted" role="status">取得中…</p>
      }
      @if (error()) {
        <p class="error" role="alert" data-testid="provider-models-error">モデルの一覧を取得できませんでした: {{ error() }}(入力欄に手入力できます)</p>
      }
      @if (truncated()) {
        <p class="muted" data-testid="provider-models-truncated">
          接続先のモデルが多いか名前が長すぎるため、一部を表示していません(最大 1,000 件・200 文字)。そのため、見つからないモデルの確認は行いません。
        </p>
      }
      @if (missing().length) {
        <p class="warn" data-testid="provider-models-missing">接続先に見つからないモデル: {{ missing().join('、') }}</p>
      }
      @if (available(); as list) {
        <label class="provider-models-filter"
          >絞り込み
          <input name="providerModelsFilter" [ngModel]="filter()" (ngModelChange)="filter.set($event)" placeholder="モデル名の一部"
            (keydown.enter)="$event.preventDefault()"
            data-testid="provider-models-filter"
          />
        </label>
        <p class="muted" data-testid="provider-models-count">{{ list.length }} 件中 {{ shown().length }} 件を表示</p>
        @if (shown().length) {
          <div class="provider-models-scroll">
          <table class="grid small provider-models-list">
            <thead>
              <tr>
                <th>モデル</th>
                <th>既定</th>
                <th>選択可能</th>
              </tr>
            </thead>
            <tbody>
              @for (m of shown(); track m) {
                <tr data-testid="provider-model">
                  <td>
                    <code>{{ m }}</code>
                  </td>
                  <td>
                    <input
                      type="radio"
                      name="providerDefaultModel"
                      [checked]="m === defaultModel()"
                      (change)="setDefault(m)"
                      [attr.aria-label]="m + ' を既定のモデルにする'"
                      data-testid="provider-model-default"
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      [checked]="m === defaultModel() || selected().includes(m)"
                      [disabled]="m === defaultModel()"
                      (change)="toggle(m, $any($event.target))"
                      [attr.aria-label]="m + ' を選択可能にする'"
                      data-testid="provider-model-selectable"
                    />
                  </td>
                </tr>
              }
            </tbody>
          </table>
          </div>
        }
      }
    </div>
  `,
})
export class ProviderModelsComponent {
  private readonly admin = inject(AdminService);
  /** 既定のモデル(親の `f.llm.model`) */
  readonly defaultModel = model.required<string>();
  /** 選択可能モデル(親の 1 行 1 件の入力欄) */
  readonly selectedText = model.required<string>();
  /** 取得したモデルの一覧(未取得は null) */
  readonly available = signal<string[] | null>(null);
  /** 取得した一覧が一部だけ(長すぎる ID・上限を超えた分を除いた)なら true */
  readonly truncated = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  /** 絞り込みの文字列(部分一致。大文字・小文字を区別しない) */
  readonly filter = signal('');
  readonly selected = computed(() => fromLines(this.selectedText()));
  readonly shown = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const list = this.available() ?? [];
    return q ? list.filter((m) => m.toLowerCase().includes(q)) : list;
  });
  /** 既定・選択可能のうち、取得した一覧にないもの(未取得・一覧が一部だけなら確かめず空) */
  readonly missing = computed(() => {
    const list = this.available();
    if (!list || this.truncated()) return [];
    const names = [this.defaultModel().trim(), ...this.selected()].filter((m) => m !== '');
    return [...new Set(names)].filter((m) => !list.includes(m));
  });

  /** 保存済みの接続先からモデルの一覧を取得する。失敗したら理由を出し、前の一覧は消す */
  async fetch(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const res = await this.admin.providerModels();
      if (res.ok) {
        this.available.set(res.models);
        this.truncated.set(res.truncated);
      } else {
        this.available.set(null);
        this.truncated.set(false);
        this.error.set(res.message);
      }
    } catch (e) {
      this.available.set(null);
      this.truncated.set(false);
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * 既定のモデルにする。既定のモデルは常に選択可能なので、選択可能の一覧からは除く(重ねて入れない)。
   *
   * @param m - モデル ID
   */
  setDefault(m: string): void {
    this.defaultModel.set(m);
    if (this.selected().includes(m)) this.selectedText.set(toLines(this.selected().filter((s) => s !== m)));
  }

  /**
   * 選択可能モデルに加える・外す(チェックボックスの状態に合わせる)。手入力の行の順は保ち、加えるものは末尾に足す。
   * 一覧が変わらないときも、チェックボックスの表示を一覧の状態にそろえる。
   *
   * @param m - モデル ID
   * @param box - 押されたチェックボックス
   */
  toggle(m: string, box: HTMLInputElement): void {
    const cur = this.selected();
    if (box.checked && !cur.includes(m)) this.selectedText.set(toLines([...cur, m]));
    if (!box.checked) this.selectedText.set(toLines(cur.filter((s) => s !== m)));
    box.checked = this.selected().includes(m);
  }
}
