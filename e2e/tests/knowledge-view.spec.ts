import { expect, test, type Locator, type Page } from '@playwright/test';
import { ask, createUser, loginUi, newChat, updateSettings } from './helpers';

const EXCEL = '/knowledge?path=' + encodeURIComponent('manual/図入り手順書.xlsx');
const OPERATION = '/knowledge?path=' + encodeURIComponent('system2/画面操作.md');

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
    for (const p of ['nope/none.md', '../backend/package.json']) {
      await page.goto('/knowledge?path=' + encodeURIComponent(p));
      await expect(page.getByTestId('viewer-error')).toContainText('ファイルが見つかりません');
      await expect(page.getByTestId('viewer-title')).toHaveCount(0);
    }
  });
});

const view = (p: string): string => '/knowledge?path=' + encodeURIComponent(p);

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
          { type: 'dir', value: 'code/settings', format: 'json' },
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
      const tree = await (await page.request.get('/api/knowledge/tree?path=code%2Fsql')).json();
      expect(tree.entries).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'テーブル定義.ddl', kind: 'text', format: 'sql' })]),
      );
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

  test('6.1 / 6.2 / 6.4 / 20.1 / 20.2 HTML を隔離した枠にレンダリングし、相対パスの画像・CSS を反映し、スクリプト・外部画像・フォームを止める', async ({ page }) => {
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
    const res = await page.request.get('/api/knowledge/html/knowledge/web/docs/' + encodeURIComponent('手順書.html'));
    expect(res.headers()['content-security-policy']).toContain("sandbox allow-same-origin; default-src 'none'");
    await page.goto('/api/knowledge/html/knowledge/web/docs/' + encodeURIComponent('手順書.html'));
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
    await expect.poll(() => docx.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(200);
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
