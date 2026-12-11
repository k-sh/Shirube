# フロントエンド単体テスト仕様書

## 1. 目的と対象

| 項目 | 内容 |
|---|---|
| 目的 | Angular の各サービス・ガード・画面コンポーネントが要件どおりに動作することを、バックエンドなしで検証する |
| 対象 | `frontend/src/app/**/*.ts`(5 章の対象外ファイルを除く) |
| ツール | Angular 標準のテストランナー(`ng test`、`@angular/build:unit-test` + Vitest + jsdom)、`@vitest/coverage-v8` |
| テストダブル | HTTP は `HttpTestingController`、SSE 送信は `fetchFn` 差し替え、画面のサービスは `vi.fn()` のスタブ、mermaid はローダ差し替え |

## 2. 実行方法

```bash
cd frontend
npm test           # 全テスト
npm run test:cov   # カバレッジ付き(coverage/frontend に出力)
```

## 3. 合否基準

- 全テストケースが合格すること
- カバレッジ 100% を目標とし、未達箇所は 5 章に理由を記載すること

## 4. テスト観点

| テストファイル | 対象 | 主な観点 | 対応要件 | 件数 |
|---|---|---|---|---|
| `testing-templates.spec.ts` | テンプレート操作 | 入力・送信・ボタンのイベントがメソッドに結び付くこと、zoneless で非同期読込後に再描画されること(回帰テスト) | 2, 13 | 5 |
| `pages/chat/chat.page.spec.ts` | チャット画面 | セッション一覧・選択・改名・削除、送信と SSE 反映、生成中の重複送信禁止・進捗、遮断/エラー表示、添付、根拠・原本リンク(対応シート)、期限切れ表示、モデル選択と回答モデル表示 | 3.1〜3.5, 4.2〜4.4, 6.2, 9, 10.3, 11, 16 | 15 |
| `pages/admin/admin.spec.ts` | 管理画面 | タブ、アカウント管理(自分は操作不可)、設定の保存・検証エラー・接続テスト・選択可能モデル・接続先種別による Wire API / ベース URL 自動入力、AGENTS.md、SKILL、監査ログ・クリーンアップ | 2, 10.4, 13 | 13 |
| `shared/shared.spec.ts` | 共通部品 | Markdown 描画とサニタイズ、knowledge:// リンク・相対画像の変換、mermaid の描画・失敗時表示、Excel 表示(初期シートの番号/名前指定)、mermaid の遅延ロード | 8.1〜8.5, 11.1, 11.3, 12.2, 12.5 | 15 |
| `pages/knowledge/knowledge.page.spec.ts` | ナレッジ画面 | ツリーの遅延展開・URL 指定時の展開、種別ごとの表示、原本リンク・ダウンロード、エラー表示 | 11.2, 11.3, 12.1〜12.6 | 12 |
| `pages/login/login.page.spec.ts` | ログイン / アカウント | ログイン成功・失敗、安全な returnUrl のみ許可、パスワード変更(不一致・失敗) | 1.1, 1.2, 1.6 | 3 |
| `app.spec.ts` | ルート・シェル | タイトル反映、ロール別ナビゲーション、ログアウト、チャット URL マッチャ、各ページの遅延ロード | 1.4, 3.4 | 4 |
| `core/chat.service.spec.ts` | チャットサービス | セッション API(モデル指定の作成・変更、モデル一覧)、CSRF ヘッダ付き SSE 送信、HTTP エラー・ストリーム異常、添付アップロード | 3, 4, 9.1, 14.3 | 6 |
| `core/guards-interceptor.spec.ts` | ガード・インターセプタ | 未ログイン時のログイン画面誘導(returnUrl)、一般ユーザの管理画面拒否、API の 401 で状態をクリア | 1.3, 2.7 | 4 |
| `core/sse.spec.ts` | SSE 読取 | チャンク境界をまたぐイベントの復元、末尾の空白 | 4.2, 4.3 | 2 |
| `core/auth.service.spec.ts` | 認証サービス | 公開設定の読込(失敗時は既定値)、ログイン状態の読込(401 は未ログイン)、ログイン/ログアウト(失敗してもクリア)、パスワード変更 | 1.1, 1.3, 1.4, 1.6 | 3 |
| `core/knowledge-admin.service.spec.ts` | ナレッジ / 管理サービス | 各 API の URL・パラメータ・応答の取り出し | 12, 13, 2 | 5 |
| `core/util.spec.ts` | 共通関数 | エラーメッセージ整形(検証エラー詳細を含む)、Cookie 読取、バイト表記、ナレッジ遷移パラメータ | 8, 12 | 4 |

