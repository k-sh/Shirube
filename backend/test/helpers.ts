import ExcelJS from 'exceljs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { createApp } from '../src/app';
import type { EnvConfig } from '../src/config/env';
import { createContainer, type Container, type ContainerOverrides } from '../src/container';
import type { AgentRunInput, AgentRunner } from '../src/services/agent/agent-runner';
import { KnowledgeBases } from '../src/services/knowledge-bases';
import type { ChatMessage, Endpoint, LlmClient } from '../src/services/llm-client';

/** 一時ディレクトリ。配置先の親にドットディレクトリがあるケースを常に検証するため `.qa-tests` 配下に作る */
export function tmpDir(prefix = 'qa-test-'): string {
  const parent = path.join(os.tmpdir(), '.qa-tests');
  fs.mkdirSync(parent, { recursive: true });
  return fs.mkdtempSync(path.join(parent, prefix));
}

export function write(root: string, rel: string, content: string | Buffer): string {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
}

export async function writeXlsx(file: string, rows: (string | number)[][], sheetName = 'Sheet1'): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  rows.forEach((r) => ws.addRow(r));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await wb.xlsx.writeFile(file);
}

/**
 * ナレッジ 1 つ(名前 default)の KnowledgeBases を作る。
 *
 * @param dir - ナレッジディレクトリ
 * @param originalsDir - 原本ディレクトリ(なければ undefined)
 * @returns 名前 default の 1 件だけのナレッジ
 */
export function single(dir: string, originalsDir?: string): KnowledgeBases {
  return new KnowledgeBases([{ index: 1, name: 'default', dir, ...(originalsDir ? { originalsDir } : {}) }]);
}

/** テスト用ナレッジ・原本ディレクトリを作る */
export async function makeKnowledge(base: string): Promise<{ knowledgeDir: string; originalsDir: string }> {
  const knowledgeDir = path.join(base, 'knowledge');
  const originalsDir = path.join(base, 'originals');
  write(knowledgeDir, 'sys/手順.md', '---\noriginal: sys/手順書.xlsx\nsheet: 2\n---\n# 手順\n本文\n');
  write(knowledgeDir, 'sys/障害.md', '# 障害\nE100\n');
  write(knowledgeDir, 'sys/img.png', Buffer.from([137, 80, 78, 71]));
  write(knowledgeDir, 'note.txt', 'テキスト');
  write(knowledgeDir, 'data.bin', 'x\0x');
  write(knowledgeDir, '.secret/s.md', 'secret');
  write(knowledgeDir, 'old.xls', 'xls');
  await writeXlsx(path.join(knowledgeDir, 'book.xlsx'), [['a', 1]]);
  await writeXlsx(path.join(originalsDir, 'sys/手順書.xlsx'), [['原本', 1]]);
  await writeXlsx(path.join(originalsDir, 'deep/障害.xlsx'), [['原本2', 2]]);
  fs.mkdirSync(path.join(base, 'outside'), { recursive: true });
  write(base, 'outside/leak.md', 'leak');
  fs.symlinkSync(path.join(base, 'outside'), path.join(knowledgeDir, 'escape'));
  fs.symlinkSync(path.join(base, 'outside/leak.md'), path.join(knowledgeDir, 'leak-link.md'));
  fs.symlinkSync(path.join(base, 'nowhere'), path.join(knowledgeDir, 'broken-link'));
  return { knowledgeDir, originalsDir };
}

export function makeEnv(base: string, extra: TestEnvExtra = {}): EnvConfig {
  const { knowledgeDir, originalsDir: _o, ...rest } = extra;
  return {
    port: 0,
    host: '127.0.0.1',
    dataDir: path.join(base, 'data'),
    frontendDist: undefined,
    basePath: '',
    jwtSecret: 'test-secret',
    secureCookie: false,
    allowMockAgent: true,
    initialAdmin: { username: 'admin', password: 'adminpass1' },
    defaultRunner: 'mock',
    loginRateLimit: 100,
    ...rest,
    knowledgeBases: extra.knowledgeBases ?? [{ index: 1, name: 'default', dir: knowledgeDir ?? path.join(base, 'knowledge'), ...originals(extra, base) }],
    ignoredVars: extra.ignoredVars ?? [],
  };
}

/** makeEnv でナレッジ 1 つ(名前 default)を簡単に指定するための項目(knowledgeBases を渡さないときに使う) */
export type TestEnvExtra = Partial<EnvConfig> & { knowledgeDir?: string; originalsDir?: string };

