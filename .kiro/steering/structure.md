# Project Structure

## Organization Philosophy
フロント・バック・E2E をトップレベルで分離したモノレポ。バックエンドはレイヤード(routes → services → repositories)。

## Directory Patterns
### Backend (`backend/src/`)
- `routes/` : Express ルータ。入力検証と HTTP 変換のみ
- `services/` : ドメインロジック。外部(LLM・ファイルシステム・プロセス)との境界もここ
- `services/agent/` : AgentRunner 実装(codex / opencode / claude-code / gemini-cli / copilot-cli / original-agent / mock)とワークスペース同期
- `services/search/` : ナレッジの検索(照合の中核 `search-core`、別スレッドの入口 `search-worker`、起動と停止を行う `SearchService`)
- `repositories/` : SQLite アクセス(SQL はここにのみ書く)
- `middleware/` : 認証・CSRF・エラーハンドラ
- `test/` : jest テスト(`*.test.ts`)

### Frontend (`frontend/src/app/`)
- `core/` : サービス、ガード、インターセプタ、型
- `pages/` : ルーティング単位の画面(chat / knowledge / admin / login / account)
- `shared/` : 再利用コンポーネント(markdown 表示、Excel 表示 など)
- コンポーネントは `ng generate`(`cd frontend && npx ng g c <パス/名前>`。画面は `--type=page`)で作り、`.ts`・`.html`・`.css` を別のファイルに分ける(インラインの `template` / `styles` は使わない。`angular.json` の `schematics` に、フラットな配置・css・テストなしを既定にしてある。テストは機能ごとの `*.spec.ts` にまとめる)
- スタイル: そのコンポーネントだけで使うものはコンポーネントの `.css` に置く(既定のビューのカプセル化)。デザイントークン(`:root`)・共通のクラス(ボタン・入力欄・表・バナーなど)・複数のコンポーネントにまたがる規則は `frontend/src/styles.css`。innerHTML や DOM の直接生成で描く部品(Markdown・PDF・アイコンなど)は `ViewEncapsulation.None`

### E2E (`e2e/`)
- `tests/` : 受け入れ条件(requirements.md)単位の spec
- `fixtures/` : テスト用ナレッジ・原本 Excel

### Docs
- `.kiro/` : cc-sdd の steering / specs
- `docs/` : 利用ガイド(`user-guide.md`)・運用・管理ガイド(`admin-guide.md`)・開発者ガイド(`development.md`)。README は概要・機能・クイックスタートに絞る
- `docs/test-specs/` : テスト仕様書
- `CHANGELOG.md` : バージョンごとの変更と更新時の作業(番号はリポジトリ全体で 1 つ。全 `package.json` で揃える)

### GitHub (`.github/`)
- `workflows/coverage.yml` : `develop` への push で単体テストのカバレッジを測り、README のバッジ用の JSON を `badges` ブランチに置く
- `workflows/release.yml` : `main` への push で、`package.json` の番号のタグがなければ確認を通してタグとリリースを作る

### Deploy (`deploy/`)
- `knowledge-compass.env.example` : 環境変数ファイルの例(systemd・sh の両方で読める形式)
- `linux/knowledge-compass.service` : systemd のユニット
- `macos/local.knowledge-compass.plist` : launchd のデーモン設定

## Naming Conventions
- ファイル: kebab-case(`chat.service.ts`)
- クラス/型: PascalCase、関数/変数: camelCase
- API パス: `/api/<resource>`、管理系は `/api/admin/*`

## Code Organization Principles
- routes は services にのみ依存、services は repositories と他 services に依存
- 依存はコンストラクタ注入(`createApp(deps)`)してテストで差し替え可能にする
- ファイルシステムアクセスは `safe-path` 経由でのみ行う
