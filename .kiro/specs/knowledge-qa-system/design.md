# Design Document

## Overview
**Purpose**: 社内ナレッジを根拠に回答するウェブ QA システムを、Angular SPA + Node.js(Express/TypeScript)+ SQLite + Codex CLI で提供する。
**Users**: 一般利用者(質問・ナレッジ閲覧)と管理者(アカウント・AI 設定・AGENTS.md・SKILL 管理)。
**Impact**: 新規システム。既存資産は「Copilot 用ナレッジ検索 SKILL」と「Excel から変換したナレッジファイル群」。

### Goals
- 履歴付き対話を、要約圧縮でコンテキスト量を一定に保ちつつ実現する
- 推論前ガードレール + Codex サンドボックスの二重防御で任意コマンド実行を防ぐ
- 根拠ファイル・原本 Excel をワンクリックで確認できる

### Non-Goals
- トークン単位のストリーミング表示(Codex `exec` の JSONL はアイテム単位のため、進捗イベントのみ SSE で通知)
- SSO / LDAP 連携、マルチテナント
- ナレッジファイルの編集・アップロード

## Boundary Commitments

### This Spec Owns
- 認証・ユーザ・セッション・メッセージ・一時ファイル・設定・監査ログの永続化(SQLite)
- Codex 用ワークスペース(AGENTS.md / skills / config.toml)の生成と同期
- ナレッジ/原本ディレクトリの読み取り専用公開 API

### Out of Boundary
- ナレッジ検索 SKILL の中身(管理画面から登録された内容をそのまま使う)
- LLM サーバの可用性。接続不可時はエラー表示のみ

### Allowed Dependencies
- Codex CLI(`codex exec`)、OpenAI 互換 HTTP API(Ollama / LiteLLM)
- ローカルファイルシステム(`DATA_DIR`, `KNOWLEDGE_DIR`, `ORIGINALS_DIR`)

### Revalidation Triggers
- Codex CLI のフラグ・JSONL イベント形式・skills 探索パスの変更
- Agent Skills(SKILL.md)仕様の変更

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Angular SPA<br/>chat / knowledge / admin]
  end
  subgraph Server[Node.js Express]
    R[Routes + Auth/CSRF] --> CS[ChatService]
    CS --> GR[GuardrailService]
    CS --> CB[ContextBuilder]
    CB --> SM[Summarizer]
    CS --> AR{AgentRunner}
    AR --> CX[CodexRunner]
    AR --> DR[DirectRunner]
    AR --> MR[MockRunner<br/>テスト専用]
    R --> KS[KnowledgeService] --> SP[safe-path]
    R --> FS[FileStore] --> CL[Cleanup Job]
    R --> ADM[Admin: Users/Settings/Workspace]
    CS --> DB[(SQLite)]
  end
  GR --> EMB[(Embeddings API)]
  SM --> EMB
  SM --> LCHAT[(軽量 chat API 任意)]
  CX -->|spawn codex exec --json| CODEX[Codex CLI]
  CODEX --> LLM[(Ollama / LiteLLM)]
  CODEX -->|read| KD[(KNOWLEDGE_DIR)]
  DR --> LLM
```

- **Pattern**: レイヤード(routes → services → repositories)+ AgentRunner の Strategy パターン
- **Steering 準拠**: 依存は `createApp(deps)` で注入し、テストで外部境界を差し替える

### Technology Stack
| Layer | Choice | Role |
|---|---|---|
| Frontend | Angular 22 / marked / DOMPurify / mermaid | SPA、Markdown・図のレンダリング |
| Backend | Express 5 / zod / multer / exceljs | API、検証、アップロード、Excel 解析 |
| Data | SQLite (better-sqlite3, WAL) | 永続化 |
| AI | Codex CLI + Ollama / LiteLLM | SKILL 実行・推論 |
| Test | jest + supertest / Angular unit-test(vitest)/ Playwright | 各層テスト |

## System Flows

### 質問応答
```mermaid
sequenceDiagram
  participant U as Browser
  participant API as POST /api/sessions/:id/messages (SSE)
  participant G as Guardrail
  participant C as ContextBuilder
  participant A as AgentRunner
  U->>API: {content, fileIds}
  API->>API: 認可・二重送信チェック・ユーザメッセージ保存
  API-->>U: event user_message
  API->>G: check(content)
  alt blocked
    G-->>API: blocked(reason)
    API->>API: assistant(status=blocked) 保存・監査ログ
    API-->>U: event assistant_message
  else allowed
    API->>C: build(session)
    C->>C: 履歴件数 > 閾値 なら 古い部分を要約し保存
    API->>A: run(prompt, attachments, outputDir)
    A-->>API: progress events
    API-->>U: event progress
    A-->>API: final text
    API->>API: 根拠リンク化・出力ファイル登録・保存
    API-->>U: event assistant_message
  end
