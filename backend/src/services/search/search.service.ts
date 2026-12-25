import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { AppError } from '../../errors';
import { synonymsOf, type GlossaryEntry } from '../glossary';
import type { KnowledgeBase, KnowledgeBases } from '../knowledge-bases';
import { realRoot } from '../safe-path';
import type { FormatRule } from '../text-format';
import {
  buildRegExps,
  SEARCH_LIMITS,
  SearchInputError,
  type SearchDone,
  type SearchHit,
  type SearchLimits,
  type SearchParams,
  type SearchResult,
  type SearchStats,
  type SearchWorkerData,
  type SearchWorkerMessage,
} from './search-core';

/** 検索スレッドのファイルと起動オプション */
export interface SearchWorkerSpec {
  file: string;
  execArgv: string[];
}

/**
 * 検索スレッドとして起動する search-worker の指定を作る。
 *
 * @param dir - search-worker を置いたディレクトリ
 * @param ext - search-worker の拡張子。.ts(開発・テスト時)なら tsx で読み込む
 * @returns 起動するファイルと Node.js の引数
 */
export function defaultWorkerSpec(dir = __dirname, ext = path.extname(__filename)): SearchWorkerSpec {
  return { file: path.join(dir, `search-worker${ext}`), execArgv: ext === '.ts' ? ['--import', 'tsx'] : [] };
}

/** 検索スレッドに割り当てるメモリの上限(MB) */
const WORKER_HEAP_MB = 256;

/**
 * ナレッジの検索。照合は検索ごとに起動する Worker で行い、
 * 時間を超えたら停止して途中までの結果を返す(正規表現が長引いても他の処理を止めない)
 */
export class SearchService {
  readonly limits: SearchLimits;
  private running = 0;
  /** 利用者ごとの実行中の検索(中止する関数) */
  private readonly byUser = new Map<number, () => void>();

  /**
   * @param bases - 登録されたナレッジ
   * @param getRules - 表示形式の規則(管理設定)を返す関数
   * @param limits - 上限(テストで小さくするときに渡す。省略した項目は SEARCH_LIMITS)
   * @param worker - 検索スレッドのファイルと起動オプション
   * @param getGlossary - 用語辞書(管理設定)を返す関数
   */
  constructor(
    private readonly bases: KnowledgeBases,
    private readonly getRules: () => FormatRule[],
    limits: Partial<SearchLimits> = {},
    private readonly worker: SearchWorkerSpec = defaultWorkerSpec(),
    private readonly getGlossary: () => GlossaryEntry[] = () => [],
  ) {
    this.limits = { ...SEARCH_LIMITS, ...limits };
  }

  /**
   * 検索語・ディレクトリの条件と、検索するナレッジを検査する。
   *
   * @param p - 検索の条件
   * @returns 検索するナレッジ
   * @throws AppError(VALIDATION) 正規表現の誤りなど(details の path で欄 q / dir を示す)、またはナレッジの指定がない(path は kb)とき
   * @throws AppError(NOT_FOUND) 登録されていないナレッジを指定したとき
   */
  compile(p: SearchParams): KnowledgeBase {
    try {
      buildRegExps(p);
    } catch (err) {
      // buildRegExps が投げるのは SearchInputError だけ
      const e = err as SearchInputError;
      throw new AppError('VALIDATION', e.message, [{ path: e.field, message: e.message }]);
    }
    if (!p.kb) throw new AppError('VALIDATION', '検索するナレッジを指定してください', [{ path: 'kb', message: '検索するナレッジを指定してください' }]);
    // 名前としてだけ受け付ける(`system1/x` のようなパスは登録されていない名前として扱う)
    const base = this.bases.get(p.kb);
    if (!base) throw new AppError('NOT_FOUND', 'ナレッジが見つかりません');
    return base;
  }