## 5. 実施結果

| 項目 | 結果 |
|---|---|
| テストケース | 91 件中 91 件合格 |
| Statements | 99.91%(1179 / 1180) |
| Branches | 99.56%(463 / 465) |
| Functions | 99.57%(232 / 233) |
| Lines | 100%(781 / 781) |

### 5.1 カバレッジ未達箇所と理由

未達はすべて Angular コンパイラがテンプレート・クエリから生成したコードで、ソースコード上の分岐ではありません。

| 箇所 | 種別 | 理由 |
|---|---|---|
| `pages/admin/admin-agents.component.ts:16` `[(ngModel)]="content"` | Branch 1 件 | signal への双方向バインディングは `ɵɵtwoBindingSet(ctx.content, $event) \|\| (ctx.content = $event)` にコンパイルされる。対象が `WritableSignal` の場合は左辺が常に真になり、右辺(通常プロパティへの代入)は実行されない |
| `pages/admin/admin-skills.component.ts:50` `[(ngModel)]="content"` | Branch 1 件 | 同上 |
| `pages/chat/chat.page.ts:20` `viewChild('scroller')` | Statement 1 件 / Function 1 件 | signal クエリ用にコンパイラが生成する関数。テンプレートのクエリ解決時にフレームワーク内部からのみ呼ばれ、テストから直接実行する手段がない(`scroller()` 自体の利用箇所はテスト済み) |

### 5.2 カバレッジ対象外ファイル(`angular.json` の `coverageExclude`)

| ファイル | 理由 |
|---|---|
| `*.spec.ts`、`src/app/testing/**` | テストコード・テスト補助関数 |
| `core/models.ts` | 型定義のみ(実行コードなし) |
| `app.config.ts` | プロバイダ登録だけの設定。全テストと E2E で使われる |
| `app.routes.ts` | ルート定義データ。`app.spec.ts` のルーティングテストと E2E で検証 |
| `src/main.ts` | ブートストラップのみ。E2E で検証 |

### 5.3 単体テストで見つけた/防いでいる不具合

- E2E で、AGENTS.md / SKILL エディタの内容が表示されない不具合が見つかった(zoneless 構成で、非同期読込後に通常プロパティへ代入しても再描画されない)。signal に変更して修正し、`testing-templates.spec.ts` に回帰テストを追加した。このテストは応答を初回描画より後に返し、`whenStable()` を使わずに zoneless スケジューラだけで再描画されることを確認する。

## 6. テストケース一覧

### testing-templates.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | テンプレート操作 > LoginPage / AccountPage | 合格 |
| 2 | テンプレート操作 > AdminUsersComponent: 入力・送信ボタンの活性条件・行操作 | 合格 |
| 3 | テンプレート操作 > zoneless: 非同期読込した内容がエディタに表示され、入力が signal に反映される | 合格 |
| 4 | テンプレート操作 > AdminAgentsComponent / AdminAuditComponent | 合格 |
| 5 | テンプレート操作 > AdminSkillsComponent: ファイル選択・編集・追加/削除ボタン | 合格 |