```

### 履歴圧縮アルゴリズム
- `history` = 今回の質問を除く当該セッションの `status=ok` メッセージ(時系列)
- `history.length <= compressThreshold` → そのまま送る
- 超過時: `foldUntil = history.length - keepRecent`。`summarized_count < foldUntil` なら
  `summary = summarize(既存summary + history[summarized_count..foldUntil))` を保存し `summarized_count = foldUntil`
- 送信: `[要約] + history[summarized_count..]` + 今回の質問。各メッセージは `maxCharsPerMessage` で切り詰め
- 要約器: `summaryModel` 設定あり → chat API。なし → Embedding による抽出型(文の重心類似度上位を原順で連結)。
  Embedding 失敗 → 各発言の先頭文を連結。いずれも `maxSummaryChars` で切り詰め

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1 | 認証 | AuthService, auth.routes, authMiddleware, LoginPage |
| 2 | アカウント管理 | UserRepository, admin.routes, AdminUsersComponent |
| 3 | セッション | SessionRepository, sessions.routes, ChatPage(sidebar) |
| 4 | 質問応答 | ChatService, AgentRunner, ChatPage |
| 5 | 履歴圧縮 | ContextBuilder, Summarizer |
| 6 | ガードレール | GuardrailService, AuditRepository, CodexRunner(sandbox) |
| 7 | エージェント | AgentWorkspace, CodexRunner, DirectRunner, Semaphore(全体共通、`llm.maxConcurrent`) |
| 8 | レンダリング | MarkdownComponent |
| 9, 10 | ファイル | FileStore, files.routes, cleanup job |
| 11 | 根拠 | CitationService, KnowledgeService.findOriginal, CitationList |
| 12 | ナレッジ | KnowledgeService, knowledge.routes, KnowledgePage, ExcelViewComponent |
| 13 | 管理設定 | SettingsService, AgentWorkspace, AdminPage |
| 14 | セキュリティ | safe-path, csrf middleware, helmet |
| 15 | 品質 | テスト一式, check-licenses |
| 16 | モデル選択 | SettingsService.availableModels/validateModel/resolveModel, sessions.routes, GET /api/models, ChatPage(model-select) |

## Components and Interfaces

### Backend Services

#### safe-path
```typescript
/** root 配下の相対パスを実パスへ解決。違反時は PathError(400/404) */
function resolveWithin(root: string, relPath: string, opts?: { mustExist?: boolean }): string;
```
- 拒否: 絶対パス、NUL、`..`、`.` で始まるセグメント、realpath が root 外(シンボリックリンク脱出)

#### SettingsService
```typescript
interface AppSettings {
  llm: { provider: 'ollama' | 'litellm' | 'openai'; baseUrl: string; apiKey: string; model: string /* デフォルト */; models: string[] /* 追加の選択可能モデル */;
         wireApi: 'responses' /* 接続先種別から自動決定 */; maxConcurrent: number /* 全体 1-64 */; timeoutSec: number /* 10-3600 */ };
  lightModel: { baseUrl: string; apiKey: string; embeddingModel: string; summaryModel: string };
  agent: { runner: 'codex' | 'direct' | 'mock'; codexPath: string; sandbox: 'read-only' | 'workspace-write'; extraConfigToml: string };
  history: { compressThreshold: number; keepRecent: number; maxSummaryChars: number; maxCharsPerMessage: number };
  guardrail: { enabled: boolean; maxQuestionChars: number; blockedPatterns: string[]; useEmbedding: boolean;
               blockedExamples: string[]; similarityThreshold: number; failMode: 'open' | 'closed'; blockMessage: string };
  files: { retentionDays: number; maxUploadMb: number; allowedExtensions: string[]; cleanupIntervalMin: number };
  app: { title: string; welcomeMessage: string };
}
get(): AppSettings; getPublic(): AppSettings /* apiKey はマスク */; update(patch): AppSettings /* zod 検証 */
```
- `runner: 'mock'` は環境変数 `ALLOW_MOCK_AGENT=1` の場合のみ許可(E2E 用)

#### GuardrailService
```typescript
check(text: string): Promise<{ allowed: boolean; reason?: 'length'|'pattern'|'similarity'|'embedding_unavailable'; detail?: string; score?: number }>;
```
- 禁止例文の Embedding は設定ハッシュ単位でキャッシュ。cos 類似度最大値で判定

#### AgentRunner
```typescript
interface AgentRunInput { prompt: string; runDir: string; outputDir: string; attachments: { name: string; path: string }[];
  signal: AbortSignal; onProgress(text: string): void }
