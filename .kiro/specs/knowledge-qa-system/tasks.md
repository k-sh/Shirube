# Implementation Plan

> 要件番号は spec 分割後の番号(`requirements.md`)で記載する。分割前に完了した画面の実装(チャット・ナレッジ・管理・ログイン・アカウント画面)は
> 各画面 spec の `tasks.md` に記録する。

- [x] 1. プロジェクト基盤
- [x] 1.1 バックエンド雛形(Express 5 + TypeScript + jest)と設定読込(環境変数: PORT, DATA_DIR, KNOWLEDGE_DIR, ORIGINALS_DIR, JWT_SECRET, INITIAL_ADMIN_*)
  - `npm test` が通り、`npm run build` で dist が生成される
  - _Requirements: 16.1_
- [x] 1.2 (P) フロントエンド雛形(Angular 22, standalone, zoneless)とルーティング・プロキシ設定
  - _Requirements: 16.1_
- [x] 1.3 SQLite スキーマとマイグレーション(users, chat_sessions, messages, files, settings, audit_logs)
  - _Requirements: 3.6_

- [x] 2. 認証とアカウント管理
- [x] 2.1 ログイン・JWT Cookie・認証ミドルウェア・CSRF・ログイン試行の制限
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.8, 15.3, 15.4_
- [x] 2.2 パスワード変更 API と初期管理者作成
  - _Requirements: 1.6, 2.8_
- [x] 2.3 管理者によるユーザ管理 API(自己・最後の管理者の保護、関連データ削除)
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

- [x] 3. 設定と安全なファイルアクセス
- [x] 3.1 ルート外・隠しファイル・シンボリックリンク脱出を拒否するパス解決
  - _Requirements: 15.1, 15.2_
- [x] 3.2 設定の検証・秘密値の伏せ字・モック方式の許可制御
  - _Requirements: 14.1, 14.2, 14.6, 15.5_

- [x] 4. チャット中核
- [x] 4.1 セッション / メッセージ API(所有者チェック、タイトル自動設定)
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
- [x] 4.2 (P) ガードレール(長さ・正規表現・Embedding 類似度・fail-mode・監査ログ)
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
- [x] 4.3 (P) 履歴の要約と、要約 + 直近履歴によるコンテキスト組み立て
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
- [x] 4.4 エージェントのワークスペース生成と Codex / direct / モックの実行、同時実行制御・タイムアウト
  - _Requirements: 6.7, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
- [x] 4.5 質問応答の SSE、二重送信防止、エラー保存、根拠リンク化、出力ファイル登録
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 10.3, 12.1, 12.4_

- [x] 5. ファイルとナレッジ
- [x] 5.1 添付の検証、所有者限定ダウンロード、保存期限とクリーンアップ
  - _Requirements: 10.1, 10.2, 10.4, 10.5, 11.1, 11.2, 11.3, 11.4_
- [x] 5.2 ナレッジのツリー・種類別データ・原本 Excel の対応付けと API
  - _Requirements: 12.2, 12.3, 13.1, 13.2, 13.3, 13.4_

- [x] 6. 管理 API
- [x] 6.1 設定・接続テスト・AGENTS.md・SKILL・監査ログ・システム情報 API
  - _Requirements: 14.1, 14.3, 14.4, 14.5, 14.7_

- [x] 7. フロントエンド共通基盤
- [x] 7.1 API クライアント・認証状態・ガード・インターセプタと画面共通の枠
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
- [x] 7.2 Markdown の表示(サニタイズ、mermaid、画像、`knowledge://` の変換、外部リンクの別タブ化)
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.7_

- [x] 8. テストと文書(初版)
- [x] 8.1 バックエンド・フロントエンドのユニットテスト(カバレッジ 100% 目標)と Playwright E2E
  - _Requirements: 16.1, 16.2_
- [x] 8.2 テスト仕様書とライセンス確認スクリプト
  - _Requirements: 16.2, 16.3_

- [x] 9. 運用での改善
- [x] 9.1 セッション単位のモデル選択(既定 + 選択可能モデル、マイグレーション v2、モデル一覧 API)
  - _Requirements: 7.1, 17.1, 17.2, 17.3, 17.4, 17.5_
- [x] 9.2 Wire API の自動決定、全体の同時接続数・タイムアウトを接続先設定へ移動(旧設定は自動移行)
  - _Requirements: 7.5, 7.6, 14.1, 14.8_
- [x] 9.3 フロントマター `sheet` による原本 Excel の対応シートの提供
  - _Requirements: 12.3_
- [x] 9.4 画面の見た目を DESIGN.md に合わせる(トークンと共通部品のスタイル、線のアイコン、ブランドの印とファビコン、mermaid の配色、フォーカス表示と動きを減らす設定)
  - 全画面が DESIGN.md の色・文字・余白で表示され、絵文字のアイコンが残っていない。単体テスト・E2E が通る
  - _Requirements: 8.7, 8.8, 8.9, 8.10_

- [x] 10. 選択経路と問い返しの基盤
- [x] 10.1 メッセージに経路と確認を保存できるようにする
  - マイグレーション v3 で経路・確認の列を追加し、既存のメッセージは経路なしとして読める
  - 経路・確認を付けて保存したメッセージが、メッセージ一覧 API でそのまま返る
  - _Requirements: 18.1, 18.4_
- [x] 10.2 (P) 回答の本文から経路・確認のブロックを取り出して検証する
  - 最後のブロックを採用し、すべてのブロックを本文から除く。JSON 不正・ブロックなしは経路なしの本文を返す
  - 未登録の SKILL・案内できるシステムにない経路を捨て、最大 3 件・文字数の上限で切り詰める(案内できるシステムが空なら照合しない)
  - 確認は問い必須・選択肢 2〜4 件(各 40 文字以内、重複なし)を満たすときだけ有効にし、本文を問いと理由から作る
  - 正常・各違反・境界値の単体テストが通る
  - _Boundary: RouteService_
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.7_
- [x] 10.3 (P) 「案内できるシステム」の設定と画面への提供
  - 0〜20 件・各 1〜40 文字・重複なしを検証し、違反は項目を特定できるエラーで拒否する
  - アプリ設定の取得で、ログイン済みのときだけ一覧が返り、未ログインでは返らない
  - _Boundary: SettingsService, app config route_
  - _Requirements: 18.8, 14.1, 14.2_
- [x] 10.4 既定の AGENTS.md に経路・確認の書き方を加え、案内できるシステムを埋め込めるようにする
  - 新規環境の AGENTS.md に経路・確認の出力形式と「決めきれないときは確認を返す」指示が入る。保存済みの AGENTS.md は変わらない
  - `{{SYSTEMS}}` が実行時に一覧(未設定なら「(未設定)」)へ置き換わる
  - _Requirements: 18.1, 18.4_
- [x] 10.5 エージェント実行中に選んだエージェントを通知する
  - Codex のコマンド実行に登録済み SKILL の SKILL.md の読み取りが現れたら、そのエージェントを 1 回だけ通知する
  - モックの実行が、経路付きの回答と(質問に「どちら」を含むとき)確認を返し、途中の通知も行う
  - _Requirements: 18.6_
- [x] 10.6 質問応答に経路・確認の取り出しと途中の通知を組み込む
  - 根拠のリンク化の前に取り出しを行い、経路・確認付きで回答を保存する。形式不正でも回答はエラーにならない
  - 生成中に SSE の route イベントが届き、完了時の assistant_message に経路または確認が入る
  - 選択肢の文言を送ると通常の質問として処理され、確認の本文が履歴の文脈に含まれる
  - _Depends: 10.1, 10.2, 10.3, 10.5_
  - _Requirements: 18.1, 18.3, 18.4, 18.5, 18.6_
- [x] 10.7 フロントエンドの型と SSE 受信を経路・確認に対応させる
  - メッセージの経路・確認、route イベント、アプリ設定の案内できるシステムを画面 spec が型付きで受け取れる
  - _Requirements: 18.6, 18.8_

- [x] 11. 章付きリンクと Excel の表示用データ(knowledge-view のタスク 2・3 が依存)
- [x] 11.1 (P) 根拠のリンク化で `knowledge://<パス>#<章>` の章を保持する
  - 存在確認は `#` より前で行い、正規化後のリンクに章が残り、根拠一覧のパスには章が含まれない
  - _Boundary: CitationService_
  - _Requirements: 9.6, 12.1_
- [x] 11.2 (P) Markdown の見出しに章の目印を付け、章付きリンクで移動できるようにする
  - github-slugger(ISC)を導入し、見出しと `<a id>` / `<a name>` に章の名前の目印が付く(`id` 属性は付けない)
  - `knowledge://` と相対リンクの章がナレッジ画面への移動(fragment 付き)になり、同じファイル内の章リンクは移動せず通知される
  - 描画完了の通知と、章の名前から要素を探す機能が使え、日本語・記号・重複見出しの単体テストが通る
  - _Boundary: MarkdownComponent_
  - _Requirements: 9.6_
- [x] 11.3 (P) Excel の列幅・行の高さ・非表示・結合・書式・画像の位置を表示用データに加える
  - フィクスチャの Excel から、ピクセル換算の寸法、結合範囲、書式(テーマ色・インデックス色を含む)、画像の位置と表示可否が得られる
  - 解析結果を最大 5 件キャッシュし、画像数・画像サイズの上限を超えた分は表示不可として扱う
  - _Boundary: ExcelService_
  - _Requirements: 13.3_
- [x] 11.4 Excel 内の画像を返す API を追加する
  - ログイン済みにだけ画像が返り、パス違反は 400 / 404、存在しない画像は 404。`nosniff`・キャッシュ・sandbox のヘッダが付く
  - _Depends: 11.3_
  - _Requirements: 15.6, 13.4_
- [x] 11.5 フロントエンドの型を Excel の表示用データに対応させる
  - 画面 spec が寸法・結合・書式・画像を型付きで受け取れ、ビルドが通る
  - _Requirements: 13.3_

- [x] 12. 検証
- [x] 12.1 バックエンド・フロントエンドのカバレッジと E2E の回帰確認、テスト仕様書の更新
  - バックエンド 100%、フロントエンドは既知の生成コード以外 100%。E2E がすべて通り、テスト仕様書が新しい番号とテストに追随している
  - ライセンス確認スクリプトが許可リスト外を検出しない
  - _Requirements: 16.1, 16.2, 16.3_

- [x] 13. 根拠を作業ディレクトリからの相対パスの Markdown リンクで扱う
- [x] 13.1 (P) 根拠の検出を、作業ディレクトリ起点の相対パスの Markdown リンクに対応させる
  - `[x](knowledge/a.md)`・`./knowledge/…`・`x/../knowledge/…`・`<…>` で囲んだリンク先・`%20` を含むパス・画像記法が、ナレッジ内の実在ファイルなら根拠リンクと根拠一覧になる
  - `../`・`AGENTS.md`・`attachments/` などナレッジ外を指すリンクと存在しないファイルへのリンクは、表示名だけが残る。`outputs/` は従来どおりダウンロード URL になる
  - `#章` が保持され、`knowledge://`・絶対パス・裸のパスの互換と、コードブロックを変更しないことの単体テストが通り、カバレッジ 100% を保つ
  - _Boundary: CitationService_
  - _Requirements: 9.6, 12.1, 12.2, 12.6, 12.7_
