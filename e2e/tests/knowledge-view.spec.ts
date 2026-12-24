import { expect, test, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ask, createUser, loginUi, newChat, uniqueName, updateSettings, WORK_DIR } from './helpers';

const EXCEL = '/knowledge?path=' + encodeURIComponent('default/manual/図入り手順書.xlsx');
const OPERATION = '/knowledge?path=' + encodeURIComponent('default/system2/画面操作.md');

async function box(l: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await l.boundingBox();
  if (!b) throw new Error('要素が表示されていません');
  return b;
}

/** ブラウザの URL のフラグメント(デコード済み) */
async function fragment(page: Page): Promise<string> {
  return decodeURIComponent(new URL(page.url()).hash.slice(1));
}

async function viewerScrollTop(page: Page): Promise<number> {
  return page.getByTestId('knowledge-viewer').evaluate((el) => el.scrollTop);
}

test.describe('knowledge-view Requirement 3: Excel 表示の再現性', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.goto(EXCEL);
    await expect(page.getByTestId('viewer-title')).toHaveText('図入り手順書.xlsx');
  });

  test('3.1 画像を配置されたセルの位置と大きさで表に重ねる(2px 以内)', async ({ page }) => {
    const img = page.getByTestId('sheet-image');
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(140);
    const i = await box(img);
    // 画像は C2:D3(行 3 は非表示)
    const c2 = await box(page.locator('td[data-cell="1:2"]'));
    const d2 = await box(page.locator('td[data-cell="1:3"]'));
    expect(Math.abs(i.x - c2.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(i.y - c2.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(i.width - (c2.width + d2.width))).toBeLessThanOrEqual(2);
    expect(Math.abs(i.height - c2.height)).toBeLessThanOrEqual(2);
  });

  test('3.2 / 3.3 列幅・行の高さを反映し、非表示の行・列は表示しない', async ({ page }) => {
    const heads = page.locator('th.col-head');
    await expect(heads).toHaveText(['A', 'C', 'D', 'E']);
    const a = await box(heads.nth(0));
    const c = await box(heads.nth(1));
    expect(c.width / a.width).toBeCloseTo(210 / 140, 1);
    const row2 = await box(page.locator('td[data-cell="1:0"]'));
    expect(Math.abs(row2.height - 80)).toBeLessThanOrEqual(1);
    const table = page.locator('.sheet-table');
    await expect(table).not.toContainText('隠し行');
    await expect(table).not.toContainText('隠し列');
    await expect(page.locator('th.row-head', { hasText: /^3$/ })).toHaveCount(0);
  });

  test('3.4 / 3.5 結合セルを 1 つのセルとして表示し、太字・背景色を反映する', async ({ page }) => {
    const merged = page.locator('td[data-cell="4:0"]');
    await expect(merged).toHaveText('結合セル');
    await expect(merged).toHaveAttribute('rowspan', '2');
    await expect(merged).toHaveAttribute('colspan', '2'); // 列 B は非表示のため A・C の 2 列
    await expect(merged).toHaveCSS('text-align', 'center');
    const head = page.locator('td[data-cell="0:0"]');
    await expect(head).toHaveCSS('font-weight', '700');
    await expect(head).toHaveCSS('background-color', 'rgb(255, 255, 0)');
  });

  test('3.6 表示できない形式(EMF)の画像は枠を出し、表の表示は続く', async ({ page }) => {
    const bad = page.getByTestId('sheet-image-unsupported');
    await expect(bad).toHaveText('表示できない画像');
    const c8 = await box(page.locator('td[data-cell="7:2"]'));
    const b = await box(bad);
    expect(Math.abs(b.x - c8.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(b.y - c8.y)).toBeLessThanOrEqual(2);
    await expect(page.locator('.sheet-table')).toContainText('旧形式の図');
  });

  test('3.8 収まらない文字は、右の値のあるセルの手前まではみ出して表示する', async ({ page }) => {
    await page.getByRole('tab', { name: '長い文字' }).click();
    const cell = (at: string) => page.locator(`td[data-cell="${at}"]`);
    // 文字の表示範囲(.xl-cell)の幅が、どの列まで広がるか
    const shown = async (at: string) => (await box(cell(at).locator('.xl-cell'))).width;
    const col = (await box(cell('0:0'))).width;
    expect(await shown('0:0')).toBeGreaterThan(col * 4);
    expect(Math.abs((await shown('1:0')) - col * 2)).toBeLessThanOrEqual(2);
    // 数値・折り返しは、自分のセルの幅のまま
    expect(Math.abs((await shown('2:0')) - col)).toBeLessThanOrEqual(2);
    expect(Math.abs((await shown('3:0')) - col)).toBeLessThanOrEqual(2);
    // はみ出した部分が、右の空のセルの上に見えている
    // はみ出した文字はクリックを下のセルへ通すため、重なりを調べる間だけ当たり判定を戻す
    await page.addStyleTag({ content: '.sheet-table td.spill .xl-cell { pointer-events: auto !important; }' });
    const b = await box(cell('0:2'));
    const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [b.x + b.width / 2, b.y + b.height / 2]);
    expect(top).toContain('右が空のセルなら');
  });
});

test.describe('knowledge-view Requirement 4 / 2.10: 章への移動とエラー表示', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
  });

  test('4.1 / 4.2 / 4.6 / 4.8 同じファイル内の章へスクロールし、URL に章が残り、再読込でも同じ章を表示する', async ({ page }) => {
    await page.goto(OPERATION);
    const viewer = page.getByTestId('knowledge-viewer');
    const target = viewer.locator('h2[data-anchor="手順"]');
    await expect(target).toBeVisible();
    await expect(target).not.toBeInViewport();
    await viewer.getByRole('link', { name: '手順へ', exact: true }).click();
    await expect(target).toBeInViewport();
    expect(await fragment(page)).toBe('手順');
    expect(new URL(page.url()).pathname).toBe('/knowledge');
    await expect(page.getByTestId('viewer-title')).toHaveText('画面操作.md');

    await page.reload();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面操作.md');
    await expect(viewer.locator('h2[data-anchor="手順"]')).toBeInViewport();

    // エンコード済みの指定も同じ章
    await page.goto(OPERATION);
    await expect(viewer.locator('h2[data-anchor="手順"]')).not.toBeInViewport();
    await viewer.getByRole('link', { name: '手順へ(エンコード済み)' }).click();
    await expect(viewer.locator('h2[data-anchor="手順"]')).toBeInViewport();
    await page.goto(`${OPERATION}#${encodeURIComponent('手順')}`);
    await expect(viewer.locator('h2[data-anchor="手順"]')).toBeInViewport();
  });

  test('4.3 / 4.4 / 4.7 別ファイルは先頭、別ファイルの章はその章、存在しない章は先頭を表示する', async ({ page }) => {
    const viewer = page.getByTestId('knowledge-viewer');
    await page.goto(OPERATION);
    await viewer.getByRole('link', { name: '画面一覧の後半へ' }).click();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面一覧.md');
    await expect(viewer.locator('h2[data-anchor="後半"]')).toBeInViewport();
    expect(await fragment(page)).toBe('後半');

    await page.goto(OPERATION);
    await viewer.getByRole('link', { name: '画面一覧へ' }).click();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面一覧.md');
    await expect(viewer.locator('h1')).toBeInViewport();
    expect(await viewerScrollTop(page)).toBe(0);

    await page.goto(OPERATION);
    await viewer.getByRole('link', { name: '存在しない章へ' }).click();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面一覧.md');
    await expect(viewer.locator('h1')).toBeInViewport();
    expect(await viewerScrollTop(page)).toBe(0);
    await expect(page.getByTestId('viewer-error')).toHaveCount(0);
  });

  test('4.5 チャットの回答中の章付きの根拠リンク([x](knowledge/a.md#章))から、その章を表示する', async ({ page }) => {
    await newChat(page);
    await ask(page, '画面一覧 の 章「後半」を教えて');
    const link = page.getByTestId('message-assistant').last().locator('a.knowledge-link', { hasText: '画面一覧.md' });
    await expect(link).toHaveAttribute('data-knowledge-anchor', '後半');
    await link.click();
    await expect(page.getByTestId('viewer-title')).toHaveText('画面一覧.md');
    await expect(page.getByTestId('knowledge-viewer').locator('h2[data-anchor="後半"]')).toBeInViewport();
    expect(await fragment(page)).toBe('後半');
  });

  test('2.10 存在しないファイル・ルート外の指定では「ファイルが見つかりません」と表示する', async ({ page }) => {
    for (const p of ['default/nope/none.md', 'default/../backend/package.json']) {
      await page.goto('/knowledge?path=' + encodeURIComponent(p));
      await expect(page.getByTestId('viewer-error')).toContainText('ファイルが見つかりません');
      await expect(page.getByTestId('viewer-title')).toHaveCount(0);
    }
  });
});

