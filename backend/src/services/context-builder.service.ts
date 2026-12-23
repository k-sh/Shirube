import type { MessageRepository } from '../repositories/message.repository';
import type { SessionRepository, SessionRow } from '../repositories/session.repository';
import type { AppSettings } from './settings.service';
import { truncate, type HistoryItem, type Summarizer } from './summarizer.service';

export interface BuiltContext {
  summary: string | null;
  recent: HistoryItem[];
  compressed: boolean;
}

/**
 * AI に渡す会話コンテキストを組み立てる。
 * 履歴件数が閾値を超えた場合、直近 keepRecent 件を残して古い部分を要約し、セッションに保存する。
 */
export class ContextBuilder {
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly sessions: SessionRepository,
    private readonly messages: MessageRepository,
    private readonly summarizer: Summarizer,
  ) {}

  /**
   * エージェントに渡す会話の文脈を作る。履歴が閾値を超えたら、古い部分を要約して渡す。
   *
   * @param session - 質問先のセッション
   * @param excludeMessageId - 今回の質問のメッセージの ID(履歴から除く)
   * @returns 要約と直近の履歴
   */
  async build(session: SessionRow, excludeMessageId: number): Promise<BuiltContext> {
    const h = this.getSettings().history;
    const history: Array<HistoryItem & { system: string | null }> = this.messages
      .listBySession(session.id)
      .filter((m) => m.id !== excludeMessageId && m.status === 'ok')
      .map((m) => ({ role: m.role, content: m.content, system: m.system }));

    let summary = session.summary;
    let summarizedCount = Math.min(session.summarized_count, history.length);
    let compressed = false;

    if (history.length > h.compressThreshold) {
      const foldUntil = history.length - h.keepRecent;
      if (summarizedCount < foldUntil) {
        summary = await this.summarizer.summarize(
          summary,
          history.slice(summarizedCount, foldUntil).map((m) => ({ role: m.role, content: withSystem(m.content, m.system) })),
        );
        summarizedCount = foldUntil;
        this.sessions.saveSummary(session.id, summary, summarizedCount);
      }
      compressed = true;
    }

    // 対象システムは切り詰めた後に添える(本文に使える文字数を減らさない)
    const recent = history
      .slice(summary ? summarizedCount : 0)
      .map((m) => ({ role: m.role, content: withSystem(truncate(m.content, h.maxCharsPerMessage), m.system) }));
    return { summary, recent, compressed };
  }
}

/**
 * 質問の本文に、そのときの対象システムを添える。
 *
 * @param content - 質問の本文
 * @param system - 対象システム(null は指定なし)
 * @returns 対象システムがあれば先頭に 1 行加えた本文
 */
function withSystem(content: string, system: string | null): string {
  return system ? `[対象システム: ${system}]\n${content}` : content;
}

/**
 * エージェントへ渡すプロンプト本文を生成する。
 *
 * @param ctx - 会話の要約と直近の履歴
 * @param question - 今回の質問
 * @param attachments - 添付ファイルの名前(attachments/ に置いたもの)
 * @param system - 利用者が指定した対象システム(null・省略は指定なし)
 * @param systemSkills - 対象システムで使うスキル(null・省略は、すべてのスキルから選べる)
 * @param systemSubagents - 対象システムで使うサブエージェント(null・省略は、すべてから選べる)
 * @param attachmentsPath - 実行する場所から見た、添付ファイルの置き場所
 * @returns プロンプト本文
 */
export function renderPrompt(
  ctx: BuiltContext,
  question: string,
  attachments: string[],
  system: string | null = null,
  systemSkills: string[] | null = null,
  systemSubagents: string[] | null = null,
  attachmentsPath = 'attachments/',
): string {
  const parts: string[] = [];
  if (ctx.summary) parts.push(`## これまでの会話の要約\n${ctx.summary}`);
  if (ctx.recent.length) {
    parts.push('## 直近の会話履歴\n' + ctx.recent.map((m) => `### ${m.role === 'user' ? 'ユーザ' : 'アシスタント'}\n${m.content}`).join('\n\n'));
  }
  if (attachments.length) {
    parts.push(`## 添付ファイル(${attachmentsPath} ディレクトリ)\n` + attachments.map((a) => `- ${attachmentsPath}${a}`).join('\n'));
  }
  if (system) {
    parts.push(
      `## 対象システムの指定\nユーザは対象システムとして「${system}」を指定しています。${system} についてだけ調べて回答してください。\n` +
        'システムを確かめる確認は返さないでください(環境を決めきれないときは確認を返してかまいません)。' +
        (systemSkills ? `\n${system} では、次のスキルの中から選んで使ってください: ${systemSkills.join('、')}。ほかのスキルは使わないでください。` : '') +
        (systemSubagents
          ? `\n${system} では、次のサブエージェントの中から選んで使ってください: ${systemSubagents.join('、')}。ほかのサブエージェントは使わないでください。`
          : ''),
    );
  }
  parts.push(`## 今回の質問\n${question}`);
  return parts.join('\n\n');
}
