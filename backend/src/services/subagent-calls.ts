/** 記録する名前の長さと種類の上限(CLI の出力の名前をそのまま残すため) */
const MAX_NAME = 64;
const MAX_KINDS = 100;

/** 1 回の回答で呼び出したサブエージェントを数える */
export class SubagentCalls {
  private readonly counts = new Map<string, number>();

  /**
   * 1 回の呼び出しを加える。
   *
   * @param name - サブエージェントの名前
   */
  add(name: string): void {
    const key = name.slice(0, MAX_NAME);
    if (!this.counts.has(key) && this.counts.size >= MAX_KINDS) return;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }

  /**
   * 記録する形にする。
   *
   * @returns 名前ごとの回数の JSON(呼び出しがなければ null)
   */
  toJson(): string | null {
    return this.counts.size ? JSON.stringify(Object.fromEntries(this.counts)) : null;
  }
}