const view = (p: string): string => '/knowledge?path=' + encodeURIComponent('default/' + p);

test.describe('knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
  });

  async function open(page: Page, p: string): Promise<void> {
    await page.goto(view(p));
    await expect(page.getByTestId('viewer-title')).toHaveText(p.split('/').pop() as string);
  }

  test('5.1 / 19.1 コード形式は行番号付きで色分けし、表示形式名を出す', async ({ page }) => {
    const cases: Array<[string, string, string]> = [
      ['code/src/main.c', 'C', '.hljs-meta'],
      ['code/src/config.h', 'C', '.hljs-meta'],
      ['code/Makefile', 'Makefile', '.hljs-comment'],
      ['code/web/client.ts', 'TypeScript', '.hljs-keyword'],
      ['code/config/app.yaml', 'YAML', '.hljs-attr'],
      ['code/config/app.json', 'JSON', '.hljs-attr'],
      ['code/sql/集計.sql', 'SQL', '.hljs-keyword'],
      ['code/scripts/deploy.sh', 'シェル', '.hljs-comment'],
      ['code/scripts/backup.ps1', 'PowerShell', '.hljs-comment'],
      ['code/scripts/run.bat', 'Windows バッチ', '.hljs-comment'],
      ['code/scripts/setup.cmd', 'Windows バッチ', '.hljs-comment'],
    ];
    for (const [p, label, token] of cases) {
      await open(page, p);
      await expect(page.getByTestId('viewer-format')).toHaveText(label);
      const code = page.getByTestId('text-view');
      await expect(code.locator(token).first()).toBeVisible();
      const text = (await code.textContent()) as string;
      const lines = text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length;
      await expect(page.locator('.line-numbers')).toHaveText(Array.from({ length: lines }, (_, i) => i + 1).join('\n'));
    }
    // 色はトークンの配色(キーワードは --code-accent)
    await open(page, 'code/sql/集計.sql');
    await expect(page.getByTestId('text-view').locator('.hljs-keyword').first()).toHaveCSS('color', 'rgb(229, 154, 174)');
    // 行番号と本文の行の高さがそろう
    const [nums, code] = await Promise.all([page.locator('.line-numbers').boundingBox(), page.locator('.code-lines').boundingBox()]);
    expect(Math.abs((nums?.height ?? 0) - (code?.height ?? 0))).toBeLessThanOrEqual(1);
  });

  test('5.2 / 19.4 拡張子なし・独自拡張子の読めるテキストはプレーンテキスト、読めないものはその他', async ({ page }) => {
    for (const p of ['code/README', 'code/作業メモ.memo', 'code/sql/テーブル定義.ddl']) {
      await open(page, p);
      await expect(page.getByTestId('viewer-format')).toHaveText('プレーンテキスト');
      await expect(page.getByTestId('text-view').locator('[class*=hljs-]')).toHaveCount(0);
      await expect(page.locator('.line-numbers')).toBeVisible();
    }
    await open(page, 'manual/data.bin');
    await expect(page.getByTestId('unsupported')).toBeVisible();
  });

  test('5.3 / 5.4 CSV は先頭行を見出しにした表で表示し、引用符内のカンマ・改行・"" を 1 つのセルにする。テキストに切り替えられる', async ({ page }) => {
    await open(page, 'code/data/店舗.csv');
    await expect(page.getByTestId('viewer-format')).toHaveText('CSV');
    const table = page.getByTestId('csv-table');
    await expect(table.locator('th')).toHaveText(['店舗ID', '店舗名', '備考']);
    await expect(table.locator('tbody tr')).toHaveCount(3);
    await expect(table.locator('tbody tr').nth(0).locator('td').nth(2)).toHaveText('住所: 東京都千代田区1-1, 3F');
    await expect(table.locator('tbody tr').nth(1).locator('td').nth(2)).toHaveText('営業時間:\n9時〜18時');
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(1)).toHaveText('引用"テスト"');
    await page.getByTestId('csv-mode-text').click();
    await expect(table).toHaveCount(0);
    await expect(page.getByTestId('text-view')).toContainText('"引用""テスト"""');
    await page.getByTestId('csv-mode-table').click();
    await expect(table).toBeVisible();
  });

  test('5.3 TSV はタブ区切りの表で表示する', async ({ page }) => {
    await open(page, 'code/data/店舗.tsv');
    await expect(page.getByTestId('viewer-format')).toHaveText('TSV');
    await expect(page.getByTestId('csv-table').locator('th')).toHaveText(['店舗ID', '店舗名', '地域']);
    await expect(page.getByTestId('csv-table').locator('tbody tr').nth(1).locator('td')).toHaveText(['2', '支店', '関西']);
  });

  test('19.2 / 19.3 / 19.6 管理設定の規則(独自拡張子・ディレクトリ・ファイル名)が一覧と表示に反映される', async ({ page }) => {
    await updateSettings({
      app: {
        formatRules: [
          { type: 'ext', value: 'DDL', format: 'sql' },
          { type: 'dir', value: 'default/code/settings', format: 'json' },
          { type: 'name', value: 'README', format: 'markdown' },
        ],
      },
    });
    try {
      await open(page, 'code/sql/テーブル定義.ddl');
      await expect(page.getByTestId('viewer-format')).toHaveText('SQL');
      await expect(page.getByTestId('text-view').locator('.hljs-keyword').first()).toBeVisible();
      await open(page, 'code/settings/server.conf');
      await expect(page.getByTestId('viewer-format')).toHaveText('JSON');
      await expect(page.getByTestId('text-view').locator('.hljs-attr').first()).toBeVisible();
      await open(page, 'code/README');
      await expect(page.locator('app-markdown')).toContainText('サンプルのソースコード');
      const tree = await (await page.request.get('/api/knowledge/tree?path=default%2Fcode%2Fsql')).json();
      expect(tree.entries).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'テーブル定義.ddl', kind: 'text', format: 'sql' })]));
    } finally {
      await updateSettings({ app: { formatRules: [] } });
    }
  });

  test('knowledge-qa-system 9.8 / 9.9 チャットの回答の言語名付きコードブロックを色分けし、対応外の言語はそのまま表示する', async ({ page }) => {
    await newChat(page);
    await ask(page, 'コード例を教えて');
    const answer = page.getByTestId('message-assistant').last();
    const ts = answer.locator('pre code.language-ts');
    await expect(ts.locator('.hljs-keyword').first()).toHaveText('const');
    await expect(ts).toHaveText('const retry: number = 3; // 再試行\n');
    await expect(answer.locator('pre code.language-cobol')).toHaveText('MOVE 1 TO X.\n');
    await expect(answer.locator('pre code.language-cobol [class*=hljs-]')).toHaveCount(0);
  });
});

