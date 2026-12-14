import type { ThoughtStep } from './agent-runner';

/** 思考の過程の 1 件の最大文字数 */
export const THOUGHT_MAX_CHARS = 2000;
/** 1 回答あたりの思考の過程の最大件数 */
export const THOUGHT_MAX_STEPS = 100;

/**
 * 1 回の実行の思考の過程を整えて記録する。
 * 作業ディレクトリの絶対パスを `.` に置き換え、長さと件数の上限を守る。
 */
export class ThoughtCollector {
  readonly steps: ThoughtStep[] = [];
  private readonly runDir: string;

  /**
   * @param runDir - 作業ディレクトリの絶対パス(思考の過程の中から取り除く)
   */
  constructor(runDir: string) {
    this.runDir = runDir.replace(/\/+$/, '');
  }

  /**
   * 思考の過程を 1 件整えて記録する。
   *
   * @param step - AI から受け取った思考の過程
   * @returns 整えた思考の過程。空・件数の上限を超えたときは null(記録しない)
   */
  add(step: ThoughtStep): ThoughtStep | null {
    if (this.steps.length >= THOUGHT_MAX_STEPS) return null;
    let text = step.text.split(`${this.runDir}/`).join('./').split(this.runDir).join('.').trim();
    if (!text) return null;
    if (text.length > THOUGHT_MAX_CHARS) text = `${text.slice(0, THOUGHT_MAX_CHARS)}…`;
    const out = { kind: step.kind, text };
    this.steps.push(out);
    return out;
  }
}
