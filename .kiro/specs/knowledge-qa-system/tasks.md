# Implementation Plan

- [x] 1. プロジェクト基盤
- [x] 1.1 バックエンド雛形(Express 5 + TypeScript + jest)と設定読込(環境変数: PORT, DATA_DIR, KNOWLEDGE_DIR, ORIGINALS_DIR, JWT_SECRET, INITIAL_ADMIN_*)
  - `npm test` が通り、`npm run build` で dist が生成される
  - _Requirements: 15.1_
- [x] 1.2 (P) フロントエンド雛形(Angular 22, standalone, zoneless)とルーティング・プロキシ設定
  - _Requirements: 15.1_
- [x] 1.3 SQLite スキーマとマイグレーション(users, chat_sessions, messages, files, settings, audit_logs)
  - _Requirements: 3.7_

- [x] 2. 認証とアカウント管理
- [x] 2.1 AuthService(bcrypt, JWT Cookie)、auth ミドルウェア、CSRF(Double Submit)、ログイン rate limit
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.8, 14.3_
- [x] 2.2 パスワード変更 API と初期管理者作成
  - _Requirements: 1.6, 2.8_
- [x] 2.3 管理者ユーザ CRUD API(自己・最後の管理者の保護、関連データ削除)
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

- [x] 3. 設定と安全なファイルアクセス
- [x] 3.1 safe-path(ルート外・隠し・シンボリックリンク脱出の拒否)
  - _Requirements: 14.1, 14.2_
- [x] 3.2 SettingsService(zod 検証、秘密値マスク、mock は環境変数許可時のみ)
  - _Requirements: 13.1, 13.2, 13.6, 14.5_

- [x] 4. チャット中核
- [x] 4.1 セッション/メッセージ API(所有者チェック、タイトル自動設定)
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
- [x] 4.2 (P) GuardrailService(長さ・正規表現・Embedding 類似度・fail-mode・監査ログ)
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
- [x] 4.3 (P) Summarizer と ContextBuilder(閾値超過時の増分要約)
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
- [x] 4.4 AgentWorkspace(AGENTS.md, skills 同期, config.toml 生成)と CodexRunner / DirectRunner / MockRunner、同時実行制御・タイムアウト
  - _Requirements: 6.7, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
- [x] 4.5 ChatService(SSE、二重送信防止、エラー保存、根拠リンク化、出力ファイル登録)
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 9.3, 11.1, 11.4_

- [x] 5. ファイルとナレッジ
- [x] 5.1 FileStore(アップロード検証、所有者限定ダウンロード、期限、クリーンアップジョブ)
  - _Requirements: 9.1, 9.2, 9.4, 9.5, 10.1, 10.2, 10.3, 10.4_
- [x] 5.2 KnowledgeService(ツリー、md/text/image/excel ビュー、原本 Excel 探索)と API
  - _Requirements: 11.2, 11.3, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_

- [x] 6. 管理 API
- [x] 6.1 設定・接続テスト・AGENTS.md・SKILL・監査ログ・システム情報 API
  - _Requirements: 13.1, 13.3, 13.4, 13.5, 13.7_

- [x] 7. フロントエンド
- [x] 7.1 core(AuthService, ApiService, guards, interceptor)とログイン・アカウント画面
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.6_
- [x] 7.2 チャット画面(サイドバー、SSE 受信、添付、根拠一覧、ダウンロード)
  - _Requirements: 3.*, 4.*, 9.*, 11.1_
- [x] 7.3 (P) MarkdownComponent(marked + DOMPurify + mermaid、knowledge:// 変換)
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_
- [x] 7.4 (P) ナレッジ画面(ツリー、ビューア、Excel 表示、原本リンク)
  - _Requirements: 11.2, 11.3, 12.*_
- [x] 7.5 管理画面(ユーザ / 設定 / AGENTS.md / SKILL / 監査ログ / システム)
  - _Requirements: 2.*, 13.*_

- [x] 8. テストと文書
- [x] 8.1 バックエンド・フロントエンドのユニットテスト(カバレッジ 100% 目標)
  - _Requirements: 15.1, 15.2_
- [x] 8.2 Playwright E2E(受け入れ条件ベース)
  - _Requirements: 15.1_
- [x] 8.3 テスト仕様書、README、ライセンス確認スクリプト
  - _Requirements: 15.2, 15.3_

- [x] 9. レビュー指摘対応
- [x] 9.1 セッション単位のモデル選択(設定: デフォルト + 選択可能モデル、DB マイグレーション v2、GET /api/models、チャット画面のモデル選択と回答モデル表示)
  - _Requirements: 7.1, 16.1, 16.2, 16.3, 16.4, 16.5_
- [x] 9.2 Wire API の自動入力、全体同時接続数・タイムアウトを LLM 設定へ移動(旧設定は自動移行)
  - _Requirements: 7.5, 7.6, 13.1, 13.8_
- [x] 9.3 フロントマター `sheet` による原本 Excel の対応シート表示
  - _Requirements: 11.3_
