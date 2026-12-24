import fs from 'node:fs';
import type { AgentWorkspace } from './agent/agent-workspace';
import { frontValue, splitFrontMatter } from './agent/knowledge-config';
import type { AppSettings } from './settings.service';

/** 呼び出せるプロンプト */
export interface PromptInfo {
  /** 呼び出す文字(`/ナレッジ-名前`) */
  command: string;
  name: string;
  knowledge: string;
  description: string;
}

/** 未保存の変更(内部のパス) */
export interface PromptDraft {
  writes: Map<string, string>;
  removes: string[];
}

export interface ExpandedPrompt {
  /** AI に渡す質問 */
  content: string;
  /** プロンプトを持つナレッジ(プロンプトでなければ null) */
  knowledge: string | null;
}

const COMMAND = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/;

/** ナレッジのプロンプトの一覧と展開 */
export class PromptCommands {
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly workspace: AgentWorkspace,
    private readonly knowledgeNames: () => string[],
  ) {}

  /**
   * すべてのプロンプト(内容を含む)。
   *
   * @param draft - 重ねる未保存の変更(試し実行)
   * @returns 名前・ナレッジ・説明・内容
   */
  private all(draft: PromptDraft | null = null): Array<{ name: string; knowledge: string; description: string; md: string }> {
    const layout = this.getSettings().agent.configLayout;
    return this.knowledgeNames().flatMap((knowledge) => {
      const files = new Map<string, string>();
      for (const f of this.workspace.knowledgeConfig(knowledge, layout).files.values()) {
        if (!f.rest.startsWith('prompts/')) continue;
        // 未保存の削除(登録したものだけ)は除く
        if (f.origin === 'registered' && draft?.removes.includes(`knowledge/${knowledge}/${f.rest}`)) continue;
        files.set(f.rest, fs.readFileSync(f.full, 'utf8'));
      }
      const prefix = `knowledge/${knowledge}/`;
      for (const [p, md] of draft?.writes ?? []) if (p.startsWith(`${prefix}prompts/`)) files.set(p.slice(prefix.length), md);
      return [...files].map(([rest, md]) => ({
        name: rest.slice('prompts/'.length, -'.md'.length),
        knowledge,
        description: frontValue(splitFrontMatter(md).front, 'description'),
        md,
      }));
    });
  }

  /**
   * 呼び出せるプロンプトの一覧。
   *
   * @param system - 対象システム(指定すると、そのシステムの候補のナレッジのものだけ。候補を決めていなければすべて)
   * @returns 一覧(呼び出す文字の順)
   */
  list(system: string | null): PromptInfo[] {
    const all = this.all();
    const linked = system === null ? [] : this.workspace.knowledgeCandidates(system);
    return all
      .filter((p) => !linked.length || linked.includes(p.knowledge))
      .map(({ name, knowledge, description }) => ({
        command: `/${knowledge}-${name}`,
        name,
        knowledge,
        description,
      }))
      .sort((a, b) => a.command.localeCompare(b.command));
  }

  /**
   * 質問の先頭がプロンプトの呼び出し(`/ナレッジ-名前`。名前が 1 つだけなら `/名前` も)なら、本文に展開する(`$ARGUMENTS` があれば置き換え、なければ後ろに加える)。
   *
   * @param question - 利用者の質問
   * @param draft - 重ねる未保存の変更(試し実行)
   * @returns AI に渡す質問と、プロンプトを持つナレッジ
   */
  expand(question: string, draft: PromptDraft | null = null): ExpandedPrompt {
    const same = { content: question, knowledge: null };
    const m = COMMAND.exec(question);
    if (!m) return same;
    const [, command, args = ''] = m;
    const all = this.all(draft);
    const full = all.filter((p) => `${p.knowledge}-${p.name}` === command);
    const found = full.length ? full : all.filter((p) => p.name === command);
    if (found.length !== 1) return same;
    const body = splitFrontMatter(found[0].md).body.trim();
    const placeholder = /\$ARGUMENTS|\$\{input:[^}]*\}/g;
    const content = placeholder.test(body) ? body.replace(placeholder, () => args.trim()) : [body, args.trim()].filter(Boolean).join('\n\n');
    return { content, knowledge: found[0].knowledge };
  }
}