### pages/chat/chat.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | ChatPage > セッション一覧とウェルカムを表示、選択でメッセージを読み込む | 合格 |
| 2 | ChatPage > 一覧・メッセージ取得の失敗を表示、古い応答は無視 | 合格 |
| 3 | ChatPage > 新規・選択(送信中は無効) | 合格 |
| 4 | ChatPage > 名前変更(変更なし・空・成功・失敗) | 合格 |
| 5 | ChatPage > 削除(キャンセル・成功・現在のセッション・失敗) | 合格 |
| 6 | ChatPage > 添付: セッションを作成してアップロード、取り消し、失敗 | 合格 |
| 7 | ChatPage > アップロード中の表示 | 合格 |
| 8 | ChatPage > Enter で送信、Shift+Enter・IME 変換中は送信しない | 合格 |
| 9 | ChatPage > 送信: イベントを反映し、タイトル・一覧を更新 | 合格 |
| 10 | ChatPage > 送信: 新規セッション作成・ブロック/エラー表示・例外 | 合格 |
| 11 | ChatPage > 送信しない条件(空・送信中・アップロード中) | 合格 |
| 12 | ChatPage > 進捗表示とスクロール(描画後にも再スクロール) | 合格 |
| 13 | ChatPage > モデル選択: 新規チャットでは作成時に渡し、既存セッションでは保存する | 合格 |
| 14 | ChatPage > モデル一覧の取得失敗・回答に使ったモデルの表示 | 合格 |
| 15 | ChatPage > スクロール対象が無くてもエラーにならない | 合格 |

### pages/admin/admin.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | 管理画面 > AdminPage: タブ切替 | 合格 |
| 2 | 管理画面 > AdminUsersComponent > 一覧(自分は操作不可)・追加・更新・失敗 | 合格 |
| 3 | 管理画面 > AdminUsersComponent > パスワード再設定・削除(キャンセル含む) | 合格 |
| 4 | 管理画面 > AdminUsersComponent > 一覧取得失敗 | 合格 |
| 5 | 管理画面 > AdminSettingsComponent > toLines / fromLines | 合格 |
| 6 | 管理画面 > AdminSettingsComponent > 読込・保存(リストは行単位)・mock 選択肢 | 合格 |
| 7 | 管理画面 > AdminSettingsComponent > 保存失敗・読込失敗・mock 非許可 | 合格 |
| 8 | 管理画面 > AdminSettingsComponent > 接続先種別の変更で API 形式とベース URL(空・既定値のとき)を自動入力する | 合格 |
| 9 | 管理画面 > AdminSettingsComponent > 接続テスト(成功・失敗応答・例外) | 合格 |
| 10 | 管理画面 > AdminAgentsComponent > 読込・保存・失敗 | 合格 |
| 11 | 管理画面 > AdminSkillsComponent > 作成→SKILL.md を開く・編集保存・ファイル追加/削除・スキル削除 | 合格 |
| 12 | 管理画面 > AdminSkillsComponent > 作成失敗・一覧失敗 | 合格 |
| 13 | 管理画面 > AdminAuditComponent > 監査ログ・システム情報・クリーンアップ | 合格 |

### shared/shared.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | MarkdownComponent > Markdown(表・コード)をレンダリングし、スクリプトを除去する | 合格 |
| 2 | MarkdownComponent > フロントマターは表示しない | 合格 |
| 3 | MarkdownComponent > mermaid ブロックを SVG に変換(サニタイズ済み) | 合格 |
| 4 | MarkdownComponent > mermaid の構文エラーはコードを残しエラー表示 | 合格 |
| 5 | MarkdownComponent > knowledge:// リンクと画像を変換し、クリックでナレッジへ遷移 | 合格 |
| 6 | MarkdownComponent > baseDir 指定時は相対リンク・相対画像をナレッジ内に解決 | 合格 |
| 7 | MarkdownComponent > baseDir 未指定の相対画像はそのまま | 合格 |
| 8 | MarkdownComponent > joinPath | 合格 |
| 9 | MermaidService > 遅延ロードし初期化は 1 回、連番 ID で描画 | 合格 |
| 10 | MermaidService > 既定ローダは mermaid モジュールを読み込む | 合格 |
| 11 | MermaidService > DI(ルートインジェクタ)から単一インスタンスとして取得できる | 合格 |
| 12 | ExcelViewComponent > シートを切り替えて表示、空・切り詰めの表示 | 合格 |
| 13 | ExcelViewComponent > initialSheet(番号・シート名)で最初のシートを選び、変更時も追従する | 合格 |
| 14 | ExcelViewComponent > sheetIndex: 番号(1 始まり)・名前・範囲外・未指定 | 合格 |
| 15 | ExcelViewComponent > シートが無い場合 | 合格 |

