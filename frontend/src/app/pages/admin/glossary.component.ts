import { Component, computed, inject, signal } from '@angular/core';
import { AdminService } from '../../core/admin.service';
import type { GlossaryEntry } from '../../core/models';
import { errorMessage } from '../../core/util';

/** 表の 1 行(入力中の文字列のまま持つ) */
export interface GlossaryRow {
  id: number;
  term: string;
  /** 読点かカンマで区切った、同じ意味の言葉 */
  synonyms: string;
  note: string;
}

const MAX_ROWS = 500;
const MAX_SYNONYMS = 10;
const MAX_WORD = 50;
const MAX_NOTE = 200;

/**
 * 同じ意味の言葉の欄を、言葉に分ける。
 *
 * @param text - 読点かカンマで区切った言葉
 * @returns 言葉(空と重複を除く)
 */
export function splitSynonyms(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[、,，]/)
        .map((w) => w.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * 1 行の言葉を、保存する形にする(用語と重なる言葉や、大文字・小文字だけ違う言葉を除く)。
 *
 * @param row - 表の行
 * @returns 用語と、同じ意味の言葉
 */
function wordsOf(row: GlossaryRow): { term: string; synonyms: string[] } {
  const term = row.term.trim();
  const seen = new Set([term.toLowerCase()]);
  return { term, synonyms: splitSynonyms(row.synonyms).filter((w) => !seen.has(w.toLowerCase()) && !!seen.add(w.toLowerCase())) };
}

/**
 * 保存できない行と理由を調べる。何も入力していない行は対象にしない。
 *
 * @param rows - 表の行
 * @returns 「N 行目: 理由」(問題がなければ空)
 */
export function glossaryProblems(rows: GlossaryRow[]): string[] {
  const problems: string[] = [];
  const seen = new Map<string, number>();
  let filled = 0;
  rows.forEach((row, i) => {
    const { term, synonyms } = wordsOf(row);
    const note = row.note.trim();
    if (!term && !synonyms.length && !note) return;
    filled++;
    const add = (reason: string): number => problems.push(`${i + 1} 行目: ${reason}`);
    if (!term) add('用語を入力してください');
    if (!synonyms.length && !note) add('同じ意味の言葉か説明を入力してください');
    if (synonyms.length > MAX_SYNONYMS) add(`同じ意味の言葉は ${MAX_SYNONYMS} 個までです`);
    if ([term, ...synonyms].some((w) => w.length > MAX_WORD)) add(`言葉は ${MAX_WORD} 文字までです`);
    if (note.length > MAX_NOTE) add(`説明は ${MAX_NOTE} 文字までです`);
    for (const word of new Set([term, ...synonyms].filter(Boolean).map((w) => w.toLowerCase()))) {
      const first = seen.get(word);
      if (first === undefined) seen.set(word, i + 1);
      else add(`「${word}」は ${first} 行目にもあります`);
    }
  });
  if (filled > MAX_ROWS) problems.push(`辞書は ${MAX_ROWS} 行までです`);
  return problems;
}

/** 用語辞書タブ。同じ意味の言葉と社内用語を登録する。保存するまで反映しない */
@Component({
  selector: 'app-glossary',
  templateUrl: './glossary.component.html',
  styleUrl: './glossary.component.css',
})
export class GlossaryComponent {
  private readonly admin = inject(AdminService);
  private nextId = 0;

  readonly loading = signal(true);
  readonly rows = signal<GlossaryRow[]>([]);
  readonly filter = signal('');
  /** 絞り込みを変えた後に加えた・直した行。入力の途中で隠れないように常に出す */
  private readonly pinned = signal<ReadonlySet<number>>(new Set());
  /** 絞り込みに合う行(行番号は表全体での番号) */
  readonly shown = computed(() => {
    const f = this.filter().trim().toLowerCase();
    const pinned = this.pinned();
    return this.rows()
      .map((row, i) => ({ row, no: i + 1 }))
      .filter(({ row }) => !f || pinned.has(row.id) || [row.term, row.synonyms, row.note].some((v) => v.toLowerCase().includes(f)));
  });
  readonly dirty = signal(false);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly problems = signal<string[]>([]);

  constructor() {
    void this.load();
  }

  /** 保存してある辞書を読み込む */
  async load(): Promise<void> {
    try {
      const { settings } = await this.admin.settings();
      this.rows.set(settings.app.glossary.map((e) => this.toRow(e)));
      this.loading.set(false);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  private toRow(e: GlossaryEntry): GlossaryRow {
    return { id: this.nextId++, term: e.term, synonyms: e.synonyms.join('、'), note: e.note };
  }

  private changed(rows: GlossaryRow[]): void {
    this.rows.set(rows);
    this.dirty.set(true);
    this.message.set('');
    this.problems.set([]);
  }

  /** 空の行を末尾に加える */
  add(): void {
    const row = this.toRow({ term: '', synonyms: [], note: '' });
    this.pin(row.id);
    this.changed([...this.rows(), row]);
  }

  private pin(id: number): void {
    this.pinned.update((ids) => new Set(ids).add(id));
  }

  /**
   * 行を削除する。
   *
   * @param id - 行の ID
   */
  remove(id: number): void {
    this.changed(this.rows().filter((r) => r.id !== id));
  }

  /**
   * 欄の入力を反映する。
   *
   * @param id - 行の ID
   * @param key - 欄
   * @param event - 入力のイベント
   */
  edit(id: number, key: 'term' | 'synonyms' | 'note', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.pin(id);
    this.changed(this.rows().map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  }

  setFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
    this.pinned.set(new Set());
  }

  /** 検査して保存する。何も入力していない行は除く */
  async save(): Promise<void> {
    const problems = glossaryProblems(this.rows());
    this.problems.set(problems);
    if (problems.length) return;
    this.saving.set(true);
    this.error.set('');
    const sent = this.rows();
    try {
      const glossary = sent.map((r) => ({ ...wordsOf(r), note: r.note.trim() })).filter((e) => e.term);
      await this.admin.saveSettings({ app: { glossary } });
      // 保存中の入力は残し、まだ保存していないと示し続ける
      if (this.rows() === sent) {
        this.dirty.set(false);
        this.message.set('保存しました');
      }
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }
}