- [x] 13.2 (P) 既定の AGENTS.md・サンプル SKILL・模擬エージェントの根拠の書き方を相対パスの Markdown リンクにする
  - 新しい環境の AGENTS.md とサンプル SKILL が「根拠は `[表示名](knowledge/<ナレッジ内のパス>)`、章は `#章`、空白を含むパスは `<…>`」と指示し、`knowledge://` を指示しない
  - 模擬エージェントが根拠を相対パスの Markdown リンク(章の指定付きを含む)で書き、ナレッジ外を指すリンクを含む回答も模擬できる。単体テストが通る
  - _Boundary: AgentWorkspace, MockRunner_
  - _Requirements: 12.5_
- [x] 13.3 根拠リンクの E2E と回帰確認、テスト仕様書の更新
  - 相対パスの Markdown リンクの根拠がリンクと根拠一覧になり、章付きの根拠リンクからナレッジ画面の章が開き、ナレッジ外を指すリンクがリンクにならないことを E2E で確認できる
  - 既存の E2E がすべて通り、バックエンド 100%・フロントエンドは既知の生成コード以外 100% で、テスト仕様書と README の根拠の説明が新しい書き方に追随している
  - _Depends: 13.1, 13.2_
  - _Requirements: 9.6, 12.1, 12.2, 12.5_

- [x] 14. テキストファイルの表示形式とコードの色分け
- [x] 14.1 (P) 表示形式の判定を追加し、一覧とファイルの表示用データに表示形式を付ける
  - 既定の拡張子・ファイル名(C・Makefile・TypeScript・YAML・JSON・SQL・CSV・TSV・プレーンテキスト)で表示形式が決まり、一覧とファイルの表示用データに `format` が付く
  - 規則(拡張子・ファイル名・ディレクトリ)が上から評価されて最初の一致が使われ、Markdown の指定で Markdown として表示される。画像・Excel は規則の対象外、ディレクトリの規則は原本では使わない
  - どれにも当たらないファイルは先頭 4KB が UTF-8 で NUL を含まなければプレーンテキスト、それ以外はその他になり、途中で切れた多バイト文字で誤判定しない。単体テストが通り、カバレッジ 100% を保つ
  - _Boundary: text-format, KnowledgeService_
  - _Requirements: 13.2, 19.1, 19.2, 19.3, 19.4, 19.6_
- [x] 14.2 (P) 管理設定「表示形式の規則」の検証と保存を追加する
  - `app.formatRules` が既定で空、100 件まで保存でき、拡張子は `.` 付きの小文字に正規化される
  - 不正な拡張子・`/` を含むファイル名・`..` や先頭 `/` を含むディレクトリ・一覧にない表示形式・101 件目が、項目を特定できる 400 で拒否される。単体テストが通る
  - _Boundary: SettingsService_
  - _Requirements: 19.2, 19.5_
- [x] 14.3 (P) コードの色分けの共通部品を追加し、チャットの回答のコードブロックを色分けする
  - highlight.js(コアと対応言語のみ)が初回の色分け時に読み込まれ、言語名の別名(`ts`・`yml`・`sh` など)が解決される
  - チャットの回答・ナレッジの Markdown の言語名付きコードブロックが色分けされ、言語名なし・対応外・失敗・512KB 超は色分けせずに表示され、mermaid・knowledge-compass のブロックは変わらない
  - 色分け済み HTML がサニタイズされてから挿入され、配色が DESIGN.md のトークンに従う。単体テストが通る
  - _Boundary: HighlightService, MarkdownComponent, styles.css_
  - _Requirements: 9.8, 9.9_
- [x] 14.4 フロントエンドの型を表示形式と規則に対応させる
  - `TextFormat`・`FormatRule`・`TreeEntry.format`・`KnowledgeFile.format`・`AppSettings.app.formatRules` が API の応答と一致し、ビルドが通る
  - _Depends: 14.1, 14.2_
  - _Requirements: 13.2, 19.2_
- [x] 14.5 回帰確認とテスト仕様書・README の更新
  - バックエンド 100%・フロントエンドは既知の生成コード以外 100% で、既存の E2E がすべて通り、ライセンスの確認(highlight.js を含む)が通る
  - テスト仕様書・README・steering の技術一覧が表示形式・規則・色分けに追随している
  - _Depends: 14.1, 14.2, 14.3, 14.4_
  - _Requirements: 9.8, 19.1, 19.5_

- [x] 15. XML・HTML・Word・PowerPoint の提供
- [x] 15.1 (P) 種類と表示形式の判定に XML・HTML・Word・PowerPoint を加える
  - `.xml` が XML、`.html` / `.htm` と規則の html が HTML(`kind: 'html'`、2MB までの `content` と `htmlUrl`)になる
  - `.docx` / `.doc` が Word、`.pptx` / `.ppt` が PowerPoint になり、規則の対象外になる。規則の表示形式に xml・html を保存できる。単体テストが通り、カバレッジ 100% を保つ
  - _Boundary: text-format, KnowledgeService, SettingsService_
  - _Requirements: 13.2, 19.1, 19.5, 20.3_
- [x] 15.2 (P) Word・PowerPoint の表示前の確認を追加する
  - 50MB・展開後 300MB・エントリ 10,000 の上限、必須パーツの有無、壊れた ZIP を判定し、`preview: { ok, reason }` として返す。旧形式は `ok: false`
  - 結果がパス・更新日時・サイズをキーにキャッシュされる。単体テストが通る
  - _Boundary: office-check, KnowledgeService_
  - _Requirements: 20.3, 20.5_
- [x] 15.3 (P) HTML の表示用配信を追加する
  - `GET /api/knowledge/html/:root/*path` がナレッジ・原本内のファイルを返し、相対パスの資源が同じ配信口で取得できる。未ログインは 401、ルート外・隠しファイル・存在しないパスは拒否される
  - すべての応答に CSP(`sandbox allow-same-origin`、`default-src 'none'` ほか)・`X-Frame-Options: SAMEORIGIN`・nosniff が付き、画面の CSP に `frame-src 'self'` が明示される。単体テストが通る
  - _Boundary: knowledge.routes, app_
  - _Requirements: 20.1, 20.2_
- [x] 15.4 (P) Word・PowerPoint を描画する共通部品を追加する
  - docx-preview・pptx-renderer がファイルを開いたときに読み込まれ、外部メディアを読まない設定で描画される
  - 描画後のリンクが http / https だけ新しいタブで開け、それ以外は無効になる。読み込み・描画の失敗で画面が壊れない。単体テストが通り、ライセンス確認が通る
  - _Boundary: OfficeViewComponent_
  - _Requirements: 20.4, 20.6_
- [x] 15.5 フロントエンドの型と色分けを XML・HTML・Word・PowerPoint に対応させる
  - `TextFormat` の xml、`kind` の html / word / powerpoint、`htmlUrl`・`preview`、規則の表示形式の選択肢(XML・HTML)が API と一致し、ビルドが通る
  - _Depends: 15.1, 15.2, 15.3_
  - _Requirements: 13.2, 19.5_
- [x] 15.6 回帰確認とテスト仕様書・README の更新
  - バックエンド 100%・フロントエンドは既知の生成コード以外 100% で、既存の E2E がすべて通り、ライセンスの確認が通る
  - テスト仕様書・README・steering の技術一覧が追随している
  - _Depends: 15.1, 15.2, 15.3, 15.4, 15.5_
  - _Requirements: 16.1, 16.3, 20.1_

- [x] 16. ナレッジの検索
- [x] 16.1 種類の判定を共通化する
  - `FileKind`・拡張子で決まる種類・`classifyFile` が `text-format.ts` に移り、`KnowledgeService` がそれを使う(公開している型・関数は再輸出で維持)
  - 既存の一覧・表示・HTML 配信のテストがそのまま通る
  - _Boundary: text-format, KnowledgeService_
  - _Requirements: 19.6, 21.3_
- [x] 16.2 検索の中核(走査・照合・上限)を実装する
  - 部分一致・正規表現・大文字小文字の照合、ディレクトリ条件(上位のいずれかが一致、直下のファイルは除外)、ツリーと同じ除外規則と順序、リンクの循環対策ができる
  - 全文検索が Markdown・テキスト・HTML だけを読み、2MB 超を数えて飛ばし、BOM・CRLF・長さ 0 の一致・行の切り詰めを扱う。ファイル数・行数・走査数・時間の上限で打ち切りの理由を返す
  - 単体テストが 100% で通る
  - _Depends: 16.1_
  - _Boundary: search-core_
  - _Requirements: 21.2, 21.3, 21.4, 21.5, 21.7, 21.8, 21.10_
- [x] 16.3 検索を別スレッドで実行するサービスと API を追加する
  - `GET /api/knowledge/search` が入力を検証し、正規表現の誤りを `details[path=q|dir]` 付きの 400 で返す。未ログインは 401、同時実行数を超えると 429
  - 検索が Worker で実行され、破滅的な正規表現でも時間で停止して途中までの結果を返し、その間も他の API が応答する。Worker の異常終了は 500
  - 単体テストが通り、Worker の入口以外のカバレッジが 100%
  - _Depends: 16.2_
  - _Boundary: SearchService, search-worker, knowledge.routes, container_
  - _Requirements: 21.1, 21.6, 21.7, 21.9_
- [x] 16.4 (P) フロントエンドの型・API クライアントと Markdown の見出しの取得を追加する
  - `SearchParams` / `SearchResult` などの型と `KnowledgeService.search()` が API と一致する
  - `MarkdownComponent.headingAt(index)` が描画済みの見出しを順番で返す(範囲外は null)。単体テストが通る
  - _Boundary: core/models, core/knowledge.service, MarkdownComponent_
  - _Requirements: 21.1_
- [x] 16.5 回帰確認とテスト仕様書・README の更新
  - バックエンド 100%(Worker の入口は理由を記載)、既存の E2E が通り、ライセンスの確認が通る。テスト仕様書・README(検索の使い方と上限)が追随している
  - _Depends: 16.3, 16.4_
  - _Requirements: 16.1, 16.2, 16.3_

- [x] 17. 接続先のモデル一覧
- [x] 17.1 接続先からモデル一覧を取得する API を追加する
  - `GET /api/admin/llm/models` が保存済みの AI 接続先からモデル ID を取得し、空・重複を除いて名前順に返す。件数・長さの上限を超えるものは切り捨てる
  - 接続できない・HTTP エラー・応答の形式が不正なときは `ok: false` と理由を返し、設定は変わらない。管理者以外は 403
  - 接続テストが同じ取り出しを使い、既存のテストがそのまま通る。単体テストが通り、カバレッジが 100%
  - _Boundary: LlmClient, admin.routes_
  - _Requirements: 14.9, 14.10_