### pages/knowledge/knowledge.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | KnowledgePage > ルート一覧を表示し、ディレクトリを展開・折りたたみ | 合格 |
| 2 | KnowledgePage > 一覧取得の失敗を表示 | 合格 |
| 3 | KnowledgePage > 空のナレッジ | 合格 |
| 4 | KnowledgePage > クエリでファイルを開き、祖先ディレクトリを展開・選択表示 | 合格 |
| 5 | KnowledgePage > 原本 Excel を root=originals で開く(ツリーは展開しない) | 合格 |
| 6 | KnowledgePage > 種別ごとの表示 { kind: 'markdown', …(3) } | 合格 |
| 7 | KnowledgePage > 種別ごとの表示 { kind: 'markdown', content: undefined } | 合格 |
| 8 | KnowledgePage > 種別ごとの表示 { kind: 'text', content: 'TEXT' } | 合格 |
| 9 | KnowledgePage > 種別ごとの表示 { kind: 'image' } | 合格 |
| 10 | KnowledgePage > 種別ごとの表示 { kind: 'excel', sheets: undefined } | 合格 |
| 11 | KnowledgePage > 種別ごとの表示 { kind: 'other' } | 合格 |
| 12 | KnowledgePage > 読み込み失敗・古い応答は無視 | 合格 |

### pages/login/login.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | LoginPage > 成功時はチャットへ、returnUrl があればそこへ(外部 URL は無視) | 合格 |
| 2 | LoginPage > 失敗時はエラーを表示 | 合格 |
| 3 | AccountPage > 確認不一致・成功・失敗 | 合格 |

### app.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | App > 設定を読み込みタイトルに反映、未ログインではナビを出さない | 合格 |
| 2 | App > ログイン済みでナビを表示、管理者のみ管理リンク、ログアウト | 合格 |
| 3 | routes > chatMatcher は /chat と /chat/:id のみ一致 | 合格 |
| 4 | routes > 各ページを遅延ロードできる | 合格 |

### core/chat.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | ChatService > セッション CRUD とメッセージ取得 | 合格 |
| 2 | ChatService > upload は multipart で送る | 合格 |
| 3 | ChatService > ask: CSRF ヘッダ付きで送信し SSE を受け取る | 合格 |
| 4 | ChatService > ask: CSRF Cookie が無い場合は空ヘッダ | 合格 |
| 5 | ChatService > ask: エラー応答はメッセージ付きで例外 | 合格 |
| 6 | ChatService > 既定の fetchFn はグローバル fetch を呼ぶ | 合格 |

### core/guards-interceptor.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | guards > authGuard: ログイン済みは通過、未ログインは returnUrl 付きでログインへ | 合格 |
| 2 | guards > adminGuard: 管理者のみ通過 | 合格 |
| 3 | authInterceptor > API の 401 で状態をクリアしてログインへ | 合格 |
| 4 | authInterceptor > 認証 API の 401 や他のエラーはそのまま | 合格 |

### core/sse.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | readSse > チャンク境界をまたぐイベントを復元する | 合格 |
| 2 | readSse > 末尾が空白のみなら何もしない | 合格 |

### core/auth.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | AuthService > loadConfig: 成功時は反映、失敗時は既定値 | 合格 |
| 2 | AuthService > ensureLoaded: 初回のみ問い合わせ、401 なら null | 合格 |
| 3 | AuthService > login / logout(失敗してもクリア)/ changePassword / clear | 合格 |

### core/knowledge-admin.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | KnowledgeService > tree / file / rawUrl | 合格 |
| 2 | AdminService > ユーザ管理 | 合格 |
| 3 | AdminService > 設定・接続テスト・AGENTS.md | 合格 |
| 4 | AdminService > SKILL | 合格 |
| 5 | AdminService > 監査ログ・システム・クリーンアップ | 合格 |

### core/util.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | util > errorMessage: API エラー本文・詳細・接続不可・その他 | 合格 |
| 2 | util > readCookie | 合格 |
| 3 | util > formatBytes | 合格 |
| 4 | util > knowledgeQuery | 合格 |
