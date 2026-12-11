# Technology Stack

## Architecture
SPA(Angular)+ REST/SSE API(Node.js + Express + TypeScript)+ SQLite。
AI 推論はバックエンドから Codex CLI をサブプロセス起動(`codex exec --json`)し、
接続先は Codex の custom model provider(Ollama / LiteLLM の OpenAI 互換エンドポイント)。
ガードレール・履歴要約は OpenAI 互換 `/v1/embeddings`(必要に応じて軽量 chat モデル)を直接呼ぶ。

## Core Technologies
- **Language**: TypeScript(strict)
- **Frontend**: Angular 22(standalone component, signals, zoneless)
- **Backend**: Node.js 22 + Express 5
- **DB**: SQLite(better-sqlite3、同期 API、WAL)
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
| テスト | jest, ts-jest, supertest, @playwright/test, vitest(Angular 標準) | MIT / Apache-2.0 |

`scripts/check-licenses.mjs` で許可リスト外ライセンスの混入を検出する。

## Development Standards
- TypeScript strict、`any` 禁止(テストのモックを除く)
- 入力は zod で検証し、エラーは `{ error: { code, message } }` 形式で返す
- ユニットテストのカバレッジ 100% を目標(除外理由はテスト仕様書に記載)
- フロントエンドは zoneless のため、画面に表示する状態(`ngModel` で編集する値を含む)は signal で保持する。非同期処理の後に通常プロパティへ代入しても再描画されない
- 依存ライブラリを追加したら `npm run check:licenses` を実行する

## Development Environment
- Node.js 22.22+ / npm 10+
- 共通コマンド:
  - Backend: `cd backend && npm run dev | npm test | npm run build`
  - Frontend: `cd frontend && npm start | npm test | npm run build`
  - E2E: `cd e2e && npm test`

## Key Technical Decisions
- Codex への会話履歴は「要約 + 直近 N 件」をプロンプトに埋め込んで毎回ステートレスに渡す(`--ephemeral`)
- 要約・ガードレールは超軽量モデル前提:要約は chat モデル未設定時に Embedding による抽出型要約へフォールバック
- ナレッジ・原本ディレクトリは環境変数でのみ指定(管理画面から変更不可 = ルート外公開事故の防止)

---
_Document standards and patterns, not every dependency_
