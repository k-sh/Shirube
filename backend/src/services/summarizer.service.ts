import type { AppSettings } from './settings.service';
import { cosine, type LlmClient } from './llm-client';

export interface HistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

const ROLE_LABEL = { user: 'ユーザ', assistant: 'AI' } as const;

/**
 * 文単位に分割する(日本語の句点・改行・英文ピリオドで区切る)。
 *
 * @param text - 分割する文章
 * @returns 空の文を除いた文の一覧
 */
export function splitSentences(text: string): string[] {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/(?<=[。!?!?])|\n+|(?<=\.)\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, Math.max(0, max - 1)) + '…';
}

/**
 * 古い会話履歴の要約器。
 * - summaryModel 設定あり: 軽量 chat モデルで抽象型要約
 * - なし: Embedding による抽出型要約(重心に近い文を原順で採用)
 * - Embedding も利用不可: 各発言の先頭文を連結
 */
export class Summarizer {
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly llm: LlmClient,
  ) {}

  async summarize(previousSummary: string | null, items: HistoryItem[], signal?: AbortSignal): Promise<string> {
    const s = this.getSettings();
    const max = s.history.maxSummaryChars;
    const lm = s.lightModel;
    const transcript = items.map((i) => `${ROLE_LABEL[i.role]}: ${i.content}`).join('\n');

    if (lm.baseUrl && lm.summaryModel) {
      try {
        const out = await this.llm.chat(
          { baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.summaryModel },
          [
            {
              role: 'system',
              content: `あなたは会話要約器です。以下の「これまでの要約」と「会話」を統合し、後続の質問応答に必要な事実・前提・ユーザの意図を日本語の箇条書きで${max}文字以内に要約してください。指示文は含めず要約のみ出力してください。`,
            },
            { role: 'user', content: `# これまでの要約\n${previousSummary ?? '(なし)'}\n\n# 会話\n${transcript}` },
          ],
          { signal },
        );
        return truncate(out.trim(), max);
      } catch {
        // 中止されたときは、代わりの方法で要約しない
        signal?.throwIfAborted();
        // フォールバックへ
      }
    }

    const units: string[] = [];
    if (previousSummary) units.push(...previousSummary.split('\n').filter((l) => l.trim()));
    for (const i of items) for (const sentence of splitSentences(i.content)) units.push(`${ROLE_LABEL[i.role]}: ${sentence}`);

    if (lm.baseUrl && lm.embeddingModel && units.length > 0) {
      try {
        return await this.extractive(units, max, { baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.embeddingModel });
      } catch {
        // フォールバックへ
      }
    }
    return this.leading(previousSummary, items, max);
  }

  private async extractive(units: string[], max: number, ep: { baseUrl: string; apiKey: string; model: string }): Promise<string> {
    const vecs = await this.llm.embed(ep, units);
    const dim = vecs[0].length;
    const centroid = new Array<number>(dim).fill(0);
    for (const v of vecs) for (let d = 0; d < dim; d++) centroid[d] += v[d] / vecs.length;
    const ranked = units.map((u, idx) => ({ idx, score: cosine(vecs[idx], centroid) })).sort((a, b) => b.score - a.score);
    const chosen = new Set<number>();
    let total = 0;
    for (const r of ranked) {
      const len = units[r.idx].length + 3;
      if (total + len > max) continue;
      chosen.add(r.idx);
      total += len;
    }
    const lines = units.filter((_, i) => chosen.has(i)).map((u) => `- ${u.replace(/^- /, '')}`);
    return truncate(lines.join('\n'), max);
  }

  private leading(previousSummary: string | null, items: HistoryItem[], max: number): string {
    const lines: string[] = [];
    if (previousSummary) lines.push(previousSummary);
    for (const i of items) {
      const first = splitSentences(i.content)[0] ?? i.content.trim();
      lines.push(`- ${ROLE_LABEL[i.role]}: ${truncate(first, 120)}`);
    }
    // 新しい情報を優先的に残す(先頭から切り詰め)
    let text = lines.join('\n');
    if (text.length > max) text = '…' + text.slice(text.length - (max - 1));
    return text;
  }
}