interface AgentRunner { run(input: AgentRunInput): Promise<{ text: string }> }
```
- **CodexRunner**: `codex exec --json --ephemeral --skip-git-repo-check -s <sandbox> -C <runDir> -o <last.txt> -`
  にプロンプトを stdin で渡す。環境変数は `PATH, HOME, CODEX_HOME, LANG, QA_LLM_API_KEY` のみ。
  `runDir` には AGENTS.md・`.agents/skills`・`.github/skills` を複製し、`attachments/`・`outputs/` を用意
- **DirectRunner**: OpenAI 互換 `/chat/completions` に AGENTS.md + プロンプトを送る(SKILL なし)
- **MockRunner**: 決定的応答(E2E 用)。根拠パス・mermaid・出力ファイル生成を模擬

#### AgentWorkspace
- 保持: `DATA_DIR/agent/AGENTS.md`, `DATA_DIR/agent/skills/<name>/**`(Copilot 互換 `.github/skills/<name>/SKILL.md` と同構成)
- 生成: `DATA_DIR/agent/codex-home/config.toml`(model_provider, approval_policy="never", sandbox, web_search 無効, extra TOML)、
  `codex-home/skills/` へ同期
- AGENTS.md 中の `{{KNOWLEDGE_DIR}}`, `{{OUTPUT_DIR}}` を実行時に置換

#### CitationService
- 回答中の `knowledge://<rel>`、`KNOWLEDGE_DIR` 絶対パス、`knowledge/<rel>` 形式を検出し、存在確認後
  `[name](knowledge://<rel>)` に正規化。`outputs/<file>` 参照は登録済みファイル URL `/api/files/<id>/content` に置換
- 戻り値 `citations: { path: string; original?: string; originalSheet?: string }[]`

#### KnowledgeService
```typescript
list(rel: string): Entry[];         // { name, path, type: 'dir'|'file', kind, size }
read(root: 'knowledge'|'originals', rel: string): FileView; // markdown/text: content, excel: sheets, image: url
findOriginal(rel: string): string | undefined;
```
- `kind`: markdown(.md) / text(.txt .csv .log .json .yaml .yml .xml) / image(.png .jpg .jpeg .gif .webp .svg) / excel(.xlsx .xlsm) / other
- 原本探索: ① Markdown フロントマター `original:` / `source_excel:`(ORIGINALS_DIR 相対)② ORIGINALS_DIR 内の同一相対パスで拡張子違い ③ ORIGINALS_DIR 全体の同名(拡張子違い)を索引から検索
- フロントマター `sheet:` を `originalSheet` として返す。画面は `sheet` クエリで受け取り、数値は 1 始まりの番号、それ以外はシート名として初期選択(同名シート優先)
- Excel は exceljs で読み、シートごと最大 `500 行 × 50 列` を文字列化(結合セル情報付き)
- SVG は `Content-Security-Policy: sandbox` + `Content-Disposition: inline` で配信し、`<img>` でのみ表示

#### FileStore
- 保存先 `DATA_DIR/files/<uuid>`(元ファイル名は DB のみ)。`expires_at = created_at + retentionDays`
- `cleanup()` は期限切れ行とファイル、24h 超の `runs/` を削除。起動時 + `cleanupIntervalMin` ごと

### REST API
| Method | Path | 説明 | 権限 |
|---|---|---|---|
| POST | /api/auth/login | ログイン(rate limit) | - |
| POST | /api/auth/logout | ログアウト | user |
| GET | /api/auth/me | 自分の情報 | user |
| POST | /api/auth/password | パスワード変更 | user |
| GET | /api/config | アプリ名・ウェルカム文 | - |
| GET/POST | /api/sessions | 一覧 / 作成 | user |
| PATCH/DELETE | /api/sessions/:id | 名称・モデル変更(`{title?, model?}`)/ 削除 | owner |
| GET | /api/models | 選択可能モデルとデフォルトモデル | user |
| GET | /api/sessions/:id/messages | メッセージ(+ファイル) | owner |
| POST | /api/sessions/:id/messages | 質問(SSE: user_message / progress / assistant_message / error) | owner |
| POST | /api/sessions/:id/files | 添付アップロード(multipart `file`) | owner |
| GET | /api/files/:id/content | ダウンロード(`?inline=1`) | owner |
| GET | /api/knowledge/tree?path= | ディレクトリ一覧 | user |
| GET | /api/knowledge/file?root=&path= | ビュー用データ | user |
| GET | /api/knowledge/raw?root=&path= | 生ファイル | user |
| * | /api/admin/users[/:id[/password]] | ユーザ CRUD | admin |
| GET/PUT | /api/admin/settings | 設定 | admin |
| POST | /api/admin/settings/test | 接続テスト | admin |
| GET/PUT | /api/admin/agents-md | AGENTS.md | admin |
| GET/POST/DELETE | /api/admin/skills[/:name] | SKILL 一覧 / 作成 / 削除 | admin |
| GET/PUT/DELETE | /api/admin/skills/:name/files?path= | SKILL ファイル | admin |
| GET | /api/admin/audit-logs | 監査ログ | admin |
| GET | /api/admin/system | ディレクトリ・バージョン情報(読み取り専用) | admin |

エラー形式: `{ "error": { "code": "VALIDATION", "message": "...", "details"?: [...] } }`

### Frontend
| Component | 責務 |
|---|---|
| LoginPage | ログインフォーム |
| ChatPage | サイドバー(セッション一覧・新規・改名・削除)、メッセージ一覧、入力欄、添付、SSE 受信 |
| MarkdownComponent | marked → DOMPurify → mermaid 描画、`knowledge://` と相対画像のリンク変換 |
| KnowledgePage | 遅延展開ツリー + ビューア(md / image / text / excel / 原本リンク) |
| ExcelViewComponent | シートタブ + 表 |
| AdminPage | タブ: ユーザ / 設定 / AGENTS.md / SKILL / 監査ログ / システム |
| AccountPage | パスワード変更 |
- 認証状態は `AuthService`(signal)。`authGuard` / `adminGuard`。401 インターセプタでログインへ
- CSRF は Angular 標準の XSRF(Cookie `XSRF-TOKEN` → Header `X-XSRF-TOKEN`)。SSE 用 fetch には手動付与

## Data Models
```mermaid
erDiagram
  users ||--o{ chat_sessions : owns
  chat_sessions ||--o{ messages : has
  users ||--o{ files : owns
  messages ||--o{ files : "attached/output"
  users { int id PK; text username UK; text display_name; text password_hash; text role; int is_active; text created_at }
  chat_sessions { text id PK; int user_id FK; text title; text model; text summary; int summarized_count; text created_at; text updated_at }
  messages { int id PK; text session_id FK; text role; text content; text status; text citations; text model; text created_at }
  files { text id PK; int user_id FK; text session_id; int message_id; text kind; text original_name; text mime; int size; text created_at; text expires_at }
  settings { text key PK; text value }
  audit_logs { int id PK; int user_id; text action; text detail; text created_at }
```
- 外部キーは `ON DELETE CASCADE`(ユーザ削除 → セッション・メッセージ・ファイル行)。ファイル実体は削除処理で併せて消す

## Error Handling
| 種別 | HTTP | code |
|---|---|---|
| 入力不正 | 400 | VALIDATION / BAD_PATH |
| 未認証 | 401 | UNAUTHENTICATED |
| CSRF 不一致 / 権限不足 | 403 | CSRF / FORBIDDEN |
| 存在しない・他人のリソース・期限切れ | 404 | NOT_FOUND |
| 二重送信・重複ユーザ名 | 409 | CONFLICT |
| サイズ超過 | 413 | TOO_LARGE |
| ログイン試行過多 | 429 | RATE_LIMITED |
| 想定外 | 500 | INTERNAL(詳細はログのみ) |

## Security Considerations
- 静的配信は Angular ビルド成果物のみ(`express.static(FRONTEND_DIST, { dotfiles: 'deny' })`)。他のディレクトリは配信しない
- JWT(HS256, 8h)を HttpOnly / SameSite=Strict Cookie に格納。要求毎に DB のユーザ状態(有効・ロール)を確認
- helmet による CSP(`script-src 'self'`、mermaid は SVG を DOMPurify 経由で挿入)
- Codex: `approval_policy="never"`、サンドボックス(既定 workspace-write、ネットワーク無効)、`web_search="disabled"`、
  最小限の環境変数、AGENTS.md で SKILL 以外の操作禁止を明示。**注意**: Codex の read-only サンドボックスでもファイル読取は
  ホスト全体に及ぶため、本番は専用 OS ユーザ / コンテナで実行することを推奨(README に記載)

## Testing Strategy
- Backend Unit(jest): 各 service・repository・route を supertest + テンポラリ DATA_DIR で検証。外部(fetch, spawn)はモック
- Frontend Unit(Angular `ng test`): 各 component / service / guard / interceptor を HttpTestingController で検証
- E2E(Playwright): `AGENT_RUNNER=mock`、Embedding 無効、テスト用ナレッジで受け入れ条件ごとにシナリオ化
- 詳細は `docs/test-specs/*.md`