/** makeEnv のナレッジ 1 つの原本(extra で originalsDir が undefined なら原本なし) */
function originals(extra: TestEnvExtra, base: string): { originalsDir?: string } {
  const dir = 'originalsDir' in extra ? extra.originalsDir : path.join(base, 'originals');
  return dir ? { originalsDir: dir } : {};
}

/** 外部 LLM のフェイク */
export class FakeLlm {
  embedCalls: string[][] = [];
  chatCalls: ChatMessage[][] = [];
  embedImpl: (inputs: string[]) => number[][] = (inputs) => inputs.map((t) => vec(t));
  chatImpl: (messages: ChatMessage[]) => string = () => 'chat-response';
  listModelsImpl: () => string[] = () => ['m1'];
  probeCalls: Array<{ format: string; ep: Endpoint; opts?: { tools?: boolean } }> = [];
  probeImpl: () => void = () => undefined;

  async embed(_ep: Endpoint, inputs: string[]): Promise<number[][]> {
    this.embedCalls.push(inputs);
    return this.embedImpl(inputs);
  }
  async chat(_ep: Endpoint, messages: ChatMessage[]): Promise<string> {
    this.chatCalls.push(messages);
    return this.chatImpl(messages);
  }
  async listModels(): Promise<{ models: string[]; truncated: boolean }> {
    return { models: this.listModelsImpl(), truncated: false };
  }
  async probe(format: string, ep: Endpoint, opts?: { tools?: boolean }): Promise<void> {
    this.probeCalls.push({ format, ep, opts });
    this.probeImpl();
  }
  asClient(): LlmClient {
    return this as unknown as LlmClient;
  }
}

/** 文字種ベースの決定的ベクトル */
export function vec(text: string): number[] {
  const v = [0, 0, 0, 0];
  for (const ch of text) v[ch.charCodeAt(0) % 4] += 1;
  return v;
}

export class FakeRunner implements AgentRunner {
  inputs: AgentRunInput[] = [];
  impl: (input: AgentRunInput) => Promise<{ text: string }> = async () => ({ text: '回答' });
  run(input: AgentRunInput): Promise<{ text: string }> {
    this.inputs.push(input);
    return this.impl(input);
  }
}

export interface TestCtx {
  base: string;
  c: Container;
  app: ReturnType<typeof createApp>;
  llm: FakeLlm;
  runner: FakeRunner;
}

export async function setup(envExtra: TestEnvExtra = {}, overrides: ContainerOverrides = {}): Promise<TestCtx> {
  const base = tmpDir();
  await makeKnowledge(base);
  const llm = new FakeLlm();
  const runner = new FakeRunner();
  const c = createContainer(makeEnv(base, envExtra), { llm: llm.asClient(), runners: { mock: runner }, ...overrides });
  c.workspace.seedDefaults();
  c.agentHistory.recordStartup();
  c.auth.ensureInitialAdmin('admin', 'adminpass1');
  // テストでは Embedding ガードレールを既定で無効化(個別テストで有効化)し、既定のモデルを入れておく(初期値は空)
  c.settings.update({ guardrail: { useEmbedding: false }, llm: { model: 'gpt-oss:20b' } });
  return { base, c, app: createApp(c), llm, runner };
}

/** CSRF トークン取得済み・ログイン済みのエージェント */
export async function login(app: TestCtx['app'], username = 'admin', password = 'adminpass1'): Promise<{ agent: TestAgent; xsrf: string }> {
  const agent = request.agent(app);
  const res = await agent.get('/api/health');
  const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('XSRF-TOKEN=')) as string;
  const xsrf = cookie.split(';')[0].split('=')[1];
  if (username) {
    const r = await agent.post('/api/auth/login').set('x-xsrf-token', xsrf).send({ username, password });
    if (r.status !== 200) throw new Error(`login failed: ${r.status} ${JSON.stringify(r.body)}`);
  }
  return { agent, xsrf };
}

export function parseSse(text: string): Array<{ event: string; data: Record<string, unknown> }> {
  return text
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => {
      const event = /^event: (.+)$/m.exec(b)?.[1] as string;
      const data = JSON.parse(/^data: (.+)$/m.exec(b)?.[1] as string) as Record<string, unknown>;
      return { event, data };
    });
}

/** 指示ファイルから、実行のたびに加える「ナレッジの調べ方」の節を除く */
export function instructionsBody(md: string): string {
  return md.replace(/## ナレッジの調べ方\(システムが加える指示\)\n(- .*\n)+\n/, '').replace(/\n## 作業する場所\(システムが加える指示\)\n(- .*\n)+/, '');
}
