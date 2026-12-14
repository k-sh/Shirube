#!/usr/bin/env node
/**
 * カバレッジのバッジ用 JSON を作るスクリプト。
 * Jest / Vitest(istanbul)の coverage-summary.json から命令網羅率(statements)を読み、
 * shields.io の endpoint 形式(https://shields.io/badges/endpoint-badge)で書き出す。
 *
 *   node scripts/coverage-badge.mjs <coverage-summary.json> <ラベル> <出力先.json>
 *
 * 例: node scripts/coverage-badge.mjs backend/coverage/coverage-summary.json "backend coverage" badges/backend.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 網羅率(%)に応じたバッジの色を返す。
 *
 * @param pct - 網羅率(%。0〜100)
 * @returns shields.io の色の名前
 */
export function colorOf(pct) {
  if (pct >= 95) return 'brightgreen';
  if (pct >= 90) return 'green';
  if (pct >= 80) return 'yellowgreen';
  if (pct >= 70) return 'yellow';
  if (pct >= 60) return 'orange';
  return 'red';
}

/**
 * 網羅率を小数第 1 位で切り捨てて表示する(99.96% を 100% と見せないため)。
 *
 * @param pct - 網羅率(%)
 * @returns 表示する文字列(例 `99.9%`、`100%`)
 */
export function formatPct(pct) {
  const floored = Math.floor(pct * 10) / 10;
  return `${Number.isInteger(floored) ? floored.toFixed(0) : floored.toFixed(1)}%`;
}

/**
 * coverage-summary.json の内容からバッジの JSON を作る。
 *
 * @param summary - coverage-summary.json の内容
 * @param label - バッジのラベル
 * @returns shields.io の endpoint 形式の JSON
 * @throws Error 命令網羅率(0〜100 の数値)がないとき
 */
export function badgeOf(summary, label) {
  const pct = summary?.total?.statements?.pct;
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new Error('coverage-summary.json に total.statements.pct(0〜100 の数値)がありません');
  }
  return { schemaVersion: 1, label, message: formatPct(pct), color: colorOf(pct) };
}

function main(argv) {
  const [summaryPath, label, outPath] = argv;
  if (!summaryPath || !label || !outPath) {
    console.error('使い方: node scripts/coverage-badge.mjs <coverage-summary.json> <ラベル> <出力先.json>');
    return 2;
  }
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  const badge = badgeOf(summary, label);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(badge, null, 2)}\n`);
  console.log(`${label}: ${badge.message} → ${outPath}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
