/**
 * 開発・E2E 用のサンプルナレッジを生成する。
 *   npx tsx scripts/generate-samples.ts <出力先ディレクトリ>
 * 出力: <dir>/knowledge/** と <dir>/originals/**
 */
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * 文字列を UTF-16BE の 16 進文字列(PDF の `<...>`)にする。
 *
 * @param text - 文字列
 * @returns 16 進文字列
 */
function utf16Hex(text: string): string {
  return Buffer.from(text, 'utf16le').swap16().toString('hex');
}

/**
 * 3 ページの PDF を生成する(外部のライブラリを使わず、PDF の構造を組み立てる)。
 * 1 ページ目: 英字(標準フォント)・日本語(埋め込みなしの CID フォント)・画像・https のリンク・3 ページ目へのリンク・危険なリンク、
 * 2 ページ目: 英字、3 ページ目: 日本語と英字。
 *
 * @returns PDF のデータ
 */
function samplePdf(): Buffer {
  const img = zlib.deflateSync(Buffer.concat(Array.from({ length: 40 * 20 }, () => Buffer.from([200, 30, 60]))));
  const text = (font: string, size: number, x: number, y: number, shown: string): string =>
    `BT /${font} ${size} Tf ${x} ${y} Td ${font === 'F2' ? `<${utf16Hex(shown)}>` : `(${shown})`} Tj ET`;
  const stream = (dict: string, data: string | Buffer): Buffer =>
    Buffer.concat([Buffer.from(`<< ${dict} /Length ${Buffer.byteLength(data)} >>\nstream\n`), Buffer.from(data), Buffer.from('\nendstream')]);
  const page1 = [
    text('F1', 24, 72, 760, 'Operations Manual'),
    text('F2', 18, 72, 720, '運用マニュアル 日次の確認'),
    text('F1', 12, 72, 690, 'https://example.com/manual'),
    text('F1', 12, 72, 660, 'Go to the contact page'),
    text('F1', 12, 72, 630, 'Unsafe link'),
    'q 200 0 0 100 72 450 cm /Im1 Do Q',
  ].join('\n');
  const objects: Array<string | Buffer> = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R /Annots [10 0 R 11 0 R 12 0 R] /Resources << /Font << /F1 8 0 R /F2 9 0 R >> /XObject << /Im1 13 0 R >> >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 7 0 R /Resources << /Font << /F1 8 0 R >> >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 14 0 R /Resources << /Font << /F1 8 0 R /F2 9 0 R >> >> >>',
    stream('', page1),
    stream('', text('F1', 24, 72, 760, 'Second page')),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5 /Encoding /UniJIS-UCS2-H /DescendantFonts [ << /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor << /Type /FontDescriptor /FontName /HeiseiKakuGo-W5 /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 /Ascent 752 /Descent -271 /CapHeight 737 /StemV 87 >> /DW 1000 >> ] >>',
    '<< /Type /Annot /Subtype /Link /Rect [72 686 240 704] /Border [0 0 0] /A << /S /URI /URI (https://example.com/manual) >> >>',
    '<< /Type /Annot /Subtype /Link /Rect [72 656 200 674] /Border [0 0 0] /Dest [5 0 R /Fit] >>',
    '<< /Type /Annot /Subtype /Link /Rect [72 626 160 644] /Border [0 0 0] /A << /S /URI /URI (javascript:alert\\(1\\)) >> >>',
    stream('/Type /XObject /Subtype /Image /Width 40 /Height 20 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode', img),
    stream('', `${text('F2', 24, 72, 760, '障害時の連絡')}\n${text('F1', 14, 72, 720, 'Contact page')}`),
  ];
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  let pos = parts[0].length;
  objects.forEach((o, i) => {
    offsets.push(pos);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o), Buffer.from('\nendobj\n')]);
    parts.push(b);
    pos += b.length;
  });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
  return Buffer.concat(parts);
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/**
 * 単色に枠を付けた小さな PNG を生成する。
 *
 * @param w - 幅(px)
 * @param h - 高さ(px)
 * @param rgb - 塗りつぶす色(赤・緑・青、各 0〜255)
 * @returns PNG のデータ
 */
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
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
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

