import { expect, test, type Page } from '@playwright/test';
import { ADMIN, ask, createUser, currentSessionId, loginApi, loginUi, newChat, openDb, updateSettings } from './helpers';

const lastAnswer = (page: Page) => page.getByTestId('message-assistant').last();

test.describe('Requirement 3: セッションと会話履歴', () => {
  test('3.1〜3.5 / 3.7 セッションの作成・自動タイトル・選択・改名・削除・永続化', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await expect(page.getByTestId('session-item')).toHaveCount(0);

    // 3.2 新しいチャット → 3.3 最初の質問でタイトル自動設定
    await newChat(page);
    await ask(page, 'system1 の運用手順を教えて');
    await expect(page.getByTestId('session-item').first()).toContainText('system1 の運用手順を教えて');
    await expect(page.getByTestId('chat-title')).toHaveText('system1 の運用手順を教えて');

    await newChat(page);
    await ask(page, '二つ目のセッションの質問');
    // 3.1 更新日時の新しい順
    await expect(page.getByTestId('session-item').first()).toContainText('二つ目のセッションの質問');
    await expect(page.getByTestId('session-item')).toHaveCount(2);

    // 3.4 選択すると時系列でメッセージを表示
    await page.getByTestId('session-item').nth(1).locator('.session-title').click();
    await expect(page.getByTestId('message-user')).toHaveCount(1);
    await expect(page.getByTestId('message-user').locator('.user-text')).toHaveText('system1 の運用手順を教えて');
    await expect(page.getByTestId('messages').locator('article').first()).toHaveAttribute('data-testid', 'message-user');

    // 3.5 改名
    await page.getByTestId('session-item').nth(1).getByTestId('rename-session').click();
    await page.getByTestId('rename-input').fill('手順の確認');
    await page.getByTestId('rename-input').press('Enter');
    await expect(page.getByTestId('session-list')).toContainText('手順の確認');

    // 3.7 再ログイン後も表示される
    await page.getByTestId('logout').click();
    await loginUi(page, u.username, u.password);
    await expect(page.getByTestId('session-item')).toHaveCount(2);
    await expect(page.getByTestId('session-list')).toContainText('手順の確認');

    // 3.5 削除
    page.once('dialog', (d) => d.accept());
    const target = page.getByTestId('session-item').filter({ hasText: '二つ目' });
    await target.hover();
    await target.getByTestId('delete-session').click();
    await expect(page.getByTestId('session-item')).toHaveCount(1);
  });

  test('3.6 他ユーザのセッションは 404 で内容を開示しない', async ({ page, browser }) => {
    const a = await createUser();
    const b = await createUser();
    await loginUi(page, a.username, a.password);
    await newChat(page);
    await ask(page, 'A さんの秘密の質問');
    const id = await currentSessionId(page);

    const ctx = await browser.newContext();
    const xsrf = await loginApi(ctx.request, b.username, b.password);
    expect((await ctx.request.get(`/api/sessions/${id}/messages`)).status()).toBe(404);
    expect((await ctx.request.patch(`/api/sessions/${id}`, { data: { title: 'x' }, headers: { 'X-XSRF-TOKEN': xsrf } })).status()).toBe(404);
    const list = await (await ctx.request.get('/api/sessions')).json();
    expect(JSON.stringify(list)).not.toContain('秘密');
    const bPage = await ctx.newPage();
    await bPage.goto(`/chat/${id}`);
    await expect(bPage.getByTestId('chat-error')).toBeVisible();
    await expect(bPage.getByTestId('messages')).not.toContainText('秘密');
    await ctx.close();
  });
});

