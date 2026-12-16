import { Injectable, computed, signal } from '@angular/core';
import type { ConfigChange } from './models';

/** 作業中のファイル。`from` は中身の元の保存済みのパス(新しいファイルは null)、`content` は編集した内容(null は `from` の保存済みの内容のまま) */
export interface DraftFile {
  from: string | null;
  content: string | null;
}

/** 一覧に出す未保存の変更(保存済みとの違いから求める) */
export interface DraftChange {
  kind: 'added' | 'modified' | 'renamed' | 'deleted';
  path: string;
  /** 元の保存済みのパス(追加は null。変更・削除は path と同じ) */
  from: string | null;
  /** 名前の変更のうち、内容も変えたもの */
  edited: boolean;
}

/** 改善案を仮適用したあとに開くファイルとメッセージ */
export interface DraftFocus {
  path: string;
  message: string;
}

/**
 * AGENT 設定の作業中のファイル群(エディタの作業ツリーのように)。
 * 編集・作成・名前の変更・削除はここに溜め、API は呼ばない。保存(まとめての保存)で 1 つの版になる。
 * ルートに置き、AGENT 設定の画面を離れても未保存の変更を保つ。
 */
@Injectable({ providedIn: 'root' })
export class AgentConfigDraftService {
  /** 保存済みのファイルのパス(構成のパス) */
  private readonly saved = signal<string[]>([]);
  /** 作業中のファイル(パス → 中身) */
  private readonly entries = signal<ReadonlyMap<string, DraftFile>>(new Map());
  /** 変更のメモ */
  readonly note = signal('');
  /** 仮適用した改善案の後で AGENT 設定の画面が開くファイルとメッセージ(開いたら null に戻す) */
  readonly focus = signal<DraftFocus | null>(null);
  /** 作業の元にした版(未保存の変更を始めたときの最新の版)。保存はこの版を基準に送る。まだ分からなければ null */
  readonly base = signal<number | null>(null);
  /** 仮適用した改善案に使ったフィードバック(保存が成功したら対応済みにする。破棄したら空に戻す) */
  readonly feedbackIds = signal<number[]>([]);

  /** 未保存の変更(パスの順) */
  readonly changes = computed<DraftChange[]>(() => {
    const entries = this.entries();
    const froms = new Set<string>();
    for (const f of entries.values()) if (f.from !== null) froms.add(f.from);
    const out: DraftChange[] = [];
    for (const [path, f] of entries) {
      if (f.from === null) out.push({ kind: 'added', path, from: null, edited: false });
      else if (f.from !== path) out.push({ kind: 'renamed', path, from: f.from, edited: f.content !== null });
      else if (f.content !== null) out.push({ kind: 'modified', path, from: path, edited: true });
    }
    for (const p of this.saved()) if (!entries.has(p) && !froms.has(p)) out.push({ kind: 'deleted', path: p, from: p, edited: false });
    return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  });

  /** パス → 未保存の変更 */
  readonly marks = computed(() => new Map(this.changes().map((c) => [c.path, c])));

  /** 作業中のファイルのパス */
  readonly files = computed(() => [...this.entries().keys()].sort());

  /** 削除したファイルのパス(保存済みで、作業中のどのファイルの元でもないもの) */
  readonly deleted = computed(() =>
    this.changes()
      .filter((c) => c.kind === 'deleted')
      .map((c) => c.path),
  );

  /**
   * 保存済みのファイルの一覧を渡す。未保存の変更がなければ、作業中のファイルを保存済みのとおりに作り直す。
   * あれば未保存の変更を保ち、ほかの画面で増えた・減った保存済みのファイルだけを取り込む。
   *
   * @param saved - 保存済みのファイルのパス
   */
  start(saved: string[]): void {
    const clean = this.changes().length === 0;
    const before = new Set(this.saved());
    const after = new Set(saved);
    this.saved.set(saved);
    if (clean) {
      this.reset();
      return;
    }
    const next = new Map(this.entries());
    for (const p of saved) if (!before.has(p) && !next.has(p)) next.set(p, { from: p, content: null });
    for (const p of before) {
      if (after.has(p)) continue;
      // ほかの画面で削除された。内容を変えていなければ除き、変えていれば新しいファイルにする
      for (const [path, f] of [...next]) {
        if (f.from !== p) continue;
        if (f.content === null) next.delete(path);
        else next.set(path, { from: null, content: f.content });
      }
    }
    this.entries.set(next);
  }

