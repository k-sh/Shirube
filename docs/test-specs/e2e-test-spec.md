# E2E テスト仕様書

## 1. 目的と範囲

| 項目 | 内容 |
|---|---|
| 目的 | ブラウザから実際の画面・API を操作し、要件定義(`.kiro/specs/knowledge-qa-system/requirements.md`)の受け入れ基準(AC)を満たすことを確認する |
| 対象 | ビルド済みフロントエンド + バックエンド(本番と同じ `src/index.ts` で起動)+ SQLite |
| ツール | Playwright 1.63(`@playwright/test`)、Chromium(ヘッドレス) |
| AI | `ALLOW_MOCK_AGENT=1`・`AGENT_RUNNER=mock` のモックランナー(LLM・Codex 不要で決定的に応答)。Codex 連携は単体テストと実機確認で検証(6 章) |

## 2. テスト環境

`e2e/scripts/start-server.sh` が Playwright の `webServer` として次を行います。

1. `e2e/.work/` を作り直し、`backend/scripts/generate-samples.ts` でサンプルナレッジと原本(Excel・PDF)を生成する
2. セキュリティ検証用に、ナレッジ内へルート外を指すシンボリックリンク(`escape-link`、`manual/escape.md`)を作る
3. フロントエンドが未ビルドなら(または `E2E_REBUILD=1` なら)`ng build` を実行する
4. 次の環境変数でバックエンドを起動する: `DATA_DIR=.work/data`、`KNOWLEDGE_DIR` / `ORIGINALS_DIR` = 生成したサンプル、`FRONTEND_DIST`、初期管理者 `admin` / `AdminPass123`、`LOGIN_RATE_LIMIT=1000`

複数のナレッジ(knowledge-qa-system 22)は、2 つ目の `webServer`(`start-server.sh multi`、ポート `E2E_MULTI_PORT`、既定 3101)で確かめます。

1. `e2e/.work-multi/` に同じサンプルを生成し、`system2/他のナレッジへ.md`(`../system1/運用手順.md` への相対リンク)を加える
2. 画面のビルドは、2 つのサーバのうちロック(`e2e/.build-lock`)を取れた方が行い、もう一方は終わるまで待つ(再ビルドの指定 `E2E_REBUILD=1` は 1 つ目のサーバだけが行う。ビルドに失敗したら起動せずに終わる)
3. `KNOWLEDGE_DIR1=<サンプル>/system1`、`KNOWLEDGE_NAME1=system1`、`ORIGINALS_DIR1=<原本ディレクトリ>`、`KNOWLEDGE_DIR2=<サンプル>/system2`、`KNOWLEDGE_NAME2=system2` で起動する(`DATA_DIR=.work-multi/data`)

サーバの起動後、`globalSetup`(`e2e/tests/global-setup.ts`)が各サーバ(単一・複数ナレッジ・サブパス)に管理者でログインし、既定のモデル `gpt-oss:20b` を設定します(既定のモデルの初期値は空で、未設定では質問に回答しないため)。

Playwright のプロジェクトは 2 つです。`single` は `*-multi.spec.ts` 以外を 1 つ目のサーバで、`multi` は `*-multi.spec.ts` を 2 つ目のサーバで実行します。`multi` のテストは初期管理者で操作します(利用者を作る `createUser` は 1 つ目のサーバに作るため)。

サンプルナレッジ:

| パス | 用途 |
|---|---|
| `system1/運用手順.md` | 表・mermaid・相対パス画像を含む Markdown。フロントマター `original: system1/運用手順書.xlsx` |
| `system1/images/構成図.png` / `manual/logo.png` | 画像表示 |
| `system2/設定値一覧.md` | 原本ディレクトリ内の同名 Excel(`archive/設定値一覧.xlsx`)の探索 |
| `manual/リリースノート.txt` / `manual/料金表.xlsx` / `manual/data.bin` | テキスト・Excel・非対応形式 |
| `.hidden/secret.md` | 隠しファイルが表示されないことの確認 |

モックランナーの動作(テストで使うトリガ語):

| 質問に含む語 | 応答 |
|---|---|
| (常に) | 見出し・箇条書き・mermaid 図、要約の有無・履歴件数、使用モデル、実行ディレクトリの AGENTS.md 先頭行とスキル一覧、ナレッジ内 Markdown 1 件を根拠として作業ディレクトリからの相対パスの Markdown リンク(`[名前](knowledge/…)`)で提示。「章「名前」」を含むと章付き |
| ファイル | `outputs/result.csv` を生成 |
| 遅延 / エラー | 1.5 秒待機 / 実行エラー |
| 画像 / XSS / 不正図 / 存在しない | ナレッジ画像と表 / 危険な HTML / 構文不正な mermaid / 存在しない・ルート外の根拠 |

## 3. 実行方法

```bash
cd e2e
npm install
npm test                      # = playwright test --trace off(single と multi の両方)
npx playwright test --project multi   # 複数のナレッジのテストだけ
E2E_REBUILD=1 npm test        # フロントエンドを再ビルドして実行
npx playwright show-report    # HTML レポート(e2e/playwright-report)
```

テストは 1 つの DB を共有するため直列(workers: 1)で実行します。各テストは一意なユーザを作成し、設定を変更したテストは終了時に元へ戻します。

## 4. 合否基準

- 全テストケースが合格すること
- 要件の全 AC について、E2E または単体テストのいずれかで検証されていること(5 章のトレーサビリティ表)

## 5. 受け入れ基準トレーサビリティ

凡例: **E2E** = 本書のテストで検証 / **UT(B)** = バックエンド単体テスト / **UT(F)** = フロントエンド単体テスト

### Requirement 1: 認証

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 1.1 | ログインで HttpOnly Cookie を発行しチャット画面へ | E2E | auth.spec.ts「1.1」 |
| 1.2 | 誤り時は区別しないエラー | E2E | auth.spec.ts「1.2」 |
| 1.3 | 未ログインは画面→ログイン、API→401 | E2E | auth.spec.ts「1.3」 |
| 1.4 | ログアウトで Cookie 無効化 | E2E | auth.spec.ts「1.4」 |
| 1.5 | 停止アカウントの拒否(ログイン済みセッション含む) | E2E | auth.spec.ts「1.5」 |
| 1.6 | パスワード変更 | E2E | auth.spec.ts「1.6」 |
| 1.7 | ログイン失敗の連続でレート制限 | E2E(設定の適用)+ UT(B)(429) | auth.spec.ts「1.7」、api-auth.test.ts「ログイン失敗が上限を超えると 429」 ※1 |
| 1.8 | bcrypt で保存 | E2E | auth.spec.ts「1.8」(DB の値を確認) |

### Requirement 2: アカウント管理

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 2.1 / 2.2 | 追加と一覧表示、重複ユーザ名の拒否 | E2E | admin-users.spec.ts「2.1 / 2.2」 |
| 2.3 | 削除で会話履歴・一時ファイルも削除 | E2E + UT(B)(ファイル実体の削除) | admin-users.spec.ts「2.3」、api-auth.test.ts |
| 2.4 | ロール・有効状態の変更が次の要求から適用 | E2E | admin-users.spec.ts「2.4 / 2.7」、auth.spec.ts「1.5」 |
| 2.5 | パスワードリセット | E2E | admin-users.spec.ts「2.5」 |
| 2.6 | 自分自身の削除・降格・停止、最後の管理者の保護 | E2E + UT(B)(最後の管理者) | admin-users.spec.ts「2.6」、api-auth.test.ts |
| 2.7 | 一般ユーザは管理画面を表示できず API は 403 | E2E | admin-users.spec.ts「2.4 / 2.7」 |
| 2.8 | 初期管理者の作成 | E2E | admin-users.spec.ts「2.8」 |
| AV 25.1〜25.9 | 監査ログの検索(キーワード・操作・期間・件数・0 件・クリア・文字として表示) | E2E + UT(B,F) | admin-audit.spec.ts、audit-search.test.ts、admin.spec.ts |
| AV 24.1〜24.6 | アカウントの検索(ユーザ名・表示名の部分一致、複数語、件数、クリア、0 件の案内、絞った行の操作) | E2E + UT(F) | admin-users.spec.ts「admin-view 24」、admin.spec.ts |

### Requirement 3: セッションと会話履歴

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 3.1〜3.5, 3.7 | 自分のセッションのみ新しい順、新しいチャット、自動タイトル、選択・時系列表示、改名・削除、再ログイン後も表示 | E2E | chat.spec.ts「3.1〜3.5 / 3.7」 |
| 3.6 | 他ユーザのセッションは 404 | E2E | chat.spec.ts「3.6」 |

### Requirement 4: 履歴を踏まえた質問応答

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 4.1 / 4.3 / 4.5 | 同一セッションの履歴を渡す・保存表示・他セッションを含めない | E2E | chat.spec.ts「4.1 / 4.3 / 4.5」(モックが受け取った履歴件数を表示) |
| 4.2 | 進捗表示と重複送信の禁止(生成中も入力でき、質問は送信待ちに積まれる) | E2E | chat.spec.ts「4.2」(生成中の入力・送信待ち・API の 409)、chat.page.spec.ts |
| 2.10(chat-view) | 入力欄が空のとき ↑↓ で過去の質問を出す | E2E + UT(F) | chat.spec.ts「chat-view 2.10」、chat.page.spec.ts |
| 14.1〜14.8(chat-view) | 送信待ち(積む・上限・取り消し・順に送る・エラー/別セッションで止める・再開・保持しない) | E2E + UT(F) | chat.spec.ts「14.1〜14.3・14.5」、chat.page.spec.ts |
| 19.1〜19.7(chat-view) | 回答の生成の中止(ボタンの切り替え・Esc・表示の保存・送信待ちの停止・別の画面の生成) | E2E + UT(F/B) | chat.spec.ts「19.1〜19.5」、chat.page.spec.ts、api-chat.test.ts |
| 16.1(chat-view) | 折りたたみを開いても画面全体にスクロールバーを出さない | E2E | chat.spec.ts「16.1」 |
| 16.2(chat-view) | 管理画面・アカウント画面のスクロールバーは画面の右端、中身は中央 | E2E | chat.spec.ts「16.2」 |
| 16.3(chat-view) | 狭い画面の設定タブで、保存の帯が欄の幅に収まる | E2E | chat.spec.ts「16.3」 |
| 4.4 | エラー時はエラー状態で保存 | E2E | chat.spec.ts「4.4」 |

### Requirement 5: 会話履歴の圧縮

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 5.1〜5.4, 5.6 | 閾値以下はそのまま、超過で要約 + 直近、要約の統合更新、文字数上限、要約の保存 | E2E | chat.spec.ts「5.1〜5.4 / 5.6」(閾値 4・直近 2・上限 120 文字に設定) |
| 5.5 | chat モデル未設定時は Embedding 抽出、利用不可なら先頭抽出 | E2E(先頭抽出)+ UT(B) | E2E 環境は LLM が無いため先頭抽出で動作。各方式は summarizer-context.test.ts ※2 |

