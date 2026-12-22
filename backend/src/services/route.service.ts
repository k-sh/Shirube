import { z } from 'zod';

/** 選んだ経路の 1 件(システム › 環境 › エージェント) */
export interface RouteStep {
  system: string;
  environment?: string;
  agent: string;
  reason?: string;
}

/** 対象を決めきれないときの問い返し */
export interface Clarify {
  question: string;
  reason?: string;
  options: string[];
}

export interface Extracted {
  /** ブロックを除いた本文(確認が有効なときは問いと理由から作る) */
  content: string;
  routes: RouteStep[];
  clarify?: Clarify;
}

export interface KnownNames {
  /** 登録済みの SKILL 名 */
  skills: string[];
  /** 管理設定「案内できるシステム」。空なら照合しない */
  systems: string[];
}

export const MAX_ROUTES = 3;
export const MAX_REASON = 200;
export const MAX_NAME = 40;
export const MAX_ENVIRONMENT = 20;
export const MAX_QUESTION = 200;
export const MAX_OPTION = 40;

/**
 * 言語名 knowledge-compass のコードブロック(行頭の ``` から次の行頭の ``` まで)。
 * 改名の前に保存した AGENTS.md は、言語名 shirube を指示するため、そちらも受け付ける。
 */
const BLOCK_RE = /^[ \t]*```(?:knowledge-compass|shirube)[ \t]*\r?\n([\s\S]*?)^[ \t]*```[ \t]*$/gm;

const routeSchema = z.object({
  system: z.string().transform((s) => s.trim()),
  environment: z
    .string()
    .optional()
    .transform((s) => (s?.trim() ? s.trim().slice(0, MAX_ENVIRONMENT) : undefined)),
  agent: z.string().transform((s) => s.trim()),
  reason: z
    .string()
    .optional()
    .transform((s) => (s?.trim() ? s.trim().slice(0, MAX_REASON) : undefined)),
});

const clarifySchema = z.object({
  question: z.string().trim().min(1).max(MAX_QUESTION),
  reason: z
    .string()
    .optional()
    .transform((s) => (s?.trim() ? s.trim().slice(0, MAX_REASON) : undefined)),
  options: z
    .array(z.string().trim().min(1).max(MAX_OPTION))
    .min(2)
    .max(4)
    .refine((a) => new Set(a).size === a.length),
});

/**
 * AI の回答から、経路・確認を書いたコードブロック(言語名 knowledge-compass)を取り出して検証する。
 * ブロックが複数あれば最後のものを使う。確認が正しく書かれていれば、経路より確認を優先する。
 * 経路は登録済みの SKILL・案内できるシステムに一致するものだけを残し、最大 MAX_ROUTES 件にする。
 *
 * @param raw - AI の回答の本文
 * @param known - 照合に使う、登録済みの SKILL 名と案内できるシステム
 * @returns ブロックを除いた本文と、検証を通った経路・確認
 */
export function extractRoute(raw: string, known: KnownNames): Extracted {
  const blocks = [...raw.matchAll(BLOCK_RE)];
  const body = raw
    .replace(BLOCK_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (blocks.length === 0) return { content: body, routes: [] };

  let data: unknown;
  try {
    data = JSON.parse(blocks[blocks.length - 1][1]);
  } catch {
    return { content: body, routes: [] };
  }
  if (typeof data !== 'object' || data === null) return { content: body, routes: [] };
  const obj = data as Record<string, unknown>;

  const clarify = clarifySchema.safeParse(obj.clarify);
  if (clarify.success) {
    const c = clarify.data;
    const result: Clarify = { question: c.question, options: c.options };
    if (c.reason) result.reason = c.reason;
    return { content: [c.question, c.reason].filter(Boolean).join('\n\n'), routes: [], clarify: result };
  }

  const routes: RouteStep[] = [];
  const list = Array.isArray(obj.routes) ? obj.routes : [];
  for (const item of list) {
    if (routes.length >= MAX_ROUTES) break;
    const r = routeSchema.safeParse(item);
    if (!r.success) continue;
    const { system, environment, agent, reason } = r.data;
    if (!agent || !known.skills.includes(agent)) continue;
    if (!system || system.length > MAX_NAME) continue;
    if (known.systems.length > 0 && !known.systems.includes(system)) continue;
    const step: RouteStep = { system, agent };
    if (environment) step.environment = environment;
    if (reason) step.reason = reason;
    routes.push(step);
  }
  return { content: body, routes };
}

/**
 * Codex のコマンド文字列から、読み取った SKILL.md のスキル名を取り出す。
 *
 * @param command - Codex が実行したコマンド
 * @param skills - 登録済みの SKILL 名
 * @returns 読み取った SKILL.md のスキル名。登録済みの SKILL の SKILL.md を読むコマンドでなければ undefined
 */
export function skillFromCommand(command: string, skills: string[]): string | undefined {
  for (const m of command.matchAll(/skills\/([a-z0-9-]+)\/SKILL\.md/g)) {
    if (skills.includes(m[1])) return m[1];
  }
  return undefined;
}
