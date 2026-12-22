import fs from 'node:fs';
import path from 'node:path';
import type { ChatMessage, LlmClient, ToolCall } from '../../llm-client';
import type { KnowledgeService } from '../../knowledge.service';
import type { SearchService } from '../../search/search.service';
import type { AppSettings } from '../../settings.service';
import { AgentError, type AgentRunInput, type AgentRunner, type AgentRunResult } from '../agent-runner';
import { outputTools } from './output-tools';
import { scriptTools } from './script-tools';
import { clip, readOnlyTools, runTool, type OriginalAgentTool, type ToolContext } from './tools';

/** LLM を呼ぶ回数(ツールを使う手番)の上限。超えたらツールなしで最後の回答を求める */
export const MAX_TURNS = 24;
/** ツールの結果の合計の上限(文字数)。超えたら、モデルの入力の上限を超える前に最後の回答を求める */
export const MAX_TOTAL_TOOL_CHARS = 150_000;
/** 連続して形の誤ったツール呼び出しをしたときに打ち切る回数 */
export const MAX_BAD_CALLS = 3;
/** 思考の過程に残すツール呼び出しの引数の最大の長さ(文字数) */
const MAX_ARGS_SHOWN = 200;

const TOOL_NOTE = [
  '## この実行環境のツールについて',
  '- シェルのコマンドは使えません。SKILL や指示にある `rg`・`grep`・`sed`・`cat`・`ls` などのコマンドは、同じことを次のツールで行ってください。',
  '  - ナレッジの検索: `search_knowledge`、ファイルの読み取り: `read_file`、一覧: `list_files`',
  '  - SKILL の手順やファイルの読み取り: `read_skill`、添付ファイル: `read_attachment`',
  '- 回答に使った根拠は、回答本文に Markdown のリンク(`[表示名](knowledge/<ナレッジの名前>/<ファイルのパス>)`)として書いてください。',
].join('\n');

const OUTPUT_ON = '- ファイルを作るときは `write_file`(テキスト)・`create_excel`(Excel)を使い、作成したファイルの名前を回答で伝えてください。';
const OUTPUT_OFF = '- この環境ではファイルを作成できません。AGENTS.md や SKILL にファイルを作る指示があっても作らず、作れないことを回答で伝えてください。';

const SCRIPT_ON =
  '- SKILL にスクリプト(.py・.sh・.js・.mjs)があれば、`run_script` で実行できます(skill と SKILL 内の相対パス、引数の配列を指定)。シェルは通らず、パイプ・リダイレクトは使えません。';

/** ツールの呼び出しの進捗の文 */
const PROGRESS: Record<string, string> = {
  read_skill: 'SKILL を読んでいます…',
  search_knowledge: 'ナレッジを検索しています…',
  read_file: 'ファイルを読んでいます…',
  list_files: 'ファイルを確かめています…',
  read_attachment: '添付ファイルを読んでいます…',
  write_file: 'ファイルを作成しています…',
  run_script: 'スクリプトを実行しています…',
  create_excel: 'Excel ファイルを作成しています…',
};

/**
 * CLI を使わず、LLM をツール呼び出し(function calling)つきで繰り返し呼ぶランナー。
 * SKILL・AGENTS.md・ナレッジの検索と読み取りを、ツールとして LLM に渡す。
 */
