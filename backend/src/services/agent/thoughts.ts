import type { ThoughtStep } from './agent-runner';

/** 思考の過程の 1 件の最大文字数 */
export const THOUGHT_MAX_CHARS = 2000;
/** 1 回答あたりの思考の過程の最大件数 */
export const THOUGHT_MAX_STEPS = 100;

/** 思考の過程の中で置き換える、サーバの絶対パスと、その代わりの表記 */
export interface PathMask {
  /** 絶対パス(末尾の `/` なし) */
  from: string;
  /** 代わりの表記(末尾の `/` なし。例 `.`、`./knowledge/system1`) */
  to: string;
}

/**
 * 1 回の実行の思考の過程を整えて記録する。
 * サーバの絶対パス(作業ディレクトリ・ナレッジディレクトリ)を作業ディレクトリからの相対表記に置き換え、長さと件数の上限を守る。
 */
export class ThoughtCollector {
  readonly steps: ThoughtStep[] = [];
  private readonly masks: PathMask[];

  /**
   * @param masks - 置き換えるパス。長いものから置き換える(ナレッジディレクトリが作業ディレクトリの中にあっても正しく置き換える)
   * @param knowledge - 思考の過程に付ける、調査の名前(ナレッジの名前か「まとめ」)
   */
  constructor(
    masks: PathMask[],
    private readonly knowledge?: string,
  ) {
    this.masks = masks
      .map((m) => ({ from: m.from.replace(/\/+$/, ''), to: m.to.replace(/\/+$/, '') }))
      .filter((m) => m.from.length > 1)
      .sort((a, b) => b.from.length - a.from.length);
  }

  /**
   * 思考の過程を 1 件整えて記録する。
   *
   * @param step - AI から受け取った思考の過程
   * @returns 整えた思考の過程。空・件数の上限を超えたときは null(記録しない)
   */
  add(step: ThoughtStep): ThoughtStep | null {
    if (this.steps.length >= THOUGHT_MAX_STEPS) return null;
    let text = step.text;
    for (const m of this.masks) text = text.split(m.from).join(m.to);
    text = text.trim();
    if (!text) return null;
    // 文字(コードポイント)の途中で切らない
    const chars = Array.from(text);
    if (chars.length > THOUGHT_MAX_CHARS) text = `${chars.slice(0, THOUGHT_MAX_CHARS).join('')}…`;
    const out = { kind: step.kind, text, ...(this.knowledge ? { knowledge: this.knowledge } : {}) };
    this.steps.push(out);
    return out;
  }
}
