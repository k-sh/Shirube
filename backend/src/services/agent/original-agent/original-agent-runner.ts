import fs from 'node:fs';
import path from 'node:path';
import type { ChatMessage, LlmClient, ToolCall } from '../../llm-client';
import type { KnowledgeService } from '../../knowledge.service';
import type { SearchService } from '../../search/search.service';
import type { AppSettings } from '../../settings.service';
import { AgentError, type AgentHarness, type AgentRunInput, type AgentRunner, type AgentRunResult } from '../agent-runner';
import type { HookEvent } from '../agent-extras';
import { fireHooks, type HookResult } from './hooks';
import { outputTools } from './output-tools';
import { scriptTools } from './script-tools';
import { ArgError, clip, MAX_TOOL_RESULT_CHARS, readOnlyTools, runTool, ToolError, type OriginalAgentTool, type ToolContext, type ToolOutcome } from './tools';

/** LLM を呼ぶ回数(ツールを使う手番)の上限。超えたらツールなしで最後の回答を求める */
export const MAX_TURNS = 24;
/** ツールの結果の合計の上限(文字数)。超えたら、モデルの入力の上限を超える前に最後の回答を求める */
export const MAX_TOTAL_TOOL_CHARS = 150_000;
/** 連続して形の誤ったツール呼び出しをしたときに打ち切る回数 */
export const MAX_BAD_CALLS = 3;
/** 思考の過程に残すツール呼び出しの引数の最大の長さ(文字数) */
const MAX_ARGS_SHOWN = 200;
/** 1 回の回答でサブエージェントを呼べる回数 */
export const MAX_SUBAGENT_CALLS = 5;
/** サブエージェント 1 回の、LLM を呼ぶ回数の上限 */
export const MAX_SUBAGENT_TURNS = 12;
const SUBAGENT_TOOL = 'call_subagent';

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

/** 1 回の回答の実行で、呼び出し元とサブエージェントが共有するもの */
interface Run {
  s: AppSettings;
  input: AgentRunInput;
  ctx: ToolContext;
  harness: AgentHarness;
  deadline: number;
  routed: Set<string>;
  subagentCalls: number;
}

