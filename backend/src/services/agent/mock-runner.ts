import fs from 'node:fs';
import path from 'node:path';
import type { KnowledgeBases } from '../knowledge-bases';
import { AgentError, type AgentRunInput, type AgentRunner, type AgentRunResult } from './agent-runner';

/**
 * プロンプトから今回の質問部分を取り出す。
 *
 * @param prompt - エージェントに渡したプロンプト全体
 * @returns 今回の質問の本文
 */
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
 * - 常にナレッジ内の Markdown を 1 件、ナレッジパスで根拠として示し、mermaid 図を含める
 * - 「どちら」を含む質問: 確認(問い返し)を返す
 * - 「サブエージェント呼び出し:<名前>」: その名前のサブエージェントを呼び出したことにする(書いた回数だけ)
 * - 思考の過程: 考え・実行したコマンド(作業ディレクトリの絶対パスを含む)・考えの 3 件を出す。「思考なし」を含む質問では出さない
 * - それ以外: 登録済みの先頭スキルを途中通知し、経路(システムは根拠の先頭ディレクトリ)を末尾に書く。「経路不正」は不正な JSON
 */
/**
 * プロンプトから対象システムの指定を取り出す(今回の質問の直前の節だけを見る。履歴の中の同じ文言は見ない)。
 *
 * @param prompt - エージェントに渡したプロンプト全体
 * @returns 指定された対象システム。指定がなければ undefined
 */