### Requirement 6: ガードレール

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 6.1 / 6.2 / 6.6 | 推論前の判定、禁止パターンで AI を呼ばずに遮断、監査ログ | E2E | guardrail.spec.ts「6.1 / 6.2 / 6.6」 |
| 6.3 | Embedding 類似度による遮断 | UT(B) | guardrail.test.ts ※2 |
| 6.4 | 最大文字数超過の遮断 | E2E | guardrail.spec.ts「6.4」 |
| 6.5 | Embedding 利用不可時の fail-open / fail-closed | E2E | guardrail.spec.ts「6.5」 |
| 6.7 | サンドボックス・ネットワーク無効・承認なし、登録 SKILL のみ | UT(B) + E2E(配置) | agent.test.ts(config.toml・起動引数)、admin-settings.spec.ts「7.2 / 7.3」 ※3 |

### Requirement 7: AI エージェント実行基盤

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 7.1 | Codex CLI を非対話で起動し、設定の接続先・モデルを使う | UT(B) + 実機確認 | agent.test.ts「CodexRunner」 ※3 |
| 7.2 | 設定・AGENTS.md・SKILL の保存で再生成し次回から反映 | E2E | admin-settings.spec.ts「13.3 / 7.2」「7.2 / 7.3」 |
| 7.3 | Copilot 互換構成で保持し同期 | E2E | admin-settings.spec.ts「13.4 / 13.5 / 7.3」 |
| 7.4 | AI プロセスにサーバ秘密情報を渡さない | UT(B) | agent.test.ts「引数・最小環境変数で起動…」 ※3 |
| 7.5 | タイムアウト停止(LLM 設定のタイムアウト) | UT(B) | agent.test.ts「タイムアウトで SIGTERM→SIGKILL」 ※4 |
| 7.6 | 全体(全アカウント合計)の同時実行数の制限と順番待ち表示 | E2E + UT(B) | models.spec.ts「7.6」、agent.test.ts「Semaphore」、api-chat.test.ts |
| 7.7 | original-agent(旧 direct 方式の置き換え) | E2E + UT(B) | original-agent.spec.ts、original-agent-runner.test.ts |

### Requirement 8: 回答のレンダリング

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 8.1〜8.3 | Markdown・mermaid・画像 | E2E | rendering.spec.ts「8.1 / 8.2 / 8.3」 |
| 8.4 | サニタイズ(script・onerror・javascript: を無効化) | E2E | rendering.spec.ts「8.4」 |
| 8.5 | 不正な mermaid でも画面を壊さない | E2E | rendering.spec.ts「8.5」 |
| 8.6 | 回答を Markdown のままコピー(HTTP 環境の代替手段を含む) | E2E + UT(F) | rendering.spec.ts「8.6」×2、util.spec.ts「copyText」 |
| 8.7 / 8.9 | DESIGN.md のトークンに従う表示、ブランドの印とタブのアイコン | 目視確認 + UT(F) | 実装時に全画面のスクリーンショットを確認、app.spec.ts(シェル) |
| 8.8 | 線のアイコン(SVG)と読み上げ用の名前 | UT(F) | shared.spec.ts「IconComponent」 |
| 8.10 | フォーカス表示、`prefers-reduced-motion` で動きを止める | 目視確認(スタイル定義) | `src/styles.css` |

### Requirement 9 / 10: ファイル

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 9.1 / 9.3 / 9.5 | 添付を AI が参照、生成ファイルのダウンロード、有効期限の記録 | E2E | files.spec.ts「9.1 / 9.3 / 9.5」 |
| 9.2 | 拡張子・サイズ違反の拒否 | E2E | files.spec.ts「9.2」 |
| 9.4 | 所有者以外は 404(未ログインは 401) | E2E | files.spec.ts「9.4」 |
| 10.1 / 10.3 | 期限切れの表示と 404、クリーンアップでディスク・DB から削除 | E2E | files.spec.ts「10.3 / 10.1」 ※5 |
| 10.2 | 起動時・設定間隔ごとのクリーンアップ | UT(B) | file-store.test.ts「startScheduler」 ※4 |
| 10.4 | 保持日数の変更が以降のファイルに適用 | E2E | files.spec.ts「10.4」 |

### Requirement 11 / 12: 根拠とナレッジブラウザ

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 11.1〜11.3 | 根拠のリンク化と一覧、内容表示、原本 Excel(フロントマター指定、`sheet` で対応シートを初期選択)、フロントマターの `source` で指した原本 PDF(種類の名前の表示) | E2E | knowledge.spec.ts「11.1〜11.3 / 12.1」「11.3 / 12.3」「12.2」 |
| 11.3 | 原本(同名 Excel の探索) | E2E | knowledge.spec.ts「11.3 原本ディレクトリ内の同名 Excel…」 |
| 11.4 | 存在しない・ルート外はリンク化しない | E2E | knowledge.spec.ts「11.4 / 12.2」 |
| 12.1(新) / 12.2(新) / 12.6 / 12.7 | 作業ディレクトリからの相対パスの Markdown リンクの解決、ナレッジ外(`../AGENTS.md` など)の解除、エンコード・`<…>`、互換形式 | E2E + UT(B) | knowledge.spec.ts「11.1〜11.3 / 12.1」「11.4 / 12.2」、citation.test.ts |
| 12.5 | 既定 AGENTS.md・サンプル SKILL の根拠の書き方 | UT(B) | agent.test.ts |
| 12.1 | ツリー(隠しファイル除外) | E2E | knowledge.spec.ts「12.1」 |
| 12.2 | Markdown(相対パス画像を含む) | E2E | knowledge.spec.ts「12.2」 ※6 |
| 12.3〜12.6 | 画像・テキスト・Excel(参照専用)・非対応 | E2E | knowledge.spec.ts「12.3〜12.6」 |
| 9.6 | 根拠リンクの章(`#章`)を保持してリンク化 | E2E + UT(B) | knowledge-view.spec.ts「4.5」、citation.test.ts |
| 13.3 / 15.6 | Excel の表示用データ(寸法・結合・書式・画像)、画像 API の権限とヘッダ | E2E + UT(B) | knowledge-view.spec.ts「3.1〜3.6」、excel.test.ts |

### knowledge-view: Excel 表示の再現性と章への移動

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 2.10 | 存在しない・ルート外の指定で「ファイルが見つかりません」 | E2E + UT(F) | knowledge-view.spec.ts「2.10」、knowledge.page.spec.ts |
| 3.1 | 画像を配置セルの位置と大きさで重ねる(2px 以内) | E2E + UT(F) | knowledge-view.spec.ts「3.1」、shared.spec.ts |
| 3.2 / 3.3 | 列幅・行の高さ、非表示の行・列 | E2E + UT(F) | knowledge-view.spec.ts「3.2 / 3.3」、excel-grid.spec.ts |
| 3.4 / 3.5 | 結合セル、基本書式 | E2E + UT(F) | knowledge-view.spec.ts「3.4 / 3.5」、excel-grid.spec.ts |
| 3.6 | 表示できない画像(EMF)の枠 | E2E + UT(F) | knowledge-view.spec.ts「3.6」、shared.spec.ts(読み込み失敗時の切替を含む) |
| 3.7 | 表示上限の省略表示、範囲外の画像の除外 | UT(F) + UT(B) | shared.spec.ts、excel.test.ts |
| 3.8 | 収まらない文字を、右の値のあるセルの手前まではみ出して表示 | E2E + UT(F/B) | knowledge-view.spec.ts「3.8」、excel-grid.spec.ts、excel.test.ts |
| 4.1 / 4.2 / 4.6 / 4.8 | 見出しの目印、同じファイル内の章、URL に章を残す・再読込、エンコード済みの指定 | E2E + UT(F) | knowledge-view.spec.ts「4.1 / 4.2 / 4.6 / 4.8」、shared.spec.ts、knowledge.page.spec.ts |
| 4.3 / 4.4 / 4.7 | 別ファイルの先頭・別ファイルの章・存在しない章で先頭 | E2E + UT(F) | knowledge-view.spec.ts「4.3 / 4.4 / 4.7」、knowledge.page.spec.ts |
| 4.5 | チャットの回答中の章付きリンクから章を表示 | E2E | knowledge-view.spec.ts「4.5」 |

### テキストファイルの表示形式とコードの色分け(knowledge-qa-system 9.8 / 9.9 / 19、knowledge-view 5、admin-view 2.11)

| 要件 | 内容 | 検証 | テスト |
|---|---|---|---|
| 19.1 / KV 5.1 / 5.6 | 既定の拡張子・ファイル名の表示形式、行番号付きの色分け、表示形式名 | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「5.1 / 19.1」、text-format.test.ts、text-view.spec.ts |
| 19.4 / KV 5.2 | 拡張子なし・独自拡張子のテキストはプレーンテキスト、読めないものはその他 | E2E + UT(B) | knowledge-view.spec.ts「5.2 / 19.4」、text-format.test.ts |
| KV 5.3 / 5.4 / 5.5 | CSV / TSV の表、引用符、表とテキストの切替、行数の上限 | E2E + UT(F) | knowledge-view.spec.ts「5.3 / 5.4」「5.3」、text-view.spec.ts |
| KV 5.7 | 色分け・表への変換ができない場合の表示 | UT(F) | text-view.spec.ts |
| 19.2 / 19.3 / 19.6 | 規則(独自拡張子・ディレクトリ・ファイル名)の評価順と一覧・表示への反映 | E2E + UT(B) | knowledge-view.spec.ts「19.2 / 19.3 / 19.6」、text-format.test.ts |
| 19.5 / AV 2.11 | 規則の検証と管理画面での編集・保存・行ごとのエラー | E2E + UT(B) + UT(F) | admin-settings.spec.ts「admin-view 2.11」、settings.test.ts、admin.spec.ts |
| 9.8 / 9.9 | チャットの回答のコードブロックの色分け、対応外の言語はそのまま | E2E + UT(F) | knowledge-view.spec.ts「knowledge-qa-system 9.8 / 9.9」、shared.spec.ts |

### HTML・Word・PowerPoint の表示(knowledge-qa-system 20、knowledge-view 6 / 7)