export class OriginalAgentRunner implements AgentRunner {
  /**
   * @param getSettings - 現在の設定を返す関数
   * @param llm - LLM のクライアント
   * @param knowledge - ナレッジの読み取り
   * @param search - ナレッジの検索
   * @param toolsFor - 設定から、使えるツールの一覧を作る関数(既定は読み取り専用のツール。設定「ファイル出力」が有効ならファイルを作るツールを加える)
   */
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly llm: LlmClient,
    private readonly knowledge: KnowledgeService,
    private readonly search: SearchService,
    private readonly toolsFor: (s: AppSettings) => OriginalAgentTool[] = defaultTools,
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const s = this.getSettings();
    const ep = { baseUrl: s.llm.baseUrl, apiKey: s.llm.apiKey, model: input.model };
    const tools = this.toolsFor(s);
    const defs = tools.map((t) => t.def);
    const ctx: ToolContext = {
      runDir: input.runDir,
      skills: input.skills ?? [],
      attachments: input.attachments,
      outputDir: input.outputDir,
      knowledge: this.knowledge,
      search: this.search,
      signal: input.signal,
      audit: input.audit,
    };
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: `${this.instructions(input.runDir)}\n\n${TOOL_NOTE}\n${tools.some((t) => t.def.function.name === 'write_file') ? OUTPUT_ON : OUTPUT_OFF}${tools.some((t) => t.def.function.name === 'run_script') ? `\n${SCRIPT_ON}` : ''}`,
      },
      { role: 'user', content: input.prompt },
    ];
    const deadline = Date.now() + s.llm.timeoutSec * 1000;
    const routed = new Set<string>();
    let bad = 0;
    let used = 0;
    input.onProgress('AI に問い合わせています…');

    const call = async (withTools: boolean) => {
      if (input.signal.aborted) throw new AgentError('処理が中断されました');
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw timeout(s);
      try {
        return await this.llm.chatWithTools(ep, messages, withTools ? defs : [], { signal: input.signal, timeoutMs: remaining });
      } catch (e) {
        if (input.signal.aborted) throw new AgentError('処理が中断されました');
        if ((e as Error).name === 'TimeoutError') throw timeout(s);
        throw e;
      }
    };

    for (let turn = 0; turn < MAX_TURNS && used <= MAX_TOTAL_TOOL_CHARS; turn++) {
      const r = await call(true);
      if (r.reasoning) input.onThought?.({ kind: 'reasoning', text: r.reasoning });
      if (r.toolCalls.length === 0) return { text: answer(r.content) };
      messages.push({ role: 'assistant', content: r.content, tool_calls: r.toolCalls.map(toMessage) });
      for (const tc of r.toolCalls) {
        input.onProgress(PROGRESS[tc.name] ?? 'ツールを実行しています…');
        input.onThought?.({ kind: 'command', text: `${tc.name}(${clip(tc.arguments, MAX_ARGS_SHOWN)})` });
        const out = await runTool(tools, tc.name, tc.arguments, ctx);
        bad = out.malformed ? bad + 1 : 0;
        if (bad >= MAX_BAD_CALLS)
          throw new AgentError('AI が正しい形のツール呼び出しを返せませんでした(モデルがツール呼び出しに対応していない可能性があります)');
        if (out.ok && tc.name === 'read_skill') this.notifyRoute(tc, ctx.skills, routed, input);
        const result = clip(out.text);
        used += result.length;
        messages.push({ role: 'tool', tool_call_id: tc.id, content: result });
      }
    }
    // 手番または調べた量の上限: ツールなしで、ここまでの内容での回答を求める
    input.onProgress('回答をまとめています…');
    messages.push({ role: 'user', content: '調べる回数・量の上限に達しました。ここまでに分かった内容で回答してください。' });
    return { text: answer((await call(false)).content) };
  }

  /**
   * 実行ディレクトリに置いた展開済みの AGENTS.md を読む(なければ空)。
   *
   * @param runDir - 実行ディレクトリ
   * @returns AGENTS.md の内容
   */
  private instructions(runDir: string): string {
    const file = path.join(runDir, 'AGENTS.md');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  }

  /**
   * 登録済みの SKILL の SKILL.md を初めて読んだとき、選んだエージェントとして通知する。
   *
   * @param tc - `read_skill` の呼び出し
   * @param skills - 登録済みの SKILL の名前
   * @param routed - 通知済みの名前
   * @param input - 実行の入力
   */
  private notifyRoute(tc: ToolCall, skills: string[], routed: Set<string>, input: AgentRunInput): void {
    // 引数は runTool が検査済み(成功した呼び出しだけ来る)
    const a = JSON.parse(tc.arguments) as { name: string; path?: string };
    if (a.path && a.path !== 'SKILL.md') return;
    if (!skills.includes(a.name) || routed.has(a.name)) return;
    routed.add(a.name);
    input.onRoute?.(a.name);
  }
}

/**
 * 設定に応じたツールを作る(読み取り専用に、ファイル出力・スクリプトの実行を設定で加える)。
 *
 * @param s - 設定
 * @returns ツールの一覧(スクリプトの回数はこの呼び出し = 1 回の回答ごとに数える)
 */
function defaultTools(s: AppSettings): OriginalAgentTool[] {
  return [
    ...readOnlyTools(),
    ...(s.agent.fileOutput ? outputTools() : []),
    ...(s.agent.scripts ? scriptTools({ fileOutput: s.agent.fileOutput, timeoutSec: s.llm.timeoutSec }) : []),
  ];
}

function toMessage(tc: ToolCall): NonNullable<ChatMessage['tool_calls']>[number] {
  return { id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.arguments } };
}

function timeout(s: AppSettings): AgentError {
  return new AgentError(`AI の応答がタイムアウトしました(${s.llm.timeoutSec} 秒)`);
}

function answer(content: string): string {
  if (!content.trim()) throw new AgentError('AI から回答が返りませんでした');
  return content;
}
