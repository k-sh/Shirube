#!/usr/bin/env node
/**
 * 依存ライブラリのライセンス確認スクリプト。
 * ルート(git の hook 用)・backend / frontend / e2e の node_modules 配下の全パッケージ(開発依存を含む)を走査し、
 * 「無料かつ商用利用可能」として許可したライセンスのみであることを確認する。
 *
 *   node scripts/check-licenses.mjs            # 確認(違反があれば終了コード 1)
 *   node scripts/check-licenses.mjs --summary  # ライセンス別の件数も表示
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = ['.', 'backend', 'frontend', 'e2e'];

/** 無料・商用利用可のライセンス(SPDX ID) */
const ALLOWED = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  '0BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Unlicense',
  'Python-2.0',
  'Zlib',
  'WTFPL',
  'CC-BY-3.0',
  'CC-BY-4.0',
  // 弱いコピーレフト(ライブラリ自体を改変して配布しない限り、利用側のソース開示義務なく商用利用可)
  'MPL-2.0',
  'EPL-2.0',
]);

/** license フィールドが無い/非標準だが、配布物を確認済みのパッケージ */
const REVIEWED = {
  khroma: 'MIT(package.json に license 欄が無いが、同梱の license ファイルが MIT)',
};

/**
 * SPDX のライセンス式("A OR B"、"(A AND B)")が許可したライセンスだけで満たせるかを判定する。
 *
 * @param {string} expr - SPDX のライセンス式
 * @returns {boolean} OR はいずれか、AND はすべてが許可したライセンスなら true
 */
export function isAllowed(expr) {
  const s = expr
    .trim()
    .replace(/^\((.*)\)$/, '$1')
    .trim();
  if (/\sOR\s/i.test(s)) return s.split(/\s+OR\s+/i).some(isAllowed);
  if (/\sAND\s/i.test(s)) return s.split(/\s+AND\s+/i).every(isAllowed);
  return ALLOWED.has(s.replace(/[()]/g, '').trim());
}

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => (typeof l === 'string' ? l : l.type)).join(' OR ');
  return '';
}

/**
 * node_modules 配下の package.json を列挙する(スコープ・ネストを含む)。
 *
 * @param {string} nodeModules - node_modules ディレクトリのパス
 * @yields {string} package.json のパス
 */
function* walk(nodeModules) {
  if (!fs.existsSync(nodeModules)) return;
  for (const entry of fs.readdirSync(nodeModules, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const dir = path.join(nodeModules, entry.name);
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (entry.name.startsWith('@')) {
      for (const sub of fs.readdirSync(dir, { withFileTypes: true })) yield* pkgAt(path.join(dir, sub.name));
    } else {
      yield* pkgAt(dir);
    }
  }
}

function* pkgAt(dir) {
  const file = path.join(dir, 'package.json');
  if (fs.existsSync(file)) {
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (pkg.name && pkg.version) yield { pkg, dir };
  }
  yield* walk(path.join(dir, 'node_modules'));
}

function main() {
  const summary = process.argv.includes('--summary');
  const seen = new Map();
  const violations = [];
  const counts = new Map();
  for (const project of PROJECTS) {
    const nm = path.join(ROOT, project, 'node_modules');
    if (!fs.existsSync(nm)) {
      console.warn(`[skip] ${project}/node_modules がありません(npm install 後に実行してください)`);
      continue;
    }
    for (const { pkg, dir } of walk(nm)) {
      const key = `${pkg.name}@${pkg.version}`;
      if (seen.has(key)) continue;
      const license = licenseOf(pkg);
      seen.set(key, license);
      counts.set(license || '(なし)', (counts.get(license || '(なし)') ?? 0) + 1);
      if (REVIEWED[pkg.name]) continue;
      if (!license || !isAllowed(license)) violations.push({ key, license: license || '(なし)', dir: path.relative(ROOT, dir) });
    }
  }
  if (summary) {
    console.log('ライセンス別件数:');
    for (const [l, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${l}`);
  }
  if (violations.length) {
    console.error(`\n許可されていない/不明なライセンス: ${violations.length} 件`);
    for (const v of violations) console.error(`  ${v.key}  [${v.license}]  ${v.dir}`);
    process.exit(1);
  }
  console.log(`OK: ${seen.size} パッケージすべてが許可ライセンスです`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