test.describe('Requirement 4: 履歴を踏まえた質問応答', () => {
  test.beforeEach(async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
  });

  test('chat-view 2.10 入力欄が空のとき ↑ で前の質問、↓ で次の質問を入力欄に出す', async ({ page }) => {
    await ask(page, '一つ目の質問');
    await ask(page, '二つ目の質問');
    const input = page.getByTestId('chat-input');
    await input.focus();
    await input.press('ArrowUp');
    await expect(input).toHaveValue('二つ目の質問');
    await input.press('ArrowUp');
    await expect(input).toHaveValue('一つ目の質問');
    await input.press('ArrowDown');
    await expect(input).toHaveValue('二つ目の質問');
    await input.press('ArrowDown');
    await expect(input).toHaveValue('');
    // 出した質問をそのまま送れる
    await input.press('ArrowUp');
    await input.press('Enter');
    await expect(page.getByTestId('message-user')).toHaveCount(3);
    await expect(page.getByTestId('message-user').last()).toContainText('二つ目の質問');
  });

  test('4.1 / 4.3 / 4.5 同一セッションの履歴のみを渡して回答し、保存・表示する', async ({ page }) => {
    await ask(page, '最初の質問');
    await expect(lastAnswer(page)).toContainText('履歴メッセージ数: 0');
    await ask(page, '二番目の質問');
    await expect(lastAnswer(page)).toContainText('履歴メッセージ数: 2');
    await page.reload();
    await expect(page.getByTestId('message-assistant')).toHaveCount(2);

    // 別セッションには持ち込まれない
    await newChat(page);
    await ask(page, '別セッションの質問');
    await expect(lastAnswer(page)).toContainText('履歴メッセージ数: 0');
  });

  test('4.2 生成中は進捗を表示し、入力はできるが質問は同時に送られない(送信待ちに積まれる)', async ({ page }) => {
    await page.getByTestId('chat-input').fill('遅延 する質問');
    await page.getByTestId('send').click();
    await expect(page.getByTestId('progress')).toBeVisible();
    const input = page.getByTestId('chat-input');
    await expect(input).toBeEnabled();
    await expect(input).toHaveAttribute('placeholder', '回答の生成中も入力できます(Enter で送信待ちに追加)');
    // 入力が空のあいだは「中止」ボタンになる。入力して送っても、その場では送られず送信待ちになる
    await expect(page.getByTestId('stop')).toBeVisible();
    await expect(page.getByTestId('send')).toHaveCount(0);
    await input.fill('次の質問');
    await input.press('Enter');
    await expect(page.getByTestId('message-user')).toHaveCount(1);
    await expect(page.getByTestId('send-queue-item')).toHaveCount(1);
    await expect(page.getByTestId('new-chat')).toBeDisabled();
    // API で並行送信すると 409
    const id = await currentSessionId(page);
    const xsrf = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')!.value;
    const dup = await page.request.post(`/api/sessions/${id}/messages`, { data: { content: '重複' }, headers: { 'X-XSRF-TOKEN': xsrf } });
    expect(dup.status()).toBe(409);
    // 回答の後に、送信待ちの質問が送られる
    await expect(page.getByTestId('message-assistant')).toHaveCount(2, { timeout: 30_000 });
    await expect(page.getByTestId('progress')).toHaveCount(0);
    await expect(page.getByTestId('send-queue')).toHaveCount(0);
  });

  test('19.1〜19.5 回答の生成を中止でき、中止の表示は再読み込みの後も残り、送信待ちは止まる', async ({ page }) => {
    const input = page.getByTestId('chat-input');
    await input.fill('遅延 する質問');
    await page.getByTestId('send').click();
    await expect(page.getByTestId('stop')).toBeVisible();
    await input.fill('次の質問');
    await expect(page.getByTestId('stop')).toHaveCount(0);
    await input.press('Enter');
    await expect(page.getByTestId('send-queue-item')).toHaveCount(1);
    await page.getByTestId('stop').click();
    await expect(page.getByTestId('answer-stopped')).toHaveText('回答の生成を中止しました');
    await expect(page.getByTestId('send-queue-resume')).toBeVisible();
    await expect(page.getByTestId('message-user')).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId('answer-stopped')).toHaveText('回答の生成を中止しました');
    await expect(page.getByTestId('copy-answer')).toHaveCount(0);
    // Esc でも止められる
    await input.fill('遅延 する質問その 2');
    await input.press('Enter');
    await expect(page.getByTestId('stop')).toBeVisible();
    await input.press('Escape');
    await expect(page.getByTestId('answer-stopped')).toHaveCount(2);
  });

  test('14.1〜14.3・14.5 生成中の入力を送信待ちに積み、取り消せ、回答の後に順に送られる', async ({ page }) => {
    const input = page.getByTestId('chat-input');
    await input.fill('遅延 する質問');
    await page.getByTestId('send').click();
    await expect(page.getByTestId('progress')).toBeVisible();
    // 入力すると「中止」が「送信待ちに追加」になり、Enter でも積める
    await expect(page.getByTestId('stop')).toBeVisible();
    await input.fill('待ち 1');
    await expect(page.getByTestId('send')).toHaveAttribute('aria-label', '送信待ちに追加');
    await page.getByTestId('send').click();
    await expect(input).toHaveValue('');
    await input.fill('待ち 2');
    await input.press('Enter');
    await input.fill('待ち 3');
    await input.press('Enter');
    const items = page.getByTestId('send-queue-item');
    await expect(page.getByTestId('send-queue-count')).toHaveText('送信待ち 3 件');
    await expect(items).toHaveText([/待ち 1/, /待ち 2/, /待ち 3/]);
    // 取り消す(入力欄が空なので本文が戻る)
    await items.nth(1).getByTestId('send-queue-cancel').click();
    await expect(items).toHaveText([/待ち 1/, /待ち 3/]);
    await expect(input).toHaveValue('待ち 2');
    await input.fill('');
    // 回答の後に、残りが順に送られる
    await expect(page.getByTestId('message-assistant')).toHaveCount(3, { timeout: 30_000 });
    await expect(page.getByTestId('send-queue')).toHaveCount(0);
    await expect(page.getByTestId('message-user')).toHaveText([/遅延 する質問/, /待ち 1/, /待ち 3/]);
  });

  test('4.2 生成中に上部の「チャット」で移っても、その回答は移った先に出ず、元のセッションに戻ると表示される', async ({ page }) => {
    await page.getByTestId('chat-input').fill('遅延 する質問');
    await page.getByTestId('send').click();
    await expect(page.getByTestId('progress')).toBeVisible();
    const id = await currentSessionId(page);
    await page.getByTestId('nav-chat').click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByTestId('message-user')).toHaveCount(0);
    // 生成が終わっても新しいチャットの画面には何も入らない
    await expect(page.getByTestId('new-chat')).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByTestId('message-assistant')).toHaveCount(0);
    await expect(page.getByTestId('progress')).toHaveCount(0);
    await page.getByTestId('session-list').locator('[data-testid=session-item]', { hasText: '遅延 する質問' }).locator('.session-title').click();
    await expect(page).toHaveURL(new RegExp(`/chat/${id}$`));
    await expect(page.getByTestId('message-assistant')).toHaveCount(1);
  });

  test('chat-view 9.1〜9.3・knowledge-qa-system 23 思考の過程を生成中に出し、回答では折りたたんで残す', async ({ page }) => {
    await page.getByTestId('chat-input').fill('遅延 思考の確認');
    await page.getByTestId('send').click();
    // 生成中: 進捗の下に受け取った順に出る(作業ディレクトリの絶対パスは相対表記)
    const live = page.getByTestId('live-thoughts').getByTestId('thought-step');
    await expect(live).toHaveCount(3);
    // 種類はアイコンで示し、読み上げ用の文言を持つ
    await expect(live.nth(0).locator('.thought-kind svg')).toHaveCount(1);
    await expect(live.nth(0).locator('.thought-kind')).toHaveAttribute('title', '考え');
    await expect(live.nth(1).locator('.thought-kind')).toHaveAttribute('title', '実行したコマンド');
    await expect(live.nth(1).locator('code.thought-text')).toHaveText('rg -L -n "手順" ./knowledge/');
    await expect(lastAnswer(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('live-thoughts')).toHaveCount(0);

    // 回答: 閉じた状態で件数を出し、開くと読める。再読み込み後も同じ
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      const details = lastAnswer(page).getByTestId('thoughts');
      await expect(details.locator('summary')).toHaveText('思考の過程(3 件)');
      await expect(details.getByTestId('thought-step').first()).toBeHidden();
      await details.locator('summary').click();
      await expect(details.getByTestId('thought-step')).toHaveCount(3);
      await expect(details.locator('code')).toHaveText('rg -L -n "手順" ./knowledge/');
    }

    // 思考の過程のない回答には出さない
    await ask(page, '思考なし の質問');
    await expect(lastAnswer(page).getByTestId('thoughts')).toHaveCount(0);
  });

  test('chat-view 2.8 / 2.9・knowledge-qa-system 3.7 質問の日時と回答時間を表示し、再読み込み後も同じく表示する', async ({ page }) => {
    const before = Date.now();
    await ask(page, '日時の確認');
    const time = page.getByTestId('message-user').last().getByTestId('message-time');
    await expect(time).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/);
    // 端末の時刻で表示する(送信の前後 1 分の範囲)
    const shown = new Date((await time.getAttribute('datetime')) as string).getTime();
    expect(shown).toBeGreaterThanOrEqual(before - 60_000);
    expect(shown).toBeLessThanOrEqual(Date.now() + 60_000);
    const duration = lastAnswer(page).getByTestId('answer-duration');
    await expect(duration).toHaveText(/^回答時間 (\d+\.\d 秒|\d+ 分 \d{2} 秒)$/);
    const text = await duration.textContent();
    const label = await time.textContent();
    await page.reload();
    await expect(page.getByTestId('message-user').last().getByTestId('message-time')).toHaveText(label as string);
    await expect(lastAnswer(page).getByTestId('answer-duration')).toHaveText(text as string);
  });

  test('4.4 AI 実行エラー時はエラー状態のメッセージとして保存される', async ({ page }) => {
    await ask(page, 'エラー を起こして');
    await expect(lastAnswer(page)).toHaveClass(/error/);
    await expect(lastAnswer(page)).toContainText('エラー');
    await page.reload();
    await expect(lastAnswer(page)).toHaveClass(/error/);
  });
});

