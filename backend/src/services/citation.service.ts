import fs from 'node:fs';
import path from 'node:path';
import type { Citation } from '../repositories/message.repository';
import type { KnowledgeBases } from './knowledge-bases';
import type { KnowledgeService } from './knowledge.service';

const PATH_CHARS = '[^\\s)\\]>"\'`<|*]+';
const TRAILING = /[。、,.:;!?!?)]+$/;
/** パスの長さの上限(これより後ろは、パスの続きとして調べない) */
const PATH_MAX = 500;
/** 裸のパスの終わりの候補(拡張子と、続く章の指定)。`a.md.bak` のようにファイル名が続くところでは切らない */
const EXTENSION = /\.[A-Za-z0-9]{1,8}(?![A-Za-z0-9_-]|\.[A-Za-z0-9])(?:#[^\s)\]]*)?/g;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** 作業ディレクトリ内のナレッジの置き場所 */
const KNOWLEDGE_MOUNT = 'knowledge/';

/**
 * ナレッジパスを、Markdown のリンク先に書ける形にする(空白・かっこ・`#` なども壊れないようにする)。
 *
 * @param rel - ナレッジパス
 * @returns パーセントエンコードしたパス
 */
function encodeTarget(rel: string): string {
  return encodeURI(rel).replace(/[()#?]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * リンクの表示名の `[` `]` が対応していないとき、リンクが壊れないようにする。
 *
 * @param label - 表示名
 * @returns 対応していなければ、かっこを `\` でエスケープした表示名
 */
function safeLabel(label: string): string {
  let depth = 0;
  for (const c of label.replace(/\\./g, '')) {
    if (c === '[') depth++;
    else if (c === ']' && --depth < 0) break;
  }
  return depth === 0 ? label : label.replace(/(?<!\\)[[\]]/g, '\\$&');
}

/**
 * `](` の前から、表示名を始める `[` を探す(表示名の中の `[…]` は対応を数える)。
 *
 * @param s - 本文
 * @param close - `]` の位置
 * @param from - これより前は探さない
 * @returns `[` の位置。なければ -1
 */
function labelStart(s: string, close: number, from: number): number {
  let depth = 0;
  for (let k = close - 1; k >= from; k--) {
    if (s[k] === ']') depth++;
    else if (s[k] === '[' && depth-- === 0) return k;
  }
  const nearest = s.lastIndexOf('[', close - 1);
  return nearest >= from ? nearest : -1;
}

interface LinkTarget {
  target: string;
  /** リンクの閉じかっこの次の位置 */
  end: number;
}

/**
 * `](` の後ろから、リンク先の候補を返す。先頭は、かっこの対応で決まる通常の区切り。
 * ファイル名の空白や、対応していないかっこのために、ほかの `)` の位置も候補にする。後ろの "タイトル" は捨てる。
 *
 * @param s - 本文
 * @param start - リンク先の始まり
 * @returns 候補。リンクの形でなければ空
 */
function linkTargets(s: string, start: number): LinkTarget[] {
  const rest = s.slice(start, start + PATH_MAX * 3).split(/\n|\]\(/)[0];
  const angled = /^\s*<([^<>]*)>(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(rest);
  if (angled) return [{ target: angled[1].trim(), end: start + angled[0].length }];
  const all: LinkTarget[] = [];
  let depth = 0;
  let balanced: LinkTarget[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '(') depth++;
    if (rest[i] !== ')') continue;
    const closing = depth-- === 0 && !balanced.length;
    const body = rest.slice(0, i);
    // `'…'` はファイル名の一部かもしれないため、そのままの読み方を先にし、タイトルとして除いた読み方も候補にする
    const found = [...new Set([body.replace(/\s+"[^"]*"\s*$/, '').trim(), body.replace(/\s+'[^']*'\s*$/, '').trim()])].map((target) => ({
      target,
      end: start + i + 1,
    }));
    if (closing) balanced = found;
    else all.push(...found);
  }
  return [...balanced, ...all];
}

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
  /** そのディレクトリのナレッジパス(ナレッジの名前) */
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
 * 前提: AI は根拠を作業ディレクトリ(ナレッジは `knowledge/<名前>/` に置かれる)からの相対パスで Markdown リンクとして書く。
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

  /**
   * @param text - 回答の本文
   * @param outputs - 生成ファイルの名前と、置き換える先
   * @param base - AI を起動した場所(ナレッジの名前。`''` は `knowledge/` の中)。相対パスをここからも解決する
   * @returns 本文と根拠
   */
  linkify(text: string, outputs: Map<string, string> = new Map(), base?: string): LinkifyResult {
    const found = new Map<string, Citation>();
    // 絶対パスのプレフィックス(末尾 /)→ ナレッジパスの先頭(`<名前>/`)。長いものから照合する
    const mounts = new Map<string, string>();
    for (const m of this.absoluteMounts) {
      const key = m.dir.replace(/\/+$/, '') + '/';
      if (!mounts.has(key)) mounts.set(key, `${m.kpath}/`);
    }
    const prefixes = [...mounts.keys()].sort((a, b) => b.length - a.length).concat(['knowledge://', './knowledge/', 'knowledge/']);
    const alt = prefixAlternation(prefixes);

    /**
     * 作業ディレクトリからの相対パスを、ナレッジ内の相対パスにする。
     *
     * @param rel - 作業ディレクトリからの相対パス
     * @returns ナレッジパス。ナレッジの外を指していれば undefined
     */
    const fromWorkdir = (rel: string): string | undefined => {
      const norm = path.posix.normalize(rel);
      if (norm.startsWith(KNOWLEDGE_MOUNT)) return norm.slice(KNOWLEDGE_MOUNT.length);
      if (base === undefined || norm.startsWith('/')) return undefined;
      // 調査の場所からは、参照用に隣へ置いたナレッジを `../<名前>/` で指す
      const joined = path.posix.normalize(base ? `${base}/${norm}` : norm);
      return joined === '.' || joined === '..' || joined.startsWith('../') ? undefined : joined;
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

    // 互換形式(knowledge://・絶対パス)のリンク先
    const compat = new RegExp(`^(?:${prefixAlternation(prefixes.slice(0, -2))})`);
    const prefixed = new RegExp(`^(?:${alt})`);

    /**
     * リンク先に当たる実在のファイルを探す。`#` は、名前の一部としても章の区切りとしても読み、
     * `%XX` は、エンコードとしてもそのままの名前としても読む。
     *
     * @param target - リンク先
     * @returns ナレッジパスと章の指定(`#` 付きでエンコードし直したもの)。実在しなければ undefined
     */
    const resolve = (target: string): { rel: string; anchor: string } | undefined => {
      const cuts = [target.length];
      for (let i = target.lastIndexOf('#'); i > 0; i = target.lastIndexOf('#', i - 1)) cuts.push(i);
      // 章の指定がある書き方が普通なので、そのままの名前で無ければ、後ろの `#` から区切る
      for (const cut of cuts) {
        const file = target.slice(0, cut);
        const prefix = prefixes.find((x) => file.startsWith(x));
        for (const name of new Set([safeDecode(file), file])) {
          // 互換形式(knowledge://・絶対パス)以外は、作業ディレクトリからの相対パス(`..`・`//` は正規化する)
          const rel = register(prefix && compat.test(target) ? (mounts.get(prefix) ?? '') + name.slice(safeDecode(prefix).length) : fromWorkdir(name));
          if (rel) {
            const anchor = safeDecode(target.slice(cut + 1));
            return { rel, anchor: anchor ? `#${encodeURIComponent(anchor)}` : '' };
          }
        }
      }
      return undefined;
    };

    const processPlain = (segment: string): string => {
      let s = segment;
      // 生成ファイル参照
      for (const [name, url] of outputs) {
        // 空白や日本語を含む名前は、エンコードして書かれることもある
        const written = [...new Set([name, encodeURI(name)])].map(escapeRe).join('|');
        const ref = `(?:[^\\s()\\[\\]\`]*/)?outputs/(?:${written})`;
        // リンク/画像のターゲットは URL に置換、裸の参照はダウンロードリンクにする
        s = s.replace(new RegExp(`\\]\\(${ref}\\)`, 'g'), `](${url})`);
        s = s.replace(new RegExp(`\`?${ref}\`?`, 'g'), `[${name}](${url})`);
      }
      // 作ったリンク・元のリンク・コードは退避して、後の置き換えの対象にしない
      const kept: string[] = [];
      const keep = (v: string): string => `\uE000${kept.push(v) - 1}\uE000`;

      /**
       * 裸のパスを、ファイル名を表示名にしたリンクにする。
       *
       * @param hit - 見つかったファイル
       * @returns 退避した Markdown リンク
       */
      const bareLink = (hit: { rel: string; anchor: string }): string => {
        const name = hit.rel.split('/').pop() as string;
        return keep(`[${safeLabel(name)}](knowledge://${encodeTarget(hit.rel)}${hit.anchor})`);
      };

      /**
       * 裸のパスをリンクにする。空白などを含む名前もあるので、行の残りから、実在するいちばん長いパスを採る。
       *
       * @param text - 本文の一部
       * @returns 置き換えた本文
       */
      const linkBare = (text: string): string => {
        const start = new RegExp(`(?<![(\\[/\\w])(?=(?:${alt}))`, 'g');
        const word = new RegExp(`^(?:${alt})${PATH_CHARS}`);
        let out = '';
        let used = 0;
        for (const m of text.matchAll(start)) {
          if (m.index < used) continue;
          const rest = text.slice(m.index, m.index + PATH_MAX).split(/[\n`<>|"*\uE000]/)[0];
          const short = word.exec(rest)?.[0] ?? '';
          const candidates = new Set([short.replace(TRAILING, ''), ...[...rest.matchAll(EXTENSION)].map((x) => rest.slice(0, x.index + x[0].length))]);
          for (const c of [...candidates].sort((a, b) => b.length - a.length)) {
            const hit = c ? resolve(c) : undefined;
            // 裸のパスの章の指定は空白を含まない(後ろの文を章と読まない)
            if (!hit || /%20|%09|%E3%80%80/.test(hit.anchor)) continue;
            out += text.slice(used, m.index) + bareLink(hit);
            used = m.index + c.length;
            break;
          }
        }
        return out + text.slice(used);
      };

      // インラインコード。全体や中身がナレッジのパスならリンクにし、ほかは書き換えない
      s = s.replace(/`([^`\n]+)`/g, (m, code: string) => {
        if (!prefixed.test(code)) return keep(m);
        const whole = resolve(code);
        if (whole) return bareLink(whole);
        const linked = linkBare(code);
        return linked === code ? keep(m) : linked;
      });

      // Markdown リンク/画像 [text](target)
      let out = '';
      let done = 0;
      for (let at = s.indexOf(']('); at >= 0; at = s.indexOf('](', at + 1)) {
        const open = labelStart(s, at, done);
        const targets = open < 0 ? [] : linkTargets(s, at + 2);
        if (!targets.length) continue;
        const bang = open > done && s[open - 1] === '!';
        const from = bang ? open - 1 : open;
        const label = s.slice(open + 1, at);
        const first = targets[0];
        let link = s.slice(from, first.end);
        let end = first.end;
        const external = !compat.test(first.target) && (HAS_SCHEME.test(first.target) || /^($|[/#])/.test(first.target));
        if (!external) {
          let hit: ReturnType<typeof resolve>;
          for (const t of targets) {
            hit = resolve(t.target);
            if (hit) {
              end = t.end;
              break;
            }
          }
          if (hit) {
            link = bang
              ? `![${safeLabel(label)}](/api/knowledge/raw?root=knowledge&path=${encodeURIComponent(hit.rel).replace(/\(/g, '%28').replace(/\)/g, '%29')})`
              : `[${safeLabel(label)}](knowledge://${encodeTarget(hit.rel)}${hit.anchor})`;
          } else if (!bang && (!/\s/.test(first.target) || prefixed.test(first.target) || s[at + 2] === '<')) {
            link = label; // 存在しない根拠はリンクにしない(空白を含むだけのかっこ書きは、本文として残す)
          }
        }
        out += s.slice(done, from) + keep(link);
        done = end;
      }
      s = out + s.slice(done);

      s = linkBare(s);

      // 退避したものは入れ子になる(表示名の中のコードなど)。中にあるのは先に退避した番号だけなので、
      // 本文にもともと同じ形の文字があっても、繰り返しにならない
      const restore = (v: string, below = kept.length): string =>
        v.replace(/\uE000(\d+)\uE000/g, (m, i: string) => (Number(i) < below ? restore(kept[Number(i)], Number(i)) : m));
      return restore(s);
    };

    const parts = text.split(/(```[\s\S]*?```)/g);
    const content = parts.map((p, i) => (i % 2 === 1 ? p : processPlain(p))).join('');
    return { content, citations: [...found.values()] };
  }
}
