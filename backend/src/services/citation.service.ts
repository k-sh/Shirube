import fs from 'node:fs';
import path from 'node:path';
import type { Citation } from '../repositories/message.repository';
import type { KnowledgeBases } from './knowledge-bases';
import type { KnowledgeService } from './knowledge.service';

const PATH_CHARS = '[^\\s)\\]>"\'`<|*]+';
const TRAILING = /[。、,.:;!?!?)]+$/;
/** Markdown リンク / 画像。リンク先は `<…>` 囲み(空白可)か空白なし。後ろの "タイトル" は捨てる */
const MD_LINK = /(!?)\[([^\]]*)\]\((<[^<>\n]*>|[^)\s]+)(?:\s+"[^"\n]*")?\)/g;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** 作業ディレクトリ内のナレッジの置き場所 */
const KNOWLEDGE_MOUNT = 'knowledge/';

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 末尾が "/" のプレフィックス群を正規表現の選択肢にする。
 *
 * @param prefixes - プレフィックスの一覧
 * @returns 正規表現の記号をエスケープし、`|` でつないだ文字列
 */
function prefixAlternation(prefixes: string[]): string {
  return prefixes.map(escapeRe).join('|');
}

/** 根拠の絶対パス表記を読み替える対応(ナレッジディレクトリの絶対パス → ナレッジパスの先頭) */
export interface AbsoluteMount {
  /** ナレッジディレクトリの絶対パス(登録したパス、またはその実パス) */
  dir: string;
  /** そのディレクトリのナレッジパス(単一構成では空文字、複数構成ではナレッジの名前) */
  kpath: string;
}

/**
 * 根拠の絶対パス表記を読み替える対応を作る。各ナレッジディレクトリの登録したパスと、存在すればその実パスを対応させる。
 *
 * @param bases - 登録されたナレッジ
 * @returns 絶対パスとナレッジパスの先頭の対応(登録順)
 */
export function absoluteMounts(bases: KnowledgeBases): AbsoluteMount[] {
  return bases.list().flatMap((b) => {
    const kpath = bases.toKpath(b, '');
    const out: AbsoluteMount[] = [{ dir: b.dir, kpath }];
    if (fs.existsSync(b.dir)) out.push({ dir: fs.realpathSync(b.dir), kpath });
    return out;
  });
}

export interface LinkifyResult {
  content: string;
  citations: Citation[];
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * 回答本文中のナレッジファイル参照を内部形式 `knowledge://<ナレッジパス>` のリンクに正規化し、根拠一覧を作る。
 * 前提: AI は根拠を作業ディレクトリ(ナレッジは `knowledge/` に置かれ、複数構成では `knowledge/<名前>/`)からの相対パスで Markdown リンクとして書く。
 * 相対リンクは作業ディレクトリ起点で解決し、ナレッジ外・実在しないものは表示名だけを残す。
 * 互換: `knowledge://x`、ナレッジディレクトリの絶対パス、裸の `knowledge/x` 表記も扱う。コードブロック内は変更しない。
 * また `outputs/<name>` 参照は生成ファイルのダウンロード URL に置換する。
 */
export class CitationService {
  /**
   * @param knowledge - ナレッジの読み取り(存在の確認と原本の対応付け)
   * @param absoluteMounts - 絶対パス表記を読み替える対応(`absoluteMounts` で作る)
   */
  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly absoluteMounts: AbsoluteMount[],
  ) {}