- [x] 18. 複数のナレッジディレクトリ
- [x] 18.1 環境変数からナレッジを読み込み、起動時に検証する
  - 環境変数から複数のナレッジ(名前・ディレクトリ・原本ディレクトリ)を読み、`knowledgeBases` と `knowledgeNested` を返す。従来の `KNOWLEDGE_DIR` / `ORIGINALS_DIR` だけなら名前 `default` の 1 件になる
  - 名前の規則違反・重複・空のパス・新旧の併用・ナレッジのない原本で、項目を示すエラーになり起動しない
  - `KnowledgeBases` がナレッジパスを名前と相対パスに分け、未登録の名前・名前だけのパスを NOT_FOUND にする。単体テストが 100% で通る
  - _Boundary: config/env, KnowledgeBases_
  - _Requirements: 22.1, 22.2, 22.3, 22.5_
- [x] 18.2 ナレッジ・原本の提供と検索をナレッジパスに対応させる
  - ツリー・ファイル・生ファイル・HTML 配信口・Excel 画像が、ナレッジパスで指定したナレッジの中だけを読み、ナレッジをまたぐ `..`・未登録の名前・原本のないナレッジの原本を拒否する
  - 複数構成で `path` が空のツリーがナレッジの一覧を返し、検索が `kb` のナレッジの中だけを探して結果をナレッジパスで返す(複数構成で `kb` なし・未登録は 400 / 404)
  - 原本の探索が根拠ファイルと同じナレッジの原本ディレクトリの中で行われ、`original` がナレッジパスになる
  - 単一構成の既存のテストがそのまま通り、追加分を含めて 100%
  - _Depends: 18.1_
  - _Boundary: KnowledgeService, knowledge.routes, SearchService, search-worker, container_
  - _Requirements: 22.5, 22.7_
- [x] 18.3 (P) 根拠のリンク化を複数のナレッジに対応させる
  - `knowledge/<名前>/…` と、各ナレッジディレクトリ(実パスを含む)の絶対パス表記が、実在するファイルだけナレッジパスでリンク化され、根拠一覧に保存される。未登録の名前は表示名だけが残る
  - 単一構成の既存のテストがそのまま通り、100%
  - _Depends: 18.1_
  - _Boundary: CitationService, container_
  - _Requirements: 22.6_
- [x] 18.4 (P) 作業ディレクトリ・スキル・AGENTS.md をナレッジに対応させる
  - 複数構成で `runDir/knowledge/<名前>` に各ナレッジのリンクが置かれ、存在しないディレクトリは置かれない
  - `agent.skillKnowledge` が検証付きで保存でき、`PUT /api/admin/skills/:name/knowledge` で 1 件ずつ設定・解除できる(存在しないスキル・未登録の名前は 400)。スキルの削除で対応が消え、`GET /api/admin/skills` が `knowledge` と `knowledgeMissing` を返す
  - スキルのファイルの `{{KNOWLEDGE_DIR}}` がスキルごとのナレッジの場所(未設定・未登録は `knowledge/`)に、AGENTS.md の `{{KNOWLEDGE_LIST}}` がナレッジの一覧に置き換わる。既定 AGENTS.md が一覧を使う
  - MockRunner が最初のナレッジの Markdown をナレッジパスで示す。100% で通る
  - _Depends: 18.1_
  - _Boundary: AgentWorkspace, SettingsService, admin.routes, MockRunner_
  - _Requirements: 22.4, 22.8, 22.9, 22.10, 22.11_
- [x] 18.5 画面への提供とフロントエンドの共通部分を対応させる
  - `/api/config`(ログイン時)が `knowledge: { names, nested }` を、`/api/admin/system` が `knowledgeBases` を返す
  - フロントエンドの型・`KnowledgeService.search` の `kb`・`AdminService.setSkillKnowledge`・`splitKnowledgePath` が API と一致し、`MarkdownComponent` の `rootDir` で相対リンクの `..` が止まる。単体テストが通る
  - _Depends: 18.2, 18.4_
  - _Boundary: app.ts, admin.routes, core/models, core/knowledge.service, core/admin.service, core/util, MarkdownComponent_
  - _Requirements: 22.5, 22.8_
- [x] 18.6 E2E の複数構成とドキュメントを整え、回帰を確認する
  - サンプルのナレッジを 2 つに分けた複数構成のサーバと Playwright のプロジェクト `multi` が動き、既存の E2E(単一構成)がすべて通る
  - `docs/admin-guide.md`(環境変数・移行の手順・`{{KNOWLEDGE_DIR}}` と `{{KNOWLEDGE_LIST}}`)、`CHANGELOG.md`(追加・変更・更新時の作業)、テスト仕様書が追随し、バックエンド 100%・ライセンスの確認が通る
  - _Depends: 18.3, 18.5_
  - _Requirements: 16.1, 16.3, 22.1, 22.10_
  - `EnvConfig.knowledgeDir` / `originalsDir`(最初のナレッジ)を使う箇所がなくなったことを確かめ、型から除く

- [x] 18.7 ナレッジを番号付きの環境変数で読み込む
  - `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` / `ORIGINALS_DIR<番号>` を番号の小さい順に読み、`KnowledgeBase.index` を持つ複数構成になる(1 つだけでも複数構成)。値が空の変数は指定なし
  - 番号の規則違反・名前のない番号・ディレクトリのない名前や原本・名前の規則違反と重複・従来の指定との併用で、変数名を示すエラーになり起動しない。従来の指定だけなら番号 1・名前 `default` の単一構成。100% で通る
  - _Boundary: config/env, KnowledgeBases_
  - _Requirements: 22.1, 22.2, 22.3_
- [x] 18.8 プレースホルダを番号で置き換え、未設定の番号を拒否する
  - AGENTS.md・スキルの `{{KNOWLEDGE_DIR<番号>}}`(番号なしは 1)が、どちらでも同じ値(複数構成 `knowledge/<名前>/`、単一構成 `knowledge/`)に置き換わる
  - 未設定の番号を含む AGENTS.md・スキルのファイルの保存が、変数名を示す 400 になり書き込まれない。保存済みの未設定のスキルは AI に渡されず(チャットの経路の検証からも除く)、AGENTS.md に未設定があれば回答がエラーになる
  - `GET /api/admin/skills` が `knowledge` と `missingVars`、`GET /api/admin/agents-md` が `missingVars`、`GET /api/admin/system` が `KnowledgeBaseInfo` を返す。`{{KNOWLEDGE_LIST}}` がファイルの番号から参照するスキルを示す。サンプルスキルが最初のナレッジの番号を使う
  - `agent.skillKnowledge` と `PUT /api/admin/skills/:name/knowledge` を除き、保存済みの `skillKnowledge` は読み込みで捨てる。フロントエンドの型と `AdminService` が API と一致する。100% で通る
  - _Depends: 18.7_
  - _Boundary: AgentWorkspace, SettingsService, admin.routes, ChatService, core/models, core/admin.service_
  - _Requirements: 22.8, 22.9, 22.10, 22.11, 22.12_
- [x] 18.9 (P) 検索のナレッジの指定とディレクトリの絞り込みを直す
  - 検索の `kb` が名前としてだけ受け付けられ、`system1/x` などは 404 になる。ディレクトリの絞り込みが、ナレッジ内の相対パスとナレッジパスのどちらで書いても一致する。100% で通る
  - _Depends: 18.7_
  - _Boundary: SearchService, search-core_
  - _Requirements: 22.5_
- [x] 18.10 E2E のサーバ・ドキュメントを番号付きの指定に合わせ、回帰を確認する
  - E2E の複数構成のサーバが `KNOWLEDGE_DIR1` / `KNOWLEDGE_NAME1` などで起動し、ビルドの完了(成功・失敗)を待ってから起動する(ビルドに失敗したら待ち続けずに終わる)
  - `docs/admin-guide.md`(環境変数・プレースホルダ・未設定の番号の扱い・移行の手順)、`CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 18.8, 18.9_
  - _Requirements: 16.1, 16.3, 22.1, 22.8_

- [x] 18.11 レビューの指摘を直す(2 回目)
  - `{{KNOWLEDGE_ROOT}}`・`{{KNOWLEDGE_DIR<番号>}}` は廃止し(18.12)、起動時に保存済みの AGENTS.md・スキルを `knowledge/<名前>/` に書き換える。サンプルスキルは登録されたすべての `knowledge/<名前>/` を使う
  - `prepareRun` がスキルのファイルを 1 回だけ読み、AI に渡したスキルの名前を返す。起動時に未設定の番号を含む AGENTS.md・スキルをログで警告する
  - E2E の再ビルドの指定は 1 回の実行で 1 回だけ、どちらのサーバが先でも行われる。100% で通る
  - _Boundary: config/env, AgentWorkspace, ChatService, index.ts, start-server.sh, playwright.config_
  - _Requirements: 22.2, 22.8, 22.10, 22.11_


- [x] 18.12 ナレッジのプレースホルダを廃止し、`knowledge/<名前>/` を直接書く
  - ナレッジはすべて実行ディレクトリの `knowledge/<名前>/` にリンクされることを管理画面の表と説明に書き、AGENTS.md・SKILL には `knowledge/<名前>/` を直接書く。`{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_ROOT}}` は置き換えず、点検で「廃止した」警告にする
  - スキルの参照するナレッジは、スキルの文字ファイルの `knowledge/<名前>/` から決める。設定されていない番号の検証(`missingVars`・保存の拒否・スキルを渡さない・起動時の警告)は廃止する
  - `docs/admin-guide.md`・`CHANGELOG.md`・テスト仕様書が追随し、バックエンドは 100%、既存のテストがすべて通る
  - _Requirements: 22.8, 22.9, 22.10, 22.11, 22.12_
- [x] 19. AGENTS.md の自動生成
- [x] 19.1 設定から AGENTS.md を組み立てる API を追加する
  - `buildAgentsMd` が既定と同じ節に「スキルの選び方」を加え、ナレッジ・スキル・システムを当てはめた内容を返す。ナレッジの場所・一覧・システム・出力先はプレースホルダで書き、設定されていない番号を含まない
  - `GET /api/admin/agents-md/generated` が `{ content }` を返し、AGENTS.md は変わらない。設定されていない番号のスキルは含まれない。返した内容をそのまま `PUT /api/admin/agents-md` で保存できる。管理者以外は 403。100% で通る
  - _Boundary: agents-md-template, AgentWorkspace, admin.routes_
  - _Requirements: 14.11, 14.12_
- [x] 19.2 ドキュメントとテスト仕様書を追随させる
  - `docs/admin-guide.md`(自動生成の使い方・生成される内容・保存は手動)、`CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 19.1_
  - _Requirements: 14.11, 14.12_

- [x] 20. 回答にかかった時間
- [x] 20.1 回答にかかった時間を保存して返す
  - マイグレーション v5 で `messages.duration_ms` が加わり、既存の行は null のまま読める
  - 回答(正常・遮断・エラー・確認)に、質問を受け付けてからの時間(ミリ秒)が保存され、SSE の `assistant_message` と `GET /api/sessions/:id/messages` の `durationMs` で返る。質問のメッセージは null。フロントエンドの型が API と一致する。100% で通る
  - _Boundary: database, MessageRepository, ChatService, core/models_
  - _Requirements: 3.7_