/**
 * 列幅・行の高さ・非表示・結合・書式・画像(PNG / EMF)を含む手順書の Excel を作る(Excel の表示の再現性の確認用)。
 *
 * @param file - 書き出すファイルのパス
 */
async function illustratedWorkbook(file: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('手順');
  ws.getColumn(1).width = 20; // 140px
  ws.getColumn(2).hidden = true;
  ws.getColumn(3).width = 30; // 210px
  ws.getColumn(4).width = 10; // 70px
  ws.getCell('A1').value = '見出し';
  ws.getCell('A1').style = { font: { bold: true }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } } };
  ws.getCell('B1').value = '隠し列';
  ws.getCell('C1').value = '説明';
  ws.getCell('A2').value = '画面';
  ws.getRow(2).height = 60; // 80px
  ws.getCell('A3').value = '隠し行';
  ws.getRow(3).hidden = true;
  ws.getCell('A4').value = '手順 1';
  ws.mergeCells('A5:C6');
  ws.getCell('A5').value = '結合セル';
  ws.getCell('A5').style = { alignment: { horizontal: 'center', vertical: 'middle' }, border: { top: { style: 'thin' }, bottom: { style: 'thin' } } };
  ws.getCell('A8').value = '旧形式の図';
  // PNG は C2:D3(C 列 210 + D 列 70 = 280px、行 2 の 80px。行 3 は非表示)
  const pngId = wb.addImage({ buffer: png(140, 40, [90, 160, 90]) as unknown as ExcelJS.Buffer, extension: 'png' });
  ws.addImage(pngId, 'C2:D3');
  // EMF はブラウザで表示できない形式(exceljs は拡張子をそのまま書き出す)
  const emfId = wb.addImage({ buffer: Buffer.from('EMF sample') as unknown as ExcelJS.Buffer, extension: 'emf' as 'png' });
  ws.addImage(emfId, 'C8:C10');
  // 収まらない文字の表示(右の値のあるセルの手前まで。数値・折り返しははみ出さない)
  const long = wb.addWorksheet('長い文字');
  long.getCell('A1').value = '右が空のセルなら、この長い説明は続きのセルまで表示されます';
  long.getCell('A2').value = '右に値があるセルは、その手前で切れて表示されます';
  long.getCell('C2').value = '次の値';
  long.getCell('A3').value = 123456789012345;
  long.getCell('A4').value = '折り返しの指定があるセルは、はみ出しません';
  long.getCell('A4').alignment = { wrapText: true };
  long.getRow(4).height = 60;
  long.getCell('A5').value = '塗りのあるセル';
  long.getCell('B6').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE0B0' } };
  long.getCell('A6').value = '右のセルの色が違っても、文字は続けて表示します';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await wb.xlsx.writeFile(file);
}

/**
 * 見出しの間を十分に離す段落を作る(章へのリンクで移動することの確認用)。
 *
 * @param label - 段落の文に入れる見出しの名前
 * @param n - 段落の数
 * @returns 空行で区切った段落
 */
function filler(label: string, n = 40): string {
  return Array.from({ length: n }, (_, i) => `${label}の説明 ${i + 1}。`).join('\n\n');
}

/**
 * Word のサンプル(見出し・段落・番号付き箇条書き・表・画像)を作る。
 *
 * @param file - 書き出すファイルのパス
 */
async function wordSample(file: string): Promise<void> {
  const { Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import('docx');
  const cell = (text: string): InstanceType<typeof TableCell> =>
    new TableCell({ children: [new Paragraph(text)], width: { size: 50, type: WidthType.PERCENTAGE } });
  const doc = new Document({
    numbering: { config: [{ reference: 'steps', levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: 'left' }] }] },
    sections: [
      {
        children: [
          new Paragraph({ text: 'システム2 操作手順書', heading: HeadingLevel.TITLE }),
          new Paragraph({ text: '1. 概要', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ children: [new TextRun('本書はシステム2の画面操作を説明します。'), new TextRun({ text: '重要', bold: true })] }),
          new Paragraph({ text: 'ログインする', numbering: { reference: 'steps', level: 0 } }),
          new Paragraph({ text: 'メニューを開く', numbering: { reference: 'steps', level: 0 } }),
          new Paragraph({ text: '2. 設定値', heading: HeadingLevel.HEADING_1 }),
          new Table({
            rows: [
              new TableRow({ children: [cell('キー'), cell('値')] }),
              new TableRow({ children: [cell('timeout'), cell('30')] }),
              new TableRow({ children: [cell('retry'), cell('3')] }),
            ],
            width: { size: 100, type: WidthType.PERCENTAGE },
          }),
          new Paragraph({ text: '3. 画面', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ children: [new ImageRun({ type: 'png', data: png(200, 100, [70, 130, 200]), transformation: { width: 200, height: 100 } })] }),
        ],
      },
    ],
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, await Packer.toBuffer(doc));
}

