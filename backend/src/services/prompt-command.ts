import fs from 'node:fs';
import type { AgentWorkspace } from './agent/agent-workspace';
import { frontValue, splitFrontMatter } from './agent/knowledge-config';
import type { AppSettings } from './settings.service';

/** 呼び出せるプロンプト */
export interface PromptInfo {
  /** 呼び出す文字(`/名前`。同じ名前が複数あれば `/ナレッジ:名前`) */
  command: string;
  name: string;
  knowledge: string;
  description: string;
}

export interface ExpandedPrompt {
  /** AI に渡す質問 */
  content: string;
  /** プロンプトを持つナレッジ(プロンプトでなければ null) */
  knowledge: string | null;
}

const COMMAND = /^\/(?:([a-z0-9][a-z0-9-]*):)?([^\s/:]+)(?:\s+([\s\S]*))?$/;

/** ナレッジのプロンプトの一覧と展開 */
export class PromptCommands {
  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly workspace: AgentWorkspace,
    private readonly knowledgeNames: () => string[],
  ) {}

  /**
   * すべてのプロンプト(ファイルを含む)。
   *
   * @returns 名前・ナレッジ・説明・ファイル
   */
  private all(): Array<{ name: string; knowledge: string; description: string; full: string }> {
    const layout = this.getSettings().agent.configLayout;
    return this.knowledgeNames().flatMap((knowledge) =>
      [...this.workspace.knowledgeConfig(knowledge, layout).files.values()]
        .filter((f) => f.rest.startsWith('prompts/'))
        .map((f) => ({
          name: f.rest.slice('prompts/'.length, -'.md'.length),
          knowledge,
          description: frontValue(splitFrontMatter(fs.readFileSync(f.full, 'utf8')).front, 'description'),
          full: f.full,
        })),
    );
  }

  /**
   * 呼び出せるプロンプトの一覧。
   *
   * @param system - 対象システム(指定すると、そのシステムに紐づくナレッジのものだけ。紐付けがなければすべて)
   * @returns 一覧(呼び出す文字の順)
   */
  list(system: string | null): PromptInfo[] {
    const all = this.all();
    const linked = system === null ? [] : this.workspace.knowledgeForSystem(system);
    return all
      .filter((p) => !linked.length || linked.includes(p.knowledge))
      .map(({ name, knowledge, description }) => ({
        command: all.filter((x) => x.name === name).length > 1 ? `/${knowledge}:${name}` : `/${name}`,
        name,
        knowledge,
        description,
      }))
      .sort((a, b) => a.command.localeCompare(b.command));
  }

  /**
   * 質問の先頭がプロンプトの呼び出しなら、本文に展開する(`$ARGUMENTS` があれば置き換え、なければ後ろに加える)。
   *
   * @param question - 利用者の質問
   * @returns AI に渡す質問と、プロンプトを持つナレッジ
   */
  expand(question: string): ExpandedPrompt {
    const same = { content: question, knowledge: null };
    const m = COMMAND.exec(question);
    if (!m) return same;
    const [, kb, name, args = ''] = m;
    const found = this.all().filter((p) => p.name === name && (kb === undefined || p.knowledge === kb));
    if (found.length !== 1) return same;
    const body = splitFrontMatter(fs.readFileSync(found[0].full, 'utf8')).body.trim();
    const placeholder = /\$ARGUMENTS|\$\{input:[^}]*\}/g;
    const content = placeholder.test(body) ? body.replace(placeholder, () => args.trim()) : [body, args.trim()].filter(Boolean).join('\n\n');
    return { content, knowledge: found[0].knowledge };
  }
}