- [x] 20.2 ドキュメントとテスト仕様書を追随させる
  - `CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 20.1_
  - _Requirements: 3.7_

- [x] 21. 思考の過程
- [x] 21.1 思考の過程を受け取り、送って保存する
  - CodexRunner が reasoning の完了とコマンドの開始を `onThought` で知らせ、MockRunner が模擬の思考の過程を出す
  - ChatService が整えた思考の過程を SSE `thought` で送り、回答(正常・確認・エラー)とともに `thoughts` に保存する(マイグレーション v6)。`GET /api/sessions/:id/messages` と `assistant_message` の `thoughts` で返る
  - 作業ディレクトリの絶対パスが置き換わり、1 件 2,000 文字・100 件の上限が守られる。保存済みの思考の過程が AI に渡す履歴と要約の入力に入らない。フロントエンドの型が API と一致する。100% で通る
  - _Boundary: agent-runner, thoughts, CodexRunner, MockRunner, database, MessageRepository, ChatService, core/models_
  - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5_
- [x] 21.2 ドキュメントとテスト仕様書を追随させる
  - `docs/admin-guide.md`(思考の過程が出る条件と Codex の設定)、`CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 21.1_
  - _Requirements: 23.1, 23.2_

- [x] 22. 対象システムの指定
- [x] 22.1 対象システムを保存し、AI に指示する
  - マイグレーション v7 で `chat_sessions.system` と `messages.system` が加わり、既存の行は null のまま読める
  - `POST /api/sessions` と `PATCH /api/sessions/:id` で対象システムを保存でき、案内できるシステムにない名前は 400 になる。セッションの API に `system` が返る
  - 対象システムのあるセッションでは、プロンプトに指定の節が入り、質問のメッセージに `system` が保存されて返る。外されたシステムと指定なしでは節が入らない。履歴と要約の入力で質問に対象システムが添えられる。フロントエンドの型が API と一致する。100% で通る
  - _Boundary: database, SessionRepository, MessageRepository, sessions.routes, settings.service, ChatService, ContextBuilder, core/models, core/chat.service_
  - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6_
- [x] 22.2 ドキュメントとテスト仕様書を追随させる
  - `docs/admin-guide.md`(対象システムの指定と AI への指示)、`CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 22.1_
  - _Requirements: 24.1, 24.3_

- [x] 23. セッションのピン留め
- [x] 23.1 ピン留めを保存し、一覧の順に反映する
  - マイグレーション v8 で `chat_sessions.pinned_at` が加わり、既存の行は null のまま読める
  - `PATCH /api/sessions/:id` の `pinned` で指定・解除でき、真偽値以外は 400。セッションの API に `pinnedAt` が返る。一覧はピン留めした日時の新しい順 → 更新日時の新しい順に並び、ピン留めで更新日時は変わらない。フロントエンドの型が API と一致する。100% で通る
  - _Boundary: database, SessionRepository, sessions.routes, core/models, core/chat.service_
  - _Requirements: 25.1, 25.2, 25.3, 25.4_
- [x] 23.2 ドキュメントとテスト仕様書を追随させる
  - `CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 23.1_
  - _Requirements: 25.1, 25.2_

- [x] 24. 回答へのフィードバックと改善案
- [x] 24.1 フィードバックを保存して提供する
  - マイグレーション v9 で `feedback` 表が加わる。利用者は自分の回答(正常・確認)に評価とメモを保存・更新・取り消しでき、写し(質問・対象システム・思考の過程・回答・経路・モデル)が記録され、会話を削除しても残る。遮断・エラー・質問・他人への指定は拒否される。メッセージの API に `feedback` が付く。管理 API で一覧(絞り込み・ページ)・詳細・状態・削除ができ、利用者は使えない。履歴と要約に入らない。フロントエンドの型が API と一致する。100% で通る
  - _Boundary: database, FeedbackRepository, sessions.routes, ChatService, admin.routes, core/models, core/chat.service, core/admin.service_
  - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9_
- [x] 24.2 フィードバックから改善案を作る
  - `POST /api/admin/feedback/proposals` が、モックでは決まった改善案を、それ以外は LLM の出力から読み取った改善案(要約・変更・除外の件数)を返す。プロンプトに AGENTS.md・スキルのファイル・フィードバックが長さを制限して入り、references への切り出しとプレースホルダの保持の指示が入る。対象外のパス・重複・空・変化なしが除かれ、読めない出力と LLM のエラーはエラーになる。保存しない。監査ログが残る。100% で通る
  - _Depends: 24.1_
  - _Boundary: ImprovementService, ProposalGenerator, admin.routes, core/admin.service_
  - _Requirements: 27.1, 27.2, 27.3, 27.4, 27.5, 27.6, 27.7, 27.8_
- [x] 24.3 ドキュメントとテスト仕様書を追随させる
  - `docs/admin-guide.md`(フィードバックの保存と扱い、改善案の作り方と適用の注意、references への切り出し)、`CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 24.2_
  - _Requirements: 26.4, 26.8, 27.1, 27.4_

- [x] 25. 質問履歴の検索
- [x] 25.1 自分の質問とセッション名を検索して提供する
  - `GET /api/sessions/search?q=` が、自分のセッションの質問(回答は対象外)とセッション名から、すべての語を含むものをセッションごとにまとめて返す(件数・新しい 3 件・周辺の本文と一致位置・名前の一致位置)。英字の大文字・小文字を区別せず、`%`・`_`・`\` を文字として照合する。並びと 30 件の打ち切りが設計どおり。空・長すぎる・語が多すぎる検索語は 400。他の利用者のセッションは出ない。フロントエンドの型が API と一致する。100% で通る
  - _Boundary: MessageRepository, SessionRepository, history-search, sessions.routes, core/models, core/chat.service_
  - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7_
- [x] 25.2 ドキュメントとテスト仕様書を追随させる
  - `CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 25.1_
  - _Requirements: 28.1_

- [x] 26. 利用状況の統計
- [x] 26.1 回答ごとの統計用の記録を残す
  - マイグレーション v10 で `answer_stats` が加わり、既存の回答から記録が作られる。回答(正常・確認・遮断・エラー)を保存すると記録が加わり、本文を含まず、会話・アカウントを削除しても残る。100% で通る
  - _Boundary: database, AnswerStatsRepository, ChatService_
  - _Requirements: 29.1, 29.2_
- [x] 26.2 統計を集計して提供する
  - `GET /api/admin/stats` が期間・時差に応じて、合計・時間の平均・中央値・90 パーセンタイル・状態の内訳・フィードバックの件数、日ごとの推移(0 件の日を含む)、SKILL ごと(登録済みで 0 回・削除済み・評価)・経路なし・システム・モデルの統計を返す。範囲外の指定は 400、管理者以外は 403。フロントエンドの型が API と一致する。100% で通る
  - _Depends: 26.1_
  - _Boundary: StatsService, admin.routes, core/models, core/admin.service_
  - _Requirements: 29.3, 29.4, 29.5, 29.6, 29.7, 29.8_
- [x] 26.3 ドキュメントとテスト仕様書を追随させる
  - `docs/admin-guide.md`(統計の見方と数え方)、`CHANGELOG.md`(更新時に既存の回答から記録を作ること)、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 26.2_
  - _Requirements: 29.2, 29.3_

- [x] 27. AGENT 設定の版の管理
- [x] 27.1 AGENT 設定の変更を版として残す
  - マイグレーション v11 で `agent_versions`・`agent_blobs` が加わる。AGENTS.md の保存・SKILL の作成・削除・ファイルの作成・保存・削除で版が残り、同じ内容なら残らない。起動時に最初の版と画面の外での変更の版が残る。100 個を超えた古い版と使われない内容が消える。100% で通る
  - _Boundary: database, AgentHistoryRepository, AgentHistoryService, AgentWorkspace, admin.routes, index.ts_
  - _Requirements: 30.1, 30.2, 30.3_
- [x] 27.2 版の一覧・差分・戻すを提供する
  - `GET /api/admin/agent-history` が版の一覧と直前の版との違いを、`GET …/:id/file` がファイルの内容を返す。`POST …/:id/restore` で全体・ファイルを戻せ、新しい版と監査ログが残る。最新でない版を前提にすると 409、未設定の番号は 400、管理者以外は 403。フロントエンドの型が API と一致する。100% で通る
  - _Depends: 27.1_
  - _Boundary: AgentHistoryService, admin.routes, core/models, core/admin.service_
  - _Requirements: 30.4, 30.5, 30.6, 30.7_
- [x] 27.4 ファイルで絞った版の一覧を提供する
  - `GET /api/admin/agent-history?path=` が、そのファイルを追加・変更・削除した版だけを新しい順に返し、`total` も絞った数になる。フロントエンドのサービスが `path` を送れる。100% で通る
  - _Depends: 27.2_
  - _Boundary: AgentHistoryService, admin.routes, core/admin.service_
  - _Requirements: 30.8_
- [x] 27.3 ドキュメントとテスト仕様書を追随させる
  - `docs/admin-guide.md`(変更履歴と戻し方。改善案の適用の「以前の内容は残らない」の記述を直す)、`CHANGELOG.md`、テスト仕様書が追随し、バックエンド 100%・既存の E2E・ライセンスの確認が通る
  - _Depends: 27.4_
  - _Requirements: 30.1, 30.5_

- [x] 28. AGENT 設定のファイルの構成と操作
  > admin-view のタスク 12(AGENT 設定の画面)が依存する。
- [x] 28.1 ディレクトリ構成の設定とパスの変換を加え、版の API を構成のパスにする
  - 設定 `agent.configLayout`(既定 codex)が保存でき、版の一覧・差分・戻すが構成のパスで受け付け・返す。版の一覧に直前の版の ID が付き、`skill` を指定して SKILL を戻せる。構成を変えても内容と版はそのまま。実行ディレクトリに構成の配置でも置かれる。100% で通る
  - _Boundary: settings.service, agent-layout, AgentHistoryService, AgentWorkspace.prepareRun, admin.routes_
  - _Requirements: 30.9, 31.1, 31.2, 31.4, 31.6_
- [x] 28.2 AGENT 設定のファイルのツリー・読み書き・名前の変更の API を加える
  - `/api/admin/agent-config/tree`・`/file`・`/rename` が構成のパスで動き、保存・作成・削除・名前の変更が版と監査ログに残る。規則違反・先がある・SKILL.md・指示ファイルの削除は拒否される。フロントエンドの型とサービスが追随する。100% で通る
  - _Depends: 28.1_
  - _Boundary: AgentWorkspace, admin.routes, core/models, core/admin.service_
  - _Requirements: 30.10, 31.3, 31.5_

- [x] 29. AGENT 設定の試し実行
  > admin-view のタスク 13(試し実行の欄)が依存する。