| 要件 | 内容 | 検証 | テスト |
|---|---|---|---|
| 19.1 / KV 5.1 | XML の色分け | E2E + UT(B) | knowledge-view.spec.ts「5.1 XML」、office-html.test.ts |
| 20.1 / 20.2 / KV 6.1 / 6.2 / 6.4 | HTML の隔離表示(相対パスの画像・CSS、スクリプト・外部画像・フォームの停止、リンクの処理、高さ) | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「6.1 / 6.2 / 6.4 / 20.1 / 20.2」「20.1」、office-html.test.ts、office-view.spec.ts |
| KV 6.3 | HTML のソース表示 | E2E + UT(F) | knowledge-view.spec.ts「6.3」、office-view.spec.ts |
| 20.3 / KV 7.1 / 7.3 / 7.6 | Word の表示(ページの体裁・見出し・表・画像・幅合わせ・種類名) | E2E + UT(F) | knowledge-view.spec.ts「7.1 / 7.3 / 7.6」、office-view.spec.ts、knowledge.page.spec.ts |
| KV 7.2 / 7.3 | PowerPoint の表示(スライド番号・図形・表・幅合わせ) | E2E + UT(F) | knowledge-view.spec.ts「7.2 / 7.3 / 7.6」、office-view.spec.ts |
| 20.4 / 20.6 | 外部メディアの遮断・リンクの制限・遅延ロード | UT(F) + ビルド(遅延チャンク) | office-view.spec.ts |
| 20.5 / KV 2.6 / 7.4 / 7.5 | 上限超過・破損・旧形式の案内、読み込み中 | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「2.6 / 7.5」、office-html.test.ts、office-view.spec.ts |

### ナレッジの検索(knowledge-qa-system 21、knowledge-view 8)

| 要件 | 内容 | 検証 | テスト |
|---|---|---|---|
| 21.1 / 21.3 / KV 8.1 / 8.2 / 8.5 | 全文検索の結果(テキスト系のみ、行番号と強調)、ツリーとの切替 | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「8.1 / 8.2 / 8.5 / 21.3」、search.test.ts、knowledge-search.spec.ts |
| 21.4 / KV 8.9 | 正規表現・大文字小文字の区別、記号を含む検索語、0 件 | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「21.4 / 8.9」、search.test.ts、knowledge-admin.service.spec.ts |
| 21.5 | ディレクトリの絞り込み(部分一致・正規表現・上位のいずれか) | E2E + UT(B) | knowledge-view.spec.ts「8.1 / 21.5」、search.test.ts |
| 21.2 / KV 8.4 | ファイル名検索(名前の強調・ディレクトリ・種類を問わない) | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「8.4 / 21.2」、search.test.ts、knowledge-search.spec.ts |
| KV 8.7 | 該当行(コードの帯。横にスクロールしても行に付いて動く)・Markdown の直前の見出しへの移動、同じ行の選び直しで移動し直す | E2E + UT(F) | knowledge-view.spec.ts「8.7」4 件、knowledge.page.spec.ts、text-view.spec.ts、office-view.spec.ts |
| KV 8.3 / 8.6 | 結果の保持とクリアでツリー(展開状態)に戻る | E2E + UT(F) | knowledge-view.spec.ts「8.6 / 8.3」、knowledge.page.spec.ts |
| 21.7 / 21.8 / KV 8.8 | 上限による打ち切り・サイズ超過の表示 | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「8.8 / 21.8」、search.test.ts、knowledge-search.spec.ts |
| 21.6 / KV 8.10 | 正規表現の誤りを欄ごとに表示 | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「8.10 / 21.6」、search.test.ts、knowledge-search.spec.ts |
| 21.9 | 破滅的な正規表現の停止・他の処理の継続・同時実行数 | UT(B) | search.test.ts(SearchService) |
| 21.10 / 15.1 | テキストとして表示、隠しファイル・ナレッジ外へのリンクを検索しない | E2E + UT(B) + UT(F) | knowledge-view.spec.ts「21 / knowledge-qa-system 15」、search.test.ts、knowledge-search.spec.ts |
| KV 8.11 | 検索中の表示・古い応答の破棄 | UT(F) | knowledge-search.spec.ts |

### ツリーの読み直し(knowledge-view 11)

| 要件 | 内容 | 検証 | テスト |
|---|---|---|---|
| KV 11.1〜11.6 | 読み直すボタン、開いていたディレクトリを保ったまま増えた項目を入れて消えた項目を外す、読み直し中は押せない・アイコンを回す、ファイルの表示・URL を変えない、失敗でツリーを残す、終わったら読み上げる | E2E + UT(F) | knowledge-view.spec.ts「11.1〜11.6」、knowledge.page.spec.ts |

### サイドバーの開閉(chat-view 15、knowledge-view 12)

| 要件 | 内容 | 検証 | テスト |
|---|---|---|---|
| CV 15.1〜15.6 | 閉じるボタンで細い帯に畳み会話の欄が広がる、開くと検索の入力が残る、フォーカスの移動、再読み込みしても状態を保つ | E2E + UT(F) | chat.spec.ts「15.2 / 15.3 / 15.5」、chat.page.spec.ts、sidebar-state.spec.ts |
| KV 12.1〜12.7 | 検索のタブの行のボタンで畳みファイルの表示が広がる(PDF も広がった幅に合わせる)、開くと検索とツリーは閉じる前のまま・URL は変わらない、別のキーで保存 | E2E + UT(F) | knowledge-view.spec.ts「12.2〜12.4 / 12.6 / 12.7」、knowledge.page.spec.ts、sidebar-state.spec.ts |

### 複数のナレッジ(knowledge-qa-system 22、knowledge-view 9、admin-view 3.1 / 3.3〜3.5 / 4.8〜4.11 / 5.1)

| 要件 | 内容 | 検証 | テスト |
|---|---|---|---|
| 22.1〜22.3 | `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` / `ORIGINALS_DIR<番号>` の読み込み・検証、従来の指定の互換 | E2E + UT(B) | multi サーバの起動、knowledge-bases.test.ts、env-db.test.ts |
| 22.4 / 22.6 / 22.7 | 作業ディレクトリの `knowledge/<名前>`、根拠のナレッジパス、ナレッジごとの原本 | E2E + UT(B) | knowledge-multi.spec.ts「9.5 / 9.6」「9.5 原本」、knowledge-multi.test.ts |
| 22.5 | ナレッジごとの提供と検索(`kb` は名前だけ)、ディレクトリの絞り込み、ナレッジをまたぐ `..` の拒否 | E2E + UT(B) + UT(F) | knowledge-multi.spec.ts「9.3 / 9.4」、knowledge-multi.test.ts、search.test.ts、knowledge-admin.service.spec.ts |
| 22.8 / 22.11 / AV 3.1 / 3.4 / 4.8 / 4.10 | 廃止した `{{KNOWLEDGE_DIR<番号>}}` を置き換えない、`{{KNOWLEDGE_LIST}}`、ファイルの `knowledge/<名前>/` から決まる参照するナレッジ、ナレッジの場所の表と説明 | E2E + UT(B) + UT(F) | admin-multi.spec.ts「3.4 / 4.10」「4.8 / 4.9 / 4.11」、knowledge-multi.test.ts、agent.test.ts、agent-config.spec.ts(F) |
| 22.9 / 22.10 / AV 3.3 / 3.5 / 4.9 / 4.11 | (廃止)未設定の番号の検証 | E2E + UT(B) + UT(F) | admin-multi.spec.ts「4.8 / 4.9 / 4.11」、knowledge-multi.test.ts、agent-config.spec.ts(F) |
| 22.12 / AV 5.1 | システム情報のナレッジごとの番号と環境変数の名前・値(単一構成では名前の列なし・番号なしの変数名) | E2E + UT(B) + UT(F) | admin-multi.spec.ts「5.1」、admin-settings.spec.ts「14.5」、knowledge-multi.test.ts、api-knowledge-admin.test.ts、admin.spec.ts |
| KV 9.1 / 9.3 / 9.9 | 選択欄、既定は最初のナレッジ、切替でツリーが替わりファイルを閉じる | E2E + UT(F) | knowledge-multi.spec.ts「9.1 / 9.3 / 9.9」、knowledge.page.spec.ts |
| KV 9.2 | ナレッジが 1 つなら選択欄を出さない | E2E + UT(F) | knowledge.spec.ts「12.1」、knowledge.page.spec.ts |
| KV 9.3 / 9.4 | 検索は選択中のナレッジの中だけ、切替で結果を閉じる(未定から決まったときは閉じない)、設定を読み込むまで検索しない | E2E + UT(F) | knowledge-multi.spec.ts「9.3 / 9.4」、knowledge-search.spec.ts |
| KV 9.5 / 9.6 | URL・根拠リンクからそのファイルのナレッジを選ぶ、名前の表示、再読込 | E2E + UT(F) | knowledge-multi.spec.ts「9.5 / 9.6」「9.5 原本」、knowledge.page.spec.ts |
| KV 9.7 | Markdown の相対リンクを同じナレッジの中に収める | E2E + UT(F) | knowledge-multi.spec.ts「9.7」、shared.spec.ts、knowledge.page.spec.ts |
| KV 9.8 | 未登録のナレッジの表示と選び直し | E2E + UT(F) | knowledge-multi.spec.ts「9.8」、knowledge.page.spec.ts |

### Requirement 13: 管理者設定

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 13.1 | 保存と即時反映 | E2E | admin-settings.spec.ts「13.1」(他の設定は 5・6・9・10 章のテストでも変更) |
| 13.2 | 不正値の拒否とエラー箇所表示 | E2E | admin-settings.spec.ts「13.2」 |
| 13.3 | AGENTS.md の編集・反映 | E2E | admin-settings.spec.ts「13.3 / 7.2」 |
| 13.4 / 13.5 | SKILL の作成・編集・削除、規則違反の拒否 | E2E | admin-settings.spec.ts「13.4 / 13.5 / 7.3」 |
| 13.6 | 秘密値を平文で再表示しない | E2E | admin-settings.spec.ts「13.6」 |
| 13.7 | 接続テスト結果の表示(保存前の編集中の値で確かめる・要約モデルが空なら要約テスト不可・軽量モデルの接続先種別) | E2E(失敗結果・編集中の値・ボタンの状態)+ UT(B)(成功)+ UT(F) | admin-settings.spec.ts「13.7」×2・「軽量モデル(ガードレール・要約)も接続先種別を選べ…」、api-knowledge-admin.test.ts、settings.test.ts、admin.spec.ts ※2 |
| 13.8 | Wire API・ベース URL の自動入力、同時接続数・タイムアウトの保存と検証 | E2E | models.spec.ts「13.8」 |

### Requirement 14: セキュリティ

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 14.1 | パストラバーサル・絶対パス・隠しファイル・シンボリックリンク脱出の拒否 | E2E | security.spec.ts「14.1」 |
| 14.2 | 親ディレクトリ・プロジェクト・データを Web から参照させない | E2E | security.spec.ts「14.2」 |
| 14.3 | CSRF 対策 | E2E | security.spec.ts「14.3」 |
| 14.4 | セキュリティヘッダ、CSP 違反なし | E2E | security.spec.ts「14.4」×2 |
| 14.5 | ナレッジ・原本ディレクトリは環境変数のみ | E2E | admin-settings.spec.ts「14.5」 |