  /** 未保存の変更とメモをすべて捨て、保存済みのとおりに戻す */
  clear(): void {
    this.note.set('');
    this.feedbackIds.set([]);
    this.reset();
  }

  private reset(): void {
    this.entries.set(new Map(this.saved().map((p) => [p, { from: p, content: null }])));
  }

  /**
   * 作業中のファイル。
   *
   * @param path - パス
   * @returns 中身(なければ undefined)
   */
  entry(path: string): DraftFile | undefined {
    return this.entries().get(path);
  }

  /**
   * 作業中のファイルの内容を変える。元の保存済みの内容と同じになったら、変更なしに戻す。
   *
   * @param path - パス(作業中のファイル)
   * @param content - 新しい内容
   * @param saved - 元の保存済みの内容(新しいファイルは null)
   */
  edit(path: string, content: string, saved: string | null): void {
    const f = this.entries().get(path);
    if (!f) return;
    this.put(path, { from: f.from, content: f.from !== null && content === saved ? null : content });
  }

  /**
   * 新しいファイルを加える。保存済みで削除したパスなら、そのファイルの内容を置き換える形にする。
   *
   * @param path - パス
   * @param content - 内容
   */
  add(path: string, content: string): void {
    const reuse = this.saved().includes(path) && !this.isOrigin(path);
    this.put(path, { from: reuse ? path : null, content });
  }

  /**
   * ファイル・フォルダ・SKILL の名前を変える(前方一致で移す)。
   *
   * @param from - 今のパス(ファイルか、フォルダ・SKILL のパス)
   * @param to - 新しいパス
   */
  rename(from: string, to: string): void {
    const next = new Map(this.entries());
    const moved: Array<[string, DraftFile]> = [];
    for (const [p, f] of this.entries()) {
      if (p === from || p.startsWith(`${from}/`)) {
        moved.push([to + p.slice(from.length), f]);
        next.delete(p);
      }
    }
    for (const [p, f] of moved) next.set(p, f);
    this.entries.set(next);
  }

  /**
   * ファイル・フォルダ・SKILL を削除する(新しいファイルは、そのまま消える)。
   *
   * @param path - パス
   */
  remove(path: string): void {
    const next = new Map(this.entries());
    for (const p of this.entries().keys()) if (p === path || p.startsWith(`${path}/`)) next.delete(p);
    this.entries.set(next);
  }

  /**
   * 1 つの変更を取り消し、そのファイルを保存済みの状態に戻す。
   *
   * @param change - 取り消す変更
   * @returns 戻せたか(元のパスに別のファイルがあって戻せないときは false)
   */
  revert(change: DraftChange): boolean {
    const next = new Map(this.entries());
    if (change.kind === 'added') {
      next.delete(change.path);
    } else if (change.kind === 'modified') {
      next.set(change.path, { from: change.path, content: null });
    } else {
      // 元のパスに、別のファイル(新しく置いたもの)があれば戻せない
      const origin = change.from as string;
      if (next.has(origin)) return false;
      if (change.kind === 'renamed') next.delete(change.path);
      next.set(origin, { from: origin, content: null });
    }
    this.entries.set(next);
    return true;
  }

  /**
   * まとめての保存・試し実行に送る形にする。
   *
   * @returns 変更(書き込み・写し・削除)
   */
  toChanges(): ConfigChange[] {
    const out: ConfigChange[] = [];
    const entries = this.entries();
    for (const [path, f] of [...entries].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (f.from === null) out.push({ path, content: f.content as string });
      else if (f.content !== null) out.push({ path, content: f.content });
      else if (f.from !== path) out.push({ path, from: f.from });
    }
    for (const p of this.saved()) if (!entries.has(p)) out.push({ path: p, deleted: true });
    return out;
  }

  private put(path: string, f: DraftFile): void {
    this.entries.update((m) => new Map(m).set(path, f));
  }

  /**
   * そのパスが、作業中のどれかのファイルの元になっているか(名前の変更で空いたパス)。
   *
   * @param path - 保存済みのパス
   * @returns なっていれば true
   */
  private isOrigin(path: string): boolean {
    for (const f of this.entries().values()) if (f.from === path) return true;
    return false;
  }
}