- [x] 29.1 編集中のファイルを重ねた実行ディレクトリと、試し実行用の CODEX_HOME を作れるようにする
  - `prepareTrialRun` が保存済みの設定の写しに編集中のファイルを重ね、チャットと同じ配置を作る。試し実行用の `CODEX_HOME` に `config.toml` と重ねた SKILL が置かれ、`AgentRunInput.codexHome` で Codex に渡る。保存済みの設定・版・共通の `CODEX_HOME` は変わらない。不正なパス・SKILL の外・未設定の番号はエラー。100% で通る
  - _Boundary: AgentWorkspace, agent-runner, CodexRunner_
  - _Requirements: 32.1, 32.5_
- [x] 29.2 試し実行のサービスと SSE の API を加える
  - `POST /api/admin/agent-config/trial` が経過と `trial_result` を SSE で返し、履歴・添付・ガードレールを使わず、セッション・メッセージ・統計に残さない。モデル・システムの指定、400・409・403、切断での中止、枠の共有、監査ログが動く。フロントエンドの型とサービスが追随する。100% で通る
  - _Depends: 29.1_
  - _Boundary: AgentTrialService, container, admin.routes, core/models, core/admin.service_
  - _Requirements: 32.1, 32.2, 32.3, 32.4, 32.6, 32.7_

- [x] 30. AI に渡る内容のプレビュー
  > admin-view のタスク 14(プレビューの表示)が依存する。
- [x] 30.1 プレースホルダを置き換えた内容を返す API を加える
  - `POST /api/admin/agent-config/preview` が指示ファイル・SKILL のファイルの置き換え後の内容と、未設定の番号・渡す / 渡さない SKILL を返し、何も保存しない。不正なパスは 400、管理者以外は 403。フロントエンドの型とサービスが追随する。100% で通る
  - _Boundary: AgentWorkspace, agent-config.routes, core/models, core/admin.service_
  - _Requirements: 33.1, 33.2, 33.3, 33.4_

- [x] 31. AGENT 設定の点検
  > admin-view のタスク 15(点検の表示)が依存する。
- [x] 31.1 指示ファイル・SKILL のファイルを規則で点検する API を加える
  - `POST /api/admin/agent-config/lint` が設計の表の規則で指摘(重さ・規則・説明・行)を重さと行の順に返し、何も保存しない。不正なパスは 400、管理者以外は 403。フロントエンドの型とサービスが追随する。100% で通る
  - _Boundary: agent-lint, AgentWorkspace, agent-config.routes, core/models, core/admin.service_
  - _Requirements: 34.1, 34.2, 34.3, 34.4, 34.5, 34.6_

- [x] 32. AGENT 設定の版ごとの評価
  > admin-view のタスク 16(版ごとの表)が依存する。
- [x] 32.1 回答とフィードバックに AGENT 設定の版を記録する
  - マイグレーション v12 で `answer_stats`・`feedback` に `agent_version` が加わり、回答(遮断を除く)には実行を始めたときの最新の版、フィードバックには回答の版が残る。付け直しで変わらない。100% で通る
  - _Boundary: database, AnswerStatsRepository, FeedbackRepository, ChatService, FeedbackService, AgentHistoryService, container_
  - _Requirements: 35.1, 35.2_
- [x] 32.2 統計に版ごとの集計を加える
  - `GET /api/admin/stats` の `versions` に、期間中に回答かフィードバックのある版の数・時間・評価と、版の日時・操作・対象(構成のパス)・削除済み、記録なしの行が新しい版から並ぶ。フロントエンドの型が追随する。100% で通る
  - _Depends: 32.1_
  - _Boundary: StatsService, admin.routes, container, core/models_
  - _Requirements: 35.3, 35.4, 35.5_

- [x] 33. 確認用の質問集
  > admin-view のタスク 17(質問集の画面)が依存する。
- [x] 33.1 確認用の質問を登録・変更・削除する API を加える
  - マイグレーション v13 で `eval_cases`・`eval_runs`・`eval_results` ができ、質問の一覧・登録・変更・削除が検証つきで使え、監査ログに残る。フロントエンドの型とサービスが追随する。100% で通る
  - _Boundary: database, EvalRepository, EvalService, admin.routes, container, core/models, core/admin.service_
  - _Requirements: 36.1, 36.7_
- [x] 33.2 確認用の質問をまとめて実行し、合否と結果を残す
  - 試し実行の実行部分を `execute` に切り出し、実行の開始・経過・結果・止める・一覧が API で使え、合否の規則・20 回の上限・重複の拒否・起動時の中断・監査ログが働く。既存の試し実行のテストが通り、100% で通る
  - _Depends: 33.1_
  - _Boundary: AgentTrialService, EvalService, EvalRepository, admin.routes, index.ts, core/models, core/admin.service_
  - _Requirements: 36.2, 36.3, 36.4, 36.5, 36.6, 36.7_

- [x] 34. 任意の 2 つの版の比較
  > admin-view のタスク 18(比べる画面)が依存する。
- [x] 34.1 2 つの版の間に変わったファイルと、ファイルの内容を返す API を加える
  - `GET /api/admin/agent-history/compare` と `…/compare/file` で、指定の順によらない古い版から新しい版への違いと、そのファイルの内容が構成のパスで返り、版・ファイルがなければ 404 になる。フロントエンドの型とサービスが追随する。100% で通る
  - _Boundary: AgentHistoryService, agent-config.routes, core/models, core/admin.service_
  - _Requirements: 37.1, 37.2, 37.3, 37.4_

- [x] 35. AGENT 設定の変更のまとめての保存と版へのメモ
  > admin-view のタスク 19(画面)が依存する。
- [x] 35.1 版のメモを加え、あとから保存できるようにする
  - マイグレーション v14 で `agent_versions.note` を加え、`record` がメモを付けられ、`PUT /api/admin/agent-history/:id/note` で前後の空白を除いたメモ(空なら消す)を保存すると、版の一覧と統計の `versions` に `note` が出る。200 文字超・改行は 400、版がなければ 404、監査ログが残り、版と AGENT 設定は変わらない。100% で通る
  - _Boundary: database(v14), AgentHistoryRepository, AgentHistoryService, StatsService, container(versionInfo), agent-config.routes_
  - _Requirements: 38.5, 38.6, 38.7_
- [x] 35.2 複数のファイルの変更をまとめて 1 つの版として保存する API を加える
  - `POST /api/admin/agent-config/commit` で書き込み・写し(名前の変更)・削除・新しい SKILL・SKILL ごとの削除がまとめて反映されて 1 つの版(中身から決めた操作。当てはまらなければ `files_changed`)とメモになり、検証違反・`base` の競合では何も書かれず、書き込みの途中の失敗では元に戻る。監査ログが残る。100% で通る
  - _Depends: 35.1_
  - _Boundary: AgentWorkspace(planConfigChanges), commitAction, AgentHistoryService, agent-config.routes_
  - _Requirements: 38.1, 38.2, 38.3, 38.4, 38.7_
- [x] 35.3 試し実行に複数の変更を重ねられるようにし、フロントエンドの型とサービスを追随させる
  - 試し実行の本文の `changes` で、書き込み・写し・削除・新しい SKILL を保存済みの設定に重ねて実行でき、結果に重ねた件数が出る。`AdminService` に `commitAgentConfig`・`setAgentVersionNote` が加わり、型に `note`・`files_changed` が加わる。100% で通る
  - _Depends: 35.2_
  - _Boundary: AgentTrialService, AgentWorkspace(prepareTrialRun), agent-config.routes, core/models, core/admin.service_
  - _Requirements: 38.8_

- [x] 36. SKILL の zip での取り込みと書き出し
  > admin-view のタスク 21(画面)が依存する。
- [x] 36.1 SKILL を zip で書き出す API と、zip の SKILL を読んで返す API を加える
  - `GET /api/admin/agent-config/export` で 1 つ・すべての SKILL の保存済みの内容が zip で返り、`POST /api/admin/agent-config/import` で zip の SKILL(フォルダ・一番上の SKILL.md・ほかの構成のパス)と取り込まないファイルの理由が返り、AGENT 設定は変わらない。上限・zip でない・SKILL なしはエラーになり、書き出しは監査ログに残る。フロントエンドの型とサービスが追随する。100% で通る
  - _Boundary: skill-archive, agent-config.routes, core/models, core/admin.service_
  - _Requirements: 39.1, 39.2, 39.3, 39.4, 39.5, 39.6_

- [x] 37. 番号なしのナレッジの指定の廃止
  > 番号なしの `KNOWLEDGE_DIR` / `ORIGINALS_DIR`(単一構成)を使えなくする。ナレッジは 1 つだけでも `KNOWLEDGE_DIR1` と `KNOWLEDGE_NAME1` で登録する。
- [x] 37.1 環境変数の解析を番号付きだけにし、単一構成のコードを除く
  - 番号なしの指定は読まず、あれば起動時のログに警告する。番号付きが 1 つもなければ起動しない。`knowledgeNested`・`KnowledgeBases` の `nested`・`SINGLE_KNOWLEDGE_NAME`・`name: null` の分岐を除き、作業ディレクトリ・根拠・検索・ツリー・プレースホルダ・`/api/config`・システム情報が、常に名前付きのナレッジで動く。単体テストが 100% で通る
  - _Boundary: config/env, index, KnowledgeBases, KnowledgeService, SearchService, AgentWorkspace, app, container_
  - _Requirements: 22.1, 22.2, 22.3, 22.3a, 22.4, 22.8, 22.12_
- [x] 37.2 画面・E2E・ドキュメントを追随させる
  - ナレッジ画面・管理画面・チャットが、ナレッジの数にかかわらず名前付きの形で動く(選択欄はナレッジが 2 つ以上のときだけ)。E2E の `single` プロジェクトはナレッジ 1 つ(`KNOWLEDGE_DIR1` / `KNOWLEDGE_NAME1`)で動き、既存の E2E が通る。README のクイックスタート・運用ガイド・`deploy/knowledge-compass.env.example`・CHANGELOG(変更・更新時の作業)・テスト仕様書が追随する
  - _Depends: 37.1_
  - _Boundary: frontend, e2e, docs, deploy_
  - _Requirements: 22.1, 22.2, 22.3a_

- [x] 38. 改善案の自動作成
- [x] 38.1 設定・保存の表・自動作成の処理と時機を加える
  - 管理設定に `improvement`(有効・時刻・モデル)が加わって検証され、マイグレーション v15 で `improvement_proposals` ができる。有効なら時刻を過ぎた最初の確かめで 1 日 1 回、未対応で未使用のフィードバックを古い順に 20 件まで選んで改善案を作って保存し(30 件まで)、対象がなければ作らず、失敗は理由を残す。再起動しても同じ日に 2 回行わない。単体テストが 100% で通る
  - _Boundary: SettingsService, database, FeedbackRepository, AutoProposalService, ImprovementService, container, index_
  - _Requirements: 40.1, 40.2, 40.3, 40.4, 40.5, 40.8_