test.describe('knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
  });

  async function open(page: Page, p: string): Promise<void> {
    await page.goto(view(p));
    await expect(page.getByTestId('viewer-title')).toHaveText(p.split('/').pop() as string);
  }

  test('5.1 XML は行番号付きで色分けする', async ({ page }) => {
    await open(page, 'code/config/app.xml');
    await expect(page.getByTestId('viewer-format')).toHaveText('XML');
    await expect(page.getByTestId('text-view').locator('.hljs-tag').first()).toBeVisible();
    await expect(page.getByTestId('text-view').locator('.hljs-comment')).toHaveText('<!-- アプリ設定 -->');
  });

  test('6.1 / 6.2 / 6.4 / 20.1 / 20.2 HTML を隔離した枠にレンダリングし、相対パスの画像・CSS を反映し、スクリプト・外部画像・フォームを止める', async ({
    page,
  }) => {
    // 外部サイトには実際には接続しない(新しいタブの確認用)
    await page.context().route('https://example.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'external' }));
    const external: string[] = [];
    page.on('response', (r) => {
      if (r.url().startsWith('https://example.com')) external.push(r.url());
    });
    await open(page, 'web/docs/手順書.html');
    await expect(page.getByTestId('viewer-format')).toHaveText('HTML');
    const frameEl = page.getByTestId('html-frame');
    await expect(frameEl).toHaveAttribute('sandbox', 'allow-same-origin');
    const frame = page.frameLocator('[data-testid=html-frame]');
    await expect(frame.locator('h1')).toHaveText('HTML の手順書');
    await expect(frame.locator('.note')).toHaveCSS('color', 'rgb(140, 35, 65)');
    await expect.poll(() => frame.locator('#logo').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(120);
    expect(await frame.locator('#external').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);
    expect(await frame.locator('body').getAttribute('data-script')).toBeNull();
    expect(await page.evaluate(() => (window as unknown as { __htmlXss?: number }).__htmlXss)).toBeUndefined();
    // 枠の高さが内容に合う(枠の中はスクロールしない)
    const [frameHeight, docHeight] = await Promise.all([
      frameEl.evaluate((f) => f.getBoundingClientRect().height),
      frame.locator('html').evaluate((h) => h.scrollHeight),
    ]);
    expect(Math.abs(frameHeight - docHeight)).toBeLessThanOrEqual(2);
    // フォームの送信・危険なリンクは何も起こさない
    await frame.locator('#send').click();
    await frame.locator('#to-js').click();
    expect(await page.evaluate(() => (window as unknown as { __htmlXss?: number }).__htmlXss)).toBeUndefined();
    await expect(page).toHaveURL(/%E6%89%8B%E9%A0%86%E6%9B%B8\.html/);
    // 外部サイトのリンクは新しいタブ
    const popup = page.waitForEvent('popup');
    await frame.locator('#to-ext').click();
    await (await popup).close();
    // ナレッジ内のリンクはナレッジ画面で別ファイルの章を開く
    await frame.locator('#to-other').click();
    await expect(page.getByTestId('viewer-title')).toHaveText('別ページ.html');
    expect(decodeURIComponent(new URL(page.url()).hash)).toBe('#後半');
    // 枠の中からの外部への通信(画像・フォーム送信)は起きていない
    expect(external).toEqual([]);
  });

  test('6.3 HTML のソースを行番号付きで色分けして表示する', async ({ page }) => {
    await open(page, 'web/docs/手順書.html');
    await page.getByTestId('html-mode-source').click();
    await expect(page.getByTestId('html-frame')).toBeHidden();
    await expect(page.getByTestId('text-view').locator('.hljs-tag').first()).toBeVisible();
    await expect(page.getByTestId('text-view')).toContainText('<script>');
    await page.getByTestId('html-mode-view').click();
    await expect(page.getByTestId('html-frame')).toBeVisible();
  });

  test('20.1 HTML の配信口はスクリプトを止めるヘッダを付け、直接開いてもスクリプトは動かない', async ({ page }) => {
    const res = await page.request.get('/api/knowledge/html/knowledge/default/web/docs/' + encodeURIComponent('手順書.html'));
    expect(res.headers()['content-security-policy']).toContain("sandbox allow-same-origin; default-src 'none'");
    await page.goto('/api/knowledge/html/knowledge/default/web/docs/' + encodeURIComponent('手順書.html'));
    expect(await page.locator('body').getAttribute('data-script')).toBeNull();
  });

  test('7.1 / 7.3 / 7.6 Word をページの体裁で表示し、見出し・表・画像を反映して横にはみ出さない', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await open(page, 'office/操作手順書.docx');
    await expect(page.getByTestId('viewer-format')).toHaveText('Word');
    const docx = page.getByTestId('office-view');
    await expect(docx.locator('section.docx').first()).toBeVisible();
    await expect(docx).toContainText('システム2 操作手順書');
    await expect(docx.locator('table td').filter({ hasText: 'timeout' })).toBeVisible();
    await expect
      .poll(() =>
        docx
          .locator('img')
          .first()
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(200);
    const [viewerWidth, scrollWidth] = await page.getByTestId('knowledge-viewer').evaluate((v) => [v.clientWidth, v.scrollWidth]);
    expect(scrollWidth).toBeLessThanOrEqual(viewerWidth);
  });

  test('7.2 / 7.3 / 7.6 PowerPoint のスライドを順に並べ、番号・図形・表を表示して横にはみ出さない', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await open(page, 'office/運用説明.pptx');
    await expect(page.getByTestId('viewer-format')).toHaveText('PowerPoint');
    const deck = page.getByTestId('office-view');
    await expect(deck.locator('.slide-number')).toHaveText(['1', '2', '3']);
    await expect(deck).toContainText('システム1 運用説明');
    await expect(deck).toContainText('帳票出力');
    await expect(deck).toContainText('retry');
    const [viewerWidth, scrollWidth] = await page.getByTestId('knowledge-viewer').evaluate((v) => [v.clientWidth, v.scrollWidth]);
    expect(scrollWidth).toBeLessThanOrEqual(viewerWidth);
  });

  test('2.6 / 7.5 旧形式・壊れたファイルは表示できない旨とダウンロードを案内する', async ({ page }) => {
    await open(page, 'office/旧形式.doc');
    await expect(page.getByTestId('office-error')).toContainText('旧形式');
    await expect(page.getByTestId('viewer-download')).toBeVisible();
    await open(page, 'office/壊れた.pptx');
    await expect(page.getByTestId('office-error')).toContainText('壊れている');
  });
});