### Requirement 16: モデル選択

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 16.1〜16.4 | 選択肢(既定 + 選択可能モデル)、セッションへの保存と使用、回答モデルの表示、許可外モデルの 400 | E2E | models.spec.ts「Requirement 16」 |
| 16.5 | 一覧から外されたモデルは既定モデルで回答 | E2E | models.spec.ts「16.5」 |

### Requirement 18: 選択経路と問い返し

| AC | 内容 | 検証 | テスト |
|---|---|---|---|
| 18.1 | 回答に経路(0〜3 件)を付けて保存・表示 | E2E + UT(B) | routes.spec.ts「7.1 / 7.2 / 7.3 / 7.5 / 7.6」、route.test.ts |
| 18.2 | 登録外の SKILL・案内できないシステムの経路は保存しない | UT(B) | route.test.ts「extractRoute」 |
| 18.3 | 経路が無い・不正でも回答はエラーにしない | E2E + UT(B) | routes.spec.ts「7.4」、route.test.ts |
| 18.4 | 決めきれないときは確認(問い・理由・選択肢 2〜4 件)を保存 | E2E + UT(B) | routes.spec.ts「8.1 / 8.2 / 8.4 / 8.5」、route.test.ts |
| 18.5 | 選択肢を次の質問として扱う | E2E + UT(B) | routes.spec.ts「8.1 / 8.2 / 8.4 / 8.5」「8.3」、route.test.ts |
| 18.6 | 生成中に経路を進捗として通知 | E2E + UT(B) | routes.spec.ts「7.1 / 7.2 / 7.3 / 7.5 / 7.6」、agent.test.ts(Codex の onRoute)、route.test.ts(SSE の順序) |
| 18.7 | 長さ制限、HTML として解釈しない | UT(B) + UT(F) | route.test.ts、chat-parts.spec.ts |
| 18.8 | 案内できるシステムの設定と、ログイン済み利用者への提供 | E2E + UT(B) | admin-settings.spec.ts「admin-view 2.10」、routes.spec.ts「chat-view 2.7」、route.test.ts |

### 質問履歴の検索(knowledge-qa-system 28 / chat-view 13)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 28.1〜28.7 | 自分の質問とセッション名の検索、語の AND・大文字小文字・記号の照合、まとめ方・並び・打ち切り・周辺の本文、検索語の 400 | E2E + UT(B) | chat.spec.ts「13.2〜13.6」、history-search.test.ts |
| 13.1〜13.9 | 検索欄、待ってからの検索・古い応答の破棄、結果の強調・ほか N 件・0 件・打ち切り、質問を選んでその位置へ、クリアで一覧に戻る、生成中、失敗、HTML として解釈しない | E2E + UT(F) | chat.spec.ts「13.2〜13.6」、chat-parts.spec.ts、chat.page.spec.ts |

### 利用状況の統計(knowledge-qa-system 29 / admin-view 8)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 29.1〜29.8 | 回答ごとの記録と移行時の作成、期間・時差での集計、SKILL・システム・モデルごと、期間・時差の 400、管理者以外の 403 | E2E + UT(B) | admin-stats.spec.ts「8.1 / 8.2 / 8.5」、stats.test.ts、env-db.test.ts「v10」 |
| 8.1〜8.8 | 統計タブ(期間・主な数値・日ごとのグラフと吹き出し・表で見る・SKILL / システム / モデルの表・注記・空と失敗)、会話を削除しても数が変わらない | E2E + UT(F) | admin-stats.spec.ts「8.1 / 8.2 / 8.5」、admin-stats.spec.ts(F)、stats-chart.spec.ts |

### AGENT 設定の版の管理と画面(knowledge-qa-system 30・31 / admin-view 2.17・9・10)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 30.1〜30.10 | 変更ごとの版(名前の変更を含む)、起動時の版、最新 100 個、一覧・ファイルで絞った一覧・差分、全体・ファイル・SKILL を戻す、直前の版の ID、409・400 | E2E + UT(B) | agent-config.spec.ts「9.1〜9.4」「9.5〜9.9」、agent-history.test.ts、agent-config.test.ts、env-db.test.ts「v11」 |
| 31.1〜31.6 / AV 2.17 | ディレクトリ構成の設定、構成のパスでのツリー・ファイル・名前の変更・版の API、構成を変えても内容と版を保つ、実行ディレクトリへの配置 | E2E + UT(B) + UT(F) | agent-config.spec.ts「2.17 / 9.2」、agent-config.test.ts、agent.test.ts、admin.spec.ts |
| AV 9.1〜9.4 / 9.10 / 4.x | 1 画面の配置、ツリー(開閉・強調・左クリックで開く・保存していない変更の確認)、右クリックのメニュー(メニューキー・Shift+F10、指示ファイル・SKILL.md には出さない)で作成・名前の変更・削除、操作後の読み直し | E2E + UT(F) | agent-config.spec.ts「9.1〜9.4」、admin-settings.spec.ts「13.4 / 13.5 / 7.3」、agent-config.spec.ts(F) |
| AV 9.5〜9.9 | 版の一覧・変わったファイル・編集エリアの差分(編集欄の内容を保つ)、ファイル・削除前・全体・SKILL を戻す、確認・409・400 | E2E + UT(F) | agent-config.spec.ts「9.5〜9.9」、agent-config.spec.ts(F) |
| AV 10.1〜10.3 | ハーネス設計タブのサブタブ(AGENT 設定・フィードバック・改善案)、開いたときの読み込み、改善案のパスを構成のパスで出す | E2E + UT(F) | agent-config.spec.ts「9.1〜9.4」、feedback.spec.ts「6.1 / 6.4」、admin.spec.ts、admin-feedback.spec.ts |

### AI に渡る内容のプレビュー(knowledge-qa-system 33 / admin-view 12)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 33.1〜33.4 | 編集中の内容のプレースホルダの置換(保存しない)、指示ファイルで渡す / 渡さない SKILL、置き換えられないプレースホルダの一覧、不正なパスの拒否 | E2E + UT(B) | agent-config.spec.ts「12.1〜12.4」、agent-config.test.ts、knowledge-multi.test.ts |
| AV 12.1〜12.5 | 「編集」/「AI に渡る内容」の切り替え、保存していない変更を含むプレビュー、渡す / 渡さない SKILL と警告、編集に戻すと続きを編集できる、ファイルを開き直すと編集に戻る | E2E + UT(F) | agent-config.spec.ts「12.1〜12.4」、agent-config.spec.ts(F)、knowledge-admin.service.spec.ts |

### システムごとの構成とサブエージェント・フック(admin-view 27・28・33)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| AV 33.1〜33.6 | ナレッジが 1 つなら表を出さない。複数のときは行(指定なし・システム)と列(ナレッジ)の表で候補を選んで保存し、その質問は候補を調べる | E2E + UT(F/B) | admin-systems.spec.ts「33.1・33.4」、knowledge-config-multi.spec.ts「52.10・53.1」 |
| AV 27.1〜27.6 | ツリーでサブエージェント・フックを作って保存し、AGENTS.md の自動生成に反映する | E2E + UT(F/B) | admin-systems.spec.ts「27.1〜」 |
| AV 28.1〜28.3 | サブエージェントの呼び出しを呼ぶたびに数え、統計の表に回数・使った回答・評価・登録なしを出す | E2E + UT(F/B) | admin-stats.spec.ts「28.1〜28.3」 |

### 任意の 2 つの版の比較(knowledge-qa-system 37 / admin-view 16)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 37.1〜37.4 | 2 つの版の間で変わったファイルと内容を返す(版の順序によらない・同じ版は空・存在しない版やファイルは 404・不正な指定は 400・管理者以外は 403・何も書き込まない) | E2E + UT(B) | agent-config.spec.ts「16.1〜16.5」、agent-history.test.ts |
| AV 16.1〜16.5 | 「比べる版」の選択欄、2 つの版の間で変わったファイルの一覧、2 つの版の差分、開いた版へのファイルの復元、直前の版・閉じる・開き直しで元に戻る、読み込みの失敗・遅れた応答 | E2E + UT(F) | agent-config.spec.ts「16.1〜16.5」、agent-config.spec.ts(F)、knowledge-admin.service.spec.ts |

### 確認用の質問集(knowledge-qa-system 36 / admin-view 15)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 36.1〜36.7 | 質問の登録・変更・削除と検証、保存済みの設定でのまとめての実行、合否(SKILL・語句・確認・エラー)、20 回の上限、実行中の重複の拒否・止める、起動時の中断、監査ログ | E2E + UT(B) | admin-eval.spec.ts「15.1〜15.6」、eval.test.ts、agent-trial.test.ts、env-db.test.ts |
| AV 15.1〜15.6 | 3 つ目の切り替え、質問の一覧と入力欄、すべて実行と経過・止める、合否と結果・回答、過去の実行の選択、空の案内 | E2E + UT(F) | admin-eval.spec.ts「15.1〜15.6」、admin-eval.spec.ts(F)、admin.spec.ts、knowledge-admin.service.spec.ts |

### AGENT 設定の版ごとの評価(knowledge-qa-system 35 / admin-view 14)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 35.1〜35.5 | 回答・フィードバックへの版の記録、版ごとの集計(遮断を数えない・並び・削除済み・記録なし・構成のパス) | E2E + UT(B) | admin-stats.spec.ts「14.1〜14.3」、stats.test.ts、env-db.test.ts |
| AV 14.1〜14.5 | 版ごとの表(列・並び・差)、削除済み・記録なしの行、注記、空の表示 | E2E + UT(F) | admin-stats.spec.ts「14.1〜14.3」、admin-stats.spec.ts(F) |

### AGENT 設定の点検(knowledge-qa-system 34 / admin-view 13)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 34.1〜34.6 | 編集中の内容の点検(保存しない)、重さの 3 段階、SKILL.md の規則、プレースホルダ、相対リンク、不正なパスの拒否 | E2E + UT(B) | agent-config.spec.ts「13.1〜13.3」、agent-lint.test.ts、agent-config.test.ts |
| AV 13.1〜13.5 | 編集中の内容の自動の点検、点検の欄(件数・重さの印・行・説明・指摘なし)、指摘を押すとその行を選ぶ(プレビューから編集に戻る)、保存を止めない・失敗の表示、別のファイルで前の指摘が消える | E2E + UT(F) | agent-config.spec.ts「13.1〜13.3」、agent-config.spec.ts(F)、knowledge-admin.service.spec.ts |

### AGENT 設定の試し実行(knowledge-qa-system 32 / admin-view 11)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| 32.1〜32.7 | 編集中のファイルを重ねた 1 回だけの実行、履歴・添付・ガードレールなし、経過と結果の SSE、記録を残さないこと、入力の誤り・不正なパス・未設定の番号の拒否、枠の共有・重複の 409・切断での中止、監査ログ | E2E + UT(B) | agent-config.spec.ts「11.1〜11.5」、agent-trial.test.ts、agent.test.ts |
| AV 11.1〜11.7 | 試し実行の欄の開閉、質問・モデル・対象システム・「編集中の内容で試す」、経過と結果の表示、使った内容の表示、止める・エラー、別のファイルを開いても結果を保つ | E2E + UT(F) | agent-config.spec.ts「11.1〜11.5」、config-trial.spec.ts、agent-config.spec.ts(F)、knowledge-admin.service.spec.ts |