test.describe('Requirement 5: 会話履歴の圧縮', () => {
  test.afterAll(async () => {
    await updateSettings({ history: { compressThreshold: 10, keepRecent: 4, maxSummaryChars: 1500 } });
  });

  test('5.1〜5.4 / 5.6 閾値を超えると古い履歴を要約し、要約は上限文字数以内で更新される', async ({ page }) => {
    await updateSettings({ history: { compressThreshold: 4, keepRecent: 2, maxSummaryChars: 120 } });
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, '一つ目の質問です。障害対応の手順を知りたい。');
    const id = await currentSessionId(page);
    await ask(page, '二つ目の質問です。設定値一覧について。');
    await ask(page, '三つ目の質問です。');
    // 履歴 4 件(閾値以下)はそのまま渡す
    await expect(lastAnswer(page)).toContainText('コンテキスト要約: なし');
    await expect(lastAnswer(page)).toContainText('履歴メッセージ数: 4');

    await ask(page, '四つ目の質問です。');
    // 履歴 6 件 > 4 → 直近 2 件 + 要約
    await expect(lastAnswer(page)).toContainText('コンテキスト要約: あり');
    await expect(lastAnswer(page)).toContainText('履歴メッセージ数: 2');

    const read = () => {
      const db = openDb();
      try {
        return db.prepare('SELECT summary, summarized_count FROM chat_sessions WHERE id = ?').all(id)[0] as { summary: string; summarized_count: number };
      } finally {
        db.close();
      }
    };
    const first = read();
    expect(first.summarized_count).toBe(4);
    expect(first.summary.length).toBeGreaterThan(0);
    expect(first.summary.length).toBeLessThanOrEqual(120);

    await ask(page, '五つ目の質問です。');
    await ask(page, '六つ目の質問です。');
    const second = read();
    // 5.3 既存要約に新たに古くなった履歴を統合
    expect(second.summarized_count).toBeGreaterThan(first.summarized_count);
    expect(second.summary.length).toBeLessThanOrEqual(120);
    await expect(lastAnswer(page)).toContainText('コンテキスト要約: あり');
  });
});