test.describe('knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
  });

  async function openPdf(page: Page, name: string): Promise<void> {
    await page.goto('/knowledge?path=' + encodeURIComponent(`default/office/${name}`));
    await expect(page.getByTestId('viewer-title')).toHaveText(name);
  }

  test('10.1 / 10.8 ページの枠を縦に並べて「n / 総数」を付け、種類名を出す', async ({ page }) => {
    await openPdf(page, '運用マニュアル.pdf');
    await expect(page.getByTestId('viewer-format')).toHaveText('PDF');
    const frames = page.locator('.pdf-page');
    await expect(frames).toHaveCount(3);
    await expect(frames.locator('.page-number')).toHaveText(['1 / 3', '2 / 3', '3 / 3']);
    // 最初のページは見えるので描かれる
    await expect(frames.first().locator('canvas')).toBeVisible();
    const [a, b] = [await box(frames.nth(0)), await box(frames.nth(1))];
    expect(b.y).toBeGreaterThan(a.y + a.height - 1);
  });

  test('10.2 / 10.3 表示領域の幅に合わせて縮小し、画像と文字(英字・日本語)を描いて文字を選択できる', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    await openPdf(page, '運用マニュアル.pdf');
    const first = page.locator('.pdf-page').first();
    await expect(first.locator('canvas')).toBeVisible();
    const [viewerWidth, scrollWidth] = await page.getByTestId('knowledge-viewer').evaluate((v) => [v.clientWidth, v.scrollWidth]);
    expect(scrollWidth).toBeLessThanOrEqual(viewerWidth);
    const frame = await box(first);
    expect(frame.width).toBeLessThanOrEqual(viewerWidth);
    // 実寸(A4 の幅 595pt = 793px)より大きくはしない
    expect(frame.width).toBeLessThanOrEqual(595 * (96 / 72) + 1);
    // 画像(赤)が描かれている
    await expect
      .poll(() =>
        first.locator('canvas').evaluate((c: HTMLCanvasElement) => {
          const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data;
          if (!d) return 0;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 80 && d[i + 2] < 100) n++;
          return n;
        }),
      )
      .toBeGreaterThan(1000);
    // 文字の層に英字と日本語がある
    const layer = first.locator('.textLayer');
    await expect(layer).toContainText('Operations Manual');
    await expect(layer).toContainText('運用マニュアル 日次の確認');
    // 文字の層の位置が、ページの倍率(CSS の px / pt)と合っている(左端 72pt)
    const scale = frame.width / 595;
    const span = await box(layer.locator('span', { hasText: 'Operations Manual' }).first());
    expect(Math.abs(span.x - (frame.x + 72 * scale))).toBeLessThanOrEqual(4);
    // 上端は 760pt の行(上から 842 - 760 = 82pt。24pt の文字の上端はその少し上)
    expect(span.y - frame.y).toBeGreaterThan(40 * scale);
    expect(span.y - frame.y).toBeLessThan(90 * scale);
    // 選択してコピーできる
    await layer.locator('span', { hasText: 'Operations Manual' }).first().dblclick();
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? '')).not.toBe('');
  });

  test('10.5 リンク: https は新しいタブ、文書内は 3 ページ目へスクロール、危険なものは置かない', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    await openPdf(page, '運用マニュアル.pdf');
    const links = page.locator('.pdf-page').first().locator('a.pdf-link');
    await expect(links).toHaveCount(2);
    const web = links.filter({ has: page.locator(':scope[href^="https://"]') });
    await expect(web).toHaveAttribute('href', 'https://example.com/manual');
    await expect(web).toHaveAttribute('target', '_blank');
    await expect(web).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(page.locator('.pdf-page a[href^="javascript"]')).toHaveCount(0);
    const before = await viewerScrollTop(page);
    await links.filter({ hasNot: page.locator(':scope[href^="https://"]') }).click();
    const third = page.locator('.pdf-page').nth(2);
    await expect(third).toBeInViewport();
    await expect.poll(() => viewerScrollTop(page)).toBeGreaterThan(before);
    await expect(third.locator('.textLayer')).toContainText('障害時の連絡');
  });

  test('10.7 表示できない PDF は理由とダウンロードを案内する', async ({ page }) => {
    await openPdf(page, '形式の違う.pdf');
    await expect(page.getByTestId('pdf-error')).toContainText('壊れている');
    await expect(page.getByTestId('viewer-download')).toBeVisible();
    await expect(page.locator('.pdf-page')).toHaveCount(0);
    await openPdf(page, '破損.pdf');
    await expect(page.getByTestId('pdf-error')).toContainText('表示できませんでした');
    await expect(page.getByTestId('viewer-download')).toBeVisible();
  });

  test('42.3 / 42.5 描画に要るファイルはアプリから配信され、外部へは通信しない', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('http://127.0.0.1')) external.push(r.url());
    });
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    await openPdf(page, '運用マニュアル.pdf');
    await expect(page.locator('.pdf-page').first().locator('.textLayer')).toContainText('運用マニュアル');
    expect(external).toEqual([]);
    expect(violations).toEqual([]);
    const res = await page.request.get('/pdfjs/pdf.worker.min.mjs');
    expect(res.status()).toBe(200);
    expect((await page.request.get('/pdfjs/cmaps/UniJIS-UCS2-H.bcmap')).status()).toBe(200);
  });

  test('42.6 ファイル名の検索には出て、全文検索では中身を読まない', async ({ page }) => {
    await page.goto('/knowledge');
    const run = async (mode: 'name' | 'content', q: string): Promise<void> => {
      await page.getByTestId(`search-mode-${mode}`).click();
      await page.getByTestId('search-q').fill(q);
      await page.getByTestId('search-q').press('Enter');
      await expect(page.getByTestId('search-searching')).toHaveCount(0);
    };
    await run('name', 'マニュアル');
    await expect(page.getByTestId('search-file').filter({ hasText: '運用マニュアル.pdf' })).toBeVisible();
    await run('content', 'Operations Manual');
    await expect(page.getByTestId('search-empty')).toBeVisible();
  });
});