/**
 * PowerPoint のサンプル(タイトル・図形と矢印・箇条書き・表、3 枚)を作る。
 *
 * @param file - 書き出すファイルのパス
 */
async function pptSample(file: string): Promise<void> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  const s1 = pres.addSlide();
  s1.addText('システム1 運用説明', { x: 0.8, y: 2.5, w: 11.5, h: 1.2, fontSize: 40, bold: true });
  const s2 = pres.addSlide();
  s2.addText('日次バッチの流れ', { x: 0.6, y: 0.4, w: 10, h: 0.8, fontSize: 28 });
  ['受付', '集計', '帳票出力'].forEach((t, i) => {
    s2.addText(t, {
      shape: pres.ShapeType.roundRect,
      x: 0.8 + i * 4,
      y: 2.2,
      w: 3,
      h: 1.4,
      fill: { color: ['4682C8', '8C2341', '50A05A'][i] },
      color: 'FFFFFF',
      fontSize: 20,
      align: 'center',
    });
    if (i < 2) s2.addShape(pres.ShapeType.rightArrow, { x: 3.9 + i * 4, y: 2.65, w: 0.8, h: 0.5, fill: { color: '8A817C' } });
  });
  s2.addText(
    [
      { text: '02:00 売上集計(自動)', options: { bullet: true, breakLine: true } },
      { text: '06:00 帳票出力(運用チーム)', options: { bullet: true } },
    ],
    { x: 0.8, y: 4.3, w: 10, h: 1.2, fontSize: 18 },
  );
  const s3 = pres.addSlide();
  s3.addText('設定値', { x: 0.6, y: 0.4, w: 10, h: 0.8, fontSize: 28 });
  s3.addTable(
    [
      [{ text: '項目' }, { text: '値' }],
      [{ text: 'timeout' }, { text: '30' }],
      [{ text: 'retry' }, { text: '3' }],
    ],
    { x: 0.8, y: 1.6, w: 6, fontSize: 16, border: { type: 'solid', color: '8A817C', pt: 1 } },
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, (await pres.write({ outputType: 'nodebuffer' })) as Buffer);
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
  w(
    'system1/障害対応.md',
    `# システム1 障害対応\n\n- エラーコード E100: DB 接続断。DB サービスを再起動する。\n- エラーコード E200: ディスクフル。ログを退避する。\n`,
  );
  w('system2/FAQ.md', `# システム2 FAQ\n\n## パスワードを忘れた場合\nヘルプデスク(内線 1234)へ連絡してください。\n`);
  w(
    'system2/設定値一覧.md',
    `# システム2 設定値一覧\n\n(原本 Excel から変換。原本は同名の Excel)\n\n| キー | 値 |\n|---|---|\n| timeout | 30 |\n| retry | 3 |\n`,
  );
  w(
    'system2/画面操作.md',
    `# 画面操作\n\n` +
      `- [手順へ](#手順)\n- [手順へ(エンコード済み)](#${encodeURIComponent('手順')})\n- [画面一覧へ](./画面一覧.md)\n` +
      `- [画面一覧の後半へ](./画面一覧.md#後半)\n- [存在しない章へ](./画面一覧.md#存在しない章)\n\n` +
      `## 概要\n\n${filler('概要')}\n\n## 手順\n\n手順の本文です。\n\n${filler('手順')}\n`,
  );
  w('system2/画面一覧.md', `# 画面一覧\n\n${filler('前半')}\n\n## 後半\n\n後半の本文です。\n\n${filler('後半')}\n`);
  w('manual/リリースノート.txt', 'v1.0 初版\nv1.1 不具合修正\n');
  // 原本が PDF の Markdown(フロントマターの source で原本ディレクトリの PDF を指す)
  w('manual/バックアップ手順.md', `---\nsource: manual/バックアップ手順書.pdf\n---\n\n# バックアップ手順\n\n毎週日曜にフルバックアップを取得する。\n`);
  w('manual/logo.png', png(64, 64, [220, 80, 80]));
  // テキストファイルの表示形式(CSV / TSV・コード・ログなど)
  w(
    'code/src/main.c',
    '#include <stdio.h>\n#include "config.h"\n\n/* エントリポイント */\nint main(void) {\n    printf("retry=%d\\n", RETRY_MAX);\n    return 0;\n}\n',
  );
  w('code/src/config.h', '#ifndef CONFIG_H\n#define CONFIG_H\n\n#define RETRY_MAX 3\n\n#endif\n');
  w(
    'code/Makefile',
    'CC = cc\nCFLAGS = -O2 -Wall\n\n# 実行ファイルを作る\nall: main\n\nmain: src/main.c\n\t$(CC) $(CFLAGS) -o $@ $<\n\nclean:\n\trm -f main\n',
  );
  w(
    'code/web/client.ts',
    "export interface Job {\n  id: number;\n  name: string;\n}\n\n// ジョブ一覧を取得する\nexport async function listJobs(): Promise<Job[]> {\n  const res = await fetch('/api/jobs');\n  return (await res.json()) as Job[];\n}\n",
  );
  w('code/config/app.yaml', '# アプリ設定\nserver:\n  port: 8080\n  host: "0.0.0.0"\nretry: 3\nenabled: true\n');
  w('code/config/app.json', '{\n  "server": { "port": 8080, "host": "0.0.0.0" },\n  "retry": 3,\n  "enabled": true\n}\n');
  w('code/sql/集計.sql', "-- 日次の売上集計\nSELECT shop_id, SUM(amount) AS total\nFROM sales\nWHERE sold_at >= DATE '2026-01-01'\nGROUP BY shop_id;\n");
  w('code/sql/テーブル定義.ddl', 'CREATE TABLE sales (\n  id INTEGER PRIMARY KEY,\n  shop_id INTEGER NOT NULL,\n  amount NUMERIC(10, 2)\n);\n');
  w('code/scripts/deploy.sh', '#!/bin/bash\n# 本番へ配置する\nset -e\nif [ -d dist ]; then\n  echo "deploying"\nfi\n');
  w('code/scripts/backup.ps1', '# 設定のバックアップ\nfunction Backup-Config {\n  param([string]$Path)\n  Copy-Item -Path $Path -Destination "$Path.bak"\n}\n');
  w('code/scripts/run.bat', '@echo off\nREM サービスを起動する\nset PORT=8080\necho starting on %PORT%\n');
  w('code/scripts/setup.cmd', 'REM 初期設定\nif not exist data mkdir data\necho done\n');
  w('code/settings/server.conf', '{"timeout": 30, "retry": 3}\n');
  w('code/README', 'このディレクトリはサンプルのソースコードです。\n');
  w('code/作業メモ.memo', '1. ビルドする\n2. テストする\n');
  w('code/data/店舗.csv', '店舗ID,店舗名,備考\n1,本店,"住所: 東京都千代田区1-1, 3F"\n2,支店,"営業時間:\n9時〜18時"\n3,"引用""テスト""",\n');
  w('code/data/店舗.tsv', '店舗ID\t店舗名\t地域\n1\t本店\t関東\n2\t支店\t関西\n');
  w('manual/data.bin', Buffer.from([0, 1, 2, 3]));
  w('.hidden/secret.md', '# 秘密\nこれは表示されてはいけない\n');

  // ナレッジの検索
  w(
    'code/logs/app.log',
    Array.from({ length: 300 }, (_, i) =>
      i + 1 === 250
        ? '2026-12-01 02:15:00 ERROR TimeoutError: 帳票サーバの応答なし'
        : i + 1 === 260
          ? `2026-12-01 02:20:00 DEBUG 応答の内容 ${'0123456789'.repeat(150)} 長い行の末尾`
          : `2026-12-01 02:${String(i % 60).padStart(2, '0')}:00 INFO 処理 ${i + 1}`,
    ).join('\n') + '\n',
  );
  w('code/logs/大きいログ.log', `${'x'.repeat(99)}\n`.repeat(22_000) + '大きいファイルだけの文字列\n');
  w(
    'manual/長い手順書.md',
    '# 長い手順書\n\n' +
      Array.from(
        { length: 30 },
        (_, i) => `## 手順 ${i + 1}\n\n${'作業の説明です。\n\n'.repeat(6)}${i + 1 === 25 ? '再起動の前に切替確認を行う。\n\n' : ''}`,
      ).join(''),
  );

  // XML・HTML・Word・PowerPoint
  w(
    'code/config/app.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- アプリ設定 -->\n<config>\n  <server port="8080" host="0.0.0.0"/>\n  <retry>3</retry>\n</config>\n',
  );
  w('web/css/manual.css', 'body { font-family: sans-serif; }\n.note { color: rgb(140, 35, 65); font-weight: bold; }\n');
  w('web/img/logo.png', png(120, 40, [140, 35, 65]));
  w(
    'web/docs/手順書.html',
    '<!doctype html>\n<html lang="ja"><head><meta charset="utf-8"><title>手順書</title><link rel="stylesheet" href="../css/manual.css"></head>\n<body>\n' +
      '<h1>HTML の手順書</h1>\n<p class="note">注意: 作業前にバックアップを取ること</p>\n<img id="logo" src="../img/logo.png" alt="ロゴ">\n' +
      '<img id="external" src="https://example.com/tracker.png" alt="外部">\n' +
      '<script>window.parent.__htmlXss = 1; document.body.setAttribute("data-script", "ran");</script>\n' +
      '<form action="https://example.com/post" method="post"><button id="send" type="submit">送信</button></form>\n' +
      '<p><a id="to-other" href="別ページ.html#後半">別ページの後半へ</a> / <a id="to-ext" href="https://example.com/">外部サイト</a> / <a id="to-js" href="javascript:window.parent.__htmlXss=2">危険</a></p>\n' +
      `${'<p>本文の行です。</p>\n'.repeat(60)}</body></html>\n`,
  );
  w(
    'web/docs/別ページ.html',
    `<!doctype html><html><head><meta charset="utf-8"></head><body><h1>別ページ</h1>${'<p>前半</p>'.repeat(80)}<h2 id="後半">後半</h2><p>後半の本文</p>${'<p>…</p>'.repeat(40)}</body></html>\n`,
  );
  w('office/旧形式.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
  w('office/壊れた.pptx', 'not a zip');
  w('office/運用マニュアル.pdf', samplePdf());
  w('office/形式の違う.pdf', 'not a pdf');
  w('office/破損.pdf', '%PDF-1.4\nthis is not a valid pdf body\n');
  await wordSample(path.join(k, 'office/操作手順書.docx'));
  await pptSample(path.join(k, 'office/運用説明.pptx'));
  await illustratedWorkbook(path.join(k, 'manual/図入り手順書.xlsx'));
  await workbook(path.join(k, 'manual/料金表.xlsx'), {
    料金: [
      ['プラン', '月額'],
      ['ベーシック', 1000],
      ['プロ', 3000],
    ],
  });
  await workbook(
    path.join(o, 'system1/運用手順書.xlsx'),
    {
      日次バッチ: [
        ['時刻', '処理', '担当'],
        ['02:00', '売上集計', '自動'],
        ['06:00', '帳票出力', '運用チーム'],
      ],
      改訂履歴: [
        ['版', '日付'],
        ['1.0', '2026-01-01'],
      ],
    },
    'A5:C5',
  );
  fs.mkdirSync(path.join(o, 'manual'), { recursive: true });
  fs.writeFileSync(path.join(o, 'manual/バックアップ手順書.pdf'), samplePdf());
  await workbook(path.join(o, 'archive/設定値一覧.xlsx'), {
    設定: [
      ['キー', '値'],
      ['timeout', 30],
      ['retry', 3],
    ],
  });
  console.log(`samples generated: ${out}`);
}

void main();