test.describe('chat-view Requirement 11: セッションのピン留め', () => {
  test('11.1〜11.5 ピン留めすると「ピン留め」の欄に移って再読み込み後も残り、外すと「最近」に戻る', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    for (const q of ['一つ目の会話', '二つ目の会話', '三つ目の会話']) {
      await newChat(page);
      await ask(page, q);
    }
    const recent = page.getByTestId('session-list');
    await expect(recent.locator('.session-title')).toHaveText(['三つ目の会話', '二つ目の会話', '一つ目の会話']);
    await expect(page.locator('.session-group-label')).toHaveCount(0);

    // 一番古い会話をピン留め
    await recent.getByTestId('session-item').filter({ hasText: '一つ目' }).hover();
    await recent.getByTestId('session-item').filter({ hasText: '一つ目' }).getByRole('button', { name: 'ピン留め', exact: true }).click();
    const pinned = page.getByTestId('pinned-list');
    await expect(pinned.locator('.session-title')).toHaveText(['一つ目の会話']);
    await expect(pinned.getByTestId('pin-mark')).toHaveCount(1);
    await expect(page.locator('.session-group-label')).toHaveText(['ピン留め', '最近']);
    await expect(recent.locator('.session-title')).toHaveText(['三つ目の会話', '二つ目の会話']);

    // ピン留めしていない会話で質問すると「最近」の先頭へ、ピン留めは上に残る
    await recent.getByTestId('session-item').filter({ hasText: '二つ目' }).locator('.session-title').click();
    await ask(page, '追加の質問');
    await expect(recent.locator('.session-title')).toHaveText(['二つ目の会話', '三つ目の会話']);
    await expect(pinned.locator('.session-title')).toHaveText(['一つ目の会話']);

    await page.reload();
    await expect(page.getByTestId('pinned-list').locator('.session-title')).toHaveText(['一つ目の会話']);

    // 外すと「最近」の更新日時の順の位置(一番古い)に戻る
    const item = page.getByTestId('pinned-list').getByTestId('session-item');
    await item.hover();
    await item.getByRole('button', { name: 'ピン留めを外す' }).click();
    await expect(page.getByTestId('pinned-list')).toHaveCount(0);
    await expect(page.locator('.session-group-label')).toHaveCount(0);
    await expect(page.getByTestId('session-list').locator('.session-title')).toHaveText(['二つ目の会話', '三つ目の会話', '一つ目の会話']);
  });
});