export function designatedSystem(prompt: string): string | undefined {
  const q = prompt.lastIndexOf('\n\n## 今回の質問\n');
  if (q < 0) return undefined;
  const s = prompt.lastIndexOf('## 対象システムの指定\n', q);
  if (s < 0 || (s > 0 && prompt.slice(s - 2, s) !== '\n\n')) return undefined;
  const section = prompt.slice(s, q);
  // 指定の節と今回の質問の間に、ほかの節・見出しがないこと
  if (/\n##/.test(section)) return undefined;
  return /^## 対象システムの指定\nユーザは対象システムとして「([^」\n]+)」/.exec(section)?.[1];
}

export class MockRunner implements AgentRunner {
  constructor(
    private readonly bases: KnowledgeBases,
    private readonly delayMs = 1500,
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const q = extractQuestion(input.prompt);
    // 「追加調査:<名前>」はまとめで追加のナレッジを指定し、「調査失敗:<名前>」はそのナレッジの調査を失敗させる
    const wanted = /追加調査:([a-z0-9-]+)/.exec(q)?.[1];
    if (input.merge && wanted && input.prompt.includes(`\n  - ${wanted}: `)) return { text: `NEED_KNOWLEDGE: ${wanted}` };
    if (!input.merge && input.knowledge?.some((k) => q.includes(`調査失敗:${k}`))) throw new AgentError('モック: 意図的な調査の失敗');
    const designated = designatedSystem(input.prompt);
    input.onProgress('モック: ナレッジを検索しています…');
    const agent = input.skills?.[0];
    const clarifying = q.includes('どちら');
    // 途中の経路を画面で確認できるよう、遅延より前に通知する
    if (agent && !clarifying) input.onRoute?.(agent);
    if (!q.includes('思考なし')) {
      input.onThought?.({ kind: 'reasoning', text: `モック: 質問「${q.slice(0, 40)}」の対象を考えています` });
      input.onThought?.({ kind: 'command', text: `rg -L -n "手順" ${input.runDir}/knowledge/` });
      input.onThought?.({ kind: 'reasoning', text: 'モック: 見つかった手順書を読んで回答をまとめます' });
    }
    for (const m of q.matchAll(/サブエージェント呼び出し:([a-z0-9-]+)/g)) input.onSubagent?.(m[1]);
    if (q.includes('遅延')) await new Promise((r) => setTimeout(r, this.delayMs));
    if (q.includes('エラー')) throw new AgentError('モック: 意図的なエラー');
    if (clarifying) {
      const clarify = {
        question: 'どのシステムについての質問ですか?',
        reason: 'モック: 対象のシステムを決めきれませんでした',
        options: ['system1', 'system2', 'どちらも調べる'],
      };
      return { text: ['確認させてください。', '', '```knowledge-compass', JSON.stringify({ clarify }), '```'].join('\n') };
    }

    const lines = [`## モック回答`, '', `質問: ${q}`, ''];
    lines.push(`- コンテキスト要約: ${input.prompt.includes('## これまでの会話の要約') ? 'あり' : 'なし'}`);
    // 実行ディレクトリに配置された AGENTS.md・スキル(E2E で反映確認に使う)
    const agentsMd = path.join(input.runDir, 'AGENTS.md');
    const agentsHead = fs.existsSync(agentsMd) ? fs.readFileSync(agentsMd, 'utf8').split('\n')[0] : '(なし)';
    lines.push(`- モデル: ${input.model}`);
    lines.push(`- 対象システムの指定: ${designated ?? 'なし'}`);
    lines.push(`- AGENTS.md 先頭: ${agentsHead}`);
    const skillsDir = path.join(input.runDir, '.github', 'skills');
    const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).sort().join(', ') : '';
    lines.push(`- スキル: ${skills || '(なし)'}`);
    const historyCount = (input.prompt.match(/^### (ユーザ|アシスタント)$/gm) ?? []).length;
    lines.push(`- 履歴メッセージ数: ${historyCount}`);
    if (input.attachments.length) {
      const first = input.attachments[0];
      const head = fs.readFileSync(path.join(input.attachmentsDir ?? path.join(input.runDir, 'attachments'), first), 'utf8').slice(0, 100);
      lines.push(`- 添付: ${input.attachments.join(', ')}(先頭: ${head.replace(/\s+/g, ' ')})`);
    }
    lines.push('', '```mermaid', 'graph TD', '  Q[質問] --> S[ナレッジ検索]', '  S --> A[回答]', '```', '');

    if (q.includes('画像')) {
      lines.push(`![構成図](${this.sampleImage()})`, '', '| 項目 | 値 |', '|---|---|', '| 表 | セル |', '');
    }
    if (q.includes('XSS')) {
      lines.push('<script>window.__xss = 1</script>', '<img src="x" onerror="window.__xss = 2">', '[危険](javascript:window.__xss=3)', '');
    }
    if (q.includes('コード例')) {
      lines.push('```ts', 'const retry: number = 3; // 再試行', '```', '', '```cobol', 'MOVE 1 TO X.', '```', '');
    }
    if (q.includes('不正図')) lines.push('```mermaid', 'graph TD', '  A[開始 --> ', '```', '');
    if (q.includes('存在しない')) {
      lines.push('参考: [nope/none.md](knowledge/nope/none.md) と [passwd](knowledge/../../etc/passwd) と [AGENTS.md](../AGENTS.md)', '');
    }
    if (q.includes('ファイル')) {
      fs.writeFileSync(path.join(input.outputDir, 'result.csv'), 'id,name\n1,テスト\n');
      lines.push('作成したファイル: outputs/result.csv', '');
    }
    const cite = this.findMarkdown(q, input.knowledge);
    // 「章「名前」」を含む質問は、根拠を章付きのリンクにする
    const anchor = /章「([^」]+)」/.exec(q)?.[1];
    if (cite) lines.push('根拠:', `- [${path.basename(cite)}](knowledge/${cite}${anchor ? `#${encodeURIComponent(anchor)}` : ''})`);
    if (q.includes('経路不正')) {
      lines.push('', '```knowledge-compass', '{"routes": [', '```');
    } else if (agent) {
      // 根拠は `<ナレッジの名前>/<ディレクトリ>/…` で、ナレッジの直下のディレクトリをシステム名にする
      const system = designated ?? (cite && cite.split('/').length > 2 ? cite.split('/')[1] : 'knowledge');
      const reason = designated ? `モック: 指定された ${system} を調べました` : `モック: 質問の言葉から ${system} を選びました`;
      const route = { system, environment: '本番', agent, reason };
      lines.push('', '```knowledge-compass', JSON.stringify({ routes: [route] }), '```');
    }
    return { text: lines.join('\n') };
  }

  /**
   * 画像の表示の確認用に、ナレッジにある構成図の画像のリンク先を返す。
   *
   * @returns `knowledge/<ナレッジパス>`。ナレッジに構成図がなければ `knowledge/system1/images/構成図.png`
   */
  private sampleImage(): string {
    for (const b of this.bases.list()) {
      for (const rel of ['system1/images/構成図.png', 'images/構成図.png']) {
        if (fs.existsSync(path.join(b.dir, rel))) return `knowledge/${this.bases.toKpath(b, rel)}`;
      }
    }
    return 'knowledge/system1/images/構成図.png';
  }

  /**
   * 回答の根拠にする Markdown を選ぶ。
   *
   * @param q - 質問の本文
   * @param names - 調べるナレッジ(省略時はすべて)
   * @returns ファイル名(拡張子を除く)が質問に含まれる Markdown。なければ最初のナレッジの名前順で最初の Markdown(ナレッジパス)。Markdown がなければ undefined
   */
  private findMarkdown(q: string, names?: string[]): string | undefined {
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
    for (const b of this.bases.list().filter((x) => !names || names.includes(x.name))) {
      const start = files.length;
      walk(b.dir, '');
      for (let i = start; i < files.length; i++) files[i] = this.bases.toKpath(b, files[i]);
    }
    return files.find((f) => q.includes(path.basename(f, '.md'))) ?? files[0];
  }
}