test.describe('knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索', () => {
  interface Options {
    mode?: 'content' | 'name';
    regex?: boolean;
    caseSensitive?: boolean;
    dir?: string;
    dirRegex?: boolean;
  }

  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.goto('/knowledge');
    await expect(page.getByTestId('tree-dir').first()).toBeVisible();
  });

  /** 検索欄に入力して Enter で検索する */
  async function search(page: Page, q: string, o: Options = {}): Promise<void> {
    await page.getByTestId(o.mode === 'name' ? 'search-mode-name' : 'search-mode-content').click();
    await page.getByTestId('search-regex').setChecked(!!o.regex);
    await page.getByTestId('search-case').setChecked(!!o.caseSensitive);
    await page.getByTestId('search-dir').fill(o.dir ?? '');
    await page.getByTestId('search-dir-regex').setChecked(!!o.dirRegex);
    await page.getByTestId('search-q').fill(q);
    await page.getByTestId('search-q').press('Enter');
    await expect(page.getByTestId('search-searching')).toHaveCount(0);
  }

  const files = (page: Page): Locator => page.getByTestId('search-file');

  test('8.1 / 8.2 / 8.5 / 21.3 全文検索はテキスト系のファイルだけから一致した行を返し、一致部分を強調する', async ({ page }) => {
    await search(page, 'E100');
    await expect(page.getByTestId('search-count')).toBeVisible();
    // ツリーの代わりに結果を表示する
    await expect(page.getByTestId('tree-dir').first()).toBeHidden();
    const hit = files(page).filter({ hasText: 'system1/障害対応.md' });
    await expect(hit).toBeVisible();
    const line = page.getByTestId('search-line').filter({ hasText: 'エラーコード' }).first();
    await expect(line.locator('.search-line-no')).toHaveText('3');
    await expect(line.locator('mark')).toHaveText('E100');
    // 画像・Excel・Word・PowerPoint・バイナリは全文検索の対象外
    for (const text of await files(page).allTextContents()) {
      expect(text).not.toMatch(/\.(png|xlsx|xls|docx|doc|pptx|ppt|bin)/);
    }
  });

  test('21.4 / 8.9 正規表現・大文字小文字の区別、0 件の表示', async ({ page }) => {
    await search(page, 'e\\d{3}:', { regex: true });
    await expect(files(page).filter({ hasText: 'system1/障害対応.md' })).toBeVisible();
    await expect(page.getByTestId('search-line').locator('mark').first()).toHaveText('E100:');
    await search(page, 'e100', { caseSensitive: true });
    await expect(page.getByTestId('search-empty')).toHaveText('見つかりませんでした');
    // `+` などの記号も検索語として送られる
    await search(page, 'Timeout\\w+:', { regex: true });
    await expect(files(page)).toHaveText([/code\/logs\/app\.log/]);
  });

  test('8.1 / 21.5 ディレクトリの絞り込み(部分一致・正規表現、上位のいずれかが一致)', async ({ page }) => {
    await search(page, 'retry', { dir: 'config' });
    await expect(files(page)).toHaveText([/code\/config\/app\.json/, /code\/config\/app\.xml/, /code\/config\/app\.yaml/]);
    await search(page, 'retry', { dir: '^code/(src|settings)$', dirRegex: true });
    await expect(files(page)).toHaveText([/code\/settings\/server\.conf/, /code\/src\/config\.h/, /code\/src\/main\.c/]);
    await search(page, 'retry', { dir: '^code$', dirRegex: true });
    await expect(page.getByTestId('search-count')).toContainText('6 ファイル');
  });

  test('8.4 / 21.2 ファイル名検索は名前の一致部分とディレクトリを表示する(種類を問わない)', async ({ page }) => {
    await search(page, '手順', { mode: 'name' });
    const names = files(page);
    await expect(names.filter({ hasText: '運用手順.md' })).toBeVisible();
    await expect(names.filter({ hasText: '操作手順書.docx' })).toBeVisible();
    const html = names.filter({ hasText: '手順書.html' });
    await expect(html.locator('mark')).toHaveText('手順');
    await expect(html.locator('.search-path')).toHaveText('default/web/docs');
    await expect(page.getByTestId('search-line')).toHaveCount(0);
  });

  test('8.7 一致した行を押すと、コードはその行を強調して表示位置まで移動する', async ({ page }) => {
    await search(page, 'TimeoutError');
    await page.getByTestId('search-line').first().click();
    await expect(page).toHaveURL(/line=250/);
    await expect(page.getByTestId('viewer-title')).toHaveText('app.log');
    const hit = page.getByTestId('line-hit');
    await expect(hit).toHaveAttribute('data-line', '250');
    await expect(hit).toBeInViewport();
    // 帯が 250 行目の本文と重なる
    const codeBox = await box(page.locator('.code-lines'));
    const hitBox = await box(hit);
    expect(Math.abs(hitBox.y - (codeBox.y + 16 + hitBox.height * 249))).toBeLessThanOrEqual(2);
  });

  test('8.7 同じ行を選び直すと、スクロールした後でももう一度その行へ移動する', async ({ page }) => {
    await search(page, 'TimeoutError');
    const line = page.getByTestId('search-line').first();
    await line.click();
    const hit = page.getByTestId('line-hit');
    await expect(hit).toBeInViewport();
    await page.locator('.text-view').evaluate((e) => (e.scrollTop = 0));
    await expect(hit).not.toBeInViewport();
    await line.click();
    await expect(hit).toBeInViewport();
  });

  test('8.7 CSV を「表」に切り替えた後に同じ行を選び直すと、テキストに戻してその行へ移動する', async ({ page }) => {
    await search(page, '本店', { dir: 'code/data' });
    const line = page.getByTestId('search-line').filter({ hasText: '住所' }).first();
    await line.click();
    await expect(page.getByTestId('viewer-title')).toHaveText('店舗.csv');
    await expect(page.getByTestId('line-hit')).toHaveAttribute('data-line', '2');
    await page.getByTestId('csv-mode-table').click();
    await expect(page.getByTestId('line-hit')).toHaveCount(0);
    await line.click();
    await expect(page.getByTestId('csv-mode-text')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('line-hit')).toBeInViewport();
  });

  test('8.7 長い行の帯は、横にスクロールしても行に付いて動く', async ({ page }) => {
    await search(page, '長い行の末尾');
    await page.getByTestId('search-line').first().click();
    const hit = page.getByTestId('line-hit');
    await expect(hit).toHaveAttribute('data-line', '260');
    const view = page.locator('.text-view');
    await view.evaluate((e) => (e.scrollLeft = e.scrollWidth));
    const viewBox = await box(view);
    const hitBox = await box(hit);
    // 右端までスクロールしても、帯は見えている範囲の右端まで続く
    expect(hitBox.x + hitBox.width).toBeGreaterThanOrEqual(viewBox.x + viewBox.width - 20);
    expect(hitBox.x).toBeLessThan(viewBox.x + viewBox.width);
  });

  test('8.7 Markdown は一致した行の直前の見出しまで移動する', async ({ page }) => {
    await search(page, '切替確認');
    await page.getByTestId('search-line').first().click();
    await expect(page.getByTestId('viewer-title')).toHaveText('長い手順書.md');
    const heading = page.getByRole('heading', { name: '手順 25', exact: true });
    await expect(heading).toBeInViewport();
    await expect.poll(async () => (await box(heading)).y - (await box(page.getByTestId('knowledge-viewer'))).y).toBeLessThan(60);
  });

  test('8.6 / 8.3 ファイルを開いても結果は残り、クリアで開いていた状態のツリーに戻る', async ({ page }) => {
    await page.getByTestId('tree-dir').filter({ hasText: 'system2' }).click();
    await expect(page.getByTestId('tree-file').filter({ hasText: 'FAQ.md' })).toBeVisible();
    await search(page, 'E100');
    await files(page).filter({ hasText: 'system1/障害対応.md' }).click();
    await expect(page.getByTestId('viewer-title')).toHaveText('障害対応.md');
    await expect(files(page).filter({ hasText: 'system1/障害対応.md' })).toHaveClass(/active/);
    await page.getByTestId('search-clear').click();
    await expect(page.getByTestId('search-results')).toHaveCount(0);
    await expect(page.getByTestId('tree-file').filter({ hasText: 'FAQ.md' })).toBeVisible();
    // 入力した条件は残る
    await expect(page.getByTestId('search-q')).toHaveValue('E100');
  });

  test('8.8 / 21.8 サイズの上限を超えるファイルは検索せず、その数を表示する', async ({ page }) => {
    await search(page, '大きいファイルだけの文字列');
    await expect(page.getByTestId('search-empty')).toBeVisible();
    await expect(page.getByTestId('search-skipped')).toContainText('1 ファイルは検索していません');
  });

  test('21 / knowledge-qa-system 15 隠しファイルとナレッジ外を指すリンクの中身は検索されない', async ({ page }) => {
    for (const q of ['表示されてはいけない', 'Spec-Driven Development']) {
      await search(page, q);
      await expect(page.getByTestId('search-empty')).toBeVisible();
    }
    await search(page, 'package.json|CLAUDE|escape', { mode: 'name', regex: true });
    await expect(page.getByTestId('search-empty')).toBeVisible();
  });

  test('8.10 / 21.6 正規表現の誤りは誤りのある欄の近くに表示する', async ({ page }) => {
    await search(page, '(', { regex: true });
    await expect(page.getByTestId('search-q-error')).toContainText('正規表現が正しくありません');
    await expect(page.getByTestId('search-q')).toHaveAttribute('aria-invalid', 'true');
    // ツリーはそのまま
    await expect(page.getByTestId('tree-dir').first()).toBeVisible();
    await search(page, 'a', { dir: '[', dirRegex: true });
    await expect(page.getByTestId('search-q-error')).toHaveCount(0);
    await expect(page.getByTestId('search-dir-error')).toContainText('正規表現が正しくありません');
  });
});

