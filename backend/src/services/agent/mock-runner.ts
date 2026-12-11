import fs from 'node:fs';
import path from 'node:path';
import { AgentError, type AgentRunInput, type AgentRunner, type AgentRunResult } from './agent-runner';

/** プロンプトから今回の質問部分を取り出す */
export function extractQuestion(prompt: string): string {
  const idx = prompt.lastIndexOf('## 今回の質問\n');
  return idx >= 0 ? prompt.slice(idx + '## 今回の質問\n'.length).trim() : prompt.trim();
}

/**
 * E2E テスト・デモ用の決定的なランナー(ALLOW_MOCK_AGENT=1 の場合のみ選択可能)。
 * - 「エラー」を含む質問: 失敗
 * - 「遅延」を含む質問: 1.5 秒待機
 * - 「ファイル」を含む質問: outputs/result.csv を生成
 * - 「画像」: ナレッジ画像と表を含める / 「XSS」: 危険な HTML を含める
 * - 「不正図」: 構文不正な mermaid を含める / 「存在しない」: 存在しない・ルート外の根拠を含める
 * - 常にナレッジ内の Markdown を 1 件根拠として示し、mermaid 図を含める
 */
export class MockRunner implements AgentRunner {
  constructor(
    private readonly knowledgeDir: string,
    private readonly delayMs = 1500,
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const q = extractQuestion(input.prompt);
    input.onProgress('モック: ナレッジを検索しています…');
    if (q.includes('遅延')) await new Promise((r) => setTimeout(r, this.delayMs));
    if (q.includes('エラー')) throw new AgentError('モック: 意図的なエラー');

    const lines = [`## モック回答`, '', `質問: ${q}`, ''];
    lines.push(`- コンテキスト要約: ${input.prompt.includes('## これまでの会話の要約') ? 'あり' : 'なし'}`);
    // 実行ディレクトリに配置された AGENTS.md・スキル(E2E で反映確認に使う)
    const agentsMd = path.join(input.runDir, 'AGENTS.md');
    const agentsHead = fs.existsSync(agentsMd) ? fs.readFileSync(agentsMd, 'utf8').split('\n')[0] : '(なし)';
    lines.push(`- モデル: ${input.model}`);
    lines.push(`- AGENTS.md 先頭: ${agentsHead}`);
    const skillsDir = path.join(input.runDir, '.github', 'skills');
    const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).sort().join(', ') : '';
    lines.push(`- スキル: ${skills || '(なし)'}`);
    const historyCount = (input.prompt.match(/^### (ユーザ|アシスタント)$/gm) ?? []).length;
    lines.push(`- 履歴メッセージ数: ${historyCount}`);
    if (input.attachments.length) {
      const first = input.attachments[0];
      const head = fs.readFileSync(path.join(input.runDir, 'attachments', first), 'utf8').slice(0, 100);
      lines.push(`- 添付: ${input.attachments.join(', ')}(先頭: ${head.replace(/\s+/g, ' ')})`);
    }
    lines.push('', '```mermaid', 'graph TD', '  Q[質問] --> S[ナレッジ検索]', '  S --> A[回答]', '```', '');

    if (q.includes('画像')) {
      lines.push('![構成図](knowledge://system1/images/構成図.png)', '', '| 項目 | 値 |', '|---|---|', '| 表 | セル |', '');
    }
    if (q.includes('XSS')) {
      lines.push('<script>window.__xss = 1</script>', '<img src="x" onerror="window.__xss = 2">', '[危険](javascript:window.__xss=3)', '');
    }
    if (q.includes('不正図')) lines.push('```mermaid', 'graph TD', '  A[開始 --> ', '```', '');
    if (q.includes('存在しない')) lines.push('参考: knowledge://nope/none.md と knowledge://../../etc/passwd', '');
    if (q.includes('ファイル')) {
      fs.writeFileSync(path.join(input.outputDir, 'result.csv'), 'id,name\n1,テスト\n');
      lines.push('作成したファイル: outputs/result.csv', '');
    }
    const cite = this.findMarkdown(q);
    if (cite) lines.push('根拠:', `- knowledge://${cite}`);
    return { text: lines.join('\n') };
  }

  /** 質問中の語をファイル名に含む Markdown、なければ最初の Markdown */
  private findMarkdown(q: string): string | undefined {
    const files: string[] = [];
    const walk = (dir: string, prefix: string): void => {
      if (!fs.existsSync(dir)) return;
      for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (d.name.startsWith('.')) continue;
        const rel = prefix ? `${prefix}/${d.name}` : d.name;
        if (d.isDirectory()) walk(path.join(dir, d.name), rel);
        else if (d.isFile() && d.name.endsWith('.md')) files.push(rel);
      }
    };
    walk(this.knowledgeDir, '');
    return files.find((f) => q.includes(path.basename(f, '.md'))) ?? files[0];
  }
}