- [x] 38.2 一覧・1 件・今すぐの作成の API と、画面の型とサービスを加える
  - `GET /api/admin/feedback/auto-proposals`・`/:id`・`POST …/run` が状態(未確認・対応済み・失敗)付きで返し、管理者以外は使えない。フロントエンドの `AppSettings.improvement`・`AutoProposalSummary`・`AutoProposal` の型と `AdminService` のメソッドが加わる。単体テストが通る
  - _Depends: 38.1_
  - _Boundary: admin.routes, frontend models, AdminService_
  - _Requirements: 40.6, 40.7_

- [x] 39. サブパスでの公開
- [x] 39.1 環境変数 `BASE_PATH`・画面の `<base>`・Cookie の Path を加える
  - `BASE_PATH` が検証され(不正なら理由を示して起動しない)、画面と API が `BASE_PATH` の下で待ち受けて外は 404 になり、画面の HTML の `<base href>` が `<BASE_PATH>/` で返り、ログイン・CSRF の Cookie の Path とログアウトの消去が `<BASE_PATH>/`(空なら `/`)になる。空のときはこれまでと同じ。単体テスト(カバレッジ 100%)が通る
  - _Boundary: env, app, auth.routes, auth middleware_
  - _Requirements: 41.1, 41.2, 41.3, 41.4, 41.6, 41.7_
- [x] 39.2 画面の URL を `BASE_PATH` の下へ向ける
  - `basePath()`・`appUrl()`・`basePathInterceptor` を加え、`HttpClient`・`fetch`・リンク・画像・iframe・ダウンロード・Markdown の本文中の `/api/…` が `BASE_PATH` の下を向く。空のときは変わらない。単体テストが通る
  - _Depends: 39.1_
  - _Boundary: frontend core, MarkdownComponent, HtmlView, AdminService, ChatService, app.config_
  - _Requirements: 41.4, 41.5, 41.7_
- [x] 39.3 E2E とドキュメントを追随させる
  - `BASE_PATH=/knowledge` のサーバ(project `subpath`)で、ログイン・質問・ナレッジの閲覧・再読み込み・Cookie の Path が確かめられる。管理者ガイドに Apache の設定例、環境変数の表・`deploy/knowledge-compass.env.example`・CHANGELOG・テスト仕様書が追随する
  - _Depends: 39.2_
  - _Boundary: e2e, docs, deploy_
  - _Requirements: 41.1, 41.4, 41.5, 41.6, 41.8_

- [x] 40. PDF の提供
- [x] 40.1 PDF を種類として判定し、表示前に確かめる
  - `.pdf` が種類 `pdf` になり(表示形式の規則の対象外)、`FileView` に `rawUrl` と `preview` が返る。50MB を超える・先頭 1,024 バイトに `%PDF-` がないときは `ok: false` と理由になる。
    ファイル名の検索に出て、全文検索では読まない。単体テスト(カバレッジ 100%)が通る
  - _Boundary: text-format, KnowledgeService, office-check_
  - _Requirements: 42.1, 42.2, 42.6_
- [x] 40.2 PDF.js を導入し、描画に要るファイルをアプリから配信する
  - `pdfjs-dist` が frontend の依存に入り、ライセンスの確認が通る。ビルドの `pdfjs/` に Worker・文字の対応表・標準フォント・画像の展開処理が入り、初期表示のバンドルには含まれない。
    今の CSP のまま、Chromium で日本語・画像入りの PDF が描けることを確かめる(確かめた結果を設計に残す)
  - _Depends: 40.1_
  - _Boundary: frontend package.json, angular.json, check-licenses_
  - _Requirements: 42.3, 42.4, 42.5_

- [x] 41. 種類を問わない原本の対応付け
- [x] 41.1 原本が Excel のときだけシートを返す
  - フロントマター(`original` / `source_excel` / `source`)で原本ディレクトリ内の PDF・Word などを指すと、ナレッジ画面の `original` と根拠の `original` にそのパスが返る。原本が Excel でないときは `sheet` があっても `originalSheet` を返さない。
    同一相対パス・同名の推定は Excel だけのまま。単体テスト(カバレッジ 100%)が通る
  - _Boundary: KnowledgeService.findOriginalRef_
  - _Requirements: 12.3, 12.4, 22.7_
- [x] 41.2 サンプル・ドキュメントを追随させる
  - サンプル生成で、フロントマターの `source:` が原本ディレクトリの PDF を指す Markdown が作られる。運用・管理ガイドの「原本の対応付け」、README、CHANGELOG、テスト仕様書が追随している
  - _Depends: 41.1_
  - _Requirements: 12.3_

- [x] 42. 接続先種別とエージェント方式の設定
- [x] 42.1 接続先種別の値を改名し、保存済みの設定を移す
  - `llm.provider` が `ollama | litellm | openai-compatible | openai` になり、DB マイグレーション v16 が `llm.provider` の `openai` を `openai-compatible` に書き換える。ほかの値・ほかの項目・設定のない DB は変わらず、2 回目は何もしない。
    移行の後に保存した `openai`(OpenAI の API)は読み込みで変わらない。ベース URL・API キー・モデルは変わらない。単体テスト(カバレッジ 100%)が通る
  - _Boundary: database(MIGRATIONS), SettingsService_
  - _Requirements: 44.1, 44.5_
- [x] 42.2 実行方式と接続先の対応表を作り、設定の検証に使う
  - `runner-info.ts` に `RunnerInfo` の対応表・`apiFormat`・`compatibleProviders`・`serverRoot` が入る。`agent.runner` に 4 つの CLI が加わり、`opencodePath`・`claudePath`・`geminiPath` が既定値(`opencode`・`claude`・`gemini`)で補われる。
    `llm.wireApi` が実行方式と接続先種別から導出され、`update()` は使えない組み合わせを `llm.provider` の、`openai` で API キーが空のときを `llm.apiKey` の `details` で 400 にする(`get()` では落とさない)。`defaultSettings` と `AGENT_RUNNER` が 6 つの値に対応し、`openai` の既定のベース URL は `https://api.openai.com/v1`。
    全組み合わせの単体テスト(カバレッジ 100%)が通る
  - _Depends: 42.1_
  - _Boundary: runner-info, SettingsService, env_
  - _Requirements: 43.1, 43.3, 44.1, 44.3, 44.6_
- [x] 42.3 接続テストを実行方式の API 形式で行う
  - `LlmClient.probe` が `responses`・`chat-completions`・`anthropic-messages`・`gemini` の 4 形式で接続先と既定のモデルを確かめ、`/api/admin/settings/test` の `llm` が `接続成功(<形式>・モデル <モデル>)` を返す。応答の形が違う・HTTP エラー・使えない組み合わせは `ok: false` と理由。単体テスト(カバレッジ 100%)が通る
  - _Depends: 42.2_
  - _Boundary: LlmClient, admin.routes(/settings/test)_
  - _Requirements: 43.10_

- [x] 43. エージェント CLI の実行基盤
- [x] 43.1 Codex の起動処理を共通の `CliRunner` とアダプタに分ける
  - `CliRunner` と `CliAdapter`・`CliEvent` が加わり、時間切れ・中止・SIGTERM → SIGKILL・標準エラーの末尾・終了後に届いた出力の破棄・`AgentError` の文言が Codex だけのときと変わらない。サーバに指定があるプロキシ・証明書の環境変数(`PROXY_ENV_KEYS`)がすべての CLI に渡り、それ以外のサーバの環境変数は渡らない。
    `CodexRunner` は `CliRunner` を継承した薄いクラスで、既存の `CodexRunner` のテストが通る。単体テスト(カバレッジ 100%)が通る
  - _Depends: 42.2_
  - _Boundary: cli-runner, codex adapter, CodexRunner_
  - _Requirements: 43.2, 43.5, 43.6, 43.7, 44.4, 7.4, 7.5, 7.6_
- [x] 43.2 Codex で OpenAI の API を使えるようにする
  - 接続先種別が `openai` のとき、`config.toml` が `model_provider = "openai"` と `openai_base_url` を書き(`[model_providers.qa]` は書かない)、API キーは環境変数 `CODEX_API_KEY` だけで渡り、`QA_LLM_API_KEY` は渡らない。ほかの接続先種別の `config.toml` と環境変数は変わらない。API キーが設定ファイルに出ないことを単体テストで確かめる(カバレッジ 100%)
  - _Depends: 43.1_
  - _Boundary: AgentWorkspace.buildConfigToml, codex adapter_
  - _Requirements: 44.2, 44.3_
- [x] 43.3 方式ごとの配置・設定のひな形・実行ごとの設定の場所を作る
  - `prepareRun` が今の配置に加えて、方式の指示ファイルと SKILL のディレクトリ(`CLAUDE.md`・`GEMINI.md`・`.opencode/skills`・`.claude/skills`・`.gemini/skills`)を置く(同じ場所は 1 回だけ)。`CliAdapter.configFiles(s)`(秘密を含まない設定のひな形の相対パスと内容。なければ空)を `sync` が `DATA_DIR/agent/<方式>-home/` に書き、実行のたびに `<runDir>/.agent-home/` へ写せる(内容は各アダプタが持つ)。
    `AgentRunInput.codexHome` が `configHome` に変わり、試し実行(`prepareTrialRun`)は方式ごとの設定の場所を作り直して共通の場所を変えない。`pathMasks` は選んだ方式の設定の場所を `$<環境変数名>` に置き換える。単体テスト(カバレッジ 100%)が通る
  - _Depends: 43.1_
  - _Boundary: AgentWorkspace, agent-runner, AgentTrialService_
  - _Requirements: 43.4, 43.5, 43.9_
- [x] 43.4 (P) OpenCode のアダプタを作る
  - `opencode run "<依頼>" --format json -m qa/<model> --dir <runDir> --title knowledge-compass -f .prompt.md` を起動し、設定を `OPENCODE_CONFIG_CONTENT`、API キーを `QA_LLM_API_KEY` で渡す(キーは設定の文字列に出ない)。`fixtures/agent-cli/opencode.jsonl` から、進捗・コマンドの思考・`skill` の通知・`reasoning`・本文(最後の `step_start` 以降の `text`)・エラーが取れ、知らない型・JSON でない行・空の本文は壊れずに扱われる。単体テスト(カバレッジ 100%)が通る
  - _Depends: 43.1, 43.3_
  - _Boundary: opencode adapter_
  - _Requirements: 43.2, 43.5, 43.6, 43.7_
- [x] 43.5 (P) Claude Code のアダプタを作る
  - `claude -p --output-format stream-json --verbose --model <model> --settings <json> --setting-sources project --permission-mode dontAsk --allowedTools … --disallowedTools WebFetch WebSearch --add-dir …` を、プロンプトを標準入力で起動する。`ANTHROPIC_BASE_URL`(`serverRoot`)・`ANTHROPIC_AUTH_TOKEN`・補助のモデルの環境変数を渡し、登録した SKILL だけが `Skill(<名前>)` で許可される。`configFiles` が `settings.json`(`permissions.deny` だけ。サンドボックスの設定は入れない)を返す。
    `fixtures/agent-cli/claude-code.jsonl` から、進捗・コマンドの思考・`skill` の通知(`Skill` と `Read`/`Bash` の SKILL.md)・`thinking`・本文(`result`)・エラー(`is_error`)が取れ、`stream_event` など知らない行は読み飛ばされる。単体テスト(カバレッジ 100%)が通る
  - _Depends: 43.1, 43.3_
  - _Boundary: claude-code adapter_
  - _Requirements: 43.2, 43.5, 43.6, 43.7_