test.describe('knowledge-view Requirement 11: ツリーの読み直し', () => {
  test('11.1〜11.6 裏で増えたファイルは読み直すと開いたディレクトリに出て、消えたファイルは外れる。開いているファイルと URL は変わらない', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.goto(OPERATION);
    await expect(page.getByTestId('viewer-title')).toHaveText('画面操作.md');
    const name = `${uniqueName('reload-')}.md`;
    const file = path.join(WORK_DIR, 'samples', 'knowledge', 'system2', name);
    const added = page.getByTestId('tree-file').filter({ hasText: name });
    const reload = page.getByTestId('tree-reload');
    await expect(reload).toHaveAccessibleName('一覧を読み直す');
    const url = page.url();
    try {
      fs.writeFileSync(file, '# 読み直しの確認\n');
      await expect(added).toHaveCount(0);
      await reload.click();
      await expect(added).toBeVisible();
      await expect(page.getByTestId('tree-announce')).toHaveText('一覧を読み直しました');
      // 開いていたファイル・強調・URL はそのまま
      await expect(page.getByTestId('viewer-title')).toHaveText('画面操作.md');
      await expect(page.locator('[data-testid=tree-file].active')).toHaveText(/画面操作\.md/);
      expect(page.url()).toBe(url);
      await expect(reload).toBeEnabled();
    } finally {
      fs.rmSync(file, { force: true });
    }
    await reload.click();
    await expect(added).toHaveCount(0);
    await expect(page.getByTestId('tree-file').filter({ hasText: 'FAQ.md' })).toBeVisible();
  });
});

test.describe('knowledge-view Requirement 12: サイドバーの開閉', () => {
  test('12.2〜12.4 / 12.6 / 12.7 閉じるとファイルの表示が広がり PDF も広がった幅に合わせる。開くと検索とツリーは閉じる前のまま、URL は変わらない', async ({
    page,
  }) => {
    // PDF は枠の幅に合わせて縮むが原寸より大きくはしないので、狭い画面で、サイドバーの分だけ縮んでいる状態から始める
    await page.setViewportSize({ width: 1000, height: 800 });
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.goto('/knowledge?path=' + encodeURIComponent('default/office/運用マニュアル.pdf'));
    await expect(page.getByTestId('viewer-title')).toHaveText('運用マニュアル.pdf');
    const url = page.url();
    const viewer = page.getByTestId('knowledge-viewer');
    const pdfPage = page.locator('.pdf-page').first();
    await expect(pdfPage).toBeVisible();
    await page.getByTestId('search-q').fill('残る語');
    const viewerWidth = (await box(viewer)).width;
    const pageWidth = (await box(pdfPage)).width;
    await page.getByTestId('sidebar-close').click();
    await expect(page.getByTestId('sidebar-open')).toBeFocused();
    await expect(page.getByTestId('search-q')).toBeHidden();
    expect((await box(viewer)).width).toBeGreaterThan(viewerWidth);
    await expect.poll(async () => (await box(pdfPage)).width).toBeGreaterThan(pageWidth);
    expect(page.url()).toBe(url);
    // 再読み込みしても閉じたまま
    await page.reload();
    await expect(page.getByTestId('sidebar-open')).toBeVisible();
    await expect(page.getByTestId('search-q')).toBeHidden();
    await page.getByTestId('sidebar-open').click();
    await expect(page.getByTestId('sidebar-close')).toBeFocused();
    await expect(page.getByTestId('search-q')).toBeVisible();
    await expect(page.locator('[data-testid=tree-file].active')).toHaveText(/運用マニュアル\.pdf/);
    expect(page.url()).toBe(url);
  });
});

