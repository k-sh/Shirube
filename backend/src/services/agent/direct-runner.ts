import fs from 'node:fs';
import path from 'node:path';
import type { LlmClient } from '../llm-client';
import type { AppSettings } from '../settings.service';
import type { AgentRunInput, AgentRunner, AgentRunResult } from './agent-runner';
import type { AgentWorkspace } from './agent-workspace';

const TEXT_EXT = new Set(['.txt', '.md', '.csv', '.json', '.log', '.yaml', '.yml', '.xml']);
const MAX_ATTACHMENT_CHARS = 20_000;

/**
 * Codex を使わず OpenAI 互換 chat API を直接呼ぶランナー(SKILL は使えない)。
 * 接続確認や、Codex を導入できない環境向けのフォールバック。
 */
export class DirectRunner implements AgentRunner {
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly workspace: AgentWorkspace,
    private readonly llm: LlmClient,
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const s = this.getSettings();
    input.onProgress('AI に問い合わせています…');
    const attachmentTexts = input.attachments
      .filter((name) => TEXT_EXT.has(path.extname(name).toLowerCase()))
      .map((name) => {
        const content = fs.readFileSync(path.join(input.runDir, 'attachments', name), 'utf8').slice(0, MAX_ATTACHMENT_CHARS);
        return `### attachments/${name}\n\`\`\`\n${content}\n\`\`\``;
      });
    const user = attachmentTexts.length ? `${input.prompt}\n\n## 添付ファイルの内容\n${attachmentTexts.join('\n\n')}` : input.prompt;
    const text = await this.llm.chat(
      { baseUrl: s.llm.baseUrl, apiKey: s.llm.apiKey, model: s.llm.model },
      [
        { role: 'system', content: this.workspace.renderAgentsMd() + '\n\n(注: この実行モードではスキル・ファイル出力は利用できません)' },
        { role: 'user', content: user },
      ],
      { signal: input.signal, timeoutMs: s.agent.timeoutSec * 1000 },
    );
    return { text };
  }
}