- [x] 43.6 (P) Gemini CLI のアダプタを作る
  - `gemini -p "" -o stream-json -m <model> --approval-mode yolo --skip-trust` を、プロンプトを標準入力で起動する。`GOOGLE_GEMINI_BASE_URL`(`serverRoot`)・`GEMINI_API_KEY` と、認証方式・自動更新・利用状況の送信・ウェブのツールを止める設定のひな形(`configFiles` が `.gemini/settings.json` を返す)を使う。
    `fixtures/agent-cli/gemini-cli.jsonl` から、進捗・コマンドの思考・`skill` の通知(`activate_skill`)・本文(`delta` の連結)・エラー(`result.status`)が取れる。単体テスト(カバレッジ 100%)が通る
  - _Depends: 43.1, 43.3_
  - _Boundary: gemini-cli adapter_
  - _Requirements: 43.2, 43.5, 43.6, 43.7_
- [x] 43.7 4 つの CLI をつなぎ、管理 API に方式の情報を出す
  - `container.ts` が `codex`・`opencode`・`claude-code`・`gemini-cli` の `CliRunner` を `runners` に登録し、チャットと試し実行が選んだ方式で動く(`DirectRunner` は `apiFormat` を確かめる)。`GET /api/admin/settings` に `runners`、`GET /api/admin/system` に `configHome`(`{ name, path }`、direct・mock は null)が入り、`codexHome` は残さない。
    模擬の CLI(`spawn` の差し替え)で、方式ごとにチャットの質問が回答まで通り、使えない組み合わせは `AgentError` になる。単体テスト(カバレッジ 100%)が通る
  - _Depends: 43.2, 43.4, 43.5, 43.6_
  - _Boundary: container, admin.routes, DirectRunner_
  - _Requirements: 43.1, 43.2, 43.3, 43.9_

- [x] 43.8 API キーの中継を作り、シェルを実行できる CLI に本物のキーを渡さない
  - `LlmProxy` が、質問ごとの使い捨てトークンの発行・失効と、`/internal/llm/` での転送(ループバックのみ・リバースプロキシ経由は拒否・形式ごとの認証・ストリーム・切断で打ち切り)をする。`CliRunner` が `viaProxy` のアダプタ(OpenCode・Claude Code・Gemini CLI)へ使い捨てトークンと中継の URL を渡し、終了・時間切れ・中止・起動の失敗で失効させ、NO_PROXY にループバックを足す。Codex は変えない
    単体テスト(カバレッジ 100%)と、CLI が入っている環境の契約テスト(中継を実際に待ち受けて経由する)が通る
  - _Depends: 43.2, 43.4, 43.5, 43.6_
  - _Boundary: llm-proxy, CliRunner, adapters, app, container_
  - _Requirements: 43.11_

- [x] 44. 検証とドキュメント
- [x] 44.1 各 CLI の契約テストを用意する
  - 模擬 LLM(`fake-llm.js`)を `backend/test/` に置き、CLI が入っている環境では各 CLI をつないで、ツール呼び出しと本文の 2 往復でアダプタが事象と本文を取り出せることを確かめる契約テストが走る(CLI がなければ飛ばす)。通常の `npm test` と CI は CLI なしで通る
  - _Depends: 43.7_
  - _Boundary: backend/test(contract)_
  - _Requirements: 43.2, 43.6_
- [x] 44.2 ドキュメントとテスト仕様書を追随させる
  - 運用・管理ガイドに、方式ごとの導入(各 CLI のインストール、OpenCode・Claude Code・Gemini CLI は OS のサンドボックスを使わないため専用 OS ユーザー・コンテナで動かすこと、Gemini CLI は LiteLLM の Gemini 互換が要ること、OpenCode は Responses API 専用のモデルが使えないこと)、OpenAI の API の設定とプロキシ(`HTTPS_PROXY`・`NO_PROXY`・`SSL_CERT_FILE`)、接続先種別 `openai-compatible` への移行と更新前の DB のバックアップが書かれる。
    README・CHANGELOG・`deploy/knowledge-compass.env.example`・テスト仕様書が追随し、ライセンスの確認が通る
  - _Depends: 43.7_
  - _Boundary: docs, deploy, README, CHANGELOG_
  - _Requirements: 43.5, 43.8, 44.4, 44.5_

- [x] 45. GitHub Copilot CLI
- [x] 45.1 方式 `copilot-cli` を対応表・設定・環境変数・画面の型に加える
  - `runner-info.ts` に `copilot-cli`(指示ファイル `AGENTS.md`・SKILL `.github/skills`・サンドボックスなし・`pathKey: 'copilotPath'`・`configEnv: 'COPILOT_HOME'`・Ollama/LiteLLM/OpenAI 互換は Chat Completions、OpenAI は Responses)を加える。`settings.service.ts` の `agent.runner` と `copilotPath`(既定 `copilot`)、`env.ts` の `AGENT_RUNNER`、`frontend/src/app/core/models.ts` の型に値を加える
    `GET /api/admin/settings` の `runners` に出て、使えない組み合わせが保存できず、`AGENT_RUNNER=copilot-cli` が初期値になる。単体テスト(バックエンドのカバレッジ 100%・フロントエンド)が通る
  - _Boundary: runner-info, settings.service, env, frontend models_
  - _Requirements: 45.1, 45.2, 45.7_
- [x] 45.2 Copilot CLI のアダプタを作り、つなぐ
  - `adapters/copilot-cli.ts`(`viaProxy: true`)を作り、`container.ts` で `CliRunner` を登録し、`workspace.registerAdapter` する。標準入力にプロンプト、`--output-format json --allow-tool shell --allow-tool write --no-ask-user --disable-builtin-mcps --disable-client-telemetry --no-auto-update --available-tools <許可リスト> --add-dir <各ナレッジの実体> --deny-tool 'write(<各ナレッジの実体>/**)'`、環境変数 `COPILOT_PROVIDER_BASE_URL`(中継の `base`)・`COPILOT_PROVIDER_TYPE=openai`・`COPILOT_PROVIDER_WIRE_API`・`COPILOT_PROVIDER_BEARER_TOKEN`(使い捨てトークン)・`COPILOT_MODEL`・`COPILOT_OFFLINE=true`・`COPILOT_HOME`・`COPILOT_DISABLE_LOGIN_SHELL_ENV=1`・`COPILOT_AUTO_UPDATE=false` を渡す。設定のひな形 `settings.json`(`disabledSkills`)を書く。実機の出力を `fixtures/agent-cli/copilot-cli.jsonl` に記録する
    記録した出力から、進捗・コマンドの思考・`skill` の通知・本文(`toolRequests` が空の `assistant.message`)・エラー(`session.error`)が取れ、知らない行・ephemeral の行は読み飛ばされる。本物の API キーが引数・環境変数・設定に出ない。チャットの質問が模擬の CLI(`spawn` の差し替え)で回答まで通る。単体テスト(カバレッジ 100%)が通る
  - _Depends: 45.1_
  - _Boundary: copilot-cli adapter, container, agent-workspace(ひな形)_
  - _Requirements: 45.3, 45.4, 45.5, 45.6, 45.8_
- [x] 45.3 契約テスト・ドキュメント・テスト仕様書を追随させる
  - `contract-cli.test.ts` に `copilot`(入っている環境だけ)を加え、模擬 LLM に BYOK でつないだ 2 往復を確かめる。E2E の `agent-runner.spec.ts` で方式の選択肢に GitHub Copilot CLI が出ることを確かめる。管理者ガイド(方式の表・導入 `npm install -g @github/copilot`・ライセンス・サンドボックスなしの注意・独自モデル(BYOK)だけで GitHub の認証は使わないこと)・README・CHANGELOG・`deploy/knowledge-compass.env.example`・テスト仕様書を直し、ライセンスの確認が通る
    バックエンド・フロントエンド・E2E の全テストと、型・lint・build が通る
  - _Depends: 45.2_
  - _Boundary: contract test, e2e, docs, deploy_
  - _Requirements: 45.2, 45.7_
- [x] 46. SQLite のライブラリを `node:sqlite` にする
  - `backend/src/db/database.ts` の `Db` を、`node:sqlite` の `DatabaseSync` を包んだクラス(`prepare`・`exec`・`pragma`・`transaction`・`close`)にする。`transaction` は入れ子を SAVEPOINT にし、例外でもとに戻す。`run` の件数は number で返す。リポジトリの呼び出しは変えない
  - `better-sqlite3`・`@types/better-sqlite3` を依存から外し、E2E の `openDb` も `node:sqlite` にする。ドキュメント(開発ガイド・steering・設計)と CHANGELOG を直す。DB のファイルの形式は変えない
  - バックエンド・E2E の全テストと型・lint が通り、カバレッジが 100% のままである
  - _Boundary: db, e2e helper, docs_
- [x] 47. vLLM・llama.cpp の接続先
- [x] 47.1 接続先種別 `vllm`・`llamacpp` を加え、対応表・既定のベース URL・画面につなぐ
  - バックエンドの `LlmProvider` と `llmSchema.provider` に `vllm`・`llamacpp` を加え、`DEFAULT_BASE_URLS`(vLLM `http://127.0.0.1:8000/v1`、llama.cpp `http://127.0.0.1:8080/v1`)を定める。`runner-info.ts` の `ALL` に 2 つを含め、Claude Code は `anthropic-messages`、GitHub Copilot CLI は `chat-completions` で使えるようにする(Gemini CLI は変えない)。API キーは任意のまま(`openai` だけ必須)
  - フロントエンドの `LlmProvider`・`PROVIDER_DEFAULTS`・`PROVIDER_LABELS`(並び: Ollama・LiteLLM・vLLM・llama.cpp・OpenAI 互換・OpenAI)に 2 つを加える。既定のベース URL の自動入力・API 形式の表示・使えない組み合わせのエラーが、既存の処理で 2 つにも働く
  - 単体テスト(`runner-info`・`settings`・`api-knowledge-admin`・`cli-runners`・フロントの `admin.spec`)で、方式ごとの API の形式・既定のベース URL・Gemini CLI で使えないエラー・保存済みの設定を変えないことを確かめる。バックエンドのカバレッジは 100% のまま
  - _Boundary: runner-info, settings.service, frontend models, admin-settings_
  - _Requirements: 47.1, 47.2, 47.3, 47.4, 47.6_
- [x] 47.2 E2E・ドキュメント・テスト仕様書を追随させる
  - E2E の `agent-runner.spec.ts` で、接続先の選択肢に vLLM・llama.cpp が出て、選ぶと既定のベース URL と API 形式が入り、Gemini CLI では使えないエラーが出ることを確かめる
  - `docs/admin-guide.md`(組み合わせの表の列、vLLM・llama.cpp の起動の例と注意: `--jinja`、Responses API は新しい版が必要)・README・`CHANGELOG.md`・`deploy/knowledge-compass.env.example`・テスト仕様書を直す。バックエンド・フロントエンド・E2E の全テストと、型・lint・build が通る
  - _Depends: 47.1_
  - _Boundary: e2e, docs, deploy_
  - _Requirements: 47.4, 47.5_