test.describe('knowledge-view Requirement 13: Excel 表示の改善', () => {
  const file = path.resolve(__dirname, '..', '.work', 'samples', 'knowledge', 'manual', '表示の確認.xlsx');

  test.beforeAll(async () => {
    const req = createRequire(path.resolve(__dirname, '..', '..', 'backend', 'package.json'));
    const ExcelJS = req('exceljs');
    const JSZip = req('jszip');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('手順');
    ws.columns = Array.from({ length: 56 }, () => ({ width: 14 }));
    ws.getCell('A1').value = '範囲の外';
    ws.getCell('B2').value = '運用手順書';
    ws.getCell('B2').font = { size: 18, bold: true };
    for (const c of ['B2', 'C2', 'D2', 'E2']) ws.getCell(c).alignment = { horizontal: 'centerContinuous', vertical: 'middle' };
    ['区分', '内容', '担当', '件数'].forEach((v, i) => (ws.getCell(3, 2 + i).value = v));
    ws.getCell('B4').value = '確認';
    ws.getCell('C4').value = { richText: [{ text: 'ログを' }, { text: '必ず', font: { bold: true, color: { argb: 'FFC00000' } } }, { text: '見る' }] };
    ws.getCell('D4').value = '旧担当';
    ws.getCell('D4').font = { strike: true };
    ws.getCell('E4').value = 10;
    ws.getCell('B5').value = '復旧';
    ws.getCell('C5').value = '再起動';
    ws.getCell('E5').value = 40;
    ws.getCell('BA4').value = 'AXより右';
    ws.addConditionalFormatting({
      ref: 'E4:E5',
      rules: [
        {
          type: 'dataBar',
          cfvo: [
            { type: 'num', value: 0 },
            { type: 'num', value: 50 },
          ],
          color: { argb: 'FF5B9BD5' },
          priority: 1,
        },
      ],
    });
    ws.addConditionalFormatting({
      ref: 'B5:B5',
      rules: [
        { type: 'expression', formulae: ['$B5="復旧"'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFF2CC' } } }, priority: 2 },
      ],
    });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    ws.addImage(wb.addImage({ buffer: png, extension: 'png' }), 'B14:B15');
    ws.pageSetup.printArea = 'B2:BA30';
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
    const pos = (col: number, row: number): string => `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
    const shape = (from: [number, number], to: [number, number], geom: string, fill: string, text: string, ln = ''): string =>
      `<xdr:twoCellAnchor><xdr:from>${pos(...from)}</xdr:from><xdr:to>${pos(...to)}</xdr:to><xdr:sp><xdr:nvSpPr><xdr:cNvPr id="9" name="s"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="2F5597"/></a:solidFill>${ln}</a:ln></xdr:spPr><xdr:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:t>${text}</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`;
    const shapes = [
      shape([1, 6], [2, 9], 'roundRect', 'DAE3F3', '受付'),
      shape([2, 7], [3, 8], 'line', 'FFFFFF', '', '<a:tailEnd type="triangle"/>'),
      shape([3, 6], [4, 9], 'ellipse', 'E2F0D9', '対応'),
      `<xdr:twoCellAnchor><xdr:from>${pos(1, 10)}</xdr:from><xdr:to>${pos(3, 13)}</xdr:to><xdr:graphicFrame><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`,
    ].join('');
    const drawing = 'xl/drawings/drawing1.xml';
    zip.file(drawing, (await zip.file(drawing).async('string')).replace('</xdr:wsDr>', `${shapes}</xdr:wsDr>`));
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
  });
  test.afterAll(() => fs.rmSync(file, { force: true }));

  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.goto('/knowledge?path=' + encodeURIComponent('default/manual/表示の確認.xlsx'));
    await expect(page.getByTestId('sheet-grid')).toBeVisible();
  });

  const cell = (page: Page, ref: [number, number]) => page.locator(`td[data-cell="${ref[0]}:${ref[1]}"]`);

  test('13.1・13.3・13.6・13.7・13.9 印刷範囲、図形、書式、条件付き書式を表示する', async ({ page }) => {
    await expect(page.locator('th.col-head').first()).toHaveText('B');
    await expect(page.locator('th.col-head').last()).toHaveText('BA');
    await expect(page.locator('th.row-head').first()).toHaveText('2');
    await expect(page.locator('.sheet-table')).not.toContainText('範囲の外');
    await expect(page.locator('.sheet-table')).toContainText('AXより右');
    await expect(page.getByTestId('sheet-shape')).toHaveCount(3);
    await expect(page.getByTestId('sheet-object')).toHaveText('表示できないグラフ');
    await expect(page.getByTestId('sheet-image')).toHaveCount(1);
    await expect(cell(page, [2, 1]).locator('b', { hasText: '必ず' })).toHaveCSS('color', 'rgb(192, 0, 0)');
    await expect(cell(page, [2, 2])).toHaveCSS('text-decoration-line', 'line-through');
    await expect(cell(page, [3, 0])).toHaveCSS('background-color', 'rgb(255, 242, 204)');
    await expect(cell(page, [2, 3]).locator('.xl-bar')).toBeVisible();
    // 選択範囲内で中央: 4 列分の中央に表示する
    const title = (await cell(page, [0, 0]).locator('span').boundingBox())!;
    const left = (await cell(page, [0, 0]).boundingBox())!;
    const right = (await cell(page, [0, 3]).boundingBox())!;
    expect(Math.abs(title.x + title.width / 2 - (left.x + right.x + right.width) / 2)).toBeLessThanOrEqual(3);
    await page.screenshot({ path: test.info().outputPath('excel.png') });
  });

  test('13.4・13.5 マウスとキーボードでセルを選び、コピーする', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const address = page.getByTestId('sheet-address');
    await expect(address).toHaveText('B2');
    await cell(page, [1, 0]).click();
    await expect(address).toHaveText('B3');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(address).toHaveText('C4');
    await page.keyboard.press('Enter');
    await expect(address).toHaveText('C5');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('Tab');
    await expect(address).toHaveText('D4');
    // ドラッグで範囲
    await cell(page, [1, 0]).hover();
    await page.mouse.down();
    await cell(page, [2, 1]).hover();
    await page.mouse.up();
    const box = (await page.getByTestId('sheet-selection').boundingBox())!;
    const from = (await cell(page, [1, 0]).boundingBox())!;
    const to = (await cell(page, [2, 1]).boundingBox())!;
    expect(Math.abs(box.width - (to.x + to.width - from.x))).toBeLessThanOrEqual(3);
    expect(Math.abs(box.height - (to.y + to.height - from.y))).toBeLessThanOrEqual(3);
    await page.screenshot({ path: test.info().outputPath('selection.png') });
    await page.keyboard.press('ControlOrMeta+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('区分\t内容\n確認\tログを必ず見る');
    // Shift+矢印で広げる
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ControlOrMeta+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('区分\t内容\t担当\n確認\tログを必ず見る\t旧担当');
    // 図形の上のクリックは、下のセルを選ぶ
    const shape = (await page.getByTestId('sheet-shape').first().boundingBox())!;
    await page.mouse.click(shape.x + shape.width / 2, shape.y + shape.height / 2);
    await expect(address).toHaveText('B8');
    await page.locator('th.col-head', { hasText: /^C$/ }).click();
    await expect(address).toHaveText('C2');
    // 右クリックのメニューとボタンでもコピーできる
    await cell(page, [1, 0]).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'コピー' }).click();
    await expect(page.getByTestId('sheet-copied')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('区分');
    await cell(page, [1, 1]).click();
    await page.getByTestId('sheet-copy').click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('内容');
  });

  test('13.4 右の空のセルへはみ出した文字の上を押すと、下にあるセルを選ぶ', async ({ page }) => {
    const spill = page.locator('td.spill .xl-cell span').first();
    const own = page.locator('td.spill').first();
    const text = (await spill.boundingBox())!;
    const box = (await own.boundingBox())!;
    expect(text.x + text.width).toBeGreaterThan(box.x + box.width);
    await page.mouse.click(box.x + box.width + 2, text.y + text.height / 2);
    // 選択の枠が描き直されるのを待つ
    await expect.poll(async () => Math.abs((await page.getByTestId('sheet-selection').boundingBox())!.x - (box.x + box.width))).toBeLessThanOrEqual(3);
  });

  test('13.10 シート内を検索して、一致したセルを選ぶ', async ({ page }) => {
    await cell(page, [1, 0]).click();
    await page.keyboard.press('ControlOrMeta+f');
    const search = page.getByTestId('sheet-search');
    await expect(search).toBeFocused();
    await search.fill('axより');
    await expect(page.getByTestId('sheet-address')).toHaveText('BA4');
    await expect(page.getByTestId('sheet-matches')).toHaveText('1 / 1 件');
    await expect(page.getByTestId('sheet-selection')).toBeInViewport();
    await search.fill('ない言葉');
    await expect(page.getByTestId('sheet-matches')).toHaveText('見つかりません');
  });
});

test.describe('knowledge-view Requirement 13: Excel のグラフと SmartArt', () => {
  const file = path.resolve(__dirname, '..', '.work', 'samples', 'knowledge', 'manual', 'グラフの確認.xlsx');

  test.beforeAll(async () => {
    const req = createRequire(path.resolve(__dirname, '..', '..', 'backend', 'package.json'));
    const ExcelJS = req('exceljs');
    const JSZip = req('jszip');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('集計');
    ws.columns = Array.from({ length: 14 }, () => ({ width: 10 }));
    ws.getCell('A1').value = '対応の集計';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    ws.addImage(wb.addImage({ buffer: png, extension: 'png' }), 'N40:N41');
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());

    const val = (name: string, v: string | number): string => `<c:${name} val="${v}"/>`;
    const cache = (kind: 'str' | 'num', list: Array<string | number>): string =>
      `<c:${kind}Ref><c:f>x</c:f><c:${kind}Cache>${val('ptCount', list.length)}${list.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:${kind}Cache></c:${kind}Ref>`;
    const months = ['1月', '2月', '3月', '4月', '5月', '6月'];
    const ser = (i: number, name: string, values: number[], extra = '', cat = months): string =>
      `<c:ser>${val('idx', i)}${val('order', i)}<c:tx>${cache('str', [name])}</c:tx>${extra}<c:cat>${cache('str', cat)}</c:cat><c:val>${cache('num', values)}</c:val></c:ser>`;
    const title = (t: string): string => `<c:title><c:tx><c:rich><a:p><a:r><a:t>${t}</a:t></a:r></a:p></c:rich></c:tx></c:title>`;
    const axis = (name: string, id: number, extra = ''): string => `<c:${name}>${val('axId', id)}<c:scaling/>${extra}</c:${name}>`;
    const group = (name: string, body: string, ids = [1, 2]): string => `<c:${name}>${body}${ids.map((i) => val('axId', i)).join('')}</c:${name}>`;
    const space = (heading: string, plot: string, legend = 'b'): string =>
      `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart>${title(heading)}<c:plotArea>${plot}</c:plotArea><c:legend>${val('legendPos', legend)}</c:legend></c:chart></c:chartSpace>`;
    const errors = `<c:errBars>${val('errBarType', 'both')}${val('errValType', 'fixedVal')}${val('val', 12)}</c:errBars>`;
    const trendline = `<c:trendline>${val('trendlineType', 'linear')}${val('dispRSqr', 1)}${val('dispEq', 1)}</c:trendline>`;
    const charts = [
      space(
        '月ごとの対応件数',
        group(
          'barChart',
          val('barDir', 'col') +
            val('grouping', 'clustered') +
            ser(0, '受付', [120, 150, 90, 180, 160, 200], errors) +
            ser(1, '完了', [90, 110, 130, 140, 150, 170]),
        ) +
          group('lineChart', ser(2, '完了率', [0.75, 0.73, 0.92, 0.78, 0.94, 0.85]) + val('marker', 1), [3, 4]) +
          axis('catAx', 1) +
          axis('valAx', 2, '<c:majorGridlines/>') +
          axis('catAx', 3, val('delete', 1)) +
          axis('valAx', 4, '<c:numFmt formatCode="0%" sourceLinked="0"/>'),
      ),
      space(
        '内訳',
        group('doughnutChart', ser(0, '内訳', [45, 35, 20], `<c:dLbls>${val('showPercent', 1)}</c:dLbls>`, ['障害', '問い合わせ', '依頼']), []),
        'r',
      ),
      space(
        '処理時間(近似曲線)',
        group(
          'scatterChart',
          `<c:ser>${val('idx', 0)}<c:tx>${cache('str', ['分'])}</c:tx><c:spPr><a:ln><a:noFill/></a:ln></c:spPr><c:xVal>${cache('num', [1, 2, 3, 4, 5, 6])}</c:xVal><c:yVal>${cache('num', [42, 55, 61, 78, 82, 97])}</c:yVal>${trendline}${errors.replace('val="12"', 'val="6"')}</c:ser>`,
        ) +
          axis('valAx', 1) +
          axis('valAx', 2, '<c:majorGridlines/>'),
      ),
      space(
        '積み上げ横棒',
        group(
          'barChart',
          val('barDir', 'bar') + val('grouping', 'stacked') + ser(0, '本番', [5, 8, 6], '', ['A', 'B', 'C']) + ser(1, '開発', [3, 2, 7], '', ['A', 'B', 'C']),
        ) +
          axis('catAx', 1) +
          axis('valAx', 2, '<c:majorGridlines/>'),
      ),
    ];
    charts.forEach((xml, i) => zip.file(`xl/charts/chart${i + 1}.xml`, xml));
    const step = (x: number, text: string, prst: string, fill: string): string =>
      `<dsp:sp><dsp:spPr><a:xfrm><a:off x="${x}" y="0"/><a:ext cx="1600000" cy="600000"/></a:xfrm><a:prstGeom prst="${prst}"/><a:solidFill><a:schemeClr val="${fill}"/></a:solidFill></dsp:spPr><dsp:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="1400"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>${text}</a:t></a:r></a:p></dsp:txBody></dsp:sp>`;
    zip.file(
      'xl/diagrams/data1.xml',
      '<dgm:dataModel xmlns:dgm="d" xmlns:a="a" xmlns:dsp="s"><dgm:extLst><a:ext><dsp:dataModelExt relId="dd"/></a:ext></dgm:extLst></dgm:dataModel>',
    );
    zip.file(
      'xl/diagrams/drawing1.xml',
      `<dsp:drawing xmlns:dsp="s" xmlns:a="a"><dsp:spTree>${step(0, '受付', 'homePlate', 'accent1')}${step(1600000, '調査', 'chevron', 'accent1')}${step(3200000, '回答', 'chevron', 'accent1')}</dsp:spTree></dsp:drawing>`,
    );

    const pos = (col: number, row: number): string => `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
    const frame = (from: [number, number], to: [number, number], data: string): string =>
      `<xdr:twoCellAnchor><xdr:from>${pos(...from)}</xdr:from><xdr:to>${pos(...to)}</xdr:to><xdr:graphicFrame><a:graphic>${data}</a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
    const chart = (id: string): string =>
      `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${id}"/></a:graphicData>`;
    const frames = [
      frame([0, 1], [6, 16], chart('c1')),
      frame([6, 1], [11, 16], chart('c2')),
      frame([0, 17], [6, 32], chart('c3')),
      frame([6, 17], [11, 32], chart('c4')),
      frame(
        [0, 33],
        [8, 37],
        '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="d" r:dm="d1"/></a:graphicData>',
      ),
    ].join('');
    // 星・フローチャート・コネクタ・フリーフォーム
    const shape = (from: [number, number], to: [number, number], geometry: string, text = '', xfrm = '', connector = false): string => {
      const look = connector
        ? '<a:ln w="19050"><a:solidFill><a:srgbClr val="1F3864"/></a:solidFill><a:tailEnd type="triangle"/></a:ln>'
        : '<a:solidFill><a:srgbClr val="DDEBF7"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="2F5597"/></a:solidFill></a:ln>';
      const body = text ? `<xdr:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:t>${text}</a:t></a:r></a:p></xdr:txBody>` : '';
      return `<xdr:twoCellAnchor><xdr:from>${pos(...from)}</xdr:from><xdr:to>${pos(...to)}</xdr:to><xdr:sp><xdr:spPr><a:xfrm ${xfrm}/>${geometry}${look}</xdr:spPr>${body}</xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`;
    };
    const prst = (name: string): string => `<a:prstGeom prst="${name}"><a:avLst/></a:prstGeom>`;
    const flow = ['Process', 'Decision', 'InputOutput', 'Document', 'MagneticDisk', 'PredefinedProcess'];
    const pt = (x: number, y: number): string => `<a:pt x="${x}" y="${y}"/>`;
    const shapes = [
      ...flow.map((name, i) => shape([i * 2, 39], [i * 2 + 1, 42], prst(`flowChart${name}`), i ? '' : '処理')),
      shape([0, 44], [1, 49], prst('star5')),
      shape([2, 44], [3, 49], prst('star8')),
      shape([4, 44], [6, 48], prst('bentConnector3'), '', '', true),
      shape([7, 44], [9, 48], prst('curvedConnector3'), '', 'flipV="1"', true),
      shape(
        [10, 44],
        [11, 49],
        `<a:custGeom><a:pathLst><a:path w="100" h="100"><a:moveTo>${pt(0, 50)}</a:moveTo><a:cubicBezTo>${pt(0, 0)}${pt(100, 0)}${pt(100, 50)}</a:cubicBezTo><a:lnTo>${pt(50, 100)}</a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>`,
      ),
    ].join('');
    const rel = (id: string, target: string): string => `<Relationship Id="${id}" Type="t" Target="${target}"/>`;
    const rels = 'xl/drawings/_rels/drawing1.xml.rels';
    const added =
      [1, 2, 3, 4].map((i) => rel(`c${i}`, `../charts/chart${i}.xml`)).join('') + rel('d1', '../diagrams/data1.xml') + rel('dd', '../diagrams/drawing1.xml');
    zip.file(rels, (await zip.file(rels).async('string')).replace('</Relationships>', `${added}</Relationships>`));
    const drawing = 'xl/drawings/drawing1.xml';
    zip.file(drawing, (await zip.file(drawing).async('string')).replace('</xdr:wsDr>', `${frames}${shapes}</xdr:wsDr>`));
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
  });
  test.afterAll(() => fs.rmSync(file, { force: true }));

  test('13.3・13.11・13.12 図形・グラフ・SmartArt の中身を描く', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1500 });
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await page.goto('/knowledge?path=' + encodeURIComponent('default/manual/グラフの確認.xlsx'));
    const charts = page.getByTestId('sheet-chart');
    await expect(charts).toHaveCount(4);
    await expect(charts.nth(0)).toContainText('月ごとの対応件数');
    await expect(charts.nth(0)).toContainText('100%');
    await expect(charts.nth(0).locator('rect title', { hasText: '完了 / 2月: 110' })).toHaveCount(1);
    await expect(charts.nth(1)).toContainText('45%');
    await expect(charts.nth(2)).toContainText('R² =');
    await expect(charts.nth(3)).toContainText('本番');
    // SmartArt の 3 つと、図形の 11 個
    await expect(page.getByTestId('sheet-shape')).toHaveCount(14);
    await expect(page.getByTestId('sheet-object')).toHaveCount(0);
    // Excel と同じく、グラフの上のクリックはセルの選択を変えない
    const box = (await charts.nth(0).boundingBox())!;
    await page.mouse.click(box.x + 5, box.y + 5);
    await expect(page.getByTestId('sheet-address')).toHaveText('A1');
    await page.getByTestId('sheet-grid').screenshot({ path: test.info().outputPath('charts.png') });
  });
});