### エージェント方式と OpenAI(knowledge-qa-system 43・44 / admin-view 22)

| AC | 内容 | 検証 | 該当テスト |
|---|---|---|---|
| AV 22.1・22.8 | 実行方式の選択肢に 5 つの CLI があり、「エージェント」が「AI 接続先」より上にある | E2E + UT(F) | agent-runner.spec.ts「22.8」、admin.spec.ts |
| AV 22.2・22.3 | 方式ごとの実行ファイルの欄・指示ファイルと SKILL の説明・OS のサンドボックスがない方式の注意 | E2E + UT(F) | agent-runner.spec.ts「22.2・22.3」、admin.spec.ts |
| AV 22.4〜22.6 | API 形式の表示、使えない組み合わせのエラー・保存の無効化・選択肢の注記 | E2E + UT(F) + UT(B) | agent-runner.spec.ts「22.4〜22.6」「22.6」、admin.spec.ts、settings.test.ts |
| AV 22.7・44.6 | OpenAI の API は API キー必須 | E2E + UT(F) + UT(B) | agent-runner.spec.ts「22.7」、admin.spec.ts、settings.test.ts |
| AV 22.9 | システム情報に方式ごとの設定の場所 | E2E + UT(F) + UT(B) | agent-runner.spec.ts「22.9」、admin.spec.ts、api-knowledge-admin.test.ts |
| 43.1〜43.3 | 実行方式と接続先種別の組み合わせ・API 形式の導出 | UT(B) | runner-info.test.ts、settings.test.ts、api-knowledge-admin.test.ts |
| 43.2・43.5〜43.7・44.4 | CLI の起動・環境変数・出力の読み取り・エラー(OpenCode・Claude Code・Gemini CLI・Codex) | UT(B) + 契約テスト | cli-runner.test.ts、opencode-adapter.test.ts、claude-code-adapter.test.ts、gemini-cli-adapter.test.ts、cli-runners.test.ts、contract-cli.test.ts(CLI が入っている環境のみ) ※7 |
| 43.4・43.9 | 方式ごとの指示ファイル・SKILL の配置、実行ごとの設定の場所、試し実行 | UT(B) | agent.test.ts、agent-trial.test.ts |
| 43.8 | OS のサンドボックスを使わない方式の扱い(画面の注意) | E2E + UT(B) | agent-runner.spec.ts「22.2・22.3」、runner-info.test.ts |
| 48.17〜48.22 | original-agent のサブエージェントとフック | UT(B) | original-agent-harness.test.ts |
| AV 29.1〜29.3 | エージェント設定の 4 種類の置き場所と使われるかの表・注意 | E2E + UT(F) | agent-runner.spec.ts「29」、admin.spec.ts |
| 48.1〜48.16 | original-agent(ファイル出力・読み取り専用のツール・ツール呼び出しの確認・形の誤り・上限・中止・時間切れ) | E2E + UT(B) + UT(F) | original-agent.spec.ts、agent-runner.spec.ts「22.1」「22.2・22.3」、original-agent-tools.test.ts、original-agent-output.test.ts、original-agent-script.test.ts、original-agent-runner.test.ts、llm-client.test.ts、env-db.test.ts(v17)、admin.spec.ts |
| 43.10 | 接続テストを方式の API 形式で行う | UT(B) | llm-client.test.ts、api-knowledge-admin.test.ts |
| 44.1〜44.3 | OpenAI の API の接続先種別(Codex の組み込みの接続先・`CODEX_API_KEY`) | UT(B) | agent.test.ts、settings.test.ts |
| 44.5 | 保存済みの「OpenAI 互換」の移行(DB マイグレーション v16) | UT(B) | env-db.test.ts |

### Requirement 15: 品質とライセンス

| AC | 内容 | 検証 |
|---|---|---|
| 15.1 | 単体テスト(Angular 標準 / jest)と Playwright E2E | 本書・`backend-unit-test-spec.md`・`frontend-unit-test-spec.md` |
| 15.2 | カバレッジ 100% 目標、未達理由の記載 | バックエンド 100%。フロントエンドの未達理由は `frontend-unit-test-spec.md` 5 章 |
| 15.3 | 無料・商用利用可ライセンスのみ、確認スクリプト | `npm run check:licenses`(`scripts/check-licenses.mjs`) |

### 注記

- ※1 E2E では多数のログインを行うため上限を 1000 回にして起動している。E2E では制限ヘッダが返ることを確認し、上限超過の 429 はバックエンド単体テストで検証する。
- ※2 E2E 環境には LLM / Embedding サーバが無い。モデルが必要な動作は、`FakeLlm` を使った単体テストで検証する。
- ※3 実際の Codex CLI(0.177.1)を、OpenAI Responses API 互換のスタブサーバに接続して動作を確認した(実装時の手動確認)。Codex への入力には、AGENTS.md・ナレッジ検索 SKILL・置換済みのナレッジパスが含まれ、最終回答が画面に返ることを確認した。
- ※4 時間経過(タイムアウト・定期実行)は、偽タイマーや時刻を差し替えた単体テストで検証する。
- ※5 保持日数の経過を待てないため、DB の有効期限を過去の時刻に書き換えて期限切れを再現する。
- ※6 E2E 環境のヘッドレス Chromium は、`Content-Disposition` の `filename*`(RFC 5987)が非 ASCII の場合にダウンロード名を `download` とする(ASCII 以外を含む `été.txt` でも同じ。アプリに依存しない環境の挙動)。日本語名はレスポンスヘッダで検証し、ブラウザでのダウンロード名は ASCII 名のファイルで検証する。
- ※7 OpenCode・Claude Code・Gemini CLI の実機は E2E の環境に入れない。出力の形は、実際の CLI を模擬の LLM につないで記録した出力(`backend/test/fixtures/agent-cli/`)でアダプタを検証し、CLI が入っている環境では `contract-cli.test.ts` が実物の CLI で確かめる(実装時は Claude Code 2.1.352 で通過)。

## 6. 実施結果

| 項目 | 結果 |
|---|---|
| 実施日 | 2026-12-22 |
| テストケース | 190 件中 190 件合格 |
| 所要時間 | 約 3 分(フロントエンドのビルドを含む) |

### E2E で見つかり修正した不具合

| 不具合 | 原因 | 対応 |
|---|---|---|
| ナレッジの画像・生ファイルが 404 になる | データ・ナレッジの配置先の親パスにドットディレクトリ(例: `.work`)があると、`res.sendFile` が既定でドットファイルとして拒否する | パス検証済みのため `dotfiles: 'allow'` を指定。バックエンド単体テストの一時ディレクトリを `.qa-tests/` 配下に変更して常に検証 |
| 管理画面の AGENTS.md / SKILL エディタが空になる(保存すると内容が消える) | zoneless 構成で、非同期読込後に通常プロパティへ代入しても再描画されない | signal に変更し、回帰テストを追加 |
| セッションの改名・削除ボタンにキーボードで到達できない | 非ホバー時に `display: none` | `opacity` で隠し、`:focus-within` とタッチ端末では表示 |

## 7. テストケース一覧