- [x] 48. original-agent(3 段階。段階ごとにプルリクエストを分ける)
- [x] 48.1 【第 1 段階】`direct` を `original-agent` に置き換える(対応表・設定・移行・画面の型)
  - `runner-info.ts` の `direct` を `original-agent`(`instructions: 'AGENTS.md'`・`skillsDir: '.agents/skills'`・`osSandbox: null`・`pathKey: null`・`configEnv: null`・`ALL('chat-completions')`)に替え、`settings.service.ts` の `agent.runner` の列挙・`env.ts` の `RUNNER_VALUES`(`AGENT_RUNNER=direct` は `original-agent` に読み替える)・フロントの `AgentRunnerKind`・`runnerOptionLabel`(「(SKILL 使用・CLI 不要)」)を替える。DB マイグレーション v17 で、保存済みの `agent.runner` の `direct` を `original-agent` にする。`container.ts` は、48.4 で `OriginalAgentRunner` に替えるまでの間、`original-agent` の登録先を今の `DirectRunner` にしておく(途中でも動く状態を保つ)
  - 単体テスト(`runner-info`・`settings`・`env-db`(v17・読み替え)・`api-knowledge-admin`・フロントの `admin.spec`)でカバレッジ 100% を保つ
  - _Boundary: runner-info, settings.service, env, db migration, frontend models_
  - _Requirements: 48.1_
- [x] 48.2 【第 1 段階】`LlmClient.chatWithTools` と接続テストのツール確認を作る
  - `ChatMessage` に `tool` の役割と assistant の `tool_calls` を加え、`chatWithTools`(`tools` つきの Chat Completions、`tool_calls`・`reasoning_content`/`reasoning` の取り出し、HTTP エラーを `AgentError('このモデルはツール呼び出しに対応していない可能性があります: …')` にする)を作る。`probe` に `tools` の確認(`tool_choice: 'required'`、受け付けなければ `auto` で 1 回やり直し、`tool_calls` が返らなければエラー)を加え、`/settings/test` が `original-agent` のときに使う
  - 模擬の fetch で、ツール呼び出しの取り出し・思考の要約・エラー・確認の各経路をテストする
  - _Depends: 48.1_
  - _Boundary: llm-client, admin.routes(`/settings/test`)_
  - _Requirements: 48.2, 48.7, 48.8_
- [x] 48.3 【第 1 段階】読み取り専用のツールを作る
  - `original-agent/tools.ts` に `read_skill`・`search_knowledge`・`read_file`・`list_files`・`read_attachment`(JSON Schema と実装、読める範囲の検査、上限、結果の整形)を作る。`SearchService`・`KnowledgeService` を再利用する
  - 単体テスト: 範囲外(`..`・絶対パス・隠しファイル・ナレッジ外を指すリンク・AI に渡していない SKILL)の拒否、行の範囲と上限、対応しない形式、検索結果の整形と打ち切り
  - _Depends: 48.1_
  - _Boundary: original-agent/tools_
  - _Requirements: 48.4_
- [x] 48.4 【第 1 段階】`OriginalAgentRunner` を作り、つなぐ
  - `original-agent/original-agent-runner.ts`(繰り返し・`MAX_TURNS`・結果の切り詰め・形式の誤りの扱い・上限後の最後の回答・進捗/思考/`onRoute` の通知・中止と時間)を作り、`container.ts` で登録する。`DirectRunner` と `direct-runner.ts`・そのテストを削除する。`AgentRunInput` に `audit?` を加え、`ChatService` が `repos.audit.log` につなぐ。試し実行・評価でも動くことを確かめる。模擬 LLM(`fake-llm.js`)にツール呼び出しの台本の経路を加える
  - 単体テスト(`original-agent-runner.test.ts`: 繰り返し・上限・誤りの 3 連続・思考の要約・中止・API エラー)とバックエンド全体のカバレッジ 100%
  - _Depends: 48.2, 48.3_
  - _Boundary: original-agent-runner, container, chat.service, agent-runner, fake-llm_
  - _Requirements: 48.2, 48.3, 48.5, 48.6, 48.7, 48.8_
- [x] 48.5 【第 1 段階】画面・E2E・ドキュメント・テスト仕様書を追随させる
  - 設定画面の実行方式の文言と、`original-agent` の説明(CLI の導入不要・Chat Completions API)を確かめる(`admin.spec`・E2E `agent-runner.spec.ts`)。E2E に、模擬のツール呼び出し LLM で、質問から回答・根拠・SKILL の通知までを通すテストを加える。`docs/admin-guide.md`(方式の表・original-agentの説明)・README・`CHANGELOG.md`・`deploy/knowledge-compass.env.example`・テスト仕様書を直す。全テストと型・lint・build が通る
  - _Depends: 48.4_
  - _Boundary: frontend, e2e, docs, deploy_
  - _Requirements: 48.1〜48.8_
- [x] 48.6 【第 2 段階】ファイル出力(設定・ツール・画面)
  - `agent.fileOutput`(既定 `false`)を設定・フロントの型・画面のチェックボックス(`original-agent` のときだけ)に加え、`write_file`・`create_excel` を有効なときだけ `tools` に入れる(名前の検査・拡張子・大きさ・個数・連番)。既存の `collectOutputs`・保持日数で利用者に渡ることを確かめる
  - 単体テスト・フロントのテスト・E2E(ファイルが回答に付く)・ドキュメントの追随
  - _Depends: 48.5_
  - _Boundary: settings.service, original-agent/tools, frontend admin-settings, e2e, docs_
  - _Requirements: 48.9, 48.10, 48.11_
- [x] 48.7 【第 3 段階】SKILL のスクリプトの実行(設定・ツール・画面)
  - `agent.scripts`(既定 `false`)を設定・フロントの型・画面のチェックボックスと注意(OS のサンドボックスがない旨。有効にしている間だけ)に加え、`original-agent/script-runner.ts` と `run_script` を作る(SKILL の写しの中の通常のファイルだけ・`realpath` の検査・拡張子→インタプリタ・`shell: false`・環境変数の絞り込み・上限・プロセスグループの停止・同時 1 本・回数の上限)。実行を思考の過程と `audit`(`script_run`)に残す
  - 単体テスト(外を指すリンク・拡張子・環境変数・時間切れとプロセスグループの停止・出力の上限・出力先の変数がファイル出力のときだけ渡ること)・フロントのテスト・E2E(スクリプトの実行が回答に反映される)・ドキュメント(注意・専用の OS ユーザー・コンテナ)の追随
  - _Depends: 48.6_
  - _Boundary: settings.service, original-agent/script-runner, original-agent/tools, frontend admin-settings, e2e, docs_
  - _Requirements: 48.12, 48.13, 48.14, 48.15, 48.16_

- [x] 49. original-agent のサブエージェントとフック(要件 48.17〜48.22)
  - [x] 49.1 サブエージェントの読み取りと `call_subagent`、回数の記録
  - [x] 49.2 フックの正規化と実行
  - [x] 49.3 単体テスト・ドキュメント

## Implementation Notes
- 29.1: 試し実行の写しは `AgentWorkspace` をもう 1 つ(`<runsDir>/trial-<uuid>-home` をデータディレクトリとして)作り、保存済みの AGENTS.md と SKILL のディレクトリを写してから `writeConfigFiles` で重ね、`prepareRun`・`sync` をそのまま使う。重ねるファイルの検証(`checkTrialOverride`)は SSE の前の `prepare` でも行う(ない SKILL は 404)
- 18.1: `EnvConfig.knowledgeDir` / `originalsDir` は移行の間だけ最初のナレッジを指して残す(18.2〜18.4 で使う側を `knowledgeBases` に移し、18.6 で除く)。テストの `makeEnv` は `knowledgeDir` / `originalsDir` から単一構成の `knowledgeBases` を作る
- 18.2: `chore/tsdoc-comments` をこのブランチに取り込んだ(同じファイルのコメントの衝突を避けるため)。`SearchParams.kb` で検索するナレッジを決め、Worker には結果のパスの前に付ける `prefix` を渡す

- [x] 31. 改善案を採用しなかった理由の保存と利用(要件 50): DB v19、API、改善案のプロンプト、自動の改善案の状態

- [x] 50. ナレッジごとの AGENT 設定(要件 52)
  - [x] 50.1 フォルダと登録先の読み取り(3 形式、優先順、外を指すリンク・上限)
  - [x] 50.2 実行ディレクトリへの組み立て(指示の節、SKILL・サブエージェントの配置と変換、名前の重なり)
  - [x] 50.3 登録の API・版の履歴・監査ログ
  - [x] 50.4 AGENT 設定の画面(対象の切り替え、読み取り専用の表示、説明、システムごとの構成)(admin-view 要件 31)
  - [x] 50.5 プロンプトの展開と、チャットの `/` の一覧(chat-view 要件 17.3・17.4)
- [x] 51. 調べるナレッジの選択(要件 53)
  - [x] 51.1 選択(システムの紐付け → AI → すべて)と記録(DB v20)
  - [x] 51.2 選んだナレッジだけの配置、チャットの表示(chat-view 要件 17.1・17.2)
  - [x] 51.3 試し実行・確認用の質問集
- [x] 52. E2E・ドキュメント・テスト仕様書・レビュー

- [x] 53. ナレッジごとの並行調査と統合(要件 54)
  - [x] 53.1 調査用の作業ディレクトリ(ナレッジ 1 つ分の配置、指示・SKILL の組み立て)
  - [x] 53.2 並行実行・同時実行の枠・中止・失敗(orchestrator)
  - [x] 53.3 統合と追加調査、根拠のリンク、生成ファイル
  - [x] 53.4 進捗・思考の過程・記録・画面の表示(chat-view 要件 18)
  - [x] 53.5 試し実行・確認用の質問集、リンクを作れない環境の写し
  - [x] 53.6 E2E・ドキュメント・テスト仕様書・レビュー

- [x] 54. 共通の設定からのナレッジの指定(要件 55)
  - [x] 54.1 `{{<名前>}}` の置き換え、対象外の指示、プレビューと点検
  - [x] 54.2 テスト・ドキュメント・テスト仕様書・レビュー

## ハーネスの使い分け(要件 53.10〜53.12)

- [x] 共通の指示を渡してナレッジを選び、独自の設定があるナレッジは自分の設定だけで調べる(単体テスト・ドキュメント)
  - _Requirements: 53.2, 53.10, 53.11, 53.12_

## 用語辞書(要件 55)

- [ ] 55.1 辞書の保存と照合、質問・検索への反映(単体テスト)
- [ ] 55.2 管理画面の「用語辞書」とナレッジ画面の表示(単体テスト・E2E・ドキュメント)
  - _Requirements: 55.1, 55.2, 55.3, 55.4_
