import path from 'node:path';

/** 指摘の重さ(エラー: AI に渡されない・SKILL として読まれない、警告: 使いにくい・誤りの可能性が高い、情報: 直すと良くなる) */
export type LintLevel = 'error' | 'warning' | 'info';

/** 点検の指摘 */
export interface LintFinding {
  level: LintLevel;
  /** 規則の名前 */
  rule: string;
  /** 画面に出す説明 */
  message: string;
  /** 1 から数える行。ファイル全体の指摘は null */
  line: number | null;
}

/** 点検するファイルと、点検に使う周りの情報 */
export interface LintInput {
  /** 指示ファイル・SKILL.md・SKILL のほかのファイル */
  kind: 'instructions' | 'skill-md' | 'skill-file';
  /** SKILL の名前(SKILL のファイルのとき) */
  skill?: string;
  /** SKILL のディレクトリからの相対パス(SKILL のファイルのとき) */
  rel?: string;
  content: string;
  /** プレースホルダの番号(空は 1)が設定されているか */
  knownIndex: (digits: string) => boolean;
  /** SKILL の保存済みのファイル(SKILL のディレクトリからの相対パス) */
  skillFiles: string[];
  /** ほかの保存済みの SKILL の description */
  otherDescriptions: string[];
}

/** SKILL の description の上限(文字) */
const MAX_DESCRIPTION_CHARS = 1024;
/** SKILL.md の行数の目安 */
const MAX_SKILL_MD_LINES = 500;
/** SKILL を作ったときの本文の既定の文 */
const BODY_TEMPLATE = '手順を記述してください。';
const PLACEHOLDER_RE = /\{\{([A-Z0-9_]+)\}\}/g;
const KNOWLEDGE_DIR_RE = /^KNOWLEDGE_DIR(\d*)$/;
const COMMON_PLACEHOLDERS = new Set(['KNOWLEDGE_ROOT', 'OUTPUT_DIR', 'SYSTEMS']);
const LINK_RE = /\[[^\]]*\]\(([^)]*)\)/g;
const INLINE_CODE_RE = /`[^`]*`/g;
/** 作業ディレクトリのナレッジ・出力先を指すリンク(回答の根拠の書き方など。SKILL の中のファイルではない) */
const WORKSPACE_LINK_RE = /^(knowledge|outputs)\//;
const LEVEL_ORDER: Record<LintLevel, number> = { error: 0, warning: 1, info: 2 };

/**
 * AGENT 設定のファイルを規則に照らして点検する(ファイルシステムは読まない)。
 *
 * @param input - 点検するファイルと周りの情報
 * @returns 指摘(エラー → 警告 → 情報。同じ重さは行の順で、行のないものが先)
 */
export function lintConfigFile(input: LintInput): LintFinding[] {
  const lines = input.content.split(/\r?\n/);
  const out: LintFinding[] = [];
  if (input.kind === 'skill-md') lintSkillMd(input, lines, out);
  lintPlaceholders(input, lines, out);
  if (input.kind !== 'instructions' && (input.rel as string).toLowerCase().endsWith('.md')) lintLinks(input, lines, out);
  // sort は安定なので、同じ重さ・同じ行は見つけた順のまま
  const key = (f: LintFinding): number => LEVEL_ORDER[f.level] * 10_000_000 + (f.line ?? 0);
  return out.sort((a, b) => key(a) - key(b));
}

/**
 * フロントマター・本文・参照されていないファイルを点検する。
 *
 * @param input - 点検するファイル
 * @param lines - 行に分けた内容
 * @param out - 指摘を加える先
 */
function lintSkillMd(input: LintInput, lines: string[], out: LintFinding[]): void {
  const close = lines[0]?.trim() === '---' ? lines.findIndex((l, i) => i > 0 && l.trim() === '---') : -1;
  if (close < 0) {
    out.push({
      level: 'error',
      rule: 'frontmatter-missing',
      message: '先頭に name と description のフロントマター(--- で囲んだ部分)がありません。SKILL として読まれません',
      line: 1,
    });
  } else {
    const field = (key: string): { value: string; line: number } | null => {
      for (let i = 1; i < close; i++) {
        const m = new RegExp(`^${key}\\s*:\\s*(.*)$`).exec(lines[i]);
        if (m) return { value: m[1].trim().replace(/^["']|["']$/g, ''), line: i + 1 };
      }
      return null;
    };
    const name = field('name');
    if (!name?.value) out.push({ level: 'error', rule: 'name-missing', message: 'フロントマターに name がありません', line: 1 });
    else if (name.value !== input.skill)
      out.push({
        level: 'error',
        rule: 'name-mismatch',
        message: `name「${name.value}」が SKILL のフォルダの名前「${input.skill}」と違います`,
        line: name.line,
      });
    const desc = field('description');
    if (!desc?.value) {
      out.push({
        level: 'error',
        rule: 'description-missing',
        message: 'フロントマターに description がありません。AI が SKILL を使う場面を判断できません',
        line: 1,
      });
    } else {
      if ([...desc.value].length > MAX_DESCRIPTION_CHARS)
        out.push({ level: 'warning', rule: 'description-too-long', message: `description が ${MAX_DESCRIPTION_CHARS} 文字を超えています`, line: desc.line });
      if (desc.value === `${input.skill} スキル`)
        out.push({
          level: 'warning',
          rule: 'description-default',
          message: 'description が作ったときの既定の文のままです。どんな質問で使う SKILL かを書いてください',
          line: desc.line,
        });
      if (input.otherDescriptions.some((d) => d.trim() === desc.value))
        out.push({
          level: 'warning',
          rule: 'description-duplicate',
          message: 'description がほかの SKILL と同じです。AI が使い分けられません',
          line: desc.line,
        });
    }
    if (
      !lines
        .slice(close + 1)
        .join('\n')
        .trim()
    )
      out.push({ level: 'warning', rule: 'body-empty', message: '本文(手順)がありません', line: null });
  }
  const template = lines.findIndex((l) => l.includes(BODY_TEMPLATE));
  if (template >= 0) out.push({ level: 'info', rule: 'body-template', message: '本文が作ったときの既定の文のままです', line: template + 1 });
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  if (count > MAX_SKILL_MD_LINES)
    out.push({
      level: 'info',
      rule: 'too-long',
      message: `${MAX_SKILL_MD_LINES} 行を超えています。詳しい内容は別のファイルに分けると読みやすくなります`,
      line: null,
    });
  for (const f of input.skillFiles) {
    if (f !== 'SKILL.md' && !input.content.includes(f))
      out.push({ level: 'info', rule: 'unreferenced-file', message: `${f} が SKILL.md から参照されていません。AI が読まない可能性があります`, line: null });
  }
}

/**
 * 設定されていない番号・知られていないプレースホルダを点検する。
 *
 * @param input - 点検するファイル
 * @param lines - 行に分けた内容
 * @param out - 指摘を加える先
 */
function lintPlaceholders(input: LintInput, lines: string[], out: LintFinding[]): void {
  lines.forEach((text, i) => {
    for (const m of text.matchAll(PLACEHOLDER_RE)) {
      const dir = KNOWLEDGE_DIR_RE.exec(m[1]);
      if (dir) {
        if (!input.knownIndex(dir[1])) {
          const effect = input.kind === 'instructions' ? 'このままでは質問に回答できません' : 'この SKILL は AI に渡されません';
          out.push({ level: 'error', rule: 'missing-var', message: `環境変数 KNOWLEDGE_DIR${dir[1] || '1'} が設定されていないため、${effect}`, line: i + 1 });
        }
      } else if (!COMMON_PLACEHOLDERS.has(m[1]) && !(input.kind === 'instructions' && m[1] === 'KNOWLEDGE_LIST')) {
        out.push({
          level: 'warning',
          rule: 'unknown-placeholder',
          message: `{{${m[1]}}} は知られていないプレースホルダです。置き換えられずにそのまま AI に渡ります`,
          line: i + 1,
        });
      }
    }
  });
}

/**
 * Markdown の相対リンクの先が SKILL の中にあるかを点検する(コードブロックの中は除く)。
 *
 * @param input - 点検するファイル
 * @param lines - 行に分けた内容
 * @param out - 指摘を加える先
 */
function lintLinks(input: LintInput, lines: string[], out: LintFinding[]): void {
  const files = new Set(input.skillFiles);
  const dir = path.posix.dirname(input.rel as string);
  let fenced = false;
  lines.forEach((text, i) => {
    if (/^\s*(```|~~~)/.test(text)) fenced = !fenced;
    if (fenced) return;
    // インラインコードの中は書き方の例なので対象外
    for (const m of text.replace(INLINE_CODE_RE, '').matchAll(LINK_RE)) {
      const raw = m[1].trim().split(/\s+/)[0].replace(/^<|>$/g, '');
      const target = raw.split('#')[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('/') || raw.includes('{{') || WORKSPACE_LINK_RE.test(target)) continue;
      const resolved = path.posix.normalize(path.posix.join(dir, target));
      if (resolved.startsWith('..') || !files.has(resolved))
        out.push({ level: 'warning', rule: 'broken-link', message: `リンク先 ${target} が SKILL の中にありません`, line: i + 1 });
    }
  });
}