test.describe('chat-view Requirement 13: 質問履歴の検索', () => {
  test('13.2〜13.6 検索で一致したセッションと質問が強調付きで出て、質問を選ぶとその質問が見え、クリアで一覧に戻る', async ({ page, browser }) => {
    // 他の利用者の質問は出ない
    const other = await createUser();
    const ctx = await browser.newContext();
    const otherPage = await ctx.newPage();
    await loginUi(otherPage, other.username, other.password);
    await newChat(otherPage);
    await ask(otherPage, '他人の夜間バッチの質問');
    await ctx.close();

    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    await ask(page, '夜間バッチが失敗したときの確認');
    for (const q of ['ログの場所は', '再実行の手順は', '連絡先は', '影響範囲は']) await ask(page, q);
    await newChat(page);
    await ask(page, '日次の集計について');

    const input = page.getByTestId('history-search-input');
    await input.fill('夜間 バッチ');
    const results = page.getByTestId('history-results');
    await expect(page.getByTestId('history-count')).toHaveText('検索結果(1 件)');
    await expect(page.getByTestId('session-item')).toHaveCount(0);
    const item = results.getByTestId('history-item');
    await expect(item.getByTestId('history-title')).toHaveText('夜間バッチが失敗したときの確認');
    await expect(item.getByTestId('history-match')).toHaveCount(1);
    await expect(item.getByTestId('history-match').locator('mark')).toHaveText(['夜間バッチ']);
    await expect(results).not.toContainText('他人');

    // 質問を選ぶと、そのセッションが開いてその質問が見え、強調される
    await item.getByTestId('history-match').click();
    await expect(page.getByTestId('chat-title')).toHaveText('夜間バッチが失敗したときの確認');
    const question = page.getByTestId('message-user').filter({ hasText: '夜間バッチが失敗したときの確認' });
    await expect(question).toHaveClass(/message-focus/);
    await expect(question).toBeInViewport();
    // 開いたあとも結果が残る
    await expect(item).toHaveClass(/active/);

    // 0 件
    await input.fill('存在しない語');
    await expect(page.getByTestId('history-empty')).toHaveText('一致する質問はありません');

    // クリアで一覧に戻る
    await page.getByTestId('history-search-clear').click();
    await expect(page.getByTestId('history-results')).toHaveCount(0);
    await expect(page.getByTestId('session-item')).toHaveCount(2);
  });
});

