import type { HookDef } from './original-agent/hooks';

/** 思考の過程の 1 件(AI の思考の要約、または AI が実行したコマンド) */
export interface ThoughtStep {
  kind: 'reasoning' | 'command';
  text: string;
  /** どの調査のものか(ナレッジの名前か「まとめ」。実行が 1 つのときはなし) */
  knowledge?: string;
}

/** original-agent が使うサブエージェントとフック */
export interface AgentHarness {
  subagents: { name: string; description: string; instructions: string }[];
  hooks: HookDef[];
}

export interface AgentRunInput {
  /** 調べるナレッジ(省略時はすべて) */
  knowledge?: string[];
  /** スクリプトを実行させない SKILL */
  noScripts?: string[];
  /** 会話履歴・質問を含むプロンプト */
  prompt: string;
  /** 使用するモデル(利用者の選択、または既定のモデル) */
  model: string;
  /** 実行ディレクトリ(AGENTS.md, skills, attachments/, outputs/ を含む) */
  runDir: string;
  outputDir: string;
  attachments: string[];
  /** 添付ファイルを置いた場所(省略時は実行ディレクトリの `attachments/`) */
  attachmentsDir?: string;
  /** 実行ディレクトリの外で、読み書きを許すディレクトリ(生成ファイルの出力先・添付) */
  extraDirs?: string[];
  /** 調査の結果をまとめる実行 */
  merge?: boolean;
  signal: AbortSignal;
  onProgress: (text: string) => void;
  /** 登録済みスキルの SKILL.md を読んだとき(選んだエージェントの途中通知) */
  onRoute?: (agent: string) => void;
  /** 思考の過程を 1 件受け取ったとき(受け取った順) */
  onThought?: (step: ThoughtStep) => void;
  /** 登録済みのスキル名(途中通知の照合に使う) */
  skills?: string[];
  /** 実行ディレクトリに置いたサブエージェントの名前(あれば、呼び出すツールの許可を加える) */
  subagents?: string[];
  /** 実行ディレクトリにフックを置いたか(CLI が読み込むように、信頼の指定を加える) */
  hooks?: boolean;
  /** original-agent に渡すサブエージェントとフック(CLI の方式は実行ディレクトリのファイルを読むため渡さない) */
  harness?: AgentHarness;
  /** サブエージェントを呼び出したとき(呼び出しのたびに 1 回) */
  onSubagent?: (name: string) => void;
  /**
   * 実行ごとの設定の場所(Codex は CODEX_HOME。試し実行だけが渡し、省略時は共通の CODEX_HOME)。
   * Codex 以外の CLI は、実行ディレクトリの `.agent-home` を渡す
   */
  configHome?: string;
  /** 監査ログに残す関数(original-agentが、実行したスクリプトなどを残す) */
  audit?: (action: string, detail: Record<string, unknown>) => void;
}

export interface AgentRunResult {
  text: string;
}

export interface AgentRunner {
  run(input: AgentRunInput): Promise<AgentRunResult>;
}

export class AgentError extends Error {}

/** 同時実行数の制限 */
export class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly limit: () => number) {}

  /**
   * 実行の枠を取る。空きがなければ待つ。
   *
   * @param signal - 中止の合図(待っている間に中止されたら、順番待ちから外れる)
   * @returns 枠を返す関数
   * @throws signal の理由 中止されたとき
   */
  async acquire(signal?: AbortSignal): Promise<() => void> {
    signal?.throwIfAborted();
    if (this.active >= this.limit()) {
      await new Promise<void>((resolve, reject) => {
        const turn = (): void => {
          signal?.removeEventListener('abort', leave);
          resolve();
        };
        const leave = (): void => {
          this.queue.splice(this.queue.indexOf(turn), 1);
          reject(signal!.reason as Error);
        };
        signal?.addEventListener('abort', leave, { once: true });
        this.queue.push(turn);
      });
    }
    this.active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    };
  }

  get running(): number {
    return this.active;
  }

  get waiting(): number {
    return this.queue.length;
  }
}
