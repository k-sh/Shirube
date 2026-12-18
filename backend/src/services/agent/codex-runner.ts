import type { LlmProxy } from './llm-proxy';
import type { AppSettings } from '../settings.service';
import { codexAdapter, codexArgs, codexEnv } from './adapters/codex';
import type { AgentWorkspace } from './agent-workspace';
import { CliRunner, type SpawnFn } from './cli-runner';

export type { SpawnFn } from './cli-runner';

/**
 * Codex CLI(`codex exec --json`)を非対話で起動するランナー。
 * サーバの秘密情報を渡さないよう、環境変数は最小限に絞る。
 */
export class CodexRunner extends CliRunner {
  constructor(getSettings: () => AppSettings, workspace: AgentWorkspace, proxy: LlmProxy, spawnFn?: SpawnFn, killGraceMs?: number) {
    super(codexAdapter, getSettings, workspace, proxy, spawnFn, killGraceMs);
  }

  buildArgs(s: AppSettings, runDir: string, lastFile: string, model: string): string[] {
    return codexArgs(s, runDir, lastFile, model);
  }

  buildEnv(s: AppSettings, codexHome?: string): NodeJS.ProcessEnv {
    return codexEnv(s, this.workspace, codexHome);
  }
}