  linkify(text: string, outputs: Map<string, string> = new Map()): LinkifyResult {
    const found = new Map<string, Citation>();
    // 絶対パスのプレフィックス(末尾 /)→ ナレッジパスの先頭(複数構成では `<名前>/`)。長いものから照合する
    const mounts = new Map<string, string>();
    for (const m of this.absoluteMounts) {
      const key = m.dir.replace(/\/+$/, '') + '/';
      if (!mounts.has(key)) mounts.set(key, m.kpath ? `${m.kpath}/` : '');
    }
    const prefixes = [...mounts.keys()].sort((a, b) => b.length - a.length).concat(['knowledge://', './knowledge/', 'knowledge/']);
    const alt = prefixAlternation(prefixes);

    /**
     * `#章` を取り出す(存在確認の対象外。正規化後のリンクにそのまま残す)。
     *
     * @param raw - リンク先
     * @returns `#` より前のパスと、章の指定(`#` 付きでエンコードし直したもの。なければ空文字)
     */
    const splitAnchor = (raw: string): [string, string] => {
      const i = raw.indexOf('#');
      if (i < 0) return [raw, ''];
      const anchor = safeDecode(raw.slice(i + 1));
      return [raw.slice(0, i), anchor ? `#${encodeURIComponent(anchor)}` : ''];
    };

    /**
     * 作業ディレクトリからの相対パスを、ナレッジ内の相対パスにする。
     *
     * @param raw - 作業ディレクトリからの相対パス(デコード前)
     * @returns ナレッジパス。ナレッジの外を指していれば undefined
     */
    const fromWorkdir = (raw: string): string | undefined => {
      const norm = path.posix.normalize(safeDecode(raw));
      return norm.startsWith(KNOWLEDGE_MOUNT) ? norm.slice(KNOWLEDGE_MOUNT.length) : undefined;
    };

    /**
     * 互換形式(`knowledge://`・絶対パス・`knowledge/`)のプレフィックスを外す。
     *
     * @param raw - いずれかのプレフィックスで始まることを呼び出し側で確かめたリンク先
     * @returns ナレッジパス(絶対パスはそのナレッジのナレッジパスに読み替える)
     */
    const stripPrefix = (raw: string): string => {
      const p = prefixes.find((x) => raw.startsWith(x)) as string;
      return (mounts.get(p) ?? '') + safeDecode(raw.slice(p.length));
    };

    /**
     * ナレッジパスの存在を確かめ、根拠一覧に加える(登録されていないナレッジは実在しないものとする)。
     *
     * @param rel - ナレッジパス
     * @returns 実在すれば、正規化したナレッジパス。実在しなければ undefined
     */
    const register = (rel: string | undefined): string | undefined => {
      if (rel === undefined) return undefined;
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
      const compat = new RegExp(`^(?:${prefixAlternation(prefixes.slice(0, -2))})`);
      s = s.replace(MD_LINK, (m, bang: string, label: string, rawTarget: string) => {
        const target = rawTarget.startsWith('<') ? rawTarget.slice(1, -1).trim() : rawTarget;
        const [file, anchor] = splitAnchor(target);
        let rel: string | undefined;
        if (compat.test(target))
          rel = register(stripPrefix(file)); // knowledge:// ・絶対パス
        else if (HAS_SCHEME.test(target) || target.startsWith('/') || target.startsWith('#') || target === '') return m;
        else rel = register(fromWorkdir(file)); // 作業ディレクトリからの相対パス
        if (!rel) return bang ? m : label; // 存在しない根拠はリンクにしない
        return bang ? `![${label}](/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(rel)})` : `[${label}](knowledge://${encodeURI(rel)}${anchor})`;
      });
      // 裸のパス(バッククォート囲みも含む)
      const bare = new RegExp(`(?<![(\\[/\\w])\`?((?:${alt})${PATH_CHARS})\`?`, 'g');
      s = s.replace(bare, (m, raw: string) => {
        const trail = TRAILING.exec(raw)?.[0] ?? '';
        const core = trail ? raw.slice(0, raw.length - trail.length) : raw;
        const [file, anchor] = splitAnchor(core);
        const rel = register(stripPrefix(file));
        if (!rel) return m;
        const name = rel.split('/').pop() as string;
        return `[${name}](knowledge://${encodeURI(rel)}${anchor})${trail}`;
      });
      return s;
    };

    const parts = text.split(/(```[\s\S]*?```)/g);
    const content = parts.map((p, i) => (i % 2 === 1 ? p : processPlain(p))).join('');
    return { content, citations: [...found.values()] };
  }
}
