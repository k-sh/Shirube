/**
 * 開発・E2E 用のサンプルナレッジを生成する。
 *   npx tsx scripts/generate-samples.ts <出力先ディレクトリ>
 * 出力: <dir>/knowledge/** と <dir>/originals/**
 */
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/** 単色+枠の小さな PNG を生成する */
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const edge = x < 4 || y < 4 || x >= w - 4 || y >= h - 4;
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = edge ? 30 : rgb[0];
      raw[o + 1] = edge ? 30 : rgb[1];
      raw[o + 2] = edge ? 30 : rgb[2];
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function workbook(file: string, sheets: Record<string, (string | number)[][]>, merge?: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    rows.forEach((r) => ws.addRow(r));
    if (merge) ws.mergeCells(merge);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await wb.xlsx.writeFile(file);
}

async function main(): Promise<void> {
  const out = path.resolve(process.argv[2] ?? 'samples');
  const k = path.join(out, 'knowledge');
  const o = path.join(out, 'originals');
  const w = (rel: string, content: string | Buffer): void => {
    const p = path.join(k, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };

  w(
    'system1/運用手順.md',
    `---\ntitle: システム1 運用手順\noriginal: system1/運用手順書.xlsx\nsheet: 2\n---\n\n# システム1 運用手順\n\n## 日次バッチ\n\n| 時刻 | 処理 | 担当 |\n|---|---|---|\n| 02:00 | 売上集計 | 自動 |\n| 06:00 | 帳票出力 | 運用チーム |\n\n## 構成図\n\n![構成図](images/構成図.png)\n\n\`\`\`mermaid\nflowchart LR\n  A[Web] --> B[API] --> C[(DB)]\n\`\`\`\n`,
  );
  w('system1/images/構成図.png', png(160, 90, [70, 130, 200]));
  w('system1/障害対応.md', `# システム1 障害対応\n\n- エラーコード E100: DB 接続断。DB サービスを再起動する。\n- エラーコード E200: ディスクフル。ログを退避する。\n`);
  w('system2/FAQ.md', `# システム2 FAQ\n\n## パスワードを忘れた場合\nヘルプデスク(内線 1234)へ連絡してください。\n`);
  w('system2/設定値一覧.md', `# システム2 設定値一覧\n\n(原本 Excel から変換。原本は同名の Excel)\n\n| キー | 値 |\n|---|---|\n| timeout | 30 |\n| retry | 3 |\n`);
  w('manual/リリースノート.txt', 'v1.0 初版\nv1.1 不具合修正\n');
  w('manual/logo.png', png(64, 64, [220, 80, 80]));
  w('manual/data.bin', Buffer.from([0, 1, 2, 3]));
  w('.hidden/secret.md', '# 秘密\nこれは表示されてはいけない\n');

  await workbook(path.join(k, 'manual/料金表.xlsx'), { 料金: [['プラン', '月額'], ['ベーシック', 1000], ['プロ', 3000]] });
  await workbook(
    path.join(o, 'system1/運用手順書.xlsx'),
    { 日次バッチ: [['時刻', '処理', '担当'], ['02:00', '売上集計', '自動'], ['06:00', '帳票出力', '運用チーム']], 改訂履歴: [['版', '日付'], ['1.0', '2026-01-01']] },
    'A5:C5',
  );
  await workbook(path.join(o, 'archive/設定値一覧.xlsx'), { 設定: [['キー', '値'], ['timeout', 30], ['retry', 3]] });
  console.log(`samples generated: ${out}`);
}

void main();
