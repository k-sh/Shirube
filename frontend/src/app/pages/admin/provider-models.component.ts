import { Component, computed, inject, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../core/admin.service';
import { errorMessage } from '../../core/util';
import { IconComponent } from '../../shared/icon.component';

/** モデル名の最大の長さ(文字数。サーバの検証と同じ) */
export const MODEL_NAME_MAX_LENGTH = 200;
/** 選択可能モデルの最大の件数(サーバの検証と同じ) */
export const MAX_SELECTABLE_MODELS = 50;

/** 接続先での状態: 取得した一覧にある / 取得した完全な一覧にない / 未確認(未取得、または一覧が一部だけ) */
export type ModelStatus = 'found' | 'missing' | 'unknown';

const STATUS_LABEL: Record<ModelStatus, string> = {
  found: '接続先にあります',
  missing: '接続先に見つかりません',
  unknown: '未確認(接続先から取得していません)',
};

/**
 * モデルの表。既定のモデルと選択可能モデルの入れ口はこの表だけ。取得は押したときだけ行い、画面を開くたびには接続先へ問い合わせない。
 * 行は、接続先にない(または未確認の)行(既定・選択可能・手で追加した行。追加した順)と、取得した一覧の行(名前順)。
 */
@Component({
  selector: 'app-provider-models',
  imports: [FormsModule, IconComponent],
  templateUrl: './provider-models.component.html',
  styleUrl: './provider-models.component.css',
})
export class ProviderModelsComponent {
  private readonly admin = inject(AdminService);
  readonly maxLength = MODEL_NAME_MAX_LENGTH;
  readonly maxSelectable = MAX_SELECTABLE_MODELS;
  /** 既定のモデル(親の `f.llm.model`) */
  readonly defaultModel = model.required<string>();
  /** 選択可能モデル(親の `f.llm.models`。既定のモデルは入れない) */
  readonly selected = model.required<string[]>();
  /** 取得したモデルの一覧(未取得は null) */
  readonly available = signal<string[] | null>(null);
  /** 取得した一覧が一部だけ(長すぎる ID・上限を超えた分を除いた)なら true */
  readonly truncated = signal(false);
  /** 手で追加した行(選択可能を外しても、削除するまで残す) */
  readonly extra = signal<string[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  /** 絞り込みの文字列(部分一致。大文字・小文字を区別しない) */
  readonly filter = signal('');
  /** 追加するモデル名の入力 */
  readonly newName = signal('');

  /** 既定のモデル(前後の空白を除く。比較はすべてこの値で行う) */
  readonly def = computed(() => this.defaultModel().trim());
  /** 選択可能モデルが上限に達したら true */
  readonly full = computed(() => this.selected().length >= MAX_SELECTABLE_MODELS);

  readonly rows = computed(() => {
    const list = this.available();
    const known = new Set(list ?? []);
    const own = [this.def(), ...this.selected(), ...this.extra()].filter((m) => m !== '' && !known.has(m));
    const status = (m: string): ModelStatus => (known.has(m) ? 'found' : list && !this.truncated() ? 'missing' : 'unknown');
    return [...new Set([...own, ...(list ?? [])])].map((name) => ({ name, status: status(name) }));
  });
  readonly shown = computed(() => {
    const q = this.filter().trim().toLowerCase();
    return q ? this.rows().filter((r) => r.name.toLowerCase().includes(q)) : this.rows();
  });
  /** 既定・選択可能のうち、接続先に見つからないもの */
  readonly missing = computed(() => {
    const used = new Set([this.def(), ...this.selected()]);
    return this.rows()
      .filter((r) => r.status === 'missing' && used.has(r.name))
      .map((r) => r.name);
  });

  /**
   * 状態の説明(アイコンの代わりの文)。
   *
   * @param s - 接続先での状態
   * @returns 説明の文
   */
  statusLabel(s: ModelStatus): string {
    return STATUS_LABEL[s];
  }

  /** 保存済みの接続先からモデルの一覧を取得する。失敗したら理由を出し、前の一覧は消す(行は未確認に戻る) */
  async fetch(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const res = await this.admin.providerModels();
      if (res.ok) {
        this.available.set(res.models);
        this.truncated.set(res.truncated);
      } else {
        this.clearAvailable();
        this.error.set(res.message);
      }
    } catch (e) {
      this.clearAvailable();
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  private clearAvailable(): void {
    this.available.set(null);
    this.truncated.set(false);
  }

  /**
   * 既定のモデルにする。既定のモデルは常に選択可能なので、選択可能の一覧からは除く(重ねて入れない)。
   * 接続先にない(未確認の)前の既定のモデルの行は、削除するまで表に残す(選択可能にはしない)。
   *
   * @param m - モデル名
   */
  setDefault(m: string): void {
    const prev = this.def();
    const found = this.available()?.includes(prev) ?? false;
    if (prev && prev !== m && !found && !this.extra().includes(prev)) this.extra.set([...this.extra(), prev]);
    this.defaultModel.set(m);
    if (this.selected().includes(m)) this.selected.set(this.selected().filter((s) => s !== m));
  }

  /**
   * 選択可能モデルに加える・外す(チェックボックスの状態に合わせる)。加えるものは末尾に足す。
   * 一覧が変わらないときも、チェックボックスの表示を一覧の状態にそろえる。
   *
   * @param m - モデル名
   * @param box - 押されたチェックボックス
   */
  toggle(m: string, box: HTMLInputElement): void {
    const cur = this.selected();
    if (box.checked && !cur.includes(m) && !this.full()) this.selected.set([...cur, m]);
    if (!box.checked) this.selected.set(cur.filter((s) => s !== m));
    box.checked = this.selected().includes(m);
  }

  /**
   * 追加欄の Enter。設定のフォームを送らず、IME の変換を確定する Enter では追加しない。
   *
   * @param e - キーの操作
   */
  onAddEnter(e: Event): void {
    e.preventDefault();
    if (!(e as KeyboardEvent).isComposing) this.add();
  }

  /**
   * 入力したモデル名の行を追加し、選択可能にする。前後の空白を除き、空・長すぎる名前、選択可能が上限のときは追加しない。
   * 既にある行なら選択可能にするだけ。追加した行が見えるよう絞り込みを消す。
   */
  add(): void {
    const m = this.newName().trim();
    if (!m || m.length > MODEL_NAME_MAX_LENGTH || this.full()) return;
    if (!this.rows().some((r) => r.name === m)) this.extra.set([...this.extra(), m]);
    if (m !== this.def() && !this.selected().includes(m)) this.selected.set([...this.selected(), m]);
    this.newName.set('');
    this.filter.set('');
  }

  /**
   * 行を削除する(選択可能と手で追加した行から除く)。接続先にある行・既定のモデルの行は削除しない。
   *
   * @param m - モデル名
   */
  remove(m: string): void {
    if (m === this.def() || this.rows().find((r) => r.name === m)?.status === 'found') return;
    this.selected.set(this.selected().filter((s) => s !== m));
    this.extra.set(this.extra().filter((s) => s !== m));
  }
}
