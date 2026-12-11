import type { Citation } from '../repositories/message.repository';
import type { KnowledgeService } from './knowledge.service';

const PATH_CHARS = "[^\\s)\\]>\"'`<|*]+";
const TRAILING = /[。、,.:;!?!?)]+$/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 末尾が "/" のプレフィックス群を正規表現の選択肢にする */
function prefixAlternation(prefixes: string[]): string {
  return prefixes.map(escapeRe).join('|');
}

export interface LinkifyResult {
  content: string;
  citations: Citation[];
}

/**
 * 回答本文中のナレッジファイル参照を `knowledge://<相対パス>` リンクに正規化し、根拠一覧を作る。
 * 対象: `knowledge://x`、ナレッジディレクトリの絶対パス、`knowledge/x`(ワークスペース内リンク名)。
 * 実在しない/ルート外のパスはリンク化しない。コードブロック内は変更しない。
 * また `outputs/<name>` 参照は生成ファイルのダウンロード URL に置換する。
 */
export class CitationService {
  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly absolutePrefixes: string[],
  ) {}

  linkify(text: string, outputs: Map<string, string> = new Map()): LinkifyResult {
    const found = new Map<string, Citation>();
    const prefixes = [...new Set(this.absolutePrefixes.map((p) => p.replace(/\/+$/, '') + '/'))]
      .sort((a, b) => b.length - a.length)
      .concat(['knowledge://', './knowledge/', 'knowledge/']);
    const alt = prefixAlternation(prefixes);

    const resolve = (raw: string): string | undefined => {
      let rel = raw;
      for (const p of prefixes) {
        if (rel.startsWith(p)) {
          rel = rel.slice(p.length);
          break;
        }
      }
      try {
        rel = decodeURIComponent(rel);
      } catch {
        /* そのまま */
      }
      rel = rel.split('#')[0];
      const hit = this.knowledge.exists(rel);
      if (hit && !found.has(hit)) {
        const original = this.knowledge.findOriginalRef(hit);
        const citation: Citation = { path: hit };
        if (original) {
          citation.original = original.path;
          if (original.sheet) citation.originalSheet = original.sheet;
        }
        found.set(hit, citation);
      }
      return hit;
    };

    const processPlain = (segment: string): string => {
      let s = segment;
      // 生成ファイル参照
      for (const [name, url] of outputs) {
        const ref = `(?:[^\\s()\\[\\]\`]*/)?outputs/${escapeRe(name)}`;
        // リンク/画像のターゲットは URL に置換、裸の参照はダウンロードリンクにする
        s = s.replace(new RegExp(`\\]\\(${ref}\\)`, 'g'), `](${url})`);
        s = s.replace(new RegExp(`\`?${ref}\`?`, 'g'), `[${name}](${url})`);
      }
      // Markdown リンク/画像 [text](target)
      s = s.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (m, bang: string, label: string, target: string) => {
        const isKnowledgeRef = new RegExp(`^(?:${alt})`).test(target);
        if (!isKnowledgeRef) return m;
        const rel = resolve(target);
        if (!rel) return bang ? m : label; // 存在しない根拠はリンクにしない
        return bang ? `![${label}](/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(rel)})` : `[${label}](knowledge://${encodeURI(rel)})`;
      });
      // 裸のパス(バッククォート囲みも含む)
      const bare = new RegExp(`(?<![(\\[/\\w])\`?((?:${alt})${PATH_CHARS})\`?`, 'g');
      s = s.replace(bare, (m, raw: string) => {
        const trail = TRAILING.exec(raw)?.[0] ?? '';
        const core = trail ? raw.slice(0, raw.length - trail.length) : raw;
        const rel = resolve(core);
        if (!rel) return m;
        const name = rel.split('/').pop() as string;
        return `[${name}](knowledge://${encodeURI(rel)})${trail}`;
      });
      return s;
    };

    const parts = text.split(/(```[\s\S]*?```)/g);
    const content = parts.map((p, i) => (i % 2 === 1 ? p : processPlain(p))).join('');
    return { content, citations: [...found.values()] };
  }
}