| No | ファイル | テストケース | 結果 |
|---|---|---|---|
| 1 | admin-audit.spec.ts | Requirement 25: 監査ログの検索(管理者) › 25.1〜25.3 / 25.6 キーワード(空白区切りは AND・大文字小文字を区別しない)と操作で絞り込み、該当なしは表に示し、条件をクリアすると戻る | 合格 |
| 2 | admin-audit.spec.ts | Requirement 25: 監査ログの検索(管理者) › 25.4 開始日・終了日で期間を絞り込み(片方だけでもよい)、開始日が終了日より後なら検索せずメッセージを出す | 合格 |
| 3 | admin-audit.spec.ts | Requirement 25: 監査ログの検索(管理者) › 25.9 記録は文字として表示する | 合格 |
| 4 | admin-eval.spec.ts | admin-view Requirement 15: 確認用の質問集 › 15.1〜15.6 質問を登録してまとめて実行すると合否と結果が出て、編集・削除できる | 合格 |
| 5 | admin-help.spec.ts | admin-view Requirement 32: ハーネス設計と管理者ガイドの表示 › 32.1〜32.5 「i」とリンクからガイドを開き、目次と 2 つのガイドの間を移動できる | 合格 |
| 6 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.1 設定を保存すると即時反映される(タイトル) | 合格 |
| 7 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › admin-view 2.11 表示形式の規則を管理画面で保存すると、ナレッジ画面の表示形式に反映される | 合格 |
| 8 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › admin-view 2.10 案内できるシステムを 1 行 1 件で保存すると、ログイン済みのアプリ設定に反映される | 合格 |
| 9 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.2 不正な設定値は拒否されエラー箇所が表示される | 合格 |
| 10 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.6 API キーは画面に平文で再表示されない | 合格 |
| 11 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.7 接続テストの結果が表示される | 合格 |
| 12 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.7 接続テストは保存前の編集中の値で確かめ、要約モデルが空なら要約モデルテストは押せない | 合格 |
| 13 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 軽量モデル(ガードレール・要約)も接続先種別を選べ、ベース URL の既定値と OpenAI の API キー必須が AI 接続先と同じく働く | 合格 |
| 14 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.3 / 7.2 AGENTS.md を保存するとワークスペースへ反映される | 合格 |
| 15 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 13.4 / 13.5 / 7.3 SKILL を右クリックのメニューで作成・編集・削除し、規則違反は拒否する | 合格 |
| 16 | admin-settings.spec.ts | Requirement 13 / 7: 管理者設定とエージェント設定 › 14.5 ナレッジ・原本ディレクトリは表示のみで画面から変更できない | 合格 |
| 17 | admin-settings.spec.ts | Requirement 7: エージェント実行基盤(画面から確認できる範囲) › 7.2 / 7.3 保存した AGENTS.md と SKILL が次回の質問から実行ディレクトリへ配置される | 合格 |
| 18 | admin-stats.spec.ts | admin-view Requirement 8: 統計タブ › 8.1 / 8.2 / 8.5 質問とフィードバックが統計タブの数値と SKILL の表に反映され、会話を削除しても数は変わらない | 合格 |
| 19 | admin-stats.spec.ts | admin-view Requirement 8: 統計タブ › 28.1〜28.3 サブエージェントの呼び出し回数が、呼び出すたびに数えられて表に出る | 合格 |
| 20 | admin-stats.spec.ts | admin-view Requirement 8: 統計タブ › 14.1〜14.3 AGENT 設定を保存してから質問して評価すると、新しい版の行に回答と評価が数えられ、「記録なし」の行は最後に出る | 合格 |
| 21 | admin-systems.spec.ts | admin-view Requirement 33: システムごとの構成 › 33.1・33.4 ナレッジが 1 つなら、表の代わりに選ぶ必要がないことを示す | 合格 |
| 22 | admin-systems.spec.ts | admin-view Requirement 27: サブエージェントとフック › 27.1〜27.8 ツリーでサブエージェントとフックを作って保存し、AGENTS.md の自動生成に反映される | 合格 |
| 23 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › 2.8 初期管理者アカウントが環境変数から作成されている | 合格 |
| 24 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › 2.1 / 2.2 アカウントを追加すると一覧に表示され、重複ユーザ名は拒否される | 合格 |
| 25 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › 2.4 / 2.7 ロール変更が次の要求から適用され、一般ユーザは管理画面・管理 API を使えない | 合格 |
| 26 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › 2.5 管理者が他ユーザのパスワードをリセットできる | 合格 |
| 27 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › 2.3 アカウント削除で会話履歴も削除される | 合格 |
| 28 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › 2.6 自分自身の削除・降格・停止はできない | 合格 |
| 29 | admin-users.spec.ts | Requirement 2: アカウント管理(管理者) › admin-view 24 アカウントを検索すると該当だけが残り、絞った行でロールを変更できる。クリアで全件に戻り、一致しない語では案内が出る | 合格 |
| 30 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 9.1〜9.4 / 9.10 / 10.1 ツリーのファイルを開いて編集し、帯の「変更を保存」で履歴に版が出る。右クリックで作成・名前の変更・削除ができる(保存までは未保存の変更) | 合格 |
| 31 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 17.1〜17.6 編集・作成・名前の変更・削除をまとめて、メモ付きの 1 つの版として保存する。SKILL の名前の変更だけなら「名前を変更」の版になる | 合格 |
| 32 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 9.5〜9.9 版の変わったファイルの差分を編集エリアに出し、ファイル・削除前・全体・SKILL を戻せる | 合格 |
| 33 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 19.1〜19.6 SKILL を zip で書き出し、zip の SKILL を確かめて未保存の変更に加え、保存すると 1 つの版になる。置き換えは編集・削除・追加になる | 合格 |
| 34 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 20.1〜20.6 編集中にほかの画面が保存すると知らせる。同じファイルなら警告して保存を止め、承知すれば保存できる。別のファイルなら取り込み、未保存の変更は残る | 合格 |
| 35 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 16.1〜16.5 履歴で開いた版を別の版と比べ、2 つの版の差分から、そのファイルを開いた版に戻せる | 合格 |
| 36 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 2.17 / 9.2 構成を Claude Code に変えると、ツリー・履歴のパスが .claude/skills と CLAUDE.md になる | 合格 |
| 37 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 11.1〜11.5 試し実行: 編集中の AGENTS.md で質問でき、保存済みの設定・版・会話は変わらない | 合格 |
| 38 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 12.1〜12.4 AI に渡る内容: 保存していない AGENTS.md のプレースホルダを置き換えた姿が出て、編集に戻ると内容が残る | 合格 |
| 39 | agent-config.spec.ts | admin-view Requirement 9 / 10: AGENT 設定の画面 › 13.1〜13.3 点検: 保存していない SKILL.md の誤りが行とともに出て、指摘を押すとその行が選ばれる。直すと指摘が消える | 合格 |
| 40 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.8 「エージェント」が「AI 接続先」より上に並び、22.1 実行方式の選択肢に 4 つの CLI がある | 合格 |
| 41 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.2・22.3 方式ごとに実行ファイルの欄と説明が変わり、OS のサンドボックスがない方式には注意が出る | 合格 |
| 42 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.4〜22.6 Claude Code + OpenAI 互換はエラーで保存できず、LiteLLM にすると API 形式が決まって保存できる | 合格 |
| 43 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.6 Gemini CLI は LiteLLM だけ。Ollama はエラーになる | 合格 |
| 44 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.10 vLLM・llama.cpp は、選ぶと既定のベース URL と API 形式が入り、Claude Code でも保存できる。Gemini CLI では使えない | 合格 |
| 45 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.7 OpenAI は API キーが必須で、入れると保存できる | 合格 |
| 46 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 22.9 システム情報に、選んだ方式の設定の場所が出る | 合格 |
| 47 | agent-runner.spec.ts | Requirement 22: エージェント方式と接続先の組み合わせ › 29.1〜29.3 サブエージェントとフックが使われるかを表で示し、使われないときは理由を出す | 合格 |
| 48 | auth.spec.ts | Requirement 1: 認証 › 1.1 正しい資格情報でログインすると HttpOnly Cookie が発行されチャット画面へ遷移する | 合格 |
| 49 | auth.spec.ts | Requirement 1: 認証 › 1.2 誤ったパスワード・存在しないユーザは同一メッセージで拒否される | 合格 |
| 50 | auth.spec.ts | Requirement 1: 認証 › 1.3 未ログインでは画面はログインへリダイレクト、API は 401 | 合格 |
| 51 | auth.spec.ts | Requirement 1: 認証 › 1.4 ログアウトで Cookie が無効化されログイン画面へ遷移する | 合格 |
| 52 | auth.spec.ts | Requirement 1: 認証 › 1.5 停止されたアカウントはログインも API も拒否される | 合格 |
| 53 | auth.spec.ts | Requirement 1: 認証 › 1.6 パスワード変更後は新しいパスワードでのみログインできる | 合格 |
| 54 | auth.spec.ts | Requirement 1: 認証 › 1.7 ログイン API にレート制限が適用されている(閾値超過の 429 はバックエンド単体テストで検証) | 合格 |
| 55 | auth.spec.ts | Requirement 1: 認証 › 1.8 パスワードは bcrypt ハッシュで保存される | 合格 |
| 56 | chat.spec.ts | Requirement 3: セッションと会話履歴 › 3.1〜3.5 / 3.7 セッションの作成・自動タイトル・選択・改名・削除・永続化 | 合格 |
| 57 | chat.spec.ts | Requirement 3: セッションと会話履歴 › 3.6 他ユーザのセッションは 404 で内容を開示しない | 合格 |
| 58 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › chat-view 2.10 入力欄が空のとき ↑ で前の質問、↓ で次の質問を入力欄に出す | 合格 |
| 59 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › 4.1 / 4.3 / 4.5 同一セッションの履歴のみを渡して回答し、保存・表示する | 合格 |
| 60 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › 4.2 生成中は進捗を表示し、入力はできるが質問は同時に送られない(送信待ちに積まれる) | 合格 |
| 61 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › 19.1〜19.5 回答の生成を中止でき、中止の表示は再読み込みの後も残り、送信待ちは止まる | 合格 |
| 62 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › 14.1〜14.3・14.5 生成中の入力を送信待ちに積み、取り消せ、回答の後に順に送られる | 合格 |
| 63 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › 4.2 生成中に上部の「チャット」で移っても、その回答は移った先に出ず、元のセッションに戻ると表示される | 合格 |
| 64 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › chat-view 9.1〜9.3・knowledge-qa-system 23 思考の過程を生成中に出し、回答では折りたたんで残す | 合格 |
| 65 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › chat-view 2.8 / 2.9・knowledge-qa-system 3.7 質問の日時と回答時間を表示し、再読み込み後も同じく表示する | 合格 |
| 66 | chat.spec.ts | Requirement 4: 履歴を踏まえた質問応答 › 4.4 AI 実行エラー時はエラー状態のメッセージとして保存される | 合格 |
| 67 | chat.spec.ts | Requirement 5: 会話履歴の圧縮 › 5.1〜5.4 / 5.6 閾値を超えると古い履歴を要約し、要約は上限文字数以内で更新される | 合格 |
| 68 | chat.spec.ts | chat-view Requirement 11: セッションのピン留め › 11.1〜11.5 ピン留めすると「ピン留め」の欄に移って再読み込み後も残り、外すと「最近」に戻る | 合格 |
| 69 | chat.spec.ts | chat-view Requirement 13: 質問履歴の検索 › 13.2〜13.6 検索で一致したセッションと質問が強調付きで出て、質問を選ぶとその質問が見え、クリアで一覧に戻る | 合格 |
| 70 | chat.spec.ts | chat-view Requirement 15: サイドバーの開閉 › 15.2 / 15.3 / 15.5 閉じると帯になって会話の欄が広がり、開くと検索の入力が残る。再読み込みしても閉じたまま | 合格 |
| 71 | chat.spec.ts | chat-view Requirement 16: スクロールする範囲 › 16.1 折りたたみを開いても、画面全体にはスクロールバーが出ない(スクロールするのは会話の欄だけ) | 合格 |
| 72 | chat.spec.ts | chat-view Requirement 16: スクロールする範囲 › 16.2 管理画面とアカウント画面は、スクロールする欄が画面の幅いっぱいで、中身は中央に寄る | 合格 |
| 73 | chat.spec.ts | chat-view Requirement 16: スクロールする範囲 › 16.3 狭い画面の設定タブでは、保存の帯が欄の幅に収まり、横にスクロールしない | 合格 |
| 74 | feedback.spec.ts | chat-view Requirement 12: 回答へのフィードバック › 12.2 / 12.4 / 12.7 「役に立たなかった」とメモを保存し、再読み込み後も出て、取り消せる | 合格 |
| 75 | feedback.spec.ts | admin-view Requirement 6 / 7: フィードバックタブと改善案 › 6.1 / 6.4 / 7.3 / 7.4 / 7.6 付けたフィードバックが一覧と詳細に出て、改善案を仮適用して保存すると対応済みになり一覧から消える | 合格 |
| 76 | feedback.spec.ts | admin-view Requirement 6 / 7: フィードバックタブと改善案 › 18.4 / 18.5 修整を取り入れず対応完了にでき、改善案の後に内容が変わっていれば仮適用しない | 合格 |
| 77 | feedback.spec.ts | admin-view Requirement 21: 改善案の自動作成 › 21.1〜21.5 設定を保存でき、今すぐの作成で作った改善案が表とサブタブの数に出て、開いて対応完了にすると対応済みになる | 合格 |
| 78 | files.spec.ts | Requirement 9: ファイル添付とダウンロード › 9.1 / 9.3 / 9.5 添付ファイルを AI が参照し、生成ファイルをダウンロードできる | 合格 |
| 79 | files.spec.ts | Requirement 9: ファイル添付とダウンロード › 9.2 許可されていない拡張子・上限超過のファイルは拒否される | 合格 |
| 80 | files.spec.ts | Requirement 9: ファイル添付とダウンロード › 9.4 所有者以外はダウンロードできない(404) | 合格 |
| 81 | files.spec.ts | Requirement 10: 一時ファイルの期限削除 › 10.3 / 10.1 期限切れは画面で「期限切れ」と表示され 404、クリーンアップでディスクと DB から削除される | 合格 |
| 82 | files.spec.ts | Requirement 10: 一時ファイルの期限削除 › 10.4 保持日数を管理画面から変更すると以降のファイルに適用される | 合格 |
| 83 | glossary.spec.ts | admin-view Requirement 34 / knowledge-view Requirement 14: 用語辞書 › 34.1〜34.3・14.1・14.2 登録すると、同じ意味の言葉でも検索し、入力した言葉だけにも戻せる | 合格 |
| 84 | guardrail.spec.ts | Requirement 6: ガードレール › 6.1 / 6.2 / 6.6 禁止パターンに一致する質問は AI を呼ばずに遮断し、監査ログに記録する | 合格 |
| 85 | guardrail.spec.ts | Requirement 6: ガードレール › 6.4 最大文字数を超える質問は遮断する | 合格 |
| 86 | guardrail.spec.ts | Requirement 6: ガードレール › 6.5 Embedding サービス利用不可時は fail-open なら通過、fail-closed なら遮断 | 合格 |
| 87 | knowledge-view.spec.ts | knowledge-view Requirement 3: Excel 表示の再現性 › 3.1 画像を配置されたセルの位置と大きさで表に重ねる(2px 以内) | 合格 |
| 88 | knowledge-view.spec.ts | knowledge-view Requirement 3: Excel 表示の再現性 › 3.2 / 3.3 列幅・行の高さを反映し、非表示の行・列は表示しない | 合格 |
| 89 | knowledge-view.spec.ts | knowledge-view Requirement 3: Excel 表示の再現性 › 3.4 / 3.5 結合セルを 1 つのセルとして表示し、太字・背景色を反映する | 合格 |
| 90 | knowledge-view.spec.ts | knowledge-view Requirement 3: Excel 表示の再現性 › 3.6 表示できない形式(EMF)の画像は枠を出し、表の表示は続く | 合格 |
| 91 | knowledge-view.spec.ts | knowledge-view Requirement 3: Excel 表示の再現性 › 3.8 収まらない文字は、右の値のあるセルの手前まではみ出して表示する | 合格 |
| 92 | knowledge-view.spec.ts | knowledge-view Requirement 4 / 2.10: 章への移動とエラー表示 › 4.1 / 4.2 / 4.6 / 4.8 同じファイル内の章へスクロールし、URL に章が残り、再読込でも同じ章を表示する | 合格 |
| 93 | knowledge-view.spec.ts | knowledge-view Requirement 4 / 2.10: 章への移動とエラー表示 › 4.3 / 4.4 / 4.7 別ファイルは先頭、別ファイルの章はその章、存在しない章は先頭を表示する | 合格 |
| 94 | knowledge-view.spec.ts | knowledge-view Requirement 4 / 2.10: 章への移動とエラー表示 › 4.5 チャットの回答中の章付きの根拠リンク([x](knowledge/a.md#章))から、その章を表示する | 合格 |
| 95 | knowledge-view.spec.ts | knowledge-view Requirement 4 / 2.10: 章への移動とエラー表示 › 2.10 存在しないファイル・ルート外の指定では「ファイルが見つかりません」と表示する | 合格 |
| 96 | knowledge-view.spec.ts | knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示 › 5.1 / 19.1 コード形式は行番号付きで色分けし、表示形式名を出す | 合格 |
| 97 | knowledge-view.spec.ts | knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示 › 5.2 / 19.4 拡張子なし・独自拡張子の読めるテキストはプレーンテキスト、読めないものはその他 | 合格 |
| 98 | knowledge-view.spec.ts | knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示 › 5.3 / 5.4 CSV は先頭行を見出しにした表で表示し、引用符内のカンマ・改行・"" を 1 つのセルにする。テキストに切り替えられる | 合格 |
| 99 | knowledge-view.spec.ts | knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示 › 5.3 TSV はタブ区切りの表で表示する | 合格 |
| 100 | knowledge-view.spec.ts | knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示 › 19.2 / 19.3 / 19.6 管理設定の規則(独自拡張子・ディレクトリ・ファイル名)が一覧と表示に反映される | 合格 |
| 101 | knowledge-view.spec.ts | knowledge-view Requirement 5 / knowledge-qa-system Requirement 19: テキストファイルの表示 › knowledge-qa-system 9.8 / 9.9 チャットの回答の言語名付きコードブロックを色分けし、対応外の言語はそのまま表示する | 合格 |
| 102 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 5.1 XML は行番号付きで色分けする | 合格 |
| 103 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 6.1 / 6.2 / 6.4 / 20.1 / 20.2 HTML を隔離した枠にレンダリングし、相対パスの画像・CSS を反映し、スクリプト・外部画像・フォームを止める | 合格 |
| 104 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 6.3 HTML のソースを行番号付きで色分けして表示する | 合格 |
| 105 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 20.1 HTML の配信口はスクリプトを止めるヘッダを付け、直接開いてもスクリプトは動かない | 合格 |
| 106 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 7.1 / 7.3 / 7.6 Word をページの体裁で表示し、見出し・表・画像を反映して横にはみ出さない | 合格 |
| 107 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 7.2 / 7.3 / 7.6 PowerPoint のスライドを順に並べ、番号・図形・表を表示して横にはみ出さない | 合格 |
| 108 | knowledge-view.spec.ts | knowledge-view Requirement 6 / 7 / knowledge-qa-system Requirement 20: HTML・Word・PowerPoint の表示 › 2.6 / 7.5 旧形式・壊れたファイルは表示できない旨とダウンロードを案内する | 合格 |
| 109 | knowledge-view.spec.ts | knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示 › 10.1 / 10.8 ページの枠を縦に並べて「n / 総数」を付け、種類名を出す | 合格 |
| 110 | knowledge-view.spec.ts | knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示 › 10.2 / 10.3 表示領域の幅に合わせて縮小し、画像と文字(英字・日本語)を描いて文字を選択できる | 合格 |
| 111 | knowledge-view.spec.ts | knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示 › 10.5 リンク: https は新しいタブ、文書内は 3 ページ目へスクロール、危険なものは置かない | 合格 |
| 112 | knowledge-view.spec.ts | knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示 › 10.7 表示できない PDF は理由とダウンロードを案内する | 合格 |
| 113 | knowledge-view.spec.ts | knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示 › 42.3 / 42.5 描画に要るファイルはアプリから配信され、外部へは通信しない | 合格 |
| 114 | knowledge-view.spec.ts | knowledge-view Requirement 10 / knowledge-qa-system Requirement 42: PDF の表示 › 42.6 ファイル名の検索には出て、全文検索では中身を読まない | 合格 |
| 115 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.1 / 8.2 / 8.5 / 21.3 全文検索はテキスト系のファイルだけから一致した行を返し、一致部分を強調する | 合格 |
| 116 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 21.4 / 8.9 正規表現・大文字小文字の区別、0 件の表示 | 合格 |
| 117 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.1 / 21.5 ディレクトリの絞り込み(部分一致・正規表現、上位のいずれかが一致) | 合格 |
| 118 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.4 / 21.2 ファイル名検索は名前の一致部分とディレクトリを表示する(種類を問わない) | 合格 |
| 119 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.7 一致した行を押すと、コードはその行を強調して表示位置まで移動する | 合格 |
| 120 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.7 同じ行を選び直すと、スクロールした後でももう一度その行へ移動する | 合格 |
| 121 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.7 CSV を「表」に切り替えた後に同じ行を選び直すと、テキストに戻してその行へ移動する | 合格 |
| 122 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.7 長い行の帯は、横にスクロールしても行に付いて動く | 合格 |
| 123 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.7 Markdown は一致した行の直前の見出しまで移動する | 合格 |
| 124 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.6 / 8.3 ファイルを開いても結果は残り、クリアで開いていた状態のツリーに戻る | 合格 |
| 125 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.8 / 21.8 サイズの上限を超えるファイルは検索せず、その数を表示する | 合格 |
| 126 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 21 / knowledge-qa-system 15 隠しファイルとナレッジ外を指すリンクの中身は検索されない | 合格 |
| 127 | knowledge-view.spec.ts | knowledge-view Requirement 8 / knowledge-qa-system Requirement 21: ナレッジの検索 › 8.10 / 21.6 正規表現の誤りは誤りのある欄の近くに表示する | 合格 |
| 128 | knowledge-view.spec.ts | knowledge-view Requirement 11: ツリーの読み直し › 11.1〜11.6 裏で増えたファイルは読み直すと開いたディレクトリに出て、消えたファイルは外れる。開いているファイルと URL は変わらない | 合格 |
| 129 | knowledge-view.spec.ts | knowledge-view Requirement 12: サイドバーの開閉 › 12.2〜12.4 / 12.6 / 12.7 閉じるとファイルの表示が広がり PDF も広がった幅に合わせる。開くと検索とツリーは閉じる前のまま、URL は変わらない | 合格 |
| 130 | knowledge-view.spec.ts | knowledge-view Requirement 13: Excel 表示の改善 › 13.1・13.3・13.6・13.7・13.9 印刷範囲、図形、書式、条件付き書式を表示する | 合格 |
| 131 | knowledge-view.spec.ts | knowledge-view Requirement 13: Excel 表示の改善 › 13.4・13.5 マウスとキーボードでセルを選び、コピーする | 合格 |
| 132 | knowledge-view.spec.ts | knowledge-view Requirement 13: Excel 表示の改善 › 13.4 右の空のセルへはみ出した文字の上を押すと、下にあるセルを選ぶ | 合格 |
| 133 | knowledge-view.spec.ts | knowledge-view Requirement 13: Excel 表示の改善 › 13.10 シート内を検索して、一致したセルを選ぶ | 合格 |
| 134 | knowledge-view.spec.ts | knowledge-view Requirement 13: Excel のグラフと SmartArt › 13.3・13.11・13.12 図形・グラフ・SmartArt の中身を描く | 合格 |
| 135 | knowledge.spec.ts | Requirement 11: 根拠ファイルのリンクと原本 › 11.1〜11.3 / 12.1 作業ディレクトリからの相対パスの Markdown リンクの根拠はリンク化され、内容と原本 Excel(フロントマター指定)をシート指定で表示できる | 合格 |
| 136 | knowledge.spec.ts | Requirement 11: 根拠ファイルのリンクと原本 › 11.3 原本ディレクトリ内の同名 Excel も原本として見つかる | 合格 |
| 137 | knowledge.spec.ts | Requirement 11: 根拠ファイルのリンクと原本 › 11.3 / 12.3 フロントマターの source で指した原本 PDF を、種類の名前の付いたリンクとボタンから開ける | 合格 |
| 138 | knowledge.spec.ts | Requirement 11: 根拠ファイルのリンクと原本 › 11.4 / 12.2 存在しない・ナレッジ外のパスはリンク化しない | 合格 |
| 139 | knowledge.spec.ts | Requirement 12: ナレッジブラウザ › 12.1 ツリー表示(ディレクトリ優先・隠しファイル除外) | 合格 |
| 140 | knowledge.spec.ts | Requirement 12: ナレッジブラウザ › 12.2 Markdown は表・mermaid・相対パス画像を含めてレンダリングする | 合格 |
| 141 | knowledge.spec.ts | Requirement 12: ナレッジブラウザ › 12.3〜12.6 画像・テキスト・Excel(参照専用)・非対応形式 | 合格 |
| 142 | knowledge.spec.ts | Requirement 12: ナレッジブラウザ › 12.x URL 直接指定でツリーが展開され選択状態になる | 合格 |
| 143 | models.spec.ts | Requirement 16: モデルの選択 › モデルの表があっても、設定タブはページの中だけがスクロールし、ページ全体は伸びない(保存の帯の下に余白が出ない) | 合格 |
| 144 | models.spec.ts | Requirement 16: モデルの選択 › 16.1〜16.4 利用者がモデルを選び、セッションに保存され、回答に使ったモデルが表示される | 合格 |
| 145 | models.spec.ts | Requirement 16: モデルの選択 › 16.5 管理者が選択肢から外したモデルのセッションは既定のモデルで回答する | 合格 |
| 146 | models.spec.ts | Requirement 13 / 7: LLM 接続設定 › 13.8 接続先種別を選ぶと API 形式(とベース URL)が自動入力され、同時接続数・タイムアウトを設定できる | 合格 |
| 147 | models.spec.ts | Requirement 13 / 7: LLM 接続設定 › 7.6 同時接続数はシステム全体(全アカウント合計)で制限され、超えた質問は順番待ちになる | 合格 |
| 148 | models.spec.ts | admin-view Requirement 2.12〜2.16: 接続先のモデル一覧からの選択 › 2.12〜2.15 モデルの表で保存済みの行を確かめ、接続先から取得した行から選んで保存すると利用者の選択肢に反映される | 合格 |
| 149 | models.spec.ts | admin-view Requirement 2.12〜2.16: 接続先のモデル一覧からの選択 › 2.14 / 2.16 取得できないときは理由を表示し、行を追加して保存できる | 合格 |
| 150 | original-agent.spec.ts | Requirement 48: original-agent › 48.2・48.3・48.5 ナレッジを検索して読み、根拠つきで回答する。検索と読み取りが思考の過程に残る | 合格 |
| 151 | original-agent.spec.ts | Requirement 48: original-agent › 48.9〜48.11 ファイル出力は既定で無効。有効にすると、作ったファイルが回答に付く | 合格 |
| 152 | original-agent.spec.ts | Requirement 48: original-agent › 48.12〜48.16 スクリプトの実行は既定で無効。有効にすると注意が出て、SKILL のスクリプトの結果が回答に反映され、監査ログに残る | 合格 |
| 153 | original-agent.spec.ts | Requirement 48: original-agent › 48.7・48.8 接続テストは、ツール呼び出しが返ることまで確かめる | 合格 |
| 154 | rendering.spec.ts | Requirement 8: 回答のレンダリング › 8.1 / 8.2 / 8.3 Markdown・mermaid・画像をレンダリングする | 合格 |
| 155 | rendering.spec.ts | Requirement 8: 回答のレンダリング › 8.6 回答の本文を Markdown のままクリップボードへコピーできる | 合格 |
| 156 | rendering.spec.ts | Requirement 8: 回答のレンダリング › 8.6 HTTP(Clipboard API が使えない環境)でもコピーできる | 合格 |
| 157 | rendering.spec.ts | Requirement 8: 回答のレンダリング › 8.4 危険な HTML はサニタイズされスクリプトが実行されない | 合格 |
| 158 | rendering.spec.ts | Requirement 8: 回答のレンダリング › 8.5 不正な mermaid は元のコードを表示し画面を壊さない | 合格 |
| 159 | routes.spec.ts | chat-view Requirement 7 / 8: 経路の表示と確認(問い返し) › 7.1 / 7.2 / 7.3 / 7.5 / 7.6 生成中は途中の経路、完了後は確定した経路と選んだ理由を表示する | 合格 |
| 160 | routes.spec.ts | chat-view Requirement 7 / 8: 経路の表示と確認(問い返し) › 7.4 経路を取り出せなかった回答には経路を出さない | 合格 |
| 161 | routes.spec.ts | chat-view Requirement 7 / 8: 経路の表示と確認(問い返し) › 8.1 / 8.2 / 8.4 / 8.5 確認の選択肢を押すと質問として送られ、回答済みになる | 合格 |
| 162 | routes.spec.ts | chat-view Requirement 7 / 8: 経路の表示と確認(問い返し) › 8.3 確認中も入力欄から自由に質問できる(回答済みにはならない) | 合格 |
| 163 | routes.spec.ts | chat-view Requirement 2.7: ウェルカムの案内できるシステム › 案内できるシステムを設定するとウェルカムに一覧が出る | 合格 |
| 164 | routes.spec.ts | chat-view Requirement 10 / knowledge-qa-system 24: 対象システムの指定 › 10.1 / 10.3 / 10.6 / 24.3 対象システムを選んで送ると AI に指定が渡り、質問に名前が出て、再読み込み後も残る | 合格 |
| 165 | routes.spec.ts | chat-view Requirement 10 / knowledge-qa-system 24: 対象システムの指定 › 10.7 ウェルカムのシステムを押すと対象システムに選ばれる | 合格 |
| 166 | security.spec.ts | Requirement 14: セキュリティ › 14.1 パストラバーサル・絶対パス・隠しファイル・シンボリックリンク脱出は拒否される | 合格 |
| 167 | security.spec.ts | Requirement 14: セキュリティ › 14.2 プロジェクト・データ・ナレッジ親ディレクトリの中身はウェブから見えない | 合格 |
| 168 | security.spec.ts | Requirement 14: セキュリティ › 14.3 状態変更 API は CSRF トークンなしでは拒否される | 合格 |
| 169 | security.spec.ts | Requirement 14: セキュリティ › 14.4 セキュリティヘッダが付与される | 合格 |
| 170 | security.spec.ts | Requirement 14: セキュリティ › 14.4 CSP 違反がなく画面が動作する | 合格 |
| 171 | admin-multi.spec.ts | admin-view: 複数のナレッジ › 3.4 / 4.10 指示ファイル・SKILL の編集エリアにナレッジの場所(knowledge/<名前>/)と環境変数の表を出す | 合格 |
| 172 | admin-multi.spec.ts | admin-view: 複数のナレッジ › 3.6 / 3.7 AGENTS.md を設定から自動生成し、保存するまで反映しない | 合格 |
| 173 | admin-multi.spec.ts | admin-view: 複数のナレッジ › 4.8 / 4.9 / 4.11 スキルの参照するナレッジは、ファイルに書いた knowledge/<名前>/ から決まる | 合格 |
| 174 | admin-multi.spec.ts | admin-view: 複数のナレッジ › 5.1 システム情報にナレッジごとの番号と環境変数の名前・値を表示する | 合格 |
| 175 | knowledge-config-multi.spec.ts | knowledge-qa-system: ナレッジごとの AGENT 設定 › 52 フォルダの設定は読み取り専用で出し、管理画面で指示と説明を登録できる | 合格 |
| 176 | knowledge-config-multi.spec.ts | knowledge-qa-system: ナレッジごとの AGENT 設定 › 52.8・53 / でプロンプトを呼び出し、調べたナレッジと理由を回答に出す | 合格 |
| 177 | knowledge-config-multi.spec.ts | knowledge-qa-system: ナレッジごとの AGENT 設定 › 54 複数のナレッジは並行して調べ、状態を出してから 1 つの回答にまとめる | 合格 |
| 178 | knowledge-config-multi.spec.ts | knowledge-qa-system: ナレッジごとの AGENT 設定 › 54.9 一部の調査が失敗しても回答し、調べられなかったナレッジを示す | 合格 |
| 179 | knowledge-config-multi.spec.ts | knowledge-qa-system: ナレッジごとの AGENT 設定 › 53.5 選べないときは、すべてのナレッジを調べる | 合格 |
| 180 | knowledge-config-multi.spec.ts | knowledge-qa-system: ナレッジごとの AGENT 設定 › 52.10・53.1 システムごとの構成で調べるナレッジが決まり、その質問はそのナレッジを調べる | 合格 |
| 181 | knowledge-multi.spec.ts | knowledge-view Requirement 9: 表示するナレッジの切替 › 9.1 / 9.3 / 9.9 最初のナレッジを表示し、選択欄で切り替えるとツリーが替わり、開いていたファイルが閉じる | 合格 |
| 182 | knowledge-multi.spec.ts | knowledge-view Requirement 9: 表示するナレッジの切替 › 9.3 / 9.4 検索は選択中のナレッジの中だけで行い、切り替えると結果を閉じる | 合格 |
| 183 | knowledge-multi.spec.ts | knowledge-view Requirement 9: 表示するナレッジの切替 › 9.5 / 9.6 チャットの根拠リンクから別のナレッジのファイルを開くと、そのナレッジを選び、名前を表示する(再読込でも同じ) | 合格 |
| 184 | knowledge-multi.spec.ts | knowledge-view Requirement 9: 表示するナレッジの切替 › 9.5 原本 Excel もナレッジパスで開き、そのナレッジを選ぶ | 合格 |
| 185 | knowledge-multi.spec.ts | knowledge-view Requirement 9: 表示するナレッジの切替 › 9.7 Markdown の相対リンクは同じナレッジの中のファイルとして開く(別のナレッジへは出ない) | 合格 |
| 186 | knowledge-multi.spec.ts | knowledge-view Requirement 9: 表示するナレッジの切替 › 9.8 URL のナレッジが登録されていなければ「ナレッジが見つかりません」と表示し、選択欄で選び直せる | 合格 |
| 187 | subpath.spec.ts | knowledge-qa-system Requirement 41: サブパスでの公開 › 41.3 画面と API はサブパスの下だけで応答し、外は NOT_FOUND。末尾の / のないサブパスは / つきへ向け直す | 合格 |
| 188 | subpath.spec.ts | knowledge-qa-system Requirement 41: サブパスでの公開 › 41.4 / 41.6 ログインして質問でき(生成中の受信)、Cookie の Path がサブパスで、再読み込みしても会話が残る | 合格 |
| 189 | subpath.spec.ts | knowledge-qa-system Requirement 41: サブパスでの公開 › 41.4 / 41.5 ナレッジの画像・Excel の画像・HTML の表示・ダウンロードがサブパスの下から読める | 合格 |
| 190 | subpath.spec.ts | knowledge-qa-system Requirement 41: サブパスでの公開 › 41.4 管理画面の API(設定の読み込み・保存)もサブパスの下で動く | 合格 |