/** 1 つの会話(呼び出し元かサブエージェント) */
interface Conversation {
  messages: ChatMessage[];
  tools: OriginalAgentTool[];
  maxTurns: number;
  /** 回答したときのフック */
  stop: Extract<HookEvent, 'Stop' | 'SubagentStop'>;
  /** サブエージェントの名前(呼び出し元は undefined) */
  agent?: string;
}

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
    const run: Run = {
      s,
      input,
      ctx: {
        runDir: input.runDir,
        attachmentsDir: input.attachmentsDir,
        skills: input.skills ?? [],
        allowed: input.knowledge,
        noScripts: input.noScripts,
        attachments: input.attachments,
        outputDir: input.outputDir,
        knowledge: this.knowledge,
        search: this.search,
        signal: input.signal,
        audit: input.audit,
      },
      harness: input.harness ?? { subagents: [], hooks: [] },
      deadline: Date.now() + s.llm.timeoutSec * 1000,
      routed: new Set(),
      subagentCalls: 0,
    };
    const tools = this.toolsFor(s);
    const started = await this.hook(run, 'SessionStart', {});
    const submitted = await this.hook(run, 'UserPromptSubmit', { prompt: input.prompt });
    if (submitted.blocked !== undefined) throw new AgentError(`フックが質問の処理を止めました: ${submitted.blocked}`);
    const added = [started.output, submitted.output].filter(Boolean).join('\n');

    const { subagents } = run.harness;
    const list = subagents.length
      ? `\n\n## サブエージェント\n調べものは、ツール \`${SUBAGENT_TOOL}\` で次のサブエージェントに任せられます(1 回の回答で ${MAX_SUBAGENT_CALLS} 回まで)。依頼には、必要な条件をすべて書いてください。\n${subagents
          .map((a) => `- ${a.name}: ${a.description}`)
          .join('\n')}`
      : '';
    const system = `${this.instructions(input.runDir)}\n\n${toolNote(tools)}${list}${added ? `\n\n## フックからの情報\n${clip(added)}` : ''}`;
    input.onProgress('AI に問い合わせています…');
    const text = await this.converse(run, {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: input.prompt },
      ],
      tools: subagents.length ? [...tools, this.subagentTool(run, tools)] : tools,
      maxTurns: MAX_TURNS,
      stop: 'Stop',
    });
    return { text };
  }

  /**
   * 回答が返るまで、LLM を呼んでツールを実行する。
   *
   * @param run - 実行の共有の情報
   * @param c - 会話
   * @returns 回答
   * @throws AgentError 失敗・時間切れ・中止のとき
   */
  private async converse(run: Run, c: Conversation): Promise<string> {
    const { s, input } = run;
    const ep = { baseUrl: s.llm.baseUrl, apiKey: s.llm.apiKey, model: input.model };
    const defs = c.tools.map((t) => t.def);
    const { messages } = c;
    let bad = 0;
    let used = 0;
    let continued = false;

    const call = async (withTools: boolean) => {
      if (input.signal.aborted) throw new AgentError('処理が中断されました');
      const remaining = run.deadline - Date.now();
      if (remaining <= 0) throw timeout(s);
      try {
        return await this.llm.chatWithTools(ep, messages, withTools ? defs : [], { signal: input.signal, timeoutMs: remaining });
      } catch (e) {
        if (input.signal.aborted) throw new AgentError('処理が中断されました');
        if ((e as Error).name === 'TimeoutError') throw timeout(s);
        throw e;
      }
    };

    for (let turn = 0; turn < c.maxTurns && used <= MAX_TOTAL_TOOL_CHARS; turn++) {
      const r = await call(true);
      if (r.reasoning) input.onThought?.({ kind: 'reasoning', text: r.reasoning });
      if (r.toolCalls.length === 0) {
        const text = answer(r.content);
        const again = continued ? undefined : await this.stopReason(run, c, text);
        if (again === undefined) return text;
        continued = true;
        messages.push({ role: 'assistant', content: r.content }, { role: 'user', content: again });
        continue;
      }
      messages.push({ role: 'assistant', content: r.content, tool_calls: r.toolCalls.map(toMessage) });
      for (const tc of r.toolCalls) {
        input.onProgress(PROGRESS[tc.name] ?? 'ツールを実行しています…');
        input.onThought?.({ kind: 'command', text: `${c.agent ? `[${c.agent}] ` : ''}${tc.name}(${clip(tc.arguments, MAX_ARGS_SHOWN)})` });
        const out = await this.useTool(run, c, tc);
        bad = out.malformed ? bad + 1 : 0;
        if (bad >= MAX_BAD_CALLS)
          throw new AgentError('AI が正しい形のツール呼び出しを返せませんでした(モデルがツール呼び出しに対応していない可能性があります)');
        if (out.ok && tc.name === 'read_skill') this.notifyRoute(tc, run.ctx.skills, run.routed, input);
        const result = clip(out.text);
        used += result.length;
        messages.push({ role: 'tool', tool_call_id: tc.id, content: result });
      }
    }
    // 手番または調べた量の上限: ツールなしで、ここまでの内容での回答を求める
    input.onProgress('回答をまとめています…');
    messages.push({ role: 'user', content: '調べる回数・量の上限に達しました。ここまでに分かった内容で回答してください。' });
    const last = answer((await call(false)).content);
    const again = continued ? undefined : await this.stopReason(run, c, last);
    if (again === undefined) return last;
    messages.push({ role: 'assistant', content: last }, { role: 'user', content: again });
    return answer((await call(false)).content);
  }

  /**
   * 回答したときのフックを実行する。続けさせるのは呼び出し側で 1 回だけ(終わらないフックで回り続けないように)。
   *
   * @param run - 実行の共有の情報
   * @param c - 会話
   * @param text - 回答
   * @returns 回答し直させる指示(そのまま返すときは undefined)
   */
  private async stopReason(run: Run, c: Conversation, text: string): Promise<string | undefined> {
    const r = await this.hook(run, c.stop, { last_assistant_message: text, ...(c.agent ? { agent_type: c.agent } : {}) });
    return r.blocked === undefined ? undefined : `フックからの指摘です。対応して回答し直してください: ${r.blocked}`;
  }

  /**
   * ツールを、前後のフックとともに実行する。
   *
   * @param run - 実行の共有の情報
   * @param c - 会話
   * @param tc - ツールの呼び出し
   * @returns ツールの結果
   */
  private async useTool(run: Run, c: Conversation, tc: ToolCall): Promise<ToolOutcome> {
    const payload = { tool_name: tc.name, tool_input: parsed(tc.arguments), ...(c.agent ? { agent_type: c.agent } : {}) };
    const before = await this.hook(run, 'PreToolUse', payload);
    if (before.blocked !== undefined) return { ok: false, text: `エラー: フックがこの操作を止めました: ${before.blocked}` };
    // 時間切れ・中止でフックを実行できなかったときに、確認を通らないままツールを動かさない
    if (run.input.signal.aborted) throw new AgentError('処理が中断されました');
    if (Date.now() >= run.deadline) throw timeout(run.s);
    const out = await runTool(c.tools, tc.name, tc.arguments, run.ctx);
    const after = await this.hook(run, 'PostToolUse', { ...payload, tool_response: clip(out.text) });
    // 実行の後は取り消せないため、指摘を結果に添えて返す。長い結果は、指摘が切れないように本文を短くする
    if (after.blocked === undefined) return out;
    const note = `\n\nフックからの指摘: ${after.blocked}`;
    return { ...out, text: `${clip(out.text, MAX_TOOL_RESULT_CHARS - note.length - 100)}${note}` };
  }

  /**
   * イベントのフックを実行する。
   *
   * @param run - 実行の共有の情報
   * @param event - イベント
   * @param payload - フックに渡す内容
   * @returns 止めた理由と出力
   */
  private hook(run: Run, event: HookEvent, payload: Record<string, unknown>): Promise<HookResult> {
    return fireHooks(run.harness.hooks, event, payload, {
      runDir: run.input.runDir,
      outputDir: run.input.outputDir,
      fileOutput: run.s.agent.fileOutput,
      signal: run.input.signal,
      deadline: run.deadline,
      audit: run.input.audit,
    });
  }

  /**
   * サブエージェントを呼ぶツール。指示と依頼だけを持つ別の会話で調べ、最後の回答を返す。
   *
   * @param run - 実行の共有の情報
   * @param tools - サブエージェントに渡すツール(サブエージェントを呼ぶツールは含まない)
   * @returns ツール
   */
  private subagentTool(run: Run, tools: OriginalAgentTool[]): OriginalAgentTool {
    const names = run.harness.subagents.map((a) => a.name);
    return {
      def: {
        type: 'function',
        function: {
          name: SUBAGENT_TOOL,
          description: '調べものをサブエージェントに任せ、その回答を受け取る',
          parameters: {
            type: 'object',
            properties: { name: { type: 'string', enum: names }, task: { type: 'string', description: '依頼の内容' } },
            required: ['name', 'task'],
          },
        },
      },
      run: async (args) => {
        const { name, task } = args;
        if (typeof name !== 'string' || typeof task !== 'string' || !name || !task) throw new ArgError('引数 name と task が必要です');
        const agent = run.harness.subagents.find((a) => a.name === name);
        if (!agent) throw new ToolError(`サブエージェント「${name}」はありません。使えるサブエージェント: ${names.join('、')}`);
        if (run.subagentCalls >= MAX_SUBAGENT_CALLS) throw new ToolError(`サブエージェントを呼べるのは 1 回の回答で ${MAX_SUBAGENT_CALLS} 回までです`);
        run.subagentCalls++;
        run.input.onSubagent?.(name);
        run.input.onProgress(`サブエージェント「${name}」が調べています…`);
        try {
          return await this.converse(run, {
            messages: [
              { role: 'system', content: `${agent.instructions}\n\n${toolNote(tools)}` },
              { role: 'user', content: task },
            ],
            tools,
            maxTurns: MAX_SUBAGENT_TURNS,
            stop: 'SubagentStop',
            agent: name,
          });
        } catch (e) {
          // 中止は呼び出し元にもそのまま伝える
          if (e instanceof AgentError && !run.input.signal.aborted) throw new ToolError(e.message);
          throw e;
        }
      },
    };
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

/**
 * ツールの使い方の説明を作る。
 *
 * @param tools - 渡すツール
 * @returns 指示に加える文
 */
function toolNote(tools: OriginalAgentTool[]): string {
  const has = (name: string): boolean => tools.some((t) => t.def.function.name === name);
  return `${TOOL_NOTE}\n${has('write_file') ? OUTPUT_ON : OUTPUT_OFF}${has('run_script') ? `\n${SCRIPT_ON}` : ''}`;
}

/**
 * フックに渡すツールの引数を作る。
 *
 * @param args - 引数の文字列
 * @returns JSON として読んだ値(読めなければ文字列のまま)
 */
function parsed(args: string): unknown {
  try {
    return JSON.parse(args) as unknown;
  } catch {
    return args;
  }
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
