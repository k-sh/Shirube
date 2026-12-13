import type { AppSettings } from './settings.service';
import { cosine, type LlmClient } from './llm-client';

export type GuardrailReason = 'length' | 'pattern' | 'similarity' | 'embedding_unavailable';

export interface GuardrailResult {
  allowed: boolean;
  reason?: GuardrailReason;
  detail?: string;
  score?: number;
}

/**
 * 推論前の入力ガードレール。
 * 1. 文字数上限 2. 禁止パターン(正規表現) 3. 禁止例文との Embedding 類似度
 */
export class GuardrailService {
  private exampleCache: { key: string; vectors: number[][] } | undefined;

  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly llm: LlmClient,
  ) {}

  async check(text: string): Promise<GuardrailResult> {
    const s = this.getSettings();
    const g = s.guardrail;
    if (!g.enabled) return { allowed: true };

    if (text.length > g.maxQuestionChars) {
      return { allowed: false, reason: 'length', detail: `${text.length} > ${g.maxQuestionChars}` };
    }
    const normalized = text.normalize('NFKC');
    for (const p of g.blockedPatterns) {
      if (new RegExp(p, 'iu').test(normalized)) return { allowed: false, reason: 'pattern', detail: p };
    }

    const lm = s.lightModel;
    if (!g.useEmbedding || g.blockedExamples.length === 0 || !lm.baseUrl || !lm.embeddingModel) {
      return { allowed: true };
    }
    const ep = { baseUrl: lm.baseUrl, apiKey: lm.apiKey, model: lm.embeddingModel };
    try {
      const examples = await this.exampleVectors(ep, g.blockedExamples);
      const [q] = await this.llm.embed(ep, [normalized]);
      let best = 0;
      let bestIdx = 0;
      examples.forEach((v, i) => {
        const c = cosine(q, v);
        if (c > best) {
          best = c;
          bestIdx = i;
        }
      });
      if (best >= g.similarityThreshold) {
        return { allowed: false, reason: 'similarity', detail: g.blockedExamples[bestIdx], score: best };
      }
      return { allowed: true, score: best };
    } catch (e) {
      if (g.failMode === 'closed') {
        return { allowed: false, reason: 'embedding_unavailable', detail: (e as Error).message };
      }
      return { allowed: true, reason: 'embedding_unavailable', detail: (e as Error).message };
    }
  }

  private async exampleVectors(ep: { baseUrl: string; apiKey: string; model: string }, examples: string[]): Promise<number[][]> {
    const key = JSON.stringify([ep.baseUrl, ep.model, examples]);
    if (this.exampleCache?.key === key) return this.exampleCache.vectors;
    const vectors = await this.llm.embed(
      ep,
      examples.map((e) => e.normalize('NFKC')),
    );
    this.exampleCache = { key, vectors };
    return vectors;
  }
}