  /**
   * 検索する。
   * 置き換える検索の枠は空くものとして数え、新しい検索を始められると決まってから中止する(混雑で始められないときは中止しない)。
   *
   * @param p - 検索の条件
   * @param userId - 検索する利用者の ID。渡すと、同じ利用者の実行中の検索を中止して置き換える(1 人が同時に使う枠は 1 つ)
   * @param signal - 要求元の切断などで中止されたら、Worker を止めて枠を空ける
   * @returns 検索の結果(上限や時間で打ち切ったときは途中までの結果と、打ち切った理由)
   * @throws AppError(VALIDATION) 検索語・検索範囲が不正なとき(正規表現の誤りなど)、ナレッジの指定がないとき。呼び出した時点で投げる
   * @throws AppError(CONFLICT) 始める前に中止されたとき(呼び出した時点で投げる)。
   *   検索中に中止されたとき、同じ利用者の新しい検索で置き換えられたとき(Promise が reject される)
   * @throws AppError(NOT_FOUND) 登録されていないナレッジを指定したとき、またはナレッジのディレクトリがないとき。呼び出した時点で投げる
   * @throws AppError(RATE_LIMITED) 全体の同時実行数を超えるとき。呼び出した時点で投げる
   * @throws AppError(INTERNAL) Worker を起動できないとき(呼び出した時点で投げる)、異常終了したとき(reject される)
   */
  search(p: SearchParams, userId?: number, signal?: AbortSignal): Promise<SearchResult> {
    const base = this.compile(p);
    if (signal?.aborted) throw new AppError('CONFLICT', '検索を中止しました');
    realRoot(base.dir); // ナレッジディレクトリが無ければツリーと同じ 404
    const previous = userId === undefined ? undefined : this.byUser.get(userId);
    if (this.running - (previous ? 1 : 0) >= this.limits.maxConcurrent) {
      throw new AppError('RATE_LIMITED', '検索が混み合っています。しばらくしてから再度お試しください');
    }
    // 正規表現でなければ、用語辞書の同じ意味の言葉でも検索する
    const terms = p.regex || p.exact ? [] : synonymsOf(p.q, this.getGlossary(), p.caseSensitive);
    let worker: Worker;
    try {
      const data: SearchWorkerData = {
        root: base.dir,
        prefix: `${base.name}/`,
        // 広げる検索は、前後の空白(IME で入る末尾の空白など)を除いた検索語で照合する
        params: terms.length ? { ...p, q: p.q.trim(), terms } : p,
        rules: this.getRules(),
        limits: this.limits,
      };
      worker = new Worker(this.worker.file, {
        workerData: data,
        execArgv: this.worker.execArgv,
        resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
      });
    } catch (e) {
      // 起動できなかった検索は枠を使わない
      console.error('[search] worker failed to start', e);
      throw new AppError('INTERNAL', '検索に失敗しました');
    }
    previous?.();
    this.running++;
    const started = Date.now();
    const files: SearchHit[] = [];
    let stats: SearchStats = { scanned: 0, skippedLarge: 0 };
    const result = (done: SearchDone): SearchResult => ({
      mode: p.mode,
      ...(terms.length ? { expanded: terms } : {}),
      files,
      totalMatches: p.mode === 'name' ? files.length : files.reduce((n, f) => n + (f.matchCount as number), 0),
      ...done,
      elapsedMs: Date.now() - started,
    });

    return new Promise<SearchResult>((resolve, reject) => {
      let settled = false;
      const finish = (settle: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', aborted);
        this.running--;
        if (userId !== undefined && this.byUser.get(userId) === cancel) this.byUser.delete(userId);
        void worker.terminate();
        settle();
      };
      const fail = (e: unknown): void => {
        console.error('[search] worker failed', e);
        reject(new AppError('INTERNAL', '検索に失敗しました'));
      };
      const cancel = (): void => finish(() => reject(new AppError('CONFLICT', '新しい検索を始めたため、この検索は中止しました')));
      const aborted = (): void => finish(() => reject(new AppError('CONFLICT', '検索を中止しました')));
      signal?.addEventListener('abort', aborted, { once: true });
      if (userId !== undefined) this.byUser.set(userId, cancel);
      // 1 行の照合が長引くと Worker は時間を確かめられないため、親が停止する。件数は最後に届いた途中の件数
      const timer = setTimeout(() => finish(() => resolve(result({ ...stats, truncated: 'time' }))), this.limits.hardTimeMs);
      worker.on('message', (m: SearchWorkerMessage) => {
        if (m.type === 'done') return finish(() => resolve(result(m.done)));
        if (m.type === 'file') files.push(m.hit);
        stats = m.stats;
      });
      worker.on('error', (e) => finish(() => fail(e)));
      worker.on('exit', (code) => finish(() => fail(new Error(`worker exited (${code})`))));
    });
  }
}
