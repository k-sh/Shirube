/** 用語辞書の 1 行。用語と同じ意味の言葉が、1 つの言葉の組になる(`app.glossary`) */
export interface GlossaryEntry {
  term: string;
  synonyms: string[];
  note: string;
}

/** 1 回の質問で AI に渡す言葉の組の上限 */
const MAX_GROUPS = 20;

/**
 * 言葉を正規表現の中で書ける形にする。
 *
 * @param s - 言葉
 * @returns 記号をエスケープした文字列
 */
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 言葉に一致する正規表現の書き方。端が英数字の言葉は、前後が英数字でないところだけに一致させる
 * (`AP` を `API` に、`S1` を `S10` に一致させない)。
 *
 * @param word - 言葉
 * @returns 正規表現の書き方
 */
export function wordPattern(word: string): string {
  const head = /^[A-Za-z0-9]/.test(word) ? '(?<![A-Za-z0-9])' : '';
  const tail = /[A-Za-z0-9]$/.test(word) ? '(?![A-Za-z0-9])' : '';
  return `${head}${escape(word)}${tail}`;
}

/**
 * 組の言葉(用語と同じ意味の言葉)を返す。
 *
 * @param entry - 辞書の 1 行
 * @returns 言葉
 */
const words = (entry: GlossaryEntry): string[] => [entry.term, ...entry.synonyms];

/**
 * 質問に含まれる言葉の組を、AI に渡す節にする(大文字・小文字は区別しない)。
 *
 * @param text - 質問
 * @param glossary - 用語辞書
 * @returns Markdown の節(含まれる組がなければ空)
 */
export function glossaryNote(text: string, glossary: GlossaryEntry[]): string {
  const found = glossary.filter((e) => words(e).some((w) => new RegExp(wordPattern(w), 'iu').test(text))).slice(0, MAX_GROUPS);
  if (!found.length) return '';
  const lines = found.map((e) => `- ${words(e).join(' = ')}${e.note ? `: ${e.note}` : ''}`);
  return `## 用語\n\`=\` で並ぶ言葉は同じ意味です。資料を探すときは、どの言葉でも探してください。\n${lines.join('\n')}`;
}

/**
 * 検索語が組の言葉と一致するとき(大文字・小文字は区別しない)、加えて検索する言葉を返す。
 *
 * @param query - 検索語
 * @param glossary - 用語辞書
 * @param caseSensitive - 検索が大文字・小文字を区別するなら true(表記の違う登録の言葉も加える)
 * @returns 検索語を除く、同じ組の言葉(なければ空)
 */
export function synonymsOf(query: string, glossary: GlossaryEntry[], caseSensitive = false): string[] {
  const q = query.trim();
  const fold = (w: string): string => (caseSensitive ? w : w.toLowerCase());
  const group = glossary.find((e) => words(e).some((w) => w.toLowerCase() === q.toLowerCase()));
  return group ? words(group).filter((w) => fold(w) !== fold(q)) : [];
}
