# Technology Stack

## Architecture
SPA(Angular)+ REST/SSE API(Node.js + Express + TypeScript)+ SQLite。
AI 推論はバックエンドから Codex CLI をサブプロセス起動(`codex exec --json`)し、
接続先は Codex の custom model provider(Ollama / LiteLLM の OpenAI 互換エンドポイント)。
ガードレール・履歴要約は OpenAI 互換 `/v1/embeddings`(必要に応じて軽量 chat モデル)を直接呼ぶ。

## Core Technologies
- **Language**: TypeScript(strict)
- **Frontend**: Angular 22(standalone component, signals, zoneless)
- **Backend**: Node.js 24(LTS。22.22.3+ も可)+ Express 5
- **DB**: SQLite(Node.js 組み込みの `node:sqlite`、同期 API、WAL)
- **AI Agent**: OpenAI Codex CLI(Apache-2.0)

## Key Libraries(すべて無料・商用利用可)
| 用途 | ライブラリ | ライセンス |
|---|---|---|
| Web | express, helmet, cookie-parser, express-rate-limit, multer | MIT |
| 認証 | bcryptjs, jsonwebtoken | MIT |
| 入力検証 | zod | MIT |
| Excel 読込 | exceljs | MIT |
| Markdown | marked | MIT |
| サニタイズ | dompurify | MPL-2.0 OR Apache-2.0 |
| 図 | mermaid | MIT |
| アイコン | lucide | ISC |
| 見出しの章の名前 | github-slugger | ISC |
| コードの色分け | highlight.js(コアと対応言語のみ遅延ロード) | BSD-3-Clause |
| Word の表示 | docx-preview(遅延ロード) | Apache-2.0 |
| PowerPoint の表示 | @aiden0z/pptx-renderer(遅延ロード。依存: echarts・zrender・jszip・mtx-decompressor) | Apache-2.0(依存は Apache-2.0 / BSD-3-Clause / MIT / MPL-2.0) |
| PDF の表示 | pdfjs-dist(PDF.js。遅延ロード。Worker・文字の対応表・標準フォント・画像の展開処理はアプリから配信) | Apache-2.0 |
| Office の事前確認 | jszip(バックエンド) | MIT(MIT / GPL-3.0 のデュアルライセンスから MIT を選択) |
| サンプル生成(開発のみ) | docx・pptxgenjs | MIT |
| テスト | jest, ts-jest, supertest, @playwright/test, vitest(Angular 標準) | MIT / Apache-2.0 |
| リンタ・フォーマッタ(開発のみ) | ESLint(@eslint/js・typescript-eslint・angular-eslint・eslint-config-prettier・globals)、Prettier | MIT / Apache-2.0 |
| git フック(開発のみ) | husky、lint-staged | MIT |

`scripts/check-licenses.mjs` で許可リスト外ライセンスの混入を検出する。

## Development Standards
- TypeScript strict、`any` 禁止(テストのモックを除く)
- 入力は zod で検証し、エラーは `{ error: { code, message } }` 形式で返す
- ユニットテストのカバレッジ 100% を目標(除外理由はテスト仕様書に記載)
- フロントエンドは zoneless のため、画面に表示する状態(`ngModel` で編集する値を含む)は signal で保持する。非同期処理の後に通常プロパティへ代入しても再描画されない
- 依存ライブラリを追加したら `npm run check:licenses` を実行する
- コードは Prettier(設定はルートの `.prettierrc.json`、行幅 160)で整形し、ESLint(各パッケージの `eslint.config.mjs`)を通す。`npm run check` で全体を確認する。
  Angular のテンプレート(`.html`・`@Component` の `template`)は空白が表示に影響するため Prettier では整形しない(`embeddedLanguageFormatting: off`)。ESLint(テンプレートの規則・アクセシビリティを含む)は通す
- git の pre-commit フック(husky + lint-staged)が、コミットするファイルを属するパッケージの Prettier・ESLint で確かめる(パッケージごとの `.lintstagedrc.json`、ルートの `scripts/` は `.lintstagedrc.mjs` で backend のツールと `backend/eslint.tools.config.mjs`)。フックはルートの `npm install`(`prepare`)で自動で有効になる

### コメントの書き方
- 関数・メソッド・クラス・定数の説明は文書コメント(TSDoc。`.mjs` は JSDoc)で書く。`//` は処理の途中の補足に使う
- 文書コメントを書いた関数・メソッドでは、引数を `@param 名前 - 説明`、戻り値を `@returns 説明`(ジェネレータは `@yields 説明`)で書く(`void` / `Promise<void>` は不要)。業務エラーを投げるものは `@throws` に条件とコード(例: `AppError(NOT_FOUND)`)を書く
- TypeScript では文書コメントに型を書かない(型はコードに書く)
- 数値の定数・設定値には単位(バイト・ミリ秒・文字数・行数など)を書く
- spec の要件番号(例: `knowledge-view 8.7`)はコメントに書かず、何のための値・処理かを説明する。要件との対応は各 spec の design.md・tasks.md で追う
- 規則は ESLint(eslint-plugin-jsdoc。共通の設定はルートの `eslint.tsdoc.mjs`)で確かめる。テスト(`*.spec.ts`・`*.test.ts`)は対象外

## Development Environment
- Node.js 24(`.nvmrc`)、動作範囲は `engines` の `^22.22.3 || ^24.15.0` / npm 10+
- 共通コマンド:
  - セットアップ: ルートで `npm install`(全パッケージの依存と git フック)
  - Backend: `cd backend && npm run dev | npm test | npm run build`
  - Frontend: `cd frontend && npm start | npm test | npm run build`
  - E2E: `cd e2e && npm test`
  - 整形・リンタ: `npm run format`(整形)/ `npm run lint` / `npm run check`(整形の確認 + リンタ)。各パッケージでも `npm run format | format:check | lint | lint:fix`

## Key Technical Decisions
- Codex への会話履歴は「要約 + 直近 N 件」をプロンプトに埋め込んで毎回ステートレスに渡す(`--ephemeral`)
- 要約・ガードレールは超軽量モデル前提:要約は chat モデル未設定時に Embedding による抽出型要約へフォールバック
- ナレッジ・原本ディレクトリは環境変数でのみ指定(管理画面から変更不可 = ルート外公開事故の防止)
- Codex の `wire_api` は `responses` 固定(Codex CLI 0.177 系は `chat` を拒否する)。接続先種別から自動決定し、画面では編集させない
- LLM の同時接続数・タイムアウトはソフト全体(全アカウント合計)の 1 つの値として LLM 設定に持つ。モデルはセッション単位で選択し、許可リスト外・削除済みはデフォルトへフォールバック
- 閉じたネットワークでは HTTP で運用される可能性があるため、安全なコンテキスト限定のブラウザ API(Clipboard API など)には代替手段を用意する

---
_Document standards and patterns, not every dependency_