test.describe('chat-view Requirement 15: サイドバーの開閉', () => {
  test('15.2 / 15.3 / 15.5 閉じると帯になって会話の欄が広がり、開くと検索の入力が残る。再読み込みしても閉じたまま', async ({ page }) => {
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    const sidebar = page.locator('aside.sidebar');
    const main = page.locator('.chat-main');
    await expect(page.getByTestId('sidebar-open')).toBeHidden();
    const openWidth = (await sidebar.boundingBox())!.width;
    const mainWidth = (await main.boundingBox())!.width;
    await page.getByTestId('history-search-input').fill('残る語');
    await page.getByTestId('sidebar-close').click();
    await expect(page.getByTestId('sidebar-open')).toBeFocused();
    await expect(page.getByTestId('new-chat')).toBeHidden();
    expect((await sidebar.boundingBox())!.width).toBeLessThan(openWidth / 2);
    expect((await main.boundingBox())!.width).toBeGreaterThan(mainWidth);
    // 再読み込みしても閉じたまま
    await page.reload();
    await expect(page.getByTestId('sidebar-open')).toBeVisible();
    await expect(page.getByTestId('new-chat')).toBeHidden();
    await page.getByTestId('sidebar-open').click();
    await expect(page.getByTestId('sidebar-close')).toBeFocused();
    await expect(page.getByTestId('new-chat')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('new-chat')).toBeVisible();
  });
});

test.describe('chat-view Requirement 16: スクロールする範囲', () => {
  test('16.1 折りたたみを開いても、画面全体にはスクロールバーが出ない(スクロールするのは会話の欄だけ)', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 420 });
    const u = await createUser();
    await loginUi(page, u.username, u.password);
    await newChat(page);
    for (const q of ['運用手順を教えて', 'もう一度教えて']) await ask(page, q);
    const thoughts = page.getByTestId('thoughts');
    await expect(thoughts).toHaveCount(2);
    for (const d of await thoughts.all()) await d.locator('summary').click();
    await expect(thoughts.last()).toHaveAttribute('open', '');
    const over = await page.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight);
    expect(over).toBeLessThanOrEqual(0);
    // 会話の欄は、開いた分だけスクロールできる
    expect(await page.getByTestId('messages').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  });

  test('16.2 管理画面とアカウント画面は、スクロールする欄が画面の幅いっぱいで、中身は中央に寄る', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 600 });
    await loginUi(page, ADMIN.username, ADMIN.password);
    for (const [path, column] of [
      ['/admin', 1080],
      ['/account', 560],
    ] as const) {
      await page.goto(path);
      const box = (await page.locator('.page').boundingBox())!;
      // 欄の右端 = 画面の右端(スクロールバーがここに出る)
      expect(box.x + box.width).toBe(1600);
      const title = (await page.locator('.page-title').boundingBox())!;
      expect(Math.abs(title.x - ((1600 - column) / 2 + 24))).toBeLessThanOrEqual(8);
    }
  });

  test('16.3 狭い画面の設定タブでは、保存の帯が欄の幅に収まり、横にスクロールしない', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 500 });
    await loginUi(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin');
    await page.getByTestId('tab-settings').click();
    await expect(page.locator('.save-bar')).toBeVisible();
    expect(await page.locator('.page').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  });
});
