# Design Document

## Overview
**Purpose**: ナレッジを根拠に回答するウェブ QA システムを、Angular SPA + Node.js(Express/TypeScript)+ SQLite + エージェントの CLI(Codex CLI・OpenCode・Claude Code・Gemini CLI のいずれか)で提供する。
本 spec はシステム全体の規則(API・データ・AI 実行・セキュリティ・品質)と、全画面に共通する UI(画面共通の枠・Markdown の表示)を設計する。
各画面の UI は画面ごとの spec(`login-view` / `account-view` / `chat-view` / `knowledge-view` / `admin-view`)が設計し、本 spec の API と共通部品に依存する。

**Users**: 一般利用者(質問・ナレッジ閲覧)と管理者(アカウント・AI 設定・AGENTS.md・SKILL 管理)。
**Impact**: 既存システムの spec 分割に伴う再構成。新たに Excel の表示用レイアウト情報と画像 API、章付きリンク、作業ディレクトリからの相対パスで書いた Markdown リンクによる根拠(要件 12)、
選択経路と問い返し(要件 18)、テキストファイルの表示形式の判定と管理設定「表示形式の規則」・コードの色分け(要件 19、9.8、9.9)、HTML・Word・PowerPoint の提供(要件 20)、ナレッジの検索(要件 21)、複数のナレッジディレクトリ(要件 22)、設定からの AGENTS.md の自動生成(14.11、14.12)、回答にかかった時間の保存(3.7)、思考の過程(要件 23)を追加し、画面の見た目を `DESIGN.md` に合わせる(要件 8.7〜8.10)。

### Goals
- 履歴付き対話を、要約圧縮でコンテキスト量を一定に保ちつつ実現する
- 推論前ガードレール + Codex サンドボックスの二重防御で任意コマンド実行を防ぐ
- 画面ごとの spec が依存できる、安定した API と共通部品の契約を定める
- どのシステム・環境・エージェントを選んで答えたか(経路)を、AI の出力から検証付きで取り出して保存・通知する

### Non-Goals
- トークン単位のストリーミング表示(Codex `exec` の JSONL はアイテム単位のため、進捗イベントのみ SSE で通知)
- SSO / LDAP 連携、マルチテナント
- ナレッジファイルの編集・アップロード
- 各画面のレイアウトと操作(画面ごとの spec)
- 経路の正しさの保証(AI の自己申告を登録名と照合するだけで、判断が妥当かは検証しない)
- 根拠カードのシステム名チップ(`DESIGN.md` 9.8。要件外のため対象外)

## Boundary Commitments

### This Spec Owns
- 認証・ユーザ・セッション・メッセージ・一時ファイル・設定・監査ログの永続化(SQLite)とその REST / SSE API
- エージェントの CLI 用ワークスペース(AGENTS.md・CLAUDE.md・GEMINI.md / skills / 各 CLI の設定)の生成と同期、AI 実行(Codex CLI・OpenCode・Claude Code・Gemini CLI・direct)、実行方式と接続先種別の組み合わせの検証、ガードレール、履歴圧縮
- ナレッジ / 原本ディレクトリの読み取り専用公開 API(Excel の表示用データと画像 API を含む)
- フロントエンドの共通基盤: `core/`(API クライアント・認証状態・ガード・インターセプタ・共通関数・型)、画面共通の枠(`app.*`)、
  `MarkdownComponent` / `MermaidService` / `HighlightService`(コードの色分け)/ `IconComponent`、全体のスタイル(`styles.css` のトークンと共通部品)、ファビコン
- テキストファイルの表示形式の判定(既定・管理設定の規則・内容による判定)と、`TreeEntry` / `FileView` の `format`
- ナレッジの検索 API(`GET /api/knowledge/search`)と、検索を別スレッドで実行する `SearchService` / `search-core` / `search-worker`(要件 21)
- 経路と確認の出力形式(AGENTS.md の既定文面)、`RouteService` による取り出しと検証、メッセージへの保存と SSE の `route` イベント

### Out of Boundary
- 各画面のコンポーネントとテンプレート(`pages/**`、`shared/excel-view.component.ts`)→ 画面ごとの spec
- ナレッジ検索 SKILL の中身(管理画面から登録された内容をそのまま使う)
- LLM サーバの可用性。接続不可時はエラーを返すのみ

### Allowed Dependencies
- エージェントの CLI(`codex exec`・`opencode run`・`claude -p`・`gemini -p`)、HTTP API(OpenAI 互換の Responses / Chat Completions、Anthropic Messages 互換、Gemini 互換。Ollama / LiteLLM / OpenAI)
- ローカルファイルシステム(`DATA_DIR`, `KNOWLEDGE_DIR<番号>`・`KNOWLEDGE_NAME<番号>`, `ORIGINALS_DIR<番号>`)
- フロントエンド: marked、DOMPurify、mermaid、github-slugger(見出しの章の名前。ISC)、lucide(線のアイコン。ISC)、highlight.js(コードの色分け。BSD-3-Clause)、docx-preview(Word の表示。Apache-2.0)、@aiden0z/pptx-renderer(PowerPoint の表示。Apache-2.0)
- 見た目の正本: プロジェクト直下の `DESIGN.md`(YAML のトークンと規則)
- 画面ごとの spec は本 spec の `core/` と共通部品に依存してよい。本 spec から `pages/**` へは依存しない

### Revalidation Triggers
- Codex CLI のフラグ・JSONL イベント形式・skills 探索パス・wire_api の対応の変更
- OpenCode・Claude Code・Gemini CLI のフラグ・非対話の出力(JSON の行)の形式・設定の項目・SKILL の探索パス・認証の環境変数の変更(要件 43。確認した版と出力の例は `research.md` と `fixtures/agent-cli/`)。Gemini CLI の `tools.exclude` の廃止(1.0)は特に注意
- Agent Skills(SKILL.md)仕様の変更
- REST API / SSE イベント / `core/models.ts` の型(特に `SheetView`、`Message`、`ChatSession`、`RouteStep`、`Clarify`、`ThoughtStep`)の変更 → 依存する画面 spec を再確認
- 経路・確認の出力形式(` ```knowledge-compass ` ブロックの JSON)の変更 → 既存の AGENTS.md を使っている環境の案内(`docs/admin-guide.md`)と `chat-view` を再確認
- `DESIGN.md` のトークン名の変更 → `styles.css` と各画面のクラスを再確認
- `MarkdownComponent` の入出力(`content` / `baseDir` / `renderComplete` / `anchorClick` / `findAnchor`)と章の名前の規則の変更 → `chat-view`、`knowledge-view` を再確認
- ナレッジパスの形式(先頭がナレッジの名前)と `/api/config` の `knowledge` の変更 → `knowledge-view`、`chat-view`、`admin-view` を再確認

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SHELL[画面共通の枠 app.*] --> VIEWS[画面 spec の pages/**]
    VIEWS --> CORE[core/ API クライアント・認証状態]
    VIEWS --> MD[MarkdownComponent]
  end
  subgraph Server[Node.js Express]
    R[Routes + Auth/CSRF] --> CS[ChatService]
    CS --> GR[GuardrailService]
    CS --> CB[ContextBuilder]
    CB --> SM[Summarizer]
    CS --> AR{AgentRunner}
    AR --> CX[CodexRunner]
    AR --> DR[OriginalAgentRunner]
    AR --> MR[MockRunner<br/>テスト専用]
    CS --> CT[CitationService]
    CS --> RT[RouteService]
    R --> KS[KnowledgeService] --> SP[safe-path]
    KS --> XS[ExcelService]
    R --> FS[FileStore] --> CL[Cleanup Job]
    R --> ADM[Admin: Users/Settings/Workspace]
    CS --> DB[(SQLite)]
  end
  CORE --> R
  GR --> EMB[(Embeddings API)]
  SM --> EMB
  SM --> LCHAT[(軽量 chat API 任意)]
  CX -->|spawn codex exec --json| CODEX[Codex CLI]
  CODEX --> LLM[(Ollama / LiteLLM)]
  CODEX -->|read| KD[(KNOWLEDGE_DIR)]
  DR --> LLM
```

- **Pattern**: レイヤード(routes → services → repositories)+ AgentRunner の Strategy パターン。フロントエンドは「共通基盤(本 spec)← 画面(画面 spec)」の一方向依存
- **Steering 準拠**: 依存は `createApp(deps)` で注入し、テストで外部境界を差し替える。画面の状態は signal で保持する(zoneless)

### Technology Stack
| Layer | Choice | Role |
|---|---|---|
| Frontend | Angular 22 / marked / DOMPurify / mermaid / github-slugger / lucide / highlight.js / docx-preview / @aiden0z/pptx-renderer | SPA、Markdown・図のレンダリング、見出しの章の名前、アイコン、コードの色分け、Word・PowerPoint の表示 |
| Backend | Express 5 / zod / multer / exceljs | API、検証、アップロード、Excel 解析 |
| Data | SQLite (`node:sqlite`, WAL) | 永続化 |
| AI | Codex CLI / OpenCode / Claude Code / Gemini CLI + Ollama / LiteLLM / OpenAI | SKILL 実行・推論 |
| Test | jest + supertest / Angular unit-test(vitest)/ Playwright | 各層テスト |

## File Structure Plan

### Directory Structure
```
backend/src/
├── app.ts / container.ts / index.ts   # アプリ構成・依存注入・起動
├── config/env.ts                      # 環境変数
├── db/database.ts                     # スキーマとマイグレーション
├── middleware/                        # auth / validate / error-handler
├── repositories/                      # user / session / message / file / settings / audit
├── routes/                            # auth / sessions / files / knowledge / admin
└── services/
    ├── agent/                         # agent-runner(契約)/ codex-runner / original-agent/(OriginalAgentRunner・ツール) / mock-runner / agent-workspace
    ├── auth / chat / context-builder / summarizer / guardrail / llm-client
    ├── citation.service.ts            # 根拠のリンク化
    ├── route.service.ts               # 経路・確認の取り出しと検証(要件 18)
    ├── knowledge.service.ts           # ツリー・ファイル読込・原本の対応付け
    ├── knowledge-bases.ts             # 登録されたナレッジとナレッジパスの解決(要件 22)
    ├── search/                        # ナレッジの検索(要件 21): search.service / search-core / search-worker
    ├── excel.service.ts               # Excel の表示用データと画像
    ├── file-store.service.ts / safe-path.ts / settings.service.ts
frontend/src/app/
├── app.ts / app.html / app.routes.ts / app.config.ts   # 画面共通の枠とルーティング
├── core/                              # API クライアント・認証状態・ガード・インターセプタ・SSE・共通関数・型
├── shared/
│   ├── markdown.component.ts          # Markdown の表示(画面共通)
│   ├── mermaid.service.ts             # mermaid の遅延ロードと配色(DESIGN.md 9.11)
│   └── icon.component.ts              # 線のアイコン(Lucide)
frontend/src/styles.css                # DESIGN.md のトークンと共通部品
frontend/public/favicon.svg            # ブランドの印
```

### Modified Files(今回の変更)
- `backend/src/services/excel.service.ts` — `SheetView` に寸法・結合・書式・画像を追加、`readImage` とキャッシュを追加
- `backend/src/routes/knowledge.routes.ts` — `GET /api/knowledge/excel-image` を追加
- `backend/src/services/citation.service.ts` — 作業ディレクトリからの相対パスで書いた Markdown リンクを根拠として解決(`<…>`・パーセントエンコード・`#章`)、ナレッジ外を指すリンクの解除、`knowledge://` などの互換形式
- `backend/src/services/agent/agent-workspace.ts` — 既定 AGENTS.md とサンプル SKILL の根拠の書き方を相対パスの Markdown リンクに変更
- `backend/src/services/agent/mock-runner.ts` — 根拠を相対パスの Markdown リンクで書く
- `frontend/src/app/core/models.ts` — `SheetView` 関連の型を追加
- `frontend/src/app/shared/markdown.component.ts` — 見出しへの章の目印、章付きリンク、出力 `renderComplete` / `anchorClick`、`findAnchor`
- `frontend/package.json` — `github-slugger`、`highlight.js` を追加
- `backend/src/services/office-check.ts`(新規)— Word・PowerPoint・Excel の ZIP の中身の上限確認(要件 20.5。Excel は解析前の確認にも使う)
- `backend/src/routes/knowledge.routes.ts` — HTML の表示用配信 `GET /api/knowledge/html/:root/*path`(要件 20.1、20.2)
- `backend/src/app.ts` — 画面の CSP に `frame-src 'self'` を明示(HTML の枠が外部へ移動しないようにする)
- `backend/package.json` — `jszip` を直接の依存に(exceljs 経由で導入済み)。サンプル生成用に `docx`・`pptxgenjs`(MIT、開発依存)
- `backend/src/services/text-format.ts`(新規)— 表示形式の既定の判定・規則の適用・内容による判定(要件 19)
- `backend/src/services/knowledge.service.ts` — 一覧とファイルの表示用データに `format` を付ける。規則に一致した独自拡張子・拡張子なしのファイルもテキストとして読む
- `backend/src/services/settings.service.ts` — `app.formatRules` の検証と既定値(空)
- `frontend/src/app/shared/highlight.service.ts`(新規)— highlight.js の遅延ロードと言語名の対応
- `frontend/src/app/shared/markdown.component.ts` — 言語名付きコードブロックの色分け(9.8、9.9)
- `frontend/src/styles.css`・`DESIGN.md` — コードの色分けのトークン(`--code-string` ほか)
- `frontend/src/app/core/models.ts` — `TextFormat`、`FormatRule`、`TreeEntry.format` / `KnowledgeFile.format`、`AppSettings.app.formatRules`
- `backend/src/services/route.service.ts`(新規)— ` ```knowledge-compass ` ブロックの取り出し・検証・本文からの除去
- `backend/src/db/database.ts` — マイグレーション v3: `messages.routes` / `messages.clarify` 列を追加
- `backend/src/repositories/message.repository.ts` — 経路・確認の保存と読み出し
- `backend/src/services/chat.service.ts` — `RouteService` の適用、SSE `route` イベント
- `backend/src/services/agent/agent-runner.ts` / `codex-runner.ts` / `mock-runner.ts` — `onRoute`、SKILL.md の読み取りからエージェントを検出、模擬の経路・確認
- `backend/src/services/agent/agent-workspace.ts` — 既定 AGENTS.md に経路・確認の書き方、`{{SYSTEMS}}` の置換
- `backend/src/services/settings.service.ts` / `app.ts` — `app.systems` の検証、`GET /api/config` でログイン済みに `systems` を返す
- `frontend/src/app/core/models.ts` — `RouteStep` / `Clarify`、`Message.routes` / `Message.clarify`、`ChatEvent` の `route`、`AppConfig.systems`
- `backend/src/services/text-format.ts` — 種類の判定(`FileKind`・拡張子で決まる種類・`classifyFile`)を `knowledge.service.ts` から移し、検索のスレッドからも使えるようにする(`knowledge.service.ts` は再輸出)
- `backend/src/services/search/search-core.ts`(新規)— 検索語・ディレクトリ条件の解釈、ナレッジの走査、ファイル名・行の照合、行の切り詰め(要件 21)
- `backend/src/services/search/search-worker.ts`(新規)— 検索スレッドの入口(`search-core` を呼び、結果をファイルごとに親へ送る)
- `backend/src/services/search/search.service.ts`(新規)— 同時実行数の制限、スレッドの起動と時間切れでの停止、結果の組み立て
- `backend/src/routes/knowledge.routes.ts` / `container.ts` — `GET /api/knowledge/search`、`SearchService` の組み立て
- `backend/jest.config.js` — `search-worker.ts`(別スレッドで動き計測できない入口)をカバレッジの対象から外す
- `frontend/src/app/core/models.ts` / `core/knowledge.service.ts` — `SearchParams` / `SearchResult` などの型と `search()`。検索のパラメータは `STRICT_CODEC`(すべての予約文字をエンコード)で送る(Angular の既定は `+` をそのまま送り、サーバで空白になるため)
- `frontend/src/app/shared/icon.component.ts` — 検索のアイコン(`search`)
- `frontend/src/app/shared/markdown.component.ts` — `headingAt(index)`(描画した見出しを順番で取得。knowledge-view 8.7)
- `backend/src/services/llm-client.ts` — `listModels(ep)`(`GET /models` の `data[].id` を検証し、空・重複を除いて名前順に返す。長すぎる ID・上限を超えた分を除いたら `truncated: true`。応答の形式が不正なら例外)。接続テストも同じ取り出しを使う
- `backend/src/routes/admin.routes.ts` — `GET /api/admin/llm/models`(保存済みの `llm.baseUrl` / `llm.apiKey` で取得。成功は `{ ok: true, models, truncated }`、失敗は `{ ok: false, message }` を 200 で返す。接続テストと同じ形)
- `frontend/src/app/core/admin.service.ts` — `providerModels()`
- (実装済み)`frontend/src/styles.css`、`shared/icon.component.ts`、`public/favicon.svg`、`shared/mermaid.service.ts`、`app.html` — DESIGN.md の反映(8.7〜8.10)

- 複数のナレッジ(要件 22):
  - `backend/src/config/env.ts` — `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` / `ORIGINALS_DIR<番号>` の解析と検証(`parseKnowledgeDirs`)、`EnvConfig.knowledgeBases` / `knowledgeNested`
  - `backend/src/services/knowledge-bases.ts`(新規)— `KnowledgeBases`
  - `backend/src/services/knowledge.service.ts`・`routes/knowledge.routes.ts`・`services/search/search.service.ts` — ナレッジパスの解決、`kb` による検索
  - `backend/src/services/citation.service.ts` — ナレッジパスの解決、絶対パス表記の読み替え
  - `backend/src/services/agent/agent-workspace.ts`・`mock-runner.ts` — `knowledge/<名前>` の配置、既定 AGENTS.md
  - `routes/admin.routes.ts`・`app.ts` — `/api/config` と `/api/admin/system`(`KnowledgeBaseInfo`)、`/api/admin/agents-md`
  - `frontend/src/app/core/models.ts`・`knowledge.service.ts`・`admin.service.ts`・`util.ts` — 型、`kb`、ナレッジパスの分割(`splitKnowledgePath`)
  - `frontend/src/app/shared/markdown.component.ts` — 入力 `rootDir`(相対リンクの `..` をその中に収める。`knowledge-view` 9.7)
  - `e2e/scripts/start-server.sh`・`playwright.config.ts` — 複数構成のサーバとプロジェクト
  - `docs/admin-guide.md`・`CHANGELOG.md` — 環境変数、移行の手順、`{{KNOWLEDGE_DIR}}`・`{{KNOWLEDGE_ROOT}}` の廃止

- AGENTS.md の自動生成(14.11、14.12):
  - `backend/src/services/agent/agents-md-template.ts`(新規)— `buildAgentsMd(input)`(純粋関数)
  - `backend/src/services/agent/agent-workspace.ts` — `generateAgentsMd(systems)`
  - `backend/src/routes/admin.routes.ts` — `GET /api/admin/agents-md/generated`
  - `frontend/src/app/core/admin.service.ts` — `generatedAgentsMd()`
  - `docs/admin-guide.md`・`CHANGELOG.md` — 自動生成の使い方

- 回答にかかった時間(3.7):
  - `backend/src/db/database.ts` — マイグレーション v5: `messages.duration_ms` 列(INTEGER、既存行は NULL)
  - `backend/src/repositories/message.repository.ts` — `add` の `extras.durationMs`、`MessageRow` / 応答の `durationMs`
  - `backend/src/services/chat.service.ts` — 質問を受け付けた時刻(`execute` の開始)から回答の保存までを計り、遮断・エラー・確認を含む回答に保存する
  - `frontend/src/app/core/models.ts` — `Message.durationMs`

- 思考の過程(要件 23):
  - `backend/src/services/agent/agent-runner.ts` — `ThoughtStep`、`AgentRunInput.onThought`
  - `backend/src/services/agent/thoughts.ts`(新規)— `ThoughtCollector`(上限・作業ディレクトリの置き換え)
  - `backend/src/services/agent/codex-runner.ts` — `reasoning` の完了と `command_execution` の開始を `onThought` へ
  - `backend/src/services/agent/mock-runner.ts` — 模擬の思考の過程
  - `backend/src/db/database.ts` — マイグレーション v6: `messages.thoughts` 列(TEXT、JSON。既存行は NULL)
  - `backend/src/repositories/message.repository.ts`・`services/chat.service.ts` — 保存と SSE `thought` イベント
  - `frontend/src/app/core/models.ts` — `ThoughtStep`、`Message.thoughts`、`ChatEvent` の `thought`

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
    A-->>API: onRoute(agent)(SKILL.md の読み取りを検出)
    API-->>U: event route
    A-->>API: final text
    API->>API: 経路・確認の取り出し(RouteService)・根拠リンク化・出力ファイル登録・保存
    API-->>U: event assistant_message(routes / clarify 付き)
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


### 根拠のリンク(要件 12)
- AI は根拠を、作業ディレクトリ(質問ごとの `runDir`)からの相対パスで書いた Markdown リンクで示す。ナレッジは `runDir/knowledge` にある。
  ```markdown
  [運用手順](knowledge/system1/運用手順.md) [日次バッチ](knowledge/system1/運用手順.md#日次バッチ) [空白入り](<knowledge/system 1/a b.md>)
  ```
- CitationService は、リンク先がスキームを持たない相対パスのリンク(画像を含む)を `runDir` 起点で解決する。
  `<…>` を外し、`#` より前をパーセントデコードし、`posix.normalize` した結果が `knowledge/` 配下ならナレッジ内の相対パスとして存在確認する
  (`./knowledge/…`、`x/../knowledge/…` も同じ扱い)。存在しない・`knowledge/` の外(`../`、`AGENTS.md`、`attachments/` など)を指すリンクは表示名だけを残す(12.2)。
  `outputs/<file>` は従来どおり生成ファイルのダウンロード URL に置き換える(要件 10)。
  生成ファイルの登録(`collectOutputs`)は 20 件まで、1 ファイルは添付と同じ `files.maxUploadMb` までとし、超えたものは登録せず監査ログ `output_too_large` に残す
- 正規化後の本文では、ナレッジへのリンクを内部形式 `[表示名](knowledge://<rel>#<章>)` で保存する。内部形式は画面との受け渡しのためのもので、AI には書かせない。
  画像は `/api/knowledge/raw?root=knowledge&path=<rel>` にする
- 互換(12.7): `knowledge://<rel>`、`KNOWLEDGE_DIR` の絶対パス、Markdown リンクでないパスの表記(`knowledge/<rel>` など)も同じ規則で解決する
- 既定 AGENTS.md・サンプル SKILL の指示を「根拠は作業ディレクトリからの相対パスで `[表示名](knowledge/<ナレッジ内のパス>)` の形で書く。
  章は `#章` を付ける。空白を含むパスは `<…>` で囲む」に変える(12.5)。保存済みの AGENTS.md は書き換えない(12.7 で互換)

### 章付きリンク(9.6)
- `MarkdownComponent` は `knowledge://<rel>#<章>`(根拠の内部形式。ナレッジ表示時は相対リンク `<rel>#<章>` も)を `/knowledge?path=<rel>#<章>` に変換し、
  クリック時に `router.navigate(['/knowledge'], { queryParams: { path }, fragment: 章 })` で移動する。スクロールは `knowledge-view` が行う
- 見出しの目印: レンダリング後、`h1`〜`h6` に github-slugger(描画ごとに新しいインスタンス)で作った章の名前を `data-anchor` 属性として付ける。
  Markdown 中の `<a id>` / `<a name>` は値を `data-anchor` に写す。`id` 属性は DOM clobbering を避けるため付けない
- 同一ファイル内の `#章` リンク(ナレッジ表示時)は `data-anchor-link` を付け、クリック時に出力 `anchorClick` を発行する(移動しない)

### テキストファイルの表示形式(要件 19)
- 表示形式 `TextFormat` = `plain` | `c` | `makefile` | `typescript` | `yaml` | `json` | `sql` | `xml` | `shell` | `powershell` | `batch` | `csv` | `tsv`。規則では `markdown`・`html` も選べる(`html` は `kind: 'html'`)
- 判定の順序(`formatOf(root, rel, full)`):
  1. 画像・Excel・Word(`.docx` `.doc`)・PowerPoint(`.pptx` `.ppt`)は拡張子で判定し、規則の対象外とする(`image` / `excel` / `word` / `powerpoint`)
  2. 管理設定 `app.formatRules` を上から評価し、最初に一致した規則を使う。
     `ext`: 拡張子(小文字・先頭 `.` に正規化)の一致。`name`: ファイル名の完全一致(大文字小文字を区別しない)。
     `dir`: `root === 'knowledge'` で、ナレッジ内の相対パスが `<値>/` で始まる(パスの区切り単位)。`markdown` は `kind: 'markdown'`、それ以外は `kind: 'text'` + `format`
  3. 既定の表(要件 19.1 の拡張子・ファイル名。`.xml` → `xml`、`.html` `.htm` → `html`)と従来の `.md`
  4. 内容による判定: 先頭 4KB を読み、NUL を含まず `TextDecoder('utf-8', { fatal: true })` で読めれば `plain`、それ以外は `other`。
     途中で切れた多バイト文字は末尾 3 バイトまで除いて判定する
- 一覧(ツリー)でも同じ判定を使う(19.6)。内容による判定は一覧の各ファイルで先頭 4KB だけを読む
- 根拠のリンク化は種類に依存しない(存在確認のみ)ため、規則の変更で根拠の扱いは変わらない

### HTML・Word・PowerPoint の提供(要件 20)
- **HTML**: `FileView` は `kind: 'html'`、`content`(2MB まで。ソース表示用。超える場合は省略)と `htmlUrl` を返す
  - `htmlUrl` = `/api/knowledge/html/<root>/<エンコードしたパス>`。パス形式にすることで、HTML 内の相対 URL(`img/a.png`、`../css/s.css`)が
    同じ配信口の別ファイルとして解決される。配信口はナレッジ・原本内の任意のファイル(safe-path で検証、隠しファイル不可)を返し、ログイン済みに限る(Cookie で認証)
  - この配信口のすべての応答に次のヘッダを付ける(helmet の既定を上書き):
    `Content-Security-Policy: sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'`、
    `X-Frame-Options: SAMEORIGIN`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-cache`、`Content-Type` は拡張子から決める(不明は `application/octet-stream`)
  - `sandbox`(allow-scripts なし)により、URL を直接開いた場合もスクリプトは動かない。`allow-same-origin` は、画面が枠の中の文書の高さを測りリンクの押下を受け取るため。
    スクリプトが動かないので、同一オリジンでもアプリの Cookie・画面には触れられない(20.2)。外部の画像・CSS は `'self'` 以外として遮断される
  - 画面の CSP に `frame-src 'self'` を明示し、HTML 内のリンクや meta refresh で枠が外部サイトへ移動するのを防ぐ
  - 検証済み(Chromium、2026-12-12): 枠の中の相対パスの画像・CSS の読み込み、スクリプトの停止(枠の中と直接表示)、外部画像の遮断、親からの高さの取得とリンクの押下の受け取り
- **Word・PowerPoint**: `kind: 'word' | 'powerpoint'`(`.docx` / `.pptx`。`.doc` / `.ppt` も種類は同じだが `preview: false`)。
  表示は画面側で行い(下記ライブラリ)、サーバは `rawUrl` と、表示できるかの事前確認の結果 `preview: { ok: boolean; reason?: string }` を返す
  - `checkOffice(full)`(`office-check.ts`): ファイルサイズ 50MB 以下、JSZip で中央ディレクトリだけを読み、エントリ数 10,000 以下・展開後の合計 300MB 以下、
    必須パーツ(Word: `word/document.xml`、PowerPoint: `ppt/presentation.xml`)があること。満たさなければ `ok: false` と理由(「ファイルが大きすぎます」「ファイルが壊れているか対応外の形式です」)
  - 結果はパス・判定に使う名前の拡張子・更新日時・サイズをキーに最大 50 件キャッシュする(一覧表示ではチェックしない)
  - Excel(`.xlsx` / `.xlsm`)も ExcelJS で解析する前に同じ関数で確かめる(`EXCEL_LIMITS`: ファイルサイズ 10MB 以下、エントリ数 10,000 以下、展開後の合計 100MB 以下、
    必須パーツ `xl/workbook.xml`)。ExcelJS の解析は要求を処理するスレッドで動くため、大きなファイルでサーバ全体が止まらないようにする。
    満たさなければシートは返さず `preview: { ok: false, reason }` を返し、画面はダウンロードを案内する。埋め込み画像の配信口(`excel-image`)も確認を通らなければ 404。
    確認を通っても解析に失敗したときは「ファイルが壊れているか対応外の形式です」を返す
- **画面側の表示**(`OfficeViewComponent`、knowledge-view が使う共通部品): `docx-preview` の `renderAsync` / `@aiden0z/pptx-renderer` の `PptxViewer.open`
  (`zipLimits: RECOMMENDED_ZIP_LIMITS`、`externalMedia: 'block'`)を、ファイルを開いたときに動的 import する(20.6)。
  描画後、コンテナ内の `a[href]` を走査し、http / https 以外(`javascript:` など)は `href` を外し、http / https は `target="_blank" rel="noopener noreferrer"` にする。
  クリックはコンテナで捕まえ、同じ規則で処理する(20.4)。docx-preview は文書に埋め込まれた画像だけを blob URL で表示する(画面の CSP `img-src blob:` は既存)
- 種類名 `KIND_LABELS`: HTML / Word / PowerPoint(knowledge-view 7.6)

### PDF の提供(要件 42)
- **種類**: `FileKind` に `'pdf'` を加え、`EXT_KIND['.pdf'] = 'pdf'`(表示形式の規則の対象外。判定は 19.7 と同じく表示する名前の拡張子)。
  `FileView` は Word と同じく `rawUrl` と `preview: { ok, reason? }` を返し、表示は画面で行う。`/raw` の配信は変えない(画面は `rawBuffer` で取得する)
- **表示前の確認**(42.2): `checkPdf(full)`(`office-check.ts`)。ファイルサイズ `PDF_LIMITS.maxBytes`(50MB)以下で、先頭の 1,024 バイトに `%PDF-` があること。
  満たさなければ `ok: false` と理由(既存の「ファイルが大きすぎて表示できません」「ファイルが壊れているか、対応していない形式です」)。キャッシュは Word と同じ
- **ライブラリ**: `pdfjs-dist`(Mozilla PDF.js、Apache-2.0)を frontend の依存に加え、PDF を開いたときに `import('pdfjs-dist')` で読み込む(42.4)。
  描画に要るファイルは `angular.json` の assets で `pdfjs/` の下へ写して配信する(外部の CDN は使わない。42.3):
  `pdf.worker.min.mjs`(解析を別スレッドで行う Worker)、`cmaps/`(日本語などの文字の対応表)、`standard_fonts/`(埋め込まれていない標準フォント)、`wasm/`(画像の展開処理)
  - URL は `document.baseURI` から作る(`BASE_PATH` の下を向く。要件 41)
  - `getDocument({ data, cMapUrl, cMapPacked: true, standardFontDataUrl, wasmUrl, isEvalSupported: false, enableXfa: false })`。
    スクリプトの実行部分(`pdf.sandbox`)は読み込まない(42.3)。PDF の中のリンク先・埋め込みファイルへは通信しない
- **CSP**(42.5): 画面の CSP は変えない。Worker は `script-src 'self'` の下で動く。WebAssembly は `'wasm-unsafe-eval'` がないため使えず、PDF.js が同梱する JS 版の展開処理(`*_nowasm_fallback.js`)で描く。
  フォントは PDF.js が `FontFace` に渡して使う(外部から取得しない)。検証済み(Chromium、pdfjs-dist 6.5.438、2026-12-17): 実際のバックエンドの CSP(`script-src 'self'`、`wasm-unsafe-eval` なし)のまま、Worker の起動、埋め込みなしの日本語フォント(CID。文字の対応表 `cmaps/` を使う)の文字の取り出し、画像の描画、リンクの注釈(URL・文書内の宛先)の取得ができた。CSP の違反は出ない
- **検索**(42.6): 全文検索は `TEXT_KINDS`(markdown / text / html)だけを読むため変更なし。ファイル名の検索には出る
- **ライセンス**: `scripts/check-licenses.mjs` の許可リストで Apache-2.0 が通ることを確かめ、`THIRD_PARTY` の一覧(あれば)に加える

### ナレッジの検索(要件 21)
- `GET /api/knowledge/search?q=&mode=content|name&regex=0|1&case=0|1&dir=&dirRegex=0|1`(ログイン済み。状態を変えないため CSRF の対象外)
- **入力の検証**(メインスレッド。正規表現の生成は照合を行わないため安全): zod で `q` 1〜256 文字、`dir` 0〜256 文字、`mode` 既定 `content`、各指定は既定 `0`。
  検索語は `regex=1` ならそのまま、それ以外は正規表現の特殊文字をエスケープして `new RegExp(source, 'gu' + (case=1 ? '' : 'i'))` を作る。
  ディレクトリ条件も同じ方法で作る(`dirRegex` で照合方法を、`case` で大文字・小文字の扱いを決める)。
  生成に失敗したら `400 VALIDATION`、`details: [{ path: 'q' | 'dir', message: '正規表現が正しくありません: <理由>' }]`(21.6)
  - まず `u` フラグ付きで生成する(日本語の補助漢字・絵文字を 1 文字として扱い、`\p{Script=Han}` などの指定を使えるようにするため)。
    `u` では誤りになる grep 風の書き方(`\_`・`\<` などの不要なエスケープ、単独の `{`)は `u` なしで生成し直し、両方とも失敗したときだけ 400 にする
- **実行**: `SearchService` が `worker_threads` の Worker を検索ごとに起動し(`resourceLimits.maxOldGenerationSizeMb: 256`)、検索の条件と表示形式の規則を渡す。
  Worker は `search-core` で走査・照合し、一致したファイルを 1 件ずつ `{ type: 'file', hit, stats }` で、一致しないファイルは照合前に `{ type: 'progress', stats }` で親へ送り、
  最後に `{ type: 'done', ... }` を送る(`stats` は走査件数・対象外の件数など途中の集計)
  - Worker は 1 ファイルごと・1,000 行ごとに経過時間を確かめ、5 秒(`softTimeMs`)を超えたら打ち切って `done` を送る(`truncated: 'time'`)
  - 1 行の照合が長引く(破滅的なバックトラック)と Worker は時間を確かめられないため、親は 7 秒(`hardTimeMs`)で `worker.terminate()` し、
    受け取り済みのファイルと最後に受け取った途中の集計(`scanned` など)で結果を作る(`truncated: 'time'`)。V8 は正規表現の照合中でも Worker を停止できる(2026-12-12 に確認)
  - 照合は別スレッドで行うため、長引いてもメインスレッドのチャット・画面表示は止まらない(21.9)
  - 同時に実行できる検索は 4 件(`maxConcurrent`)。超えたら `429 RATE_LIMITED`「検索が混み合っています。しばらくしてから再度お試しください」
  - 1 人の利用者が同時に実行できる検索は 1 件。同じ利用者が新しい検索を始めたら実行中の検索の Worker を止め、その要求は `409 CONFLICT`「新しい検索を始めたため、この検索は中止しました」で終える
    (1 人で全体の枠を埋めないようにする。画面は古い応答を捨てるため表示に影響しない)。
    全体の同時実行数は、置き換える検索の枠を空くものとして数えて確かめ、Worker を起動できてから古い検索を中止する(混雑・起動失敗で始められないときは古い検索を残す)
  - 検索の API は利用者ごとに 1 分あたり 60 回まで(`ratePerMinute`、express-rate-limit)。超えたら `429 RATE_LIMITED`「検索の回数が多すぎます。しばらくしてから再度お試しください」。
    入力の検査(zod・正規表現の生成)を回数の制限より前に行い、入力の誤り(400)は回数に数えない
  - 応答を待たずに切断された要求(`res` の `close` が `writableFinished` より前)は、`AbortSignal` で Worker を止めて枠を空ける(`409 CONFLICT`「検索を中止しました」。応答先はない)
  - Worker の起動の失敗(規則の取得を含む)・異常終了は `500 INTERNAL`(詳細はログのみ)。起動に失敗したときは同時実行の枠を使わない
  - Worker のファイルは自身と同じ拡張子で解決し、`.ts`(開発・テスト)では `execArgv: ['--import', 'tsx']` で起動する
- **走査**(`walk`): ナレッジのルートから、ツリーと同じ規則(名前が `.` で始まるものを除く、実パスがルート外のリンクを除く)で辿る。
  各ディレクトリの中はツリーと同じ順(ディレクトリが先、名前は `localeCompare(…, 'ja')`)。いま辿っている上位ディレクトリの実パスに戻るリンクだけを辿らない(リンクの循環対策。同じディレクトリを指す別名のリンクと実体は、どちらも論理パスで辿る)。深さ 20 まで。
  深さの上限より深いディレクトリがあれば、ほかの結果はすべて返したうえで `truncated: 'depth'` を返す(黙って外さない)。
  読めないディレクトリ・途中で消えた・読めないファイルは飛ばして走査を続ける(内容による種類の判定 `sniffFile` も、開けないファイルは「その他」とする)
  走査したファイルが 20,000 件(`maxScanFiles`)に達したら打ち切る(`truncated: 'scan'`)
- **ディレクトリの絞り込み**(21.5): ファイルの上位ディレクトリのパス(`a/b/c.md` なら `a`、`a/b`)のいずれかが条件に一致すれば対象にする。ナレッジ直下のファイルは、条件の指定時は対象外。
  各ディレクトリは `a/b` のほか区切りを付けた `a/b/`・`/a/b/` でも照合し、`code/logs/`・`/logs`・`^system1/` のような区切りを含む指定でも一致させる(`^system1/` はナレッジ直下の `system1` 直下のファイルも対象)。
  配下に一致するディレクトリがありうるため、走査は条件で枝刈りしない
- **ファイル名検索**(21.2): ファイル名に `RegExp` を照合し、一致位置(`ranges`)を返す。種類・表示形式は `classifyFile` の結果
- **全文検索**(21.3、21.8): `classifyFile`(規則・内容による判定を含む)が `markdown` / `text` / `html` のファイルだけを読む。
  2MB(`MAX_TEXT_BYTES`)を超えるものは読まずに `skippedLarge` に数える。UTF-8 として読み、先頭の BOM を除き、`\n` で分けて行末の `\r` を除く。
  - 各行で `exec` を繰り返して一致位置を集める(1 行 20 か所まで)。長さ 0 の一致は数えない(`^` だけの検索語などは一致なし)。行をまたぐ照合はしない
  - 1 ファイルの一致行数 `matchCount` はすべて数え、返す行は 50 行(`maxMatchesPerFile`)まで
  - 行が 240 文字を超える場合は、最初の一致の 80 文字前から 240 文字を返し、`before` / `after` で切り詰めの有無を示す(一致位置は切り詰め後の位置に直す)
- **件数の上限**(21.7): 一致したファイルが 200 件(`maxFiles`)に達したら `truncated: 'files'`、返した行が全体で 1,000 行(`maxMatches`)に達したら `truncated: 'matches'` で打ち切る
- **結果**: `{ mode, files: SearchHit[], totalMatches, truncated?, skippedLarge, scanned, elapsedMs }`。`files` は走査順(ツリーと同じ順)。
  `totalMatches` は全文検索では返したファイルの `matchCount` の合計、ファイル名検索では `files.length`。行の内容はテキストとして JSON で返す(21.10)

### 複数のナレッジ(要件 22)
**構成**: ナレッジは、番号付きの環境変数だけで登録する(ナレッジが 1 つだけでも同じ)。番号なしの `KNOWLEDGE_DIR` / `ORIGINALS_DIR` は読まない。

| 環境変数 | 作業ディレクトリ | ナレッジパス |
|---|---|---|
| `KNOWLEDGE_DIR<番号>`、`KNOWLEDGE_NAME<番号>`、`ORIGINALS_DIR<番号>` | `knowledge/` は実ディレクトリで、`knowledge/<名前>` → 各ナレッジディレクトリへのリンク | `<名前>/<ナレッジ内の相対パス>`(例 `system1/手順.md`) |

- **書式**: `KNOWLEDGE_DIR1=/srv/k/system1`、`KNOWLEDGE_NAME1=system1`、`ORIGINALS_DIR1=/srv/o/system1`、`KNOWLEDGE_DIR2=…`。
  環境変数の名前が `^(KNOWLEDGE_DIR|KNOWLEDGE_NAME|ORIGINALS_DIR)(\d+)$` に合うものを番号付きの指定として集める。値が空(前後の空白を除いて)の変数は指定なしとみなす。
  番号は `[1-9][0-9]?`(1〜99、先頭に 0 なし)。番号の小さい順が登録順(画面の既定の表示順)になる。相対パスは起動時の作業ディレクトリから解決する。
  `KnowledgeBase` に `index`(番号)を持たせる。ナレッジが 1 つも登録されていなければ、起動しない(`KNOWLEDGE_DIR1` と `KNOWLEDGE_NAME1` の指定を促す `Error`)。
  番号なしの `KNOWLEDGE_DIR` / `ORIGINALS_DIR` は値があっても読まず、`parseKnowledgeDirs` の戻り値の `ignored`(指定されていた変数名)に入れる。`index.ts` が起動時に `[warn] KNOWLEDGE_DIR は使われません(無視します)。KNOWLEDGE_DIR<番号>・KNOWLEDGE_NAME<番号> で指定してください` をログに出す(22.3a)。`EnvConfig` の `knowledgeNested` は除く
- **起動時の検証**(`loadEnv` → `parseKnowledgeDirs`): 番号の規則違反(`KNOWLEDGE_DIR0`、`KNOWLEDGE_DIR01`、`KNOWLEDGE_DIR100`)、
  `KNOWLEDGE_NAME<番号>` のない `KNOWLEDGE_DIR<番号>`、`KNOWLEDGE_DIR<番号>` のない `KNOWLEDGE_NAME<番号>` / `ORIGINALS_DIR<番号>`、
  名前の規則(`^[a-z0-9][a-z0-9-]{0,63}$`)違反・重複、ナレッジが 1 つもないことを検出したら、変数名を示す `Error` を投げて起動しない(22.2、22.3)。
  ディレクトリの存在は確かめない(従来どおり、無ければツリーなどが 404)
- **ナレッジパス**: AI が作業ディレクトリの `knowledge/` の下に見るパスを、ナレッジ・原本を指す共通の識別子とする。
  根拠の内部形式 `knowledge://<ナレッジパス>`、API の `path`、画面の URL の `path` はすべてナレッジパスで、保存済みの回答・根拠一覧・URL は変換しない。
  以前の単一構成(番号なしの `KNOWLEDGE_DIR`)で保存した回答を使い続けるには、以前の `knowledge/` の直下のディレクトリと同じ名前でナレッジを登録する(`docs/admin-guide.md` に記載)
- **解決**(`KnowledgeBases.resolve`): 先頭のセグメントをナレッジの名前、残りをナレッジ内の相対パスとする(名前だけなら空文字で、ツリーのナレッジの直下に使う)。未登録の名前・空のパスは NOT_FOUND(22.5)。
  原本(`root=originals`)も同じ形で、ナレッジの原本ディレクトリの中の相対パスとする
- **提供・検索**(22.5): ツリー・ファイル・生ファイル・HTML 配信口・Excel 画像は、解決したナレッジのディレクトリを `safe-path` のルートにして読む(ナレッジ間の `..` も、ナレッジの外として拒否する)。
  ツリーは `path` が空のとき、ナレッジの一覧(`type: 'dir'`、名前の順ではなく登録順)を返す。
  検索は `kb`(ナレッジの名前。必須)で対象のナレッジを決める。`kb` は `KnowledgeBases.get` で名前として引き、`/` を含む値・未登録の名前は NOT_FOUND。
  結果の `path` はナレッジパスで返す。ディレクトリの絞り込みは、ナレッジ内の相対パスとナレッジパス(画面に出る `system1/…`)のどちらかに合えば一致とする。
  表示形式の規則のディレクトリ条件(要件 19)は、ツリー・表示・検索とも、ナレッジパス(ナレッジの名前から始まるパス)に対して判定する(以前の `knowledge/` の直下のディレクトリと同じ名前で登録すれば、既存の規則がそのまま使える)
- **作業ディレクトリ**(22.4): `prepareRun` は `runDir/knowledge/` を作り、存在するナレッジディレクトリごとに `knowledge/<名前>` のリンクを置く
- **根拠**(22.6、22.7): CitationService は、`knowledge/` 配下に解決したパスをナレッジパスとして `KnowledgeBases.resolve` し、実在するファイルだけをリンク化する。
  互換の絶対パス表記は、各ナレッジディレクトリ(とその実パス)を `knowledge/<名前>/` に読み替える。
  原本の探索(フロントマター・同一相対パス・同名)は、根拠ファイルのナレッジの原本ディレクトリの中で行い、`original` もナレッジパスで返す
- **ナレッジの場所**(22.8〜22.10): ナレッジはすべて、実行ディレクトリの `knowledge/<名前>/` にシンボリックリンクで置く。AGENTS.md・SKILL には、この場所を直接書く。環境変数の値(実ディレクトリ)は AI には渡らない。
  `{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_ROOT}}` は廃止し、置き換えない(書き換えの移行処理もない。まだ使っている人がいないため)。
  (以前は単一構成の AGENTS.md だけナレッジディレクトリの絶対パスだった。根拠リンクの書き方とそろえるために変える。`CHANGELOG.md` の「更新時の作業」に記載)。
  - **保存・保存済みの検証**(22.9、22.10): 設定されていない番号のプレースホルダの検証(保存の拒否・スキルを渡さない・起動時の警告)は、プレースホルダの廃止により行わない。`missingVars`・`placeholderWarnings` は廃止。点検(`lintConfigFile`)は `{{KNOWLEDGE_DIR…}}`・`{{KNOWLEDGE_ROOT}}` を「廃止した」警告にする。
  - **参照するナレッジ**: `listSkills` の各スキルに `knowledge: { variable, name }[]`(スキルの文字ファイルに書かれた `knowledge/<名前>/`。名前の途中までの一致・ほかのパスの一部は数えない。番号順、重複なし)を返す
  - サンプルスキル(`sampleSkillMd(dirs)`)は、登録されたすべてのナレッジの `knowledge/<名前>/` を並べて調べる(新しく足したナレッジは自動では含まれない)
  - **ファイルの読み込みは 1 回**: `prepareRun` はスキルの一覧を 1 回だけ作り、`{{KNOWLEDGE_LIST}}`・2 か所への同期に使い、AI に渡したスキルの名前を返す(チャットの経路の検証はこれを使う)
  - スキルごとの参照ナレッジの設定(`agent.skillKnowledge`、`PUT /api/admin/skills/:name/knowledge`)は廃止する。保存済みの設定の `skillKnowledge` は読み込み時に捨てる
- **AGENTS.md**(22.11): プレースホルダ `{{KNOWLEDGE_LIST}}` を、ナレッジごとに 1 行の Markdown の箇条書きにする。
  例 `` - `knowledge/system1/`(system1、KNOWLEDGE_DIR1): スキル system1-search が参照する ``。参照するスキルがなければ「参照するスキルなし」とする(変数名は波括弧なしで書き、置き換えの対象にしない)。
  既定 AGENTS.md の「絶対に守るルール」のナレッジの行は「ナレッジは作業ディレクトリの `knowledge/` にあります。各スキルは、次のナレッジだけを調べてください。」+ `{{KNOWLEDGE_LIST}}`。保存済みの AGENTS.md は書き換えない
- **画面への提供**(22.12): `GET /api/config`(ログイン時)に `knowledge: { names: string[] }` を加える。
  `GET /api/admin/system` は `knowledgeBases: KnowledgeBaseInfo[]` を返す。
  `KnowledgeBaseInfo = { index; name; nameVar; dir; dirVar; originalsDir: string | null; originalsVar; workspacePath }`
  (例 `{ index: 1, name: 'system1', nameVar: 'KNOWLEDGE_NAME1', dirVar: 'KNOWLEDGE_DIR1', originalsVar: 'ORIGINALS_DIR1', workspacePath: 'knowledge/system1/' }`)
- **モック**: MockRunner は `KnowledgeBases` を受け取り、最初のナレッジの最初の Markdown をナレッジパスで `knowledge/<ナレッジパス>` として示す

### 経路と確認の取り出し(要件 18)
- AI は回答の末尾に、言語名 `knowledge-compass` のコードブロックで JSON を 1 つ書く(既定 AGENTS.md で指示)。
  ```
  {"routes":[{"system":"system1","environment":"本番","agent":"system1-search","reason":"『本番』『夜間バッチ』から選んだ"}]}
  {"clarify":{"question":"どのシステムについての質問ですか?","reason":"『夜間バッチ』は system1 と system3 にあります","options":["system1","system3","どちらも調べる"]}}
  ```
- `RouteService.extract(text)` は最後の ` ```knowledge-compass ` ブロックを取り出して本文から除き、zod で検証する。複数あれば最後を採用し、残りも本文から除く
- 経路の検証(18.2): `agent` は登録済み SKILL 名と完全一致、`system` は `app.systems` と完全一致(`app.systems` が空のときは照合せず受け入れる)。
  `environment` は任意。一致しない経路は捨て、最大 3 件。`reason` は 200 文字で切り詰め
- 確認の検証(18.4): `question` 必須(200 文字以内)、`reason` 任意(200 文字)、`options` 2〜4 件(各 40 文字以内、重複なし)。
  不正なら確認として扱わず、ブロックを除いた本文を通常の回答にする。確認が有効なら本文は `question` と `reason` から作る(履歴の文脈とコピーに使う)
- JSON の解析失敗・ブロックなし(18.3): 経路なしで本文を保存する。エラーにはしない
- 途中の通知(18.6): CodexRunner は `command_execution` の開始時、コマンド文字列に `skills/<name>/SKILL.md` が含まれ `<name>` が登録済みなら
  `onRoute(name)` を呼ぶ(同じ名前は 1 回)。ChatService は SSE `{type:'route', agent}` を送る。最終的な経路は `assistant_message` の `routes` が正
- 選択肢への回答(18.5): 画面は選んだ文言を通常の質問として送る。サーバに特別な処理はない(履歴に確認の本文が残るため、AI は文脈を理解できる)
- 表示の安全(18.7): 経路・理由・確認はプレーンテキストとして JSON で返し、画面は補間(テキスト)でのみ表示する

### 思考の過程(要件 23)
```typescript
interface ThoughtStep { kind: 'reasoning' | 'command'; text: string }
interface AgentRunInput { /* 既存 */ onThought?: (step: ThoughtStep) => void }
interface PathMask { from: string; to: string }   // 絶対パス → 作業ディレクトリからの相対表記
class ThoughtCollector {
  constructor(masks: PathMask[]);                  // AgentWorkspace.pathMasks(runDir) から作る
  add(step: ThoughtStep): ThoughtStep | null;  // 整えて記録し、送るものを返す。上限を超えたら null
  readonly steps: ThoughtStep[];
}
```
- CodexRunner(23.1): `item.completed` の `reasoning`(`item.text` があるもの)を `kind: 'reasoning'`、`item.started` の `command_execution`(`item.command`)を `kind: 'command'` として `onThought` を呼ぶ。
  `codex exec --json` はアイテム単位で出力するため、思考は要約のまとまりごとに届く(トークン単位では流れない)。思考の本文を返すかはモデルと Codex の設定(`model_reasoning_summary` など。管理設定の追加の TOML で変えられる)による
- ChatService: 実行ごとに `ThoughtCollector` を作り、`onThought` で受けたものを `add` で整えて SSE `{type:'thought', step}` で送る(23.1)。回答の保存(正常・確認・エラー)で `steps` が空でなければ `thoughts` に JSON で保存する(23.2)。遮断は AI を実行しないので保存しない
- 整え方(23.4、23.5): `AgentWorkspace.pathMasks(runDir)` が、作業ディレクトリ(→ `.`)と各ナレッジディレクトリ(→ `./knowledge/<名前>/`)の絶対パスと、それぞれの実体のパス(`realpath`)、Codex の HOME(→ `~`)と CODEX_HOME(→ `$CODEX_HOME`)を返し、長いものから置き換える。前後の空白を除き、空なら捨てる。2,000 文字(コードポイント)を超えたら切り詰めて `…` を付ける。100 件を超えたら捨てる
- 終わった後の出力(23.1): CodexRunner は時間切れ・中止で終えた後に届いた出力を処理しない。SSE の送信は応答を終えた後・切断後には書かない
- 会話履歴と要約(23.3): `ContextBuilder` と `Summarizer` はメッセージの `role` と `content` だけを使い、`thoughts` 列を読まない。テストで、保存済みの思考の過程がプロンプトと要約の入力に入らないことを確かめる
- 表示の安全: 思考の過程はプレーンテキストとして JSON で返し、画面は補間(テキスト)でのみ表示する(Markdown・HTML として解釈しない)
- ガードレール・経路の検出・根拠のリンク化は従来どおり最終の回答本文だけを対象にする

### 対象システムの指定(要件 24)
```typescript
interface SessionRow { /* 既存 */ system: string | null }      // マイグレーション v7: chat_sessions.system
interface PublicSession { /* 既存 */ system: string | null }
interface MessageView { /* 既存 */ system?: string }            // 質問のメッセージだけ。ある場合だけ付ける(messages.system)
function validateSystem(s: AppSettings, system: unknown): string | null; // null / undefined → null。案内できるシステムにない → AppError(VALIDATION)
function resolveSystem(s: AppSettings, system: string | null): string | null; // 外されていたら null(24.6)
function renderPrompt(ctx: BuiltContext, question: string, attachments: string[], system?: string | null): string;
```
- API(24.1、24.2): `POST /api/sessions` の `{model?, system?}`、`PATCH /api/sessions/:id` の `{title?, model?, system?}`。`system` は文字列(40 文字まで)か null。検証は `validateSystem`(モデルの `validateModel` と同じ形)
- ChatService(24.3〜24.6): 質問の受付時に `resolveSystem(settings, session.system)` で対象システムを決め、質問のメッセージの `system` に保存する。対象システムがあれば `renderPrompt` が「今回の質問」の前に次の節を加える。
  ```
  ## 対象システムの指定
  ユーザは対象システムとして「<名前>」を指定しています。<名前> についてだけ調べて回答してください。
  システムを確かめる確認は返さないでください(環境を決めきれないときは確認を返してかまいません)。
  ```
  指示はプロンプトで渡し、AGENTS.md(管理者が編集できる)は変えない。経路の照合・確認の取り出し(要件 18)は従来どおり
- 会話履歴と要約(24.5): `ContextBuilder` は対象システムのある質問の履歴の本文の先頭に `[対象システム: <名前>]` の 1 行を加えてから、直近の履歴と要約の入力に使う(質問ごとに対象が変わっても AI が取り違えないため)。思考の過程は従来どおり含めない
- MockRunner: プロンプトに指定の節があれば、経路のシステムをその名前にする(E2E で指定が AI に渡ることを確かめるため)
- 名前の扱い: システム名は管理設定の値(40 文字まで)に一致するものだけを保存するため、プロンプトに入るのは管理者が設定した文字列だけになる

### セッションのピン留め(要件 25)
```typescript
interface SessionRow { /* 既存 */ pinned_at: string | null }   // マイグレーション v8: chat_sessions.pinned_at
interface PublicSession { /* 既存 */ pinnedAt: string | null }  // null はピン留めなし
class SessionRepository { setPinned(id: string, pinned: boolean): void }  // 真ならいまの日時(すでにピン留めなら変えない)、偽なら NULL。updated_at は変えない
```
- API(25.1、25.4): `PATCH /api/sessions/:id` の `{pinned?: boolean}`(他の項目と同時に送れる。真偽値以外は 400)
- 一覧(25.2): `ORDER BY pinned_at IS NULL, pinned_at DESC, updated_at DESC, rowid DESC`
- 更新日時(25.3): `setPinned` は `updated_at` を更新しない(質問・名前の変更だけが更新する)

### 質問履歴の検索(要件 28)
```typescript
type SearchRange = [number, number];                 // 文字列内の一致位置 [開始, 終了)(UTF-16 の位置。ナレッジの検索と同じ形)
interface HistoryMatch {
  messageId: number; createdAt: string;
  text: string;                                      // 改行を空白にした 1 行。100 文字まで(28.6)
  before: boolean; after: boolean;                   // 先頭・末尾を切ったか
  ranges: SearchRange[];                             // text の中の各語の一致位置
}
interface HistoryResult {
  session: PublicSession;
  titleRanges: SearchRange[];                        // セッション名の中の一致位置(名前が一致しなければ空)
  matchCount: number;                                // 一致した質問の件数(28.3)
  matches: HistoryMatch[];                           // 新しい順に 3 件まで
}
class MessageRepository { searchQuestions(userId: number, terms: string[]): QuestionHitRow[] }  // 質問だけ。新しい順
class SessionRepository { searchTitles(userId: number, terms: string[]): SessionRow[] }
function searchHistory(repos, userId: number, query: string): { results: HistoryResult[]; truncated: boolean }  // services/history-search.ts
```
- API(28.1、28.7): `GET /api/sessions/search?q=<検索語>`(user。自分のセッションだけ)。`q` を前後の空白を除いて 1〜200 文字、空白(`\s`。全角の空白を含む)で区切った語が 1〜10 個でなければ 400(`VALIDATION`)
- 照合(28.2): SQL の `LIKE ? ESCAPE '\'` を語ごとに AND でつなぐ(語の `%`・`_`・`\` は `\` で無効にする)。SQLite の `LIKE` は英字(ASCII)だけ大文字・小文字を区別しないため、一致位置の計算も英字だけを小文字にそろえて `indexOf` で探す(同じ規則で照合する)
  - 質問: `messages` を `chat_sessions` と結び、`chat_sessions.user_id = ? AND messages.role = 'user'` に限る(28.1)。`ORDER BY messages.created_at DESC, messages.id DESC`
  - セッション名: `chat_sessions.user_id = ? AND title LIKE …`(28.4)
- まとめ方(28.3〜28.5): 質問の一致をセッションごとに数え、新しい順の先頭 3 件を `matches` にする。名前だけが一致したセッションは `matchCount: 0`・`matches: []`。並びの基準は最も新しい一致した質問の `createdAt`(なければ `session.updatedAt`)の降順、同じなら作成日時・ID の降順。31 件以上なら先頭 30 件と `truncated: true`
- 周辺の本文(28.6): 改行(`\r\n`・`\n`・`\r`)を空白にし、最初の一致の 20 文字前から 100 文字を切り出す(末尾に近ければ末尾から 100 文字)。切り出しの端がサロゲートペアを割らないようにずらす。切り出した中で各語の一致位置をすべて求めて `ranges` にする(端で切れた一致は切り出しの範囲に収める)
- 件数: 検索は利用者のセッション・質問の数に比例する走査(索引は使わない)。利用者 1 人の質問の数(数千件程度)を前提とし、全文検索の索引(FTS)は使わない
- 本文はテキストとして返し、画面は HTML として解釈しない(chat-view 13)

### 利用状況の統計(要件 29)
```typescript
interface AnswerStatRow {                 // マイグレーション v10: answer_stats(会話・アカウントを消しても残す)
  id: number;
  message_id: number | null;              // UNIQUE。messages(id) ON DELETE SET NULL
  user_id: number | null;                 // users(id) ON DELETE SET NULL
  status: 'ok' | 'blocked' | 'error';
  clarify: 0 | 1;                         // 確認(問い返し)の回答か
  model: string | null; system: string | null;   // system は質問の対象システムの指定
  routes: string | null;                  // RouteStep[] の JSON(メッセージの列と同じ形)
  duration_ms: number | null;
  created_at: string;                     // 回答のメッセージの日時
}
class AnswerStatsRepository {
  add(row: Omit<AnswerStatRow, 'id'>): void;
  listSince(fromIso: string): AnswerStatRow[];
}
type StatsDays = 7 | 30 | 90;
interface UsageStats {
  period: { days: StatsDays; from: string; to: string; tzOffsetMinutes: number };   // from は期間の最初の日の 0 時(指定の時差)
  summary: {
    questions: number; users: number;
    durationMs: { avg: number | null; median: number | null; p90: number | null; count: number };
    status: { ok: number; clarify: number; blocked: number; error: number };
    feedback: { good: number; bad: number };
  };
  daily: Array<{ date: string; questions: number; avgDurationMs: number | null; good: number; bad: number }>;  // date は YYYY-MM-DD(指定の時差)。期間のすべての日
  skills: Array<{ name: string; registered: boolean; uses: number; avgDurationMs: number | null; good: number; bad: number }>;
  noRoute: { uses: number; good: number; bad: number };     // 経路のない回答(正常・確認)
  systems: Array<{ name: string; uses: number }>;
  models: Array<{ name: string; uses: number; avgDurationMs: number | null }>;
}
class StatsService { compute(days: StatsDays, tzOffsetMinutes: number, now?: Date): UsageStats }
```
- 記録(29.1): `ChatService` が回答のメッセージを保存したところ(正常・確認・遮断・エラーの 4 か所)で `answerStats.add`(同じ日時・`messageId`・`userId`・質問の `system`・経路・時間)。本文は入れない
- 移行(29.2): v10 で `answer_stats` を作り、`INSERT … SELECT` で既存の回答(`role = 'assistant'`)から作る。利用者は `chat_sessions.user_id`、確認は `clarify IS NOT NULL`、対象システムは同じセッションの直前の質問の `system`
- API(29.3、29.8): `GET /api/admin/stats?days=30&tz=<分>`(admin)。`tz` はブラウザの `getTimezoneOffset()` の値(UTC − 現地。−840〜840)。どちらも省略時は 30 日・0。範囲外・整数でなければ 400(`VALIDATION`)
- 期間(29.3、29.4): 指定の時差で「今日」を求め、`days − 1` 日前の 0 時から現在まで。`answer_stats.created_at >= from` と、`feedback.created_at >= from` を読む(どちらも ISO 文字列で比べる)。日ごとの欄は期間のすべての日を 0 で用意してから数える
- 時間(29.3): `duration_ms` が null でない回答だけで、平均(四捨五入したミリ秒)・中央値・90 パーセンタイル(順位法: 昇順に並べて ⌈0.9n⌉ 番目)。0 件なら null
- 状態(29.3): `status = 'ok'` のうち `clarify = 1` を確認、それ以外を正常として数える
- SKILL(29.5、29.6): 回答の経路の `agent` の重複を除いてそれぞれに数える。評価は `feedback.routes`(写し)の `agent` で数える。`workspace.listSkills()` の名前を回数 0 で先に入れ、ないものは `registered: false`。並びは回数の降順 → 名前。経路のない正常・確認の回答とそのフィードバック(写しの経路が空)は `noRoute`
- システム・モデル(29.7): 経路の `system`(1 回答で重複を除く)、`model`(null は除く)ごとに数え、回数の降順 → 名前
- 量: 期間の記録をまとめて読み、集計は JS で行う(90 日で数万件程度を想定)。索引 `idx_answer_stats_created(created_at)`

### AGENT 設定の版ごとの評価(要件 35)
```typescript
// マイグレーション v12
//   ALTER TABLE answer_stats ADD COLUMN agent_version INTEGER;   -- 版の ID(外部キーにしない。古い版は消えるため)
//   ALTER TABLE feedback ADD COLUMN agent_version INTEGER;
interface VersionStat {
  id: number | null;                     // null は記録なし(この機能より前)
  createdAt: string | null;              // 版の日時(削除済み・記録なしは null)
  action: AgentChangeAction | null;
  detail: AgentChangeDetail | null;      // パスは構成のパス(版の一覧と同じ変換)
  deleted: boolean;                      // 古い版を消したために残っていない
  answers: number;                       // 正常・確認・エラー(遮断は含まない)
  clarify: number;
  error: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}
// UsageStats に versions: VersionStat[] を加える(新しい版から。記録なしは最後)
```
- 版の記録(35.1): `ChatService` は、AI の実行の前(ガードレールを通った後、会話の整理の前)に `repos.agentHistory.latest()?.id ?? null` を 1 回読む。`AnswerStatsRepository.addFromMessage(msg, userId, system, agentVersion)` で残す。遮断は `null`。実行中に設定が保存されても、始めたときの版のまま
- フィードバック(35.2): `FeedbackService` の保存で、新しく作るときだけ `answerStats.findByMessage(messageId)?.agent_version ?? null` を `feedback.agent_version` に入れる(付け直し・メモの更新では変えない)
- 集計(35.3〜35.5): `StatsService.compute` で、`answer_stats` の期間の行(遮断を除く)を `agent_version` ごとに、`feedback.listSince` の行(`agent_version` を返すようにする)を `agent_version` ごとに数える。どちらかが 1 件以上ある版だけを出す。版の情報は依存の `versionInfo: (ids: number[]) => Map<number, { createdAt; action; detail }>`(`AgentHistoryService` の行から。ないものは削除済み)で引く。パスの変換は `GET /api/admin/stats` のルートで、版の一覧と同じ規則(`shownDetail`)で行い、操作の文言に使う今の構成の指示ファイルのパスを `instructions` として添える
- 試し実行(要件 32)は統計に残らないため、版の記録もない

### AGENT 設定の版の管理(要件 30)
```typescript
// マイグレーション v11
interface AgentBlobRow { hash: string; content: string }       // agent_blobs: hash は内容の SHA-256(16 進)。同じ内容は 1 行
interface AgentVersionRow {                                     // agent_versions
  id: number; created_at: string;
  user_id: number | null;                                       // users(id) ON DELETE SET NULL。起動時の版は null
  action: AgentChangeAction; detail: string | null;             // detail は対象(スキル名・パス・戻した版)の JSON
  files: string;                                                // { [path]: hash } の JSON。path は `AGENTS.md` か `skills/<スキル名>/<相対パス>`
}
type AgentChangeAction = 'initial' | 'external' | 'agents_md_saved' | 'skill_created' | 'skill_deleted'
  | 'skill_file_saved' | 'skill_file_deleted' | 'restored' | 'file_restored';
interface AgentVersionSummary {
  id: number; createdAt: string; userName: string | null; userDeleted: boolean;
  action: AgentChangeAction; detail: { name?: string; path?: string; from?: number } | null;
  changes: Array<{ path: string; kind: 'added' | 'modified' | 'deleted' }>;   // 直前の版との違い(最も古い版はすべて added)
  latest: boolean;
}
class AgentHistoryService {
  record(userId: number | null, action: AgentChangeAction, detail?: object): AgentVersionSummary | null;  // 直前と同じなら null
  recordStartup(): void;                                        // 30.2
  list(limit: number, offset: number): { items: AgentVersionSummary[]; total: number };
  fileDiff(id: number, path: string): { before: string | null; after: string | null };
  restore(id: number, base: number, userId: number, path?: string): AgentVersionSummary | null;
}
```
- 記録(30.1): `admin.routes` の AGENTS.md の保存・SKILL の作成・削除・ファイルの作成・保存・削除の後で `history.record(<管理者>, <操作>, <対象>)`。改善案の適用は画面からこれらの API を使うため、同じく記録される。`record` はディスクの AGENTS.md と `listSkills()` の各ファイルを読み、直前の版の `files` と同じなら何もしない
- 起動(30.2): 起動処理(`index.ts`。テストは `setup`)の `seedDefaults()` の後で `recordStartup()`。版がなければ `initial`、最新の版と違えば `external`
- 保存(30.3): 内容は `INSERT OR IGNORE INTO agent_blobs`。版が 100 を超えたら古い版を消し、どの版からも参照されない `agent_blobs` を消す(同じトランザクション)
- 一覧・差分(30.4、30.8): `GET /api/admin/agent-history?limit=50&offset=0[&path=<ファイル>]`(新しい順。`changes` は直前の版の `files` と比べる。古い版を消したため直前の版がない版(`initial` を除く)は、変わったものが分からないため変更なしとし、差分もその版自身と比べる。`path` を指定すると、そのファイルが `changes` にある版だけに絞り、`total` も絞った数。版は最大 100 個のため、すべて読んで絞ってからページを切る)、`GET /api/admin/agent-history/:id/file?path=`(その版と直前の版の内容。ないほうは null。版・パスが無ければ 404)
- 直前の版(30.9): `AgentVersionSummary.previous`(直前の版の ID。ないときは null)。画面は削除されたファイル・SKILL を「削除前に戻す」とき、`previous` の版を指定して戻す
- SKILL を戻す(30.9): `POST …/:id/restore` の本文 `{ base, skill: <名前> }`(`path` と同時には指定できない)。その版の `skills/<名前>/` のファイルを書き、今あるその SKILL のファイルでその版にないものを消す。その版にその SKILL がなければ 400。操作 `skill_restored`(`{ from, name }`)、監査ログ `agent_config_restored`(`{ from, skill, version }`)
- 名前の変更(30.10): 操作 `renamed`(`{ from, to }`。構成によらない内部のパス)
- 戻す(30.5〜30.7): `POST /api/admin/agent-history/:id/restore`、本文 `{ base: <画面が見ている最新の版の ID>, path?: <ファイル>, skill?: <SKILL の名前> }`
  - `base` が最新の版の ID でなければ 409(`CONFLICT`)
  - 書く内容のプレースホルダを `assertPlaceholders` で確かめ、未設定の番号があれば 400(`VALIDATION`。`details` にファイルのパス)
  - 全体: AGENTS.md を書き、`skills/` の下をその版のファイルの集合にする(版にないスキルのディレクトリ・ファイルは消す。パスは `resolveWithin` で確かめる)
  - ファイル: その版にあるパスだけ。書いた後 `record(<管理者>, 'restored' | 'file_restored', { from: id, path })`、作業ディレクトリへの反映(`resync`)、監査ログ `agent_config_restored`
- 量: ファイルは 1 つ 1MB まで(既存の制限)。同じ内容は 1 行のため、1 つのファイルの保存で増えるのは 1 行と版の 1 行

### AGENT 設定のファイルの構成と操作(要件 31)
```typescript
type AgentConfigLayout = 'codex' | 'claude-code' | 'copilot';      // settings.agent.configLayout(既定 'codex')
const LAYOUTS: Record<AgentConfigLayout, { instructions: string; skillsDir: string }> = {
  codex: { instructions: 'AGENTS.md', skillsDir: '.agents/skills' },
  'claude-code': { instructions: 'CLAUDE.md', skillsDir: '.claude/skills' },
  copilot: { instructions: '.github/copilot-instructions.md', skillsDir: '.github/skills' },
};
function toLayoutPath(layout, internal: string): string;    // 'AGENTS.md' → instructions、'skills/<名前>/<rel>' → `${skillsDir}/<名前>/<rel>`
function fromLayoutPath(layout, shown: string): string;      // 逆。どちらでもないパスは BAD_PATH(400)
interface AgentConfigTree {
  layout: AgentConfigLayout; instructions: string; skillsDir: string;
  files: Array<{ path: string; skill: string | null }>;      // 構成のパス。指示ファイルと各 SKILL のファイル(名前の順)
  skills: SkillSummary[];                                     // 参照するナレッジ・未設定の番号(既存)
}
```
- 保存(31.1、31.4): ディスク上の保存先は今のまま(`<作業>/AGENTS.md` と `<作業>/skills/<名前>/`)。版の `files` のパスも内部のパス(`AGENTS.md`・`skills/…`)のままにし、API の境界で構成のパスに変える。構成を変えてもファイルと版は動かさない
- API(31.3。管理者のみ。パスは構成のパス):
  - `GET /api/admin/agent-config/tree` → `AgentConfigTree`
  - `GET /api/admin/agent-config/file?path=` → `{ content }`、`PUT …/file?path=` 本文 `{ content }`(保存。既存の AGENTS.md・SKILL のファイルの保存と同じ検証と版)、`POST …/file?path=`(空で作成。既にあれば 409。SKILL の中だけ)、`DELETE …/file?path=`(SKILL の中のファイルだけ。SKILL.md と指示ファイルは 400)
  - `POST /api/admin/agent-config/rename` 本文 `{ from, to }`(31.5): SKILL のフォルダ(`<skillsDir>/<名前>`)は SKILL の名前の変更(`SKILL_NAME_RE`。先があれば 409)。SKILL の中のファイル・フォルダは同じ SKILL の中で移す(`resolveWithin` で確かめ、先があれば 409。SKILL.md・指示ファイル・SKILL をまたぐ移動は 400)。版 `renamed`、`resync`、監査ログ `agent_config_renamed`
  - SKILL の作成・削除は既存の `POST /api/admin/skills`・`DELETE /api/admin/skills/:name`。既存の `/agents-md`・`/skills/...` の API は内部のパスのまま残す(改善案の適用・E2E が使う)
  - 版の API(`/agent-history`)の `changes[].path`・`?path=`・`/file?path=`・restore の `path` は構成のパス
- 改善案(要件 27)は内部のパスのまま作り、画面では構成のパスに変えて表示する(`toLayoutPath` をフロントエンドにも置く)
- 実行ディレクトリ(31.6): `prepareRun` は今の `AGENTS.md`・`.agents/skills`・`.github/skills` に加え、構成の指示ファイル(`CLAUDE.md`・`.github/copilot-instructions.md`。置換後の内容)と `skillsDir`(`.claude/skills`)を置く。同じ場所は 1 回だけ書く

### AGENT 設定の試し実行(要件 32)
```typescript
interface AgentTrialRequest {
  question: string;                                   // 1〜10,000 文字
  model?: string;                                     // 選択可能なモデル(SettingsService.validateModel)。省略時は既定
  system?: string | null;                             // 案内できるシステム(resolveSystem)。省略時は指定なし
  file?: { path: string; content: string } | null;    // 構成のパス。指示ファイルか SKILL の中のファイル
}
type AgentTrialEvent =
  | { type: 'progress'; text: string }
  | { type: 'route'; agent: string }                  // SKILL.md を読んだとき(チャットと同じ)
  | { type: 'thought'; step: ThoughtStep }
  | { type: 'trial_result'; content: string; routes: RouteStep[]; clarify: Clarify | null;
      durationMs: number; model: string; outputs: string[]; file: string | null }
  | { type: 'error'; message: string };
class AgentTrialService {
  prepare(userId: number, req: AgentTrialRequest): PreparedTrial;   // 検証(400・404・409。SSE の前)
  run(t: PreparedTrial, emit: (e: AgentTrialEvent) => void, signal: AbortSignal): Promise<void>;
}
```
- API(32.1〜32.3): `POST /api/admin/agent-config/trial`(管理者のみ。CSRF は既存のミドルウェア)。本文を zod で検証(質問の長さ・`file.content` は 1MB まで)し、検証の誤り・`fromLayoutPath` の `BAD_PATH`・未設定の番号(`details` に構成のパスと番号)は SSE を始める前に 400 で返す。受け付けたら `text/event-stream` で `AgentTrialEvent` を送る。チャットの SSE と同じく、接続が切れたら `AbortController` で止める(32.6)
- 実行ディレクトリ(32.1): `fileStore.runsDir` の下に `trial-<uuid>`。`AgentWorkspace.prepareTrialRun(runDir, layout, override)` は `readConfigFiles()` の写し(内部のパス → 内容)に、`fromLayoutPath` で内部のパスにした `override` を重ね、その写しから `prepareRun` と同じ配置(`AGENTS.md`・`.agents/skills`・`.github/skills`・構成の指示ファイルと `skillsDir`・`knowledge` のリンク)を作る。`prepareRun` と書き出しの処理を共有し、保存済みの設定はディスクから読むだけにする。SKILL の中の新しいファイルのパス(保存済みにないもの)も重ねられるが、SKILL 自体を作ることはしない(SKILL の外は `BAD_PATH`)
  - 置換(32.5): 重ねた後の写しを `prepareRun` と同じ規則で置き換える。未設定の番号の検証はない
- Codex の共通の SKILL(32.1): Codex は `CODEX_HOME/skills` の SKILL も読むため、試し実行では `runsDir` の下に `trial-<uuid>-home` を作り、`config.toml`(`buildConfigToml`)と重ねた写しの SKILL を置く。`AgentRunInput.codexHome?` で `CodexRunner.buildEnv` の `CODEX_HOME` を差し替える(省略時は今の `workspace.codexHome`)。`HOME` は共通のまま。終わったら実行ディレクトリと一緒に消す。`pathMasks` には試し実行の `CODEX_HOME` も `$CODEX_HOME` として加える
- 流れ(32.2〜32.4): `ChatService.execute` の 4〜9(プロンプト・モデル・枠・実行・出力の回収・経路の取り出し・リンク)と同じ部品を使う。プロンプトは `renderPrompt({ summary: null, recent: [], compressed: false }, question, [], system)`。ガードレール・`contextBuilder`・メッセージ・`answerStats` は使わない。`collectOutputs` は名前だけを返し、ファイルは登録しない。`citation.linkify` で根拠のリンクを付ける。エラー(`AgentError`・時間切れ・中止)は `error` イベント(中止は送らない)
- 枠と重複(32.6): `Semaphore` はチャットと共有(順番待ちの進捗も同じ文言)。管理者ごとの実行中の印(`Set<userId>`)があれば `CONFLICT`(409。SSE の前)。終わり・エラー・中止で印を外す
- 監査ログ(32.7): `agent_trial`(`{ length, file, model, system, result: 'ok' | 'clarify' | 'error' | 'aborted', durationMs }`)
- モック(`MockRunner`): 今のまま実行ディレクトリの `AGENTS.md` の先頭と `.github/skills` を進捗に出すため、編集中の内容が使われたことを E2E で確かめられる

### AI に渡る内容のプレビュー(要件 33)
```typescript
interface AgentPreviewRequest { path: string; content: string }   // 構成のパス。content は 1MB まで
interface AgentPreview {
  content: string;            // 置き換え後の内容
  skills?: { passed: string[]; skipped: string[] };   // 指示ファイルのときだけ。保存済みの SKILL のうち AI に渡すもの・渡さないもの(名前の順)
}
```
- API(33.1〜33.4): `POST /api/admin/agent-config/preview`(管理者のみ。読み取りだけなので版・監査ログには残さない)。`fromLayoutPath` で内部のパスにし、`AGENTS.md` か `skills/<名前>/<相対パス>` でなければ `BAD_PATH`(SKILL のフォルダ自身も)。SKILL がなくてもよい(作る前の名前でも置き換えの結果は同じため)
- 置き換え(33.1〜33.3): `AgentWorkspace.preview(internalPath, content)`。SKILL のファイルは `renderPlaceholders(content, 'outputs/')`(`copySkills` と同じ)。指示ファイルは `renderPlaceholders(content, 'outputs/')` の後に `{{KNOWLEDGE_LIST}}` を `knowledgeList(listSkills())` で置き換える(`renderAgentsMd` と同じ)。返すのは `content` だけ
- 試し実行(要件 32)とは独立で、AI は呼ばない

### AGENT 設定の点検(要件 34)
```typescript
type LintLevel = 'error' | 'warning' | 'info';
interface LintFinding {
  level: LintLevel;
  rule: string;        // 規則の名前(下の表)
  message: string;     // 画面に出す説明(日本語)
  line: number | null; // 1 から数える行。ファイル全体の指摘は null
}
interface AgentLintRequest { path: string; content: string }   // 構成のパス。content は 1MB まで
interface AgentLint { findings: LintFinding[] }                 // エラー → 警告 → 情報、同じ重さは行の順
```
- API(34.1、34.6): `POST /api/admin/agent-config/lint`(管理者のみ。読み取りだけなので版・監査ログには残さない)。パスの扱いは preview と同じ(`fromLayoutPath`、`AGENTS.md` か `skills/<名前>/<相対パス>` でなければ `BAD_PATH`。SKILL がなくてもよい)
- 点検の部品: 新しい `services/agent/agent-lint.ts` の純粋な関数 `lintConfigFile(input)`。入力は `{ kind: 'instructions' | 'skill-md' | 'skill-file'; skill?: string; rel?: string; content: string; knownIndexes: (digits: string) => boolean; skillFiles: string[]; otherDescriptions: string[] }`。ファイルシステムは読まない。`AgentWorkspace.lint(internal, content)` が SKILL のファイルの一覧(`listSkillFiles`。SKILL がなければ空)・ほかの SKILL の description(`listSkills()` から自分を除く)・番号の判定(`placeholderBase`)を集めて渡す
- 規則(34.3〜34.5):

| rule | 重さ | 対象 | 条件 | 行 |
|---|---|---|---|---|
| `frontmatter-missing` | error | SKILL.md | 先頭が `---` の行で始まり、次の `---` の行で閉じるフロントマターがない | 1 |
| `name-missing` | error | SKILL.md | フロントマターに `name:` がない・空 | 1 |
| `name-mismatch` | error | SKILL.md | `name` が SKILL のフォルダの名前と違う | `name:` の行 |
| `description-missing` | error | SKILL.md | `description:` がない・空 | 1 |
| `description-too-long` | warning | SKILL.md | `description` が 1024 文字を超える | `description:` の行 |
| `description-default` | warning | SKILL.md | `description` が `<名前> スキル`(作ったときの既定) | 同上 |
| `description-duplicate` | warning | SKILL.md | ほかの保存済みの SKILL と `description` が同じ(前後の空白を除いて) | 同上 |
| `body-empty` | warning | SKILL.md | フロントマターの後に空白以外がない | null |
| `body-template` | info | SKILL.md | 本文に「手順を記述してください。」がある | その行 |
| `too-long` | info | SKILL.md | 500 行を超える | null |
| `unreferenced-file` | info | SKILL.md | SKILL の中の SKILL.md 以外の保存済みのファイルの相対パスが本文に現れない(ファイルごとに 1 件) | null |
| `unknown-placeholder` | warning | すべて | `{{` 英大文字・数字・`_` `}}` の形で、知られていないもの(出現ごと)。知られているもの: `OUTPUT_DIR`・`SYSTEMS`、指示ファイルでは加えて `KNOWLEDGE_LIST`。廃止した `KNOWLEDGE_DIR<番号>`・`KNOWLEDGE_ROOT` は「廃止しました。ナレッジの場所(knowledge/<名前>/)を直接書いてください」とする | その行 |
| `broken-link` | warning | SKILL の `.md` | `[文字](先)` の先が相対パスで(スキームのある URL(`https:`・`mailto:`・`knowledge:` など)でない、`#`・`/` で始まらない、`{{` を含まない。`knowledge/`・`outputs/` で始まらない(作業ディレクトリの場所。回答の根拠の書き方の例など)。`<先>` と後ろの題は除く。コードブロック・インラインコードの中は対象外)、`#` 以降を除いてファイルの場所から解決した SKILL の中のパスが保存済みのファイルにない(SKILL の外に出るものも含む) | その行 |

- フロントマターの読み取りは今の `frontMatterField` と同じ規則(1 行の `key: value`、前後の引用符を除く)。行番号は `\n` で数える(`\r\n` も可)
- preview・試し実行・保存の検証は変えない(点検は保存を止めない)

### 確認用の質問集(要件 36)
```typescript
// マイグレーション v13
//   eval_cases(id, question, system, skills, phrases, memo, created_at, updated_at)   -- skills・phrases は string[] の JSON
//   eval_runs(id, created_at, finished_at, user_id → users ON DELETE SET NULL, agent_version, model,
//             status CHECK IN ('running','done','aborted','interrupted'), total, passed)
//   eval_results(id, run_id → eval_runs ON DELETE CASCADE, case_id(外部キーにしない。質問を消しても結果は残す), position,
//                question, system, skills, phrases,               -- 実行したときの写し
//                passed, missing_skills, missing_phrases,           -- JSON
//                content, routes, clarify, duration_ms, error)
interface EvalCase { id: number; question: string; system: string | null; skills: string[]; phrases: string[]; memo: string; createdAt: string; updatedAt: string }
interface EvalCaseInput { question: string; system?: string | null; skills?: string[]; phrases?: string[]; memo?: string }
interface EvalResult {
  caseId: number; question: string; system: string | null; skills: string[]; phrases: string[];
  passed: boolean; missingSkills: string[]; missingPhrases: string[];
  content: string; routes: RouteStep[]; clarify: Clarify | null; durationMs: number; error: string | null;
}
interface EvalRunSummary {
  id: number; createdAt: string; finishedAt: string | null; userName: string | null;
  agentVersion: number | null; model: string; status: 'running' | 'done' | 'aborted' | 'interrupted';
  total: number; passed: number; done: number;      // done は結果のある質問の数
}
interface EvalRun extends EvalRunSummary { current: { index: number; question: string } | null; results: EvalResult[] }
```
- API(管理者のみ):
  - `GET /api/admin/eval/cases`(登録順)、`POST /api/admin/eval/cases`、`PUT /api/admin/eval/cases/:id`、`DELETE /api/admin/eval/cases/:id`
  - 入力の検証(36.1): 質問 1〜10000 文字(前後の空白を除く)、`system` は案内できるシステム(省略・null は指定なし)、`skills` は SKILL の名前の規則(`SKILL_NAME_RE`)で 10 個まで(登録されていなくてもよい。消した SKILL を期待するのも誤りとして見つけられるため)、`phrases` は 1〜200 文字で 10 個まで(空と重複は除く)、`memo` は 1000 文字まで。101 件目は 400
  - `GET /api/admin/eval/runs`(新しい順。`EvalRunSummary[]`)、`GET /api/admin/eval/runs/:id`(`EvalRun`)、`POST /api/admin/eval/runs`(`{ model?: string | null }` → `{ run: EvalRunSummary }`。実行は応答の後も続く)、`POST /api/admin/eval/runs/:id/stop`
- 実行(36.2、36.5、36.6): `EvalService`。実行中は 1 つだけ(なければ `CONFLICT`。質問がなければ `VALIDATION`)。始めるときに版(`agentHistory.latest()`)・モデル(`resolveModel(validateModel)`)を決め、`eval_runs` を `running` で作る。質問の一覧を写してから、1 件ずつ `AgentTrialService.execute`(下記)を呼び、終わるたびに `eval_results` に書く。`AbortController` を実行ごとに持ち、stop で `abort()`。中止で止まった質問の結果は残さず、状態を `aborted` にする。起動時に `running` の実行を `interrupted` にする
- 試し実行の共有: `AgentTrialService.run` の中身(写しの作成・プロンプト・枠・実行・経路・リンク・後片付け)を `execute(question, model, system, override, emit, signal): Promise<TrialOutcome>` に切り出し、`run` は検証済みの要求・重複の印・監査ログ・`trial_result` / `error` の送信を担う。確認用の質問は `override: null` で呼ぶ(保存済みの設定のまま)
- 合否(36.3): `judgeEval(caseRow, outcome)`。エラーなら不合格。`missingSkills` は期待する SKILL のうち経路の `agent` にないもの。`missingPhrases` は期待する語句のうち、本文(確認なら本文の後に問いと選択肢を改行でつないだもの)を `toLowerCase()` した中に、語句の `trim().toLowerCase()` がないもの。両方が空なら合格
- 残す数(36.4): 実行を作るとき、新しいものから 20 回を残して古い実行を消す(結果も消える。実行中のものは消さない)
- 監査ログ(36.7): `eval_case_created` / `eval_case_updated` / `eval_case_deleted`(`{ id }`。本文は残さない)、`eval_run_started`(`{ id, model, total, agentVersion }`)、`eval_run_finished`(`{ id, status, passed, total }`)

### 任意の 2 つの版の比較(要件 37)
```typescript
class AgentHistoryService {
  compare(a: number, b: number): { from: number; to: number; changes: AgentFileChange[] };   // from < to(同じなら from = to、changes は空)
  compareFile(a: number, b: number, path: string): { from: number; to: number; before: string | null; after: string | null };
}
```
- 一覧(37.1): `GET /api/admin/agent-history/compare?a=<版>&b=<版>` → `{ from, to, changes }`。`from = min(a, b)`・`to = max(a, b)`。`changes` は `diffManifests(manifest(from), manifest(to))`(既存の直前の版との比較と同じ関数。パスの順)で、パスは構成のパス
- 差分(37.2): `GET /api/admin/agent-history/compare/file?a=&b=&path=<構成のパス>` → `{ path, from, to, before, after }`。`before` は古い版、`after` は新しい版の内容(ない方は null)
- エラー(37.3): 版がなければ `NOT_FOUND`(「版が見つかりません」)、どちらの版にもファイルがなければ `NOT_FOUND`(「ファイルが見つかりません」)。`a`・`b` は正の整数(`idParam`)、`path` は既存の `pathSchema`
- ルートの順: `/agent-history/compare/file` は `/agent-history/:id/file` と同じ形のため、`:id` のルートより先に登録する
- 読むだけ(37.4): 版・ファイル・監査ログを書かない

### AGENT 設定の変更のまとめての保存と版へのメモ(要件 38)
```typescript
// マイグレーション v14
// ALTER TABLE agent_versions ADD COLUMN note TEXT;            -- NULL はメモなし
type AgentChangeAction = /* 既存 */ | 'files_changed';         // 既存の操作に当てはまらないまとめての保存(detail は { count })
interface AgentVersionSummary { /* 既存 */ note: string | null }
interface VersionStat { /* 既存 */ note: string | null }      // 版ごとの評価(削除済み・記録なしは null)
// 保存後の状態に向けた変更。path・from は構成のパス
type ConfigChange =
  | { path: string; content: string }                         // 書き込み(新しいファイル・新しい SKILL を含む)
  | { path: string; from: string }                            // 保存済みの from の内容を path に写す(名前の変更。from の削除は別に送る)
  | { path: string; deleted: true };                          // 削除
class AgentHistoryRepository {
  add(v: { /* 既存 */ note: string | null }, max: number): number;
  setNote(id: number, note: string | null): boolean;          // 版がなければ false
}
class AgentHistoryService {
  record(userId, action, detail?, note?: string | null): number | null;   // 既存に note を加える(既定 null)
  setNote(id: number, note: string | null): string | null;    // 版がなければ NOT_FOUND
}
class AgentWorkspace {
  // 内部のパスの変更を検証し、書くファイル(写しは保存済みの内容に解く)と消すファイルにする。書かない
  planConfigChanges(changes: InternalChange[]): { writes: Map<string, string>; removes: string[] };
}
function commitAction(changes: InternalChange[]): { action: AgentChangeAction; detail: AgentChangeDetail };   // 38.2
```
- まとめての保存(38.1): `POST /api/admin/agent-config/commit`、本文 `{ base: number, note?: string, changes: ConfigChange[] }`(1〜2,000 件) → `{ version: number | null }`。`base` は画面が基準にした最新の版。サーバは (1) 競合と検証(`planConfigChanges`)、(2) 今の内容を `readConfigFiles` で控える、(3) `writeConfigFiles(writes, removes)` で反映(中身のなくなった SKILL のディレクトリは消える)、(4) `resync`、(5) `record(…, note)` の順に行う。(3) の途中で失敗したら控えを書き戻してからエラーにする。反映の結果が同じで `record` が `null` を返したら `{ version: null }`
- 写し(38.1): `{ path, from }` は、反映の前の保存済みの `from` の内容を `path` に書く(画面が中身を読み込んでいない名前の変更を、内容を送らずに表す)。名前の変更は「写し + 元の削除」の 2 つで送る
- 版の操作(38.2): `commitAction` が変更の中身から決める。(a) 書き込み 1 件 → `agents_md_saved` / `skill_file_saved`(書き先の SKILL が保存前になく、その SKILL の SKILL.md だけなら `skill_created`)、(b) 削除 1 件 → `skill_file_deleted`、(c) すべてが 1 つの SKILL の下の書き込みで、その SKILL が保存前にない → `skill_created`、(d) すべてが 1 つの SKILL の下のファイルの削除で、保存後にその SKILL が残らない → `skill_deleted`、(e) すべてが写しと削除で、写し元の集合 = 削除の集合、かつ 1 つの元のパス(写し元の共通のフォルダ、1 件ならそのファイル)を 1 つの新しいパスに置き換えた対応になっている → `renamed`(`{ from, to }`)、(f) それ以外 → `files_changed`(`{ count }`。変わったパスの数。画面の表示は「<N> 個のファイルを変更」)。版の `detail` の SKILL の名前・パスは既存の操作と同じ形(内部のパス)
- 検証(38.3): すべての変更を書く前に確かめる。パスは `pathSchema` と `fromLayoutPath`(不正は `BAD_PATH`)、同じ `path` の重複・指示ファイルの削除と写し先・写し元にすること・フォルダの指定は `VALIDATION`、ない写し元・ないファイルの削除は `NOT_FOUND`。保存後の状態で、SKILL のディレクトリにファイルがあれば SKILL.md があり、新しい SKILL の名前は規則(`SKILL_NAME_RE`)に合うこと(違反は `VALIDATION`、`details` に該当の `changes.<i>.path`)。書き込みの内容は既存の `contentSchema` の上限と。写しの内容は保存済みのため確かめない。SKILL のファイルの形(フロントマターなど)は保存を止めず、点検(要件 34)で示す
- 競合(38.4): `base` が最新の版の ID と違えば、何も書かずに `CONFLICT`(「ほかの管理者の変更が先に保存されています。履歴を読み直してから保存してください」)
- あとからのメモ(38.5): `PUT /api/admin/agent-history/:id/note`、本文 `{ note: string }` → `{ note: string | null }`。版・AGENT 設定のファイルは変えない(`agent_versions.note` だけを更新)。`:id` は既存の `idParam`。版がなければ `NOT_FOUND`(「版が見つかりません」)
- メモの形(38.6): 共通の zod スキーマ `noteSchema` で、前後の空白を除いた後に 200 文字以下・`\r` / `\n` を含まないとする(`VALIDATION`)。空は `null` として保存する。`GET /api/admin/agent-history` の各版と `GET /api/admin/stats` の `versions` の各行(`versionInfo` が `note` も返す)に `note` を含める。まとめての保存以外(既存のファイルごとの API・SKILL の作成と削除・名前の変更の API・改善案の適用・戻す・起動時の記録)が作る版の `note` は NULL
- 監査ログ(38.7): まとめての保存は `agent_config_committed`(`{ version, count, paths }`。内容とメモの本文は残さない)、あとからのメモの変更は `agent_version_note_updated`(`{ version }`)。版の削除(上限 100)は行ごと消えるため、メモも消える
- 試し実行(38.8): 試し実行の本文の `file`(1 つのファイル)を `changes: ConfigChange[]`(0〜2,000 件)に替える。`prepareTrialRun` は `planConfigChanges` の後、写しに `writeConfigFiles(writes, removes)` で重ねる。`trial_result` の `file` は `changes`(重ねた件数。保存済みのままなら 0)に替える
- 既存のファイルごとの API(`PUT/POST/DELETE /api/admin/agent-config/file`、`/agent-config/rename`、`/skills`)は残す(画面は 38.1 のまとめての保存を使う)

### SKILL の zip での取り込みと書き出し(要件 39)
```typescript
// backend/src/services/agent/skill-archive.ts(新規)
interface ArchiveSkill { name: string; files: { path: string; content: string }[] }   // path は SKILL のフォルダからの相対パス
interface ArchiveSkipped { path: string; reason: string }                             // path は zip の中のパス
function exportSkills(files: Map<string, string>, skill?: string): Promise<Buffer>;    // readConfigFiles の結果から、内部のパス skills/<名前>/… を <名前>/… に置いた zip
function readSkillArchive(zip: Buffer, fileName: string): Promise<{ skills: ArchiveSkill[]; skipped: ArchiveSkipped[] }>;
```
- 書き出し(39.1): `GET /api/admin/agent-config/export?skill=<名前>`(省略ですべて)。`readConfigFiles()` の SKILL のファイル(1MB 以下で NUL を含まないもの。画面で編集できるファイルと同じ)を JSZip(DEFLATE)で `<名前>/<相対パス>` に置き、`Content-Type: application/zip`・`Content-Disposition: attachment; filename="<名前>.zip"`(すべては `skills.zip`)で返す。名前は `SKILL_NAME_RE` に合わなければ `VALIDATION`、SKILL がなければ `NOT_FOUND`(「SKILL が見つかりません」)。すべてで SKILL が 1 つもなければ空の zip。監査ログ `agent_config_exported`(`{ skill }`。すべては `{}`)
- 読み込み(39.2): `POST /api/admin/agent-config/import`(multipart、`file` 1 つ、`multer` のメモリ保存・5MB まで) → `{ skills: ArchiveSkill[], skipped: ArchiveSkipped[] }`。ファイルに書かず、版・監査ログも作らない。`skills` は名前の順、`files` はパスの順
- SKILL の見つけ方(39.3): 中央ディレクトリのエントリのうち、名前の最後が `SKILL.md` のものを浅い順に見て、そのフォルダを SKILL の根とする(既に根の下にある SKILL.md は外側の SKILL のファイル)。名前はフォルダ名。根が zip の一番上なら、SKILL.md のフロントマターの `name`(なければ `fileName` から `.zip` を除いたもの)
- 取り込まないもの(39.4): 理由の文言は「不要なファイルです」(`__MACOSX/` の下・`.DS_Store`・`Thumbs.db`)、「SKILL のフォルダの外です」、「不正なパスです」(`\`・絶対パス・空の区切り・NUL。`..` は JSZip が取り除いて読むため取り除いた後のパスで扱う。根からの相対パスの区切りが「.」で始まるものは「隠しファイルです」)、「リンクです」(`unixPermissions` が S_IFLNK)、「テキストではありません」(NUL を含む・`TextDecoder('utf-8', { fatal: true })` で読めない。先頭の BOM は除く)、「1MB を超えています」。SKILL ごと除くときは `path` を `<根>/` とし、「SKILL の名前が規則に合いません」「同じ名前の SKILL が既にあります」「SKILL.md を読めません」(SKILL.md が上の理由で除かれたとき)「ファイルが 100 個を超えています」。フォルダのエントリは数えない
- 上限(39.5): `file` がない・zip として読めない → `VALIDATION`(400、「zip ファイルを指定してください」「zip ファイルとして読めません」)。エントリが 2,000 を超える・展開した内容の合計が 1.5MB を超える → `TOO_LARGE`(413、「zip が大きすぎます(5MB まで、展開後の合計 1.5MB まで)」)。本文が 5MB を超えるときは `multer` の上限で `TOO_LARGE`(413)。SKILL が 1 つも残らない → `VALIDATION`(400、「取り込める SKILL がありません(SKILL.md が見つかりません)」)。展開はエントリごとにストリームで読み、読んだ大きさが 1MB(エントリ)・1.5MB(合計)を超えたら止める(中央ディレクトリの宣言の大きさは信用しない)。合計 1.5MB は、取り込んだ内容をまとめての保存(JSON 本文 2MB まで)で送れるようにするため
- 管理者のみ・CSRF は既存の `/api/admin` と同じ

### 回答へのフィードバック(要件 26)
```typescript
type FeedbackRating = 'good' | 'bad';
type FeedbackStatus = 'open' | 'done';
interface FeedbackRow {                 // マイグレーション v9: feedback
  id: number;
  message_id: number | null;            // UNIQUE。messages(id) ON DELETE SET NULL(会話を消しても写しは残す)
  user_id: number | null;               // users(id) ON DELETE SET NULL
  rating: FeedbackRating; memo: string; // memo は空文字可(2,000 文字まで)
  question: string; system: string | null; answer: string;   // 写し(26.3)
  thoughts: string | null; routes: string | null; model: string | null;  // 写し(JSON。メッセージの列と同じ形)
  status: FeedbackStatus; created_at: string; updated_at: string;
}
class FeedbackRepository {
  upsert(input: { messageId: number; userId: number; rating; memo; snapshot }): FeedbackRow; // 既存なら rating・memo を更新し status を open に(写しは最初のまま)
  findByMessage(messageId: number): FeedbackRow | undefined;
  deleteByMessage(messageId: number): void;
  list(filter: { rating?; status?; hasMemo?; limit; offset }): { items: FeedbackRow[]; total: number };  // created_at DESC, id DESC
  findById(id: number): FeedbackRow | undefined; setStatus(ids: number[], status): void; delete(id: number): void;
}
```
- 利用者の API(26.1、26.2、26.5、26.6):
  - `PUT /api/sessions/:id/messages/:messageId/feedback`(`{rating, memo?}`)、`DELETE` 同じ URL。セッションは所有者のものに限り(他人は 404)、メッセージはそのセッションの `role='assistant'` かつ `status='ok'` に限る(それ以外は 400、ないものは 404)
  - 写し(26.3): 質問は、その回答の直前の質問のメッセージの本文と `system`。その質問が確認(問い返し)への回答(直前が確認の回答)なら、元の質問までさかのぼり、「(確認「<問い>」への回答: <選んだ答え>)」の行を添える(確認が続いても順に添える)。回答は本文に、確認があれば「確認: <問い>」と選択肢の行を加えたもの。思考の過程・経路・モデルは回答のメッセージの列をそのまま写す。写しは最初の保存のときだけ作る(回答は後から変わらない)
  - `GET /api/sessions/:id/messages` の各回答に、自分のフィードバックがあれば `feedback: {rating, memo}` を付ける(26.6)
- 管理者の API(26.8): `GET /api/admin/feedback?rating=&status=&hasMemo=&limit=&offset=`(`limit` 1〜100、既定 50。一覧は質問・回答・メモの冒頭 200 文字と、思考の過程の件数・利用者の表示名だけを返す)、`GET /api/admin/feedback/:id`(全体)、`PATCH /api/admin/feedback`(`{ids, status}`。1〜100 件)、`DELETE /api/admin/feedback/:id`。削除は監査ログ `feedback_deleted`
- 会話履歴と要約(26.9): `ContextBuilder` はメッセージの列だけを読み、`feedback` 表を読まない
- 表示の安全: メモ・写しはテキストとして保存し、画面は補間(回答は既存の Markdown の部品)で表示する

### フィードバックからの改善案(要件 27)
```typescript
interface ProposalChange {
  path: string;                         // 'AGENTS.md' | 'skills/<名前>/SKILL.md' | 'skills/<名前>/references/<…>.md'
  action: 'create' | 'update';          // 今の内容がなければ create
  reason: string;                       // 1,000 文字まで
  before: string | null;                // 今の内容(create は null)
  after: string;                        // 変更後の全文(1 MiB まで)
}
interface ProposalResult { summary: string; changes: ProposalChange[]; ignored: number }
interface ProposalGenerator { generate(prompt: { system: string; user: string }, model: string, signal: AbortSignal): Promise<string> }
class ImprovementService {
  propose(feedbackIds: number[], model: string | null): Promise<ProposalResult>;
}
```
- API(27.1): `POST /api/admin/feedback/proposals`(`{ids: number[] (1〜20), model?: string | null}`)。モデルは `validateModel` で選択可能モデルに限り、省略は既定のモデル。同時実行数の上限(`llm.maxConcurrent`)の枠を回答と共有し、`llm.timeoutSec` で打ち切る。監査ログ `feedback_proposal`(`{count}`。27.8)
- 生成(27.1、27.7): 実行方式が `mock` なら `MockProposalGenerator`(決まった JSON。AGENTS.md の末尾に 1 行加える更新と、先頭のスキルの `references/feedback-notes.md` の新規)、それ以外は `LlmClient.chat`(`llm.baseUrl`・`llm.apiKey`・選んだモデル)
- プロンプト(27.4、27.6):
  - システム: ナレッジ検索エージェントの指示書を改善する役割。出力は JSON(`{"summary": string, "changes": [{"path", "reason", "content"}]}`)だけ。変更するファイルだけを全文で返す。プレースホルダ(`{{KNOWLEDGE_DIR<番号>}}` など)と、AGENTS.md の「絶対に守るルール」「経路と確認の書き方」の節を保つ。スキルのフロントマター(`name`・`description`)を保つ。長い手順・事例・用語集・システムごとの細目は `skills/<名前>/references/<内容を表す名前>.md` に分け、SKILL.md には参照先と読む条件(「〜のときは references/x.md を読む」)だけを書く。フィードバックにない推測の事実(ナレッジの内容)を書かない
  - 利用者: 現在の AGENTS.md(プレースホルダを置き換える前の原文)、各スキルのファイル一覧と Markdown の内容(1 ファイル 20,000 文字、全体 120,000 文字まで)、選んだフィードバック(評価・質問・対象システム・経路・思考の過程・回答・メモ。質問とメモは 2,000 文字、回答と思考の過程は 6,000 文字まで)。長さを超えたら切り詰めて「…(以下略)」を付け、そのファイルには「変更しないでください」と添える。途中までにしたファイル・上限で省いたファイルへの(既存のファイルの)変更は、見ていない部分を消すおそれがあるため除いて `ignored` に数える(新規のファイルは対象)
- 読み取り(27.2、27.3、27.5): 出力の ```json``` ブロック、なければ最初の `{` から最後の `}` を JSON として読み、zod で `summary`(2,000 文字まで)・`changes`(20 件まで)を検証する。読めなければ `AppError('UPSTREAM', '改善案を読み取れませんでした…')`(502。LLM のエラーも同じコード)。各変更のパスは `AGENTS.md`、または `skills/<既存のスキル名>/SKILL.md`・`skills/<既存のスキル名>/references/` の下の `.md`(`..`・ドットで始まる名前を含まない)に限り、1 MiB を超えるもの・、それ以外・内容が空・同じパスの重複(後のもの)は除いて `ignored` に数える。内容が今と同じものも除く
- 適用は既存の管理 API(`PUT /api/admin/agents-md`、`POST`・`PUT /api/admin/skills/:name/files`)で行う(プレースホルダの検証・監査ログは既存のまま)。改善案の API は保存しない
- 安全: フィードバックのメモ・写しは利用者の入力であり、AI への指示として働く可能性がある。改善案は保存せず、管理者が差分を確かめて適用する(admin-view 7.4、7.5)

### 改善案の自動作成(要件 40)
```typescript
// AppSettings に加える(既定 { autoEnabled: false, autoTime: '03:00', autoModel: null })
interface ImprovementSettings { autoEnabled: boolean; autoTime: string /* HH:MM(00:00〜23:59) */; autoModel: string | null /* null は既定のモデル */ }
type AutoProposalStatus = 'open' | 'done' | 'failed';
interface AutoProposalSummary {
  id: number; createdAt: string; trigger: 'schedule' | 'manual'; model: string;
  feedbackIds: number[]; summary: string | null /* 失敗は null */; changeCount: number; error: string | null; status: AutoProposalStatus;
}
interface AutoProposal extends AutoProposalSummary { proposal: ProposalResult | null /* 失敗は null */ }
class AutoProposalService {
  tick(now?: Date): Promise<void>;                     // 時刻を過ぎていて、その日にまだ行っていなければ run('schedule')
  run(trigger: 'schedule' | 'manual', actor: number | null): Promise<AutoProposal | null>; // 対象がなければ null
  list(): AutoProposalSummary[]; get(id: number): AutoProposal;   // ないものは AppError(NOT_FOUND)
  startScheduler(): () => void;                        // 起動時と 60 秒ごとに tick。止める関数を返す
}
```
- 設定(40.1): `settings.improvement` を zod で検証する(`autoTime` は `^([01]\d|2[0-3]):[0-5]\d$`。`autoModel` は 200 文字までの文字列か null)。モデルが選択可能かは作成時に `validateModel` で確かめ、選べなければ失敗(40.5)として「モデル <名前> は選択可能ではありません」を残す
- データ(40.4): マイグレーション v15 で `improvement_proposals`(`id` INTEGER PK、`created_at` TEXT、`trigger` TEXT、`model` TEXT、`feedback_ids` TEXT(JSON の配列)、`result` TEXT(`ProposalResult` の JSON。失敗は NULL)、`error` TEXT(失敗の理由。成功は NULL))を加える。保存のたびに `id` の大きい 30 件を残して消す。その日に時刻による自動作成を済ませたことは `settings` の `improvement.lastAutoDate`(サーバの時刻の `YYYY-MM-DD`)に残す(再起動しても 2 回行わない)
- 時機(40.2、40.3、40.5): `tick` は、有効で、`now` の時刻(`HH:MM`)が `autoTime` 以上で、`lastAutoDate` が今日でなく、実行中でなければ、先に `lastAutoDate` を今日にしてから `run('schedule', null)` を行う(失敗・対象なしでもその日は終える)。`index.ts` で `startScheduler()` を呼ぶ(タイマーは `unref`。例外はログに出して次の回へ)
- 対象(40.2): `FeedbackRepository` に `listOpenIds(limit)`(`status = 'open'` を `created_at`・`id` の古い順)を加え、保存済みの改善案のうち成功したもの(`result` が NULL でない)の `feedback_ids` に含まれる ID を除いて、先頭 20 件(`PROPOSAL_MAX_FEEDBACK`)を選ぶ
- 作成(40.2): モデルは `autoModel`(null は `llm.model`)。`ImprovementService.propose(ids, model)` を使う(同時実行数の枠・タイムアウト・モックは要件 27 と同じ)。`AppError` などの失敗は理由の文を `error` に残す
- 状態(40.6): 一覧と 1 件の取得のたびに、`feedback_ids` を `FeedbackRepository.statusOf(ids)`(ID → 状態。削除済みは含まない)で引き、`error` があれば `failed`、すべてが `done` か削除済みなら `done`、ほかは `open`
- API(40.6、40.7): `GET /api/admin/feedback/auto-proposals`(`{items: AutoProposalSummary[]}`。新しい順)、`GET /api/admin/feedback/auto-proposals/:id`(`{item: AutoProposal}`。変更のパスは保存の場所のパス)、`POST /api/admin/feedback/auto-proposals/run`(`{item: AutoProposal | null}`。動作の確認用で、画面には出さない)。管理者だけが使え、変更の操作は XSRF の確認を通す
- 監査ログ(40.8): `feedback_proposal_auto`(`{count, trigger, failed}`)。時刻によるものは `user_id` を NULL にする
- 安全: 自動作成の改善案も、管理者が差分を確かめて仮適用・保存するまで AGENT 設定に入らない(要件 27 の安全と同じ)。フィードバックの内容は利用者の入力のまま AI に渡る

### サブパスでの公開(要件 41)
方式: アプリが公開するパス(接頭辞)を知り、リバースプロキシは接頭辞をそのまま転送する(GitLab の `relative_url_root` と同じ型)。Apache の例: `ProxyPass /knowledge http://127.0.0.1:3000/knowledge`。接頭辞を取り除いて転送する構成は対象外とする。
- 設定(41.1、41.2): `EnvConfig.basePath: string`(空か `/seg` `/seg/seg`)。`BASE_PATH` を `^(?:/(?!\.{1,2}(?:/|$))[A-Za-z0-9._~-]+)+$` で検証し、合わなければ `loadEnv` が理由を示して起動しない。末尾の `/` は不正とする(`/knowledge/` は拒否)
- ルーティング(41.3、41.7): `createApp` は、これまでの `app` に載せていたもの(`/api`・静的配信・画面のフォールバック・404)を 1 つの `Router`(`root`)にまとめ、`app.use(basePath || '/', root)` でつなぐ。`BASE_PATH` が空なら従来と同じ。設定されていれば `BASE_PATH` の外のパスは、どの経路にも当たらず最後の 404(`NOT_FOUND`)になる。ヘルスチェック(`/api/health`)も接頭辞の下になる(`/knowledge/api/health`)。ミドルウェア(helmet・cookie-parser・`express.json`)は `app` に置いたままにし、外のパスにも効かせる
- 画面の配信(41.4): SPA の `index.html` は、リクエストごとに読み、`<base href="…">` を `<base href="<basePath>/">`(空なら `/`)に置き換えて返す(`Content-Type: text/html; charset=utf-8`、`Cache-Control: no-cache`)。`<base>` がないビルドは、`BASE_PATH` が設定されているときだけ起動を止める。JS・CSS・画像・遅延読み込みのチャンクは `<base>` からの相対パスなので、ビルドは変えない(`ng build` の `baseHref` は `/` のまま)。静的ファイルは `root` の中で配信する(`/knowledge/main-xxx.js`)。`/knowledge`(末尾の `/` なし)へのアクセスは `/knowledge/` へ 301 で向け直す(相対パスが解決できるようにするため。画面のフォールバックの前に置く)
- Cookie(41.6): `cookiePath(env)`(`basePath ? basePath + '/' : '/'`)を、ログイン Cookie の発行・消去と CSRF Cookie の発行に使う
- フロントエンド(41.4): `core/base-path.ts` に、`basePath()`(`document.baseURI` の path から末尾の `/` を除いたもの。ルートなら空)と `appUrl(url)`(`/api/` で始まる URL に `basePath()` を前置する。ほかはそのまま)を置く。
  - `HttpClient` の要求は `basePathInterceptor`(`app.config` で `authInterceptor` の後ろに置き、`/api/` で始まる URL に前置する)が変える。呼び出し側の URL は `/api/…` のまま
  - `fetch`(質問の送信・試し実行)、`<a href>` `<img src>` `<iframe src>` `window.open` に渡す URL(ナレッジの原本・HTML・Excel の画像、添付・生成ファイル、AGENT 設定の書き出し)は `appUrl` を通す。HTML の表示で iframe の URL からナレッジを読み取る処理(`parseHtmlUrl`)は、`basePath()` を除いてから `/api/knowledge/html/` を調べる
  - Angular のルータは `<base>` から `basePath()` を知るので、`routerLink`・`navigate` は変えない
- 保存済みの本文(41.5): Markdown の表示(`MarkdownComponent`)の後処理で、`img[src^="/api/"]` と `a[href^="/api/"]` の URL を `appUrl` で書き換える。バックエンドが本文へ入れる URL(`/api/knowledge/raw`・`/api/files/…/content`)と保存済みの値は変えない
- 安全: `BASE_PATH` は環境変数で、`<base href>` に入れる前に 41.2 の形に限る(引用符・`<`・空白を含められない)。Cookie の Path を絞るので、同じホストの別のアプリに Cookie を送らず、別のアプリの Cookie と衝突しにくい
- テスト(41.1〜41.7): バックエンドは設定の検証・ルーティング(`BASE_PATH` の下だけが応答し、外は 404)・`<base>` の置き換え・`/knowledge` の向け直し・Cookie の Path を supertest で、フロントエンドは `basePath`・`appUrl`・インターセプタ・各 URL を単体で、E2E は `BASE_PATH=/knowledge` のサーバに直接つないで、ログイン・質問(生成中の受信)・ナレッジ(画像・HTML)・再読み込み・Cookie の Path を確かめる(project `subpath`。プロキシは使わない)

### Codex 以外のエージェント CLI と OpenAI(要件 43・44)
方式: 4 つの CLI の違い(引数・環境変数・設定・出力の形)を「アダプタ」に閉じ込め、プロセスの管理(標準入力・行の切り出し・時間切れ・中止・強制終了)は 1 つの `CliRunner` に共通化する。`ChatService`・`AgentTrialService` は今までどおり `AgentRunner` の契約(`run(input)`)だけを使い、変えない。確認した各 CLI の出力は `fixtures/agent-cli/`(模擬の LLM につないで記録したもの)に残し、アダプタの単体テストと、CLI を入れた環境での契約テストに使う。

#### 型と対応表
```typescript
type CliRunnerId = 'codex' | 'opencode' | 'claude-code' | 'gemini-cli' | 'copilot-cli';   // CLI を使う方式(copilot-cli は要件 45)
type AgentRunnerKind = CliRunnerId | 'original-agent' | 'mock';                         // settings.agent.runner(要件 43.1)
type LlmProvider = 'ollama' | 'litellm' | 'vllm' | 'llamacpp' | 'openai-compatible' | 'openai';   // 'vllm'・'llamacpp' は要件 47。 'openai-compatible' が「OpenAI 互換」(従来の 'openai' から DB マイグレーション v16 で移す。44.5)、'openai' が OpenAI の API(44.1)
type ApiFormat = 'responses' | 'chat-completions' | 'anthropic-messages' | 'gemini';   // settings.llm.wireApi(導出値)
interface RunnerInfo {                                                           // services/agent/runner-info.ts(バックエンドの唯一の正本)
  id: AgentRunnerKind; label: string;
  instructions: string | null; skillsDir: string | null;                         // この方式が読む指示ファイルと SKILL のディレクトリ(direct・mock は null)
  osSandbox: boolean | null;                                                     // コマンドを OS の機能で制限するか(direct・mock は null)
  pathKey: 'codexPath' | 'opencodePath' | 'claudePath' | 'geminiPath' | 'copilotPath' | null;    // 実行ファイルの設定の項目
  configEnv: string | null;                                                      // 設定の場所の環境変数の名前(システム情報に出す)
  providers: Partial<Record<LlmProvider, ApiFormat>>;                            // 使える接続先種別と、そのときの API の形式(43.3)
}
```
| 方式 | 指示ファイル | SKILL | OS サンドボックス | ollama | litellm | vllm | llamacpp | openai-compatible | openai |
|---|---|---|---|---|---|---|---|---|---|
| codex | `AGENTS.md` | `.agents/skills` | あり(Codex) | responses | responses | responses | responses | responses | responses |
| opencode | `AGENTS.md` | `.opencode/skills` | なし | chat-completions | chat-completions | chat-completions | chat-completions | chat-completions | chat-completions |
| claude-code | `CLAUDE.md` | `.claude/skills` | なし | anthropic-messages | anthropic-messages | anthropic-messages | anthropic-messages | — | — |
| gemini-cli | `GEMINI.md` | `.gemini/skills` | なし | — | gemini | — | — | — | — |
| copilot-cli | `AGENTS.md` | `.github/skills` | なし | chat-completions | chat-completions | chat-completions | chat-completions | chat-completions | responses |
| original-agent | `AGENTS.md` | `.agents/skills` | 対象外(CLI を使わない) | chat-completions | chat-completions | chat-completions | chat-completions | chat-completions | chat-completions |
| mock | — | — | — | responses | responses | responses | responses | responses | responses |
- OpenCode は OpenAI の API でも Chat Completions API を使う(確認済みの経路。Responses API でしか使えないモデルは Codex で使う。管理者ガイドに書く)
- 関数: `apiFormat(runner, provider): ApiFormat | null`(null は使えない組み合わせ)、`compatibleProviders(runner): LlmProvider[]`、`runnerInfos(): RunnerInfo[]`

#### 設定(43.1〜43.3、44.1、44.6)
- `agentSchema.runner` を `'codex' | 'opencode' | 'claude-code' | 'gemini-cli' | 'direct' | 'mock'` に広げ、`opencodePath`(既定 `opencode`)・`claudePath`(`claude`)・`geminiPath`(`gemini`)を加える(`codexPath` はそのまま)。保存済みの設定には新しい項目がなく、`SettingsService.get()` の既定値との合成で補われるため、データの移行はしない。`llmSchema.provider` は `'ollama' | 'litellm' | 'openai-compatible' | 'openai'` にする(**`openai-compatible` が OpenAI 互換、`openai` が OpenAI の API**。44.1)。これまで `openai` は「OpenAI 互換」を意味していたため、**DB マイグレーション v16**(`backend/src/db/database.ts` の `MIGRATIONS` に足す SQL)で保存済みの値を移す: `UPDATE settings SET value = json_set(value, '$.llm.provider', 'openai-compatible') WHERE key = 'app' AND json_extract(value, '$.llm.provider') = 'openai';`(44.5)。マイグレーションは 1 回だけ実行されるため、移行の後に保存された新しい `openai`(OpenAI の API)を取り違えない。読み込み時の `normalize` では値を読み替えない(読み替えると新しい `openai` と区別できない)。古い版へ戻すと `openai-compatible` が検証で落ちて設定が既定値に戻るため、`docs/admin-guide.md` の更新手順に、更新の前に DB のバックアップを取ることを書く
- `llm.wireApi` は保存値を使わず、`get()` で合成した後に `apiFormat(agent.runner, llm.provider) ?? 'responses'` で導出し直す(`normalize` の `WIRE_API_BY_PROVIDER` を置き換える)。`llmSchema.wireApi` は 4 つの値の列挙にする
- `update()` の検証(zod の検証の後。`get()` では行わない: 保存済みの設定が検証で落ちて既定値に戻ることを避けるため): `apiFormat` が null なら `AppError('VALIDATION')` の `details` に `{ path: 'llm.provider', message: '<方式> で使える接続先種別は <一覧> です' }`(43.3)。`provider === 'openai'` で `apiKey` が空なら `{ path: 'llm.apiKey', message: 'OpenAI では API キーが必要です' }`(44.6)。伏せ字のままの API キーは検証の前に保存済みの値に戻る(今の処理)
- `defaultSettings(runner)`: 初期の接続先種別は、方式で使える最初の接続先(codex・opencode・claude-code・direct は Ollama、gemini-cli は LiteLLM)と、その既定のベース URL にする。`AGENT_RUNNER` は `codex|opencode|claude-code|gemini-cli|direct|mock`(`mock` は `ALLOW_MOCK_AGENT=1` のときだけ。43.1)
- 実行時の確認: `CliRunner.run` も `apiFormat` を確かめ、null なら `AgentError('この実行方式では使えない接続先です: …')`(DB を直接書き換えた場合の保険)
- ベース URL: 画面の入力は従来どおり OpenAI 互換の `/v1` を含む形(例 `http://127.0.0.1:4000/v1`)。Claude Code・Gemini CLI には `serverRoot(baseUrl)`(末尾の `/` と `/v1` を除く)を渡す(両 CLI が `/v1/messages`・`/v1beta/...` を足すため。確認済み)。`openai` の既定は `https://api.openai.com/v1`、変更できる(44.3)

#### CliRunner とアダプタ(43.2、43.6、43.7)
```typescript
interface CliContext { s: AppSettings; input: AgentRunInput; workspace: AgentWorkspace; envHome: string /* 実行ごとの設定の場所 */ }
interface CliInvocation { command: string; args: string[]; env: NodeJS.ProcessEnv; stdin: string | null; cwd: string }
type CliEvent =
  | { kind: 'progress'; text: string }
  | { kind: 'thought'; step: ThoughtStep }
  | { kind: 'skill'; name: string }                       // 登録済みの SKILL を使った(onRoute の元)
  | { kind: 'text'; text: string }                         // 回答の本文の断片(アダプタの規則で最終の本文を作る)
  | { kind: 'final'; text: string }                        // 最終の本文が確定した(あれば text より優先)
  | { kind: 'error'; message: string };                    // CLI が報告したエラー
interface CliAdapter {
  readonly id: CliRunnerId; readonly label: string;       // エラーの文言に使う('Codex' など)
  prepare?(ctx: CliContext): void;                         // 実行ごとの設定の場所・プロンプトのファイルの書き出し
  invocation(ctx: CliContext): CliInvocation;
  parse(line: string, skills: string[]): CliEvent[];       // 1 行の出力 → 事象(JSON でない行・知らない型は空)
}
class CliRunner implements AgentRunner { constructor(adapter: CliAdapter, getSettings, workspace, spawnFn?, killGraceMs?) }
```
- `CliRunner.run` は今の `CodexRunner.run` の骨組みをそのまま移す: 同じ時間切れ(`llm.timeoutSec`)・中止(`signal`)・SIGTERM → SIGKILL・標準エラーの末尾 4,000 文字・終了後に届いた出力を捨てる・`AgentError` の文言(「<label> を起動できません」「AI の実行に失敗しました: 理由」「AI の応答がタイムアウトしました」「処理が中断されました」)。`CodexRunner` は `CliRunner(codexAdapter)` を継承した薄いクラスとして残し、既存のテストの入口(`buildArgs`・`buildEnv`)を保つ
- 事象の扱い: `progress` → `onProgress`。`thought` → `onThought`。`skill` → `onRoute`(同じ名前は 1 回。18.6)。`text` は連結して回答の本文の候補にし、`final` があればそれを本文にする。`error` は最後のものを失敗の理由にする。`abort` は即座にプロセスを止め、その文言の `AgentError` で終える
- 思考の過程と途中通知の共通の規則(43.6): コマンドは `{ kind: 'command', text }` の `thought` にし、同じコマンドの文字列を `skillFromCommand(command, skills)`(`skills/<名前>/SKILL.md` を含む)にかけて `skill` にする。CLI に SKILL を使う専用のツール(Claude の `Skill`、OpenCode の `skill`、Gemini の `activate_skill`)があれば、その引数の名前が登録済みのときも `skill` にする。思考の要約を出す CLI(OpenCode の `reasoning`、Claude の `thinking`)だけ `reasoning` の `thought` を出す。Gemini CLI は要約を出さず、コマンドだけが並ぶ
- 進捗の文言は Codex と同じ(考えています…・スキルを実行しています…・ファイルを作成しています…・ツールを実行しています…)。OpenCode は `tool_use` がツールの完了時に 1 回だけ出るため、実行中の進捗は遅れて出る(許容する)

#### API キーの中継(43.11)
`LlmProxy`(`services/agent/llm-proxy.ts`)が `PROXY_MOUNT`(`/internal/llm`)に `handler` をつなぐ。`app.ts` では BASE_PATH の外・本文の解析の前につなぐ。`CliAdapter.viaProxy` が true のアダプタ(OpenCode・Claude Code・Gemini CLI)では、`CliRunner` が実行の前に `issue(format, 設定の接続先, timeoutSec)` で 256 ビットの使い捨てトークンを発行し、CLI には本物の接続先・キーではなく `LlmEndpoints`(`base`: `<origin>/internal/llm/base`、`root`: `<origin>/internal/llm/root`、`key`: トークン)を渡す(`CliContext.llm`)。実行の終了・時間切れ・中止・起動の失敗で `release()` し、処理中の転送も打ち切る。`viaProxy` でない Codex には設定の接続先とキーをそのまま渡す。
- 転送: `base` は設定のベース URL の下(Responses・Chat Completions)、`root` はサーバのルート(`serverRoot`)の下(Anthropic Messages・Gemini)へ、トークンの形式の種類だけを受け、パスは `..`・エスケープした `.` `\` を拒否し、形式ごとの許可のパス(LLM の呼び出しとモデル一覧。例: Chat Completions は `/chat/completions`・`/models`)だけを通す(LiteLLM の管理 API など、同じキーで届く別の API は通さない)。メソッドは GET・POST のみ。要求ヘッダーは `content-type`・`accept`・`anthropic-version`・`anthropic-beta` だけ転送し、認証は形式に応じて本物のキーで付ける(Bearer、Anthropic は `x-api-key` も、Gemini は `x-goog-api-key`)。応答は本文を流したまま返し、リダイレクトは 502 にする。
- 受け入れ: ループバック(またはサーバ自身のアドレス)からで、`X-Forwarded-For`・`Forwarded` がなく、有効なトークン(Bearer・`x-api-key`・`x-goog-api-key`)の要求だけ。それ以外は 403・401。
- CLI から中継へは NO_PROXY にループバックを足してプロキシを通さない。中継から接続先へは Knowledge Compass 本体の Node.js の fetch が行う(プロキシ経由は `NODE_USE_ENV_PROXY=1`)。

#### 各 CLI の呼び出し(43.2、43.4、43.5)
共通の環境変数(7.4、43.5、44.4): `PATH`・`HOME`(`DATA_DIR/agent/home`)・`LANG`。サーバに指定があれば `HTTPS_PROXY`・`HTTP_PROXY`・`NO_PROXY`・`https_proxy`・`http_proxy`・`no_proxy`・`SSL_CERT_FILE`・`NODE_EXTRA_CA_CERTS` をそのまま渡す(`PROXY_ENV_KEYS`。名前が決まっているため、それ以外のサーバの環境変数は渡さない)。以下は方式ごとの追加。API キーは OpenCode・Claude Code・Gemini CLI では使い捨てトークン(上の「API キーの中継」)、Codex では設定のキー(空(Ollama など)のときは `not-required`)を入れる

| 項目 | Codex(今のまま+OpenAI) | OpenCode | Claude Code | Gemini CLI |
|---|---|---|---|---|
| コマンド | `codexPath exec --json --ephemeral --skip-git-repo-check -s <sandbox> -C <runDir> -m <model> -o <last> -` | `opencodePath run "<固定の依頼文>" --format json -m qa/<model> --dir <runDir> --title knowledge-compass -f .prompt.md` | `claudePath -p --output-format stream-json --verbose --model <model> --settings <json> --setting-sources project --permission-mode dontAsk --allowedTools … --disallowedTools WebFetch WebSearch --add-dir <各ナレッジの実体> --no-session-persistence` | `geminiPath -p "" -o stream-json -m <model> --approval-mode yolo --skip-trust` |
| プロンプト | stdin | `<runDir>/.prompt.md` に書いて `-f` で添付(引数の長さの上限を避ける。**メッセージを先に置く**) | stdin | stdin |
| 接続先 | `config.toml`(下記) | `OPENCODE_CONFIG_CONTENT`(実行ごとの JSON。下記) | `ANTHROPIC_BASE_URL`=`serverRoot`、`ANTHROPIC_AUTH_TOKEN`=キー | `GOOGLE_GEMINI_BASE_URL`=`serverRoot`、`GEMINI_API_KEY`=キー |
| 設定の場所 | `CODEX_HOME` | `OPENCODE_CONFIG_DIR` + `XDG_*` | `CLAUDE_CONFIG_DIR` | `GEMINI_CLI_HOME`(中の `.gemini/`) |
| 外の通信の停止 | `check_for_update_on_startup=false`、`web_search="disabled"` | `autoupdate:false`・`share:"disabled"`、`OPENCODE_DISABLE_AUTOUPDATE=1`・`OPENCODE_DISABLE_MODELS_FETCH=1`、ウェブ取得の権限を `deny`、MCP なし | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`・`DISABLE_AUTOUPDATER=1`、`WebFetch`・`WebSearch` を拒否、`--setting-sources project`(利用者・ローカルの設定を読まない)、MCP なし | 設定で `general.enableAutoUpdate=false`・`privacy.usageStatisticsEnabled=false`・`telemetry.enabled=false`・`tools.exclude=[web_fetch, google_web_search]` |
| ホストの設定を読ませない | `CODEX_HOME`・`HOME` を専用に | `OPENCODE_DISABLE_EXTERNAL_SKILLS=1`・`OPENCODE_DISABLE_CLAUDE_CODE=1`(`~/.claude`・`~/.agents` を読まない) | `CLAUDE_CONFIG_DIR` を専用に、`user`・`local` の設定を読まない | `GEMINI_CLI_HOME` を専用に |
| コマンドの制限 | Codex のサンドボックス | なし(権限は `allow`) | なし(権限は許可リスト) | なし(`--approval-mode yolo`) |
- **設定の場所(実行ごと)**: `AgentWorkspace.sync(s)` が `DATA_DIR/agent/<方式>-home/` に、秘密を含まない設定のひな形(Claude の `settings.json`・Gemini の `.gemini/settings.json`)を書く。実行のたびに、それを `<runDir>/.agent-home/` へ写して `CLAUDE_CONFIG_DIR`・`GEMINI_CLI_HOME`・`OPENCODE_CONFIG_DIR`(と `XDG_DATA_HOME` など)に渡す。同時に動く実行が状態(DB・キャッシュ・認証の情報)を共有せず、試し実行も本番の設定の場所を変えない(43.9)。ひな形は設定から決まるため、試し実行は同じ関数で作り直す。Codex は今のまま共通の `codex-home`(試し実行は `trial-<uuid>-home`)
- **OpenCode の設定(実行ごと、`OPENCODE_CONFIG_CONTENT`)**: `{"autoupdate":false,"share":"disabled","provider":{"qa":{"npm":"@ai-sdk/openai-compatible","name":"qa","options":{"baseURL":<baseUrl>,"apiKey":"{env:QA_LLM_API_KEY}"},"models":{<model>:{"name":<model>}}}},"permission":{"edit":"allow","bash":"allow","webfetch":"deny"},"tools":{"webfetch":false,"websearch":false}}`。API キーは環境変数の参照で、設定の文字列に入れない。`--title` を付けて題名の LLM 呼び出しを出さない(確認済み)
- **Claude Code の許可**: `--allowedTools` に `Bash Read Glob Grep Write Edit` と、AI に渡す SKILL ごとの `Skill(<名前>)` を渡し、`--permission-mode dontAsk` で、それ以外(Claude Code 組み込みの SKILL を含む)は確認せず拒否する。`--add-dir` に各ナレッジの実体のパス(作業ディレクトリの `knowledge/<名前>` はリンクのため)と、添付・出力のディレクトリを渡す。モデルは `--model` のほか `ANTHROPIC_DEFAULT_HAIKU_MODEL`・`ANTHROPIC_DEFAULT_SONNET_MODEL`・`ANTHROPIC_DEFAULT_OPUS_MODEL`・`CLAUDE_CODE_SUBAGENT_MODEL` にも同じモデルを入れ、内部の補助の呼び出しも同じ接続先・モデルに向ける
- **Claude Code のサンドボックスは使わない(43.8)**: ひな形の `settings.json` は `{"permissions":{"deny":["WebFetch","WebSearch"]}}` だけにする。Claude Code にはサンドボックスの機能があるが、依存(bubblewrap・socat)の導入が要り、なければ警告だけで続行する(確認済み)。その確認・管理をこのシステムに持ち込まず、OpenCode・Gemini CLI と同じく OS では制限しない方式として、管理画面の注意(`admin-view` 22.3)だけで扱う
- **Codex(OpenAI)**(44.2): `llm.provider === 'openai'` のときの `config.toml` は、`model_provider = "qa"` と `[model_providers.qa]` の代わりに `model_provider = "openai"` と `openai_base_url = "<baseUrl>"` を書く(組み込みの OpenAI の接続先。思考の要約などが既定のまま使える)。API キーは `CODEX_API_KEY`(`codex exec` が読む。`OPENAI_API_KEY` は読まれない。確認済み)に入れ、`QA_LLM_API_KEY` は渡さない。それ以外の接続先種別は今のまま(`env_key = "QA_LLM_API_KEY"`)。ほかの `config.toml` の行(`approval_policy`・サンドボックス・`web_search`・追加 TOML)は変えない
- **配置**(43.4): `prepareRun(runDir, layout, runner)` が書く場所は、今の `.agents/skills`・`.github/skills`・構成の `skillsDir` と `AGENTS.md`・構成の指示ファイルに、方式の `RunnerInfo.skillsDir` と `RunnerInfo.instructions`(`CLAUDE.md`・`GEMINI.md`・`.opencode/skills` など)を加えたもの(同じ場所は 1 回だけ。置換後の内容。要件 31.6 を拡張)
- **出力の読み方(`parse`、確認した形は `fixtures/agent-cli/`)**:
  - OpenCode: `tool_use`(`part.tool==='bash'` の `part.state.input.command` → コマンド、`'write'`・`'edit'` → ファイルの進捗、`'skill'` の `part.state.input.name` → `skill`)、`reasoning`(`part.text` → 思考)、`text`(`part.text`。本文は最後の `step_start` 以降の `text` を連結)、`error` 型の行 → `error`
  - Claude Code: `assistant` の `message.content[]` の `thinking` → 思考、`tool_use`(`Bash` の `input.command` → コマンド、`Skill` の `input.skill` → `skill`、`Read` の `input.file_path` を `skillFromCommand` にかける、`Write`・`Edit` → ファイルの進捗)、`result`(`is_error` が `true` なら `error`、そうでなければ `result` を `final`)。`stream_event` などそのほかの行は読み飛ばす
  - Gemini CLI: `message`(`role==='assistant'` の `content` を連結。`delta: true`)、`tool_use`(`run_shell_command` の `parameters.command` → コマンド、`activate_skill` の `parameters.name` → `skill`、`write_file`・`replace` → ファイルの進捗)、`result`(`status` が `success` でなければ `error`)、`error` 型の行 → `error`
  - 知らない型・JSON でない行は無視する(CLI の更新で型が増えても壊さない)。CLI の本文が空で終わったときは「回答の本文がない」で失敗にする(43.7)

#### GitHub Copilot CLI(要件 45)
実機(`@github/copilot` 1.0.129)で確認した形。アダプタ `copilotCliAdapter`(`adapters/copilot-cli.ts`)を加え、`CliRunner`・`LlmProxy`・`prepareRun` の仕組みはそのまま使う(`viaProxy: true`)。

- **対応表**(45.1〜45.3): `RunnerInfo` は `id: 'copilot-cli'`、`label: 'GitHub Copilot CLI'`、`instructions: 'AGENTS.md'`、`skillsDir: '.github/skills'`(`prepareRun` が既に置く場所で、方式の追加の配置は増えない)、`osSandbox: false`、`pathKey: 'copilotPath'`、`configEnv: 'COPILOT_HOME'`。`providers` は上の表のとおり(OpenAI 互換の 3 つは Chat Completions、`openai` は Responses)。設定は `agentSchema.runner` に `'copilot-cli'` を、`copilotPath`(既定 `copilot`)を加える。`AGENT_RUNNER` の値にも加える(`env.ts` の `RUNNER_VALUES`)。`defaultSettings` の初期の接続先は Ollama
- **コマンド**: `copilotPath --output-format json --allow-tool shell --allow-tool write --no-ask-user --disable-builtin-mcps --disable-client-telemetry --no-auto-update --available-tools <シェル・ファイルの読み書き・検索・SKILL> --add-dir <各ナレッジの実体> --deny-tool 'write(<各ナレッジの実体>/**)'`(標準入力にプロンプト)。プロンプトは**標準入力**で渡す(`-p` を付けず、パイプの入力として非対話で動く。確認済み。引数の長さの上限を避ける)。モデルは環境変数 `COPILOT_MODEL`。`-p`・`--allow-all`・`--yolo` は使わない。`--allow-tool shell`・`--allow-tool write` で、シェルとファイル書き込みを確認なしにする。読み取りは作業ディレクトリと `--add-dir` の中(`knowledge/<名前>` はリンクのため、実体のパスを `--add-dir` に渡す)。URL は許可しない(`--allow-url` を付けない)ため、ウェブの取得は拒否される。モデルに見せるツールは `--available-tools` の許可リストだけ(CLI の更新で組み込みのツールが増えても使われない)。ナレッジの実体への書き込みは、`--deny-tool` でファイルの作成・編集ツールからは止める(実機で確認。シェルからの書き込みは止められず、OS のサンドボックスがないための既知の制限)。サブエージェントの発言・ツールは読み飛ばし、シェルのツール名は `bash`・`powershell` を同じに扱う。`AGENTS.md` は読ませる
- **接続先(BYOK、45.2・45.6)**: 環境変数 `COPILOT_PROVIDER_BASE_URL`=中継の `base`(`<origin>/internal/llm/base`。CLI が `/chat/completions`・`/responses` を足す。確認済み)、`COPILOT_PROVIDER_TYPE=openai`、`COPILOT_PROVIDER_WIRE_API`=`completions`(Chat Completions)または `responses`(OpenAI)、`COPILOT_PROVIDER_BEARER_TOKEN`=使い捨てトークン、`COPILOT_MODEL`=モデル、`COPILOT_OFFLINE=true`(GitHub への認証・接続・ウェブのツール・自動更新・テレメトリを止める。GitHub の認証は要らない)。本物のキー・接続先は CLI に渡さない
- **設定の場所(45.4)**: `COPILOT_HOME`=`<runDir>/.agent-home`(他の方式と同じ。`DATA_DIR/agent/copilot-cli-home/` のひな形を実行ごとに写す)。`HOME` は共通の専用の場所。`COPILOT_DISABLE_LOGIN_SHELL_ENV=1`(ログインシェルの設定を読まない)、`COPILOT_AUTO_UPDATE=false`。ひな形は `settings.json` に `{"disabledSkills":["customize-cloud-agent","github-pr-media","pr-stack"]}`(同梱の組み込みスキルを止める。実機の `copilot skill disable` が書く形。版によって組み込みの名前が増えても、`AGENTS.md` と、使えるスキルを登録済みの SKILL に限る指示で補う)
- **出力の読み方(`parse`、`--output-format json` の 1 行 1 JSON)**:
  - `tool.execution_start`(`toolName==='bash'` の `arguments.command` → コマンドの思考と `skillFromCommand` の `skill`、`'write'`・`'edit'` 系 → ファイルの進捗、`skill` ツールの引数の名前が登録済みなら `skill`、それ以外 → ツールの進捗)。`assistant.message`(`toolRequests` が空の `content` が回答の本文。`toolRequests` がある途中のメッセージの `content` は本文にしない)。`assistant.reasoning` があれば思考にする
  - `session.error`(`data.message` → `error`)。`ephemeral` の行(`*_delta`・`model.call_*` など)・知らない型・JSON でない行は無視する
  - 失敗: 接続先に届かないとき、終了コードは 1 で `session.error` が出る(確認済み)。本文が空なら「回答の本文がない」で失敗にする
- **サンドボックス(45.7)**: CLI 自身のサンドボックス(`--sandbox`、Linux は bubblewrap)は使わない。依存(`bwrap`)の導入が要り、管理をこのシステムに持ち込まない(Claude Code と同じ判断)。管理画面の注意(`admin-view` 22.3)は `osSandbox: false` の方式すべてに出るため、画面の変更は要らない
- **接続テスト・試し実行(45.8)**: `apiFormat('copilot-cli', provider)` の形式(Chat Completions または Responses)で `probe` する。試し実行は他の方式と同じく、方式の設定の場所の写しを使う
- **フロントエンド**: `AgentRunnerKind` と `RunnerInfo.pathKey`・`AgentSettings.copilotPath` の型に値を加えるだけ(方式の選択肢・使える接続先・注意は `runners` から描かれる)。実行ファイルのパスの欄も `pathKey` から描かれる
- **契約テスト**: `copilot` が入っている環境では、模擬 LLM(`fake-llm.js`)に BYOK でつなぎ、2 往復でアダプタが事象と本文を取り出せることを確かめる(他の方式と同じ。入っていなければ飛ばす)。実機の出力を `fixtures/agent-cli/copilot-cli.jsonl` に記録する
- **変更するファイル**: `runner-info.ts`・`settings.service.ts`・`env.ts`・`container.ts`・`adapters/copilot-cli.ts`(新規)・`models.ts`(frontend)・`deploy/knowledge-compass.env.example`・`docs/admin-guide.md`・`README.md`・`CHANGELOG.md`・テスト・テスト仕様書

#### original-agent(要件 48)
外部の CLI の代わりに、Knowledge Compass 本体が LLM をツール呼び出し(function calling)つきで繰り返し呼ぶ方式。3 段階で実装し、各段階で前の段階の動きを変えない。

**構成(新規ファイル)**
- `backend/src/services/agent/original-agent/original-agent-runner.ts` — `OriginalAgentRunner implements AgentRunner`。LLM の繰り返し・上限・進捗と思考の通知
- `backend/src/services/agent/original-agent/tools.ts` — ツールの定義(JSON Schema)と実装。`ToolContext`(`runDir`・`outputDir`・`skills`・`settings`・`signal`)を受ける
- `backend/src/services/agent/original-agent/script-runner.ts` — 第 3 段階。スクリプトの実行(`spawn`・上限・プロセスグループの停止)
- `direct-runner.ts` は削除する(`OriginalAgentRunner` が置き換える)。`LlmClient.chat` はそのまま(要約・ガードレールが使う)

**LlmClient の拡張(48.2、48.8)**
- `chatWithTools(ep, messages, tools, { signal, timeoutMs }): Promise<{ content: string; toolCalls: Array<{ id; name; arguments: string }>; reasoning?: string; finish: string }>` を加える。`POST <base>/chat/completions` に `{ model, messages, tools, stream: false }`。`ChatMessage` に `role: 'tool'`(`tool_call_id`)と、assistant の `tool_calls` を加える
- 思考の要約は、応答の `message.reasoning_content` または `message.reasoning`(vLLM・Ollama・DeepSeek 系)があれば取り出す
- HTTP エラー(ツールの指定を受け付けないサーバの 400 など)は、サーバのメッセージつきの `AgentError('このモデルはツール呼び出しに対応していない可能性があります: …')` にする。ツールを呼ばずに答えた場合は、普通の回答として受け入れる(モデルが不要と判断した場合。**48.8 の「指定を無視する」は、接続テストで確かめる**: 下の接続テスト)
- 接続テスト(48.7): `probe('chat-completions', ep, { tools: true })` を `original-agent` のときに使い、`tool_choice: 'required'` の指定で簡単なツール(`ping`)を呼ばせ、`tool_calls` が返らなければ「ツール呼び出しに対応していないようです」のエラーにする(`required` を受け付けないサーバでは、`auto` で 1 回やり直す)

**繰り返し(48.2、48.3、48.5、48.6)**
- 入力: `AgentRunInput`(今のまま。`audit?: (action: string, detail: object) => void` を加える。`ChatService` が監査ログへ書く関数を渡す)
- メッセージ: system = `AGENTS.md`(実行ディレクトリに置いた展開済みのもの)+ SKILL の一覧(`prepareRun` の `skills` の名前と説明)+ ツールの使い方の注記(「SKILL の手順にある `rg`・`sed`・`cat` などのコマンドは、検索・読み取りのツールで行う」)。user = `input.prompt`
- 繰り返し: `chatWithTools` → `toolCalls` があれば順に実行して `role: 'tool'` で結果を返す → なくなるまで。回数の上限 `MAX_TURNS = 24`、1 回のツールの結果は `MAX_TOOL_RESULT_CHARS = 20_000` で切り詰めて「(以降を省略)」を付ける。引数が JSON でない・ツール名が違う・必須の引数がない場合は、理由を `tool` の結果として返す(連続 3 回の誤りでエラー)
- 上限・時間: `MAX_TURNS` に達したら `tools` なしで「ここまでの内容で回答してください」と最後に 1 回呼ぶ。全体の時間は `llm.timeoutSec`(1 回の LLM の呼び出しの上限も同じ値)で、`signal`(中止)は呼び出し・ツールの実行に伝える
- 通知: ツールを呼ぶ前に `onProgress`(`search_knowledge` は「ナレッジを検索しています…」、`read_*` は「ファイルを読んでいます…」)、`onThought`(`reasoning` は応答の思考の要約、`command` は `search_knowledge("…")` のようなツールの呼び出しの 1 行)、登録済みの SKILL を `read_skill` したとき `onRoute(name)`
- 根拠の一覧: 他の方式と同じく、回答本文の Markdown リンクを `CitationService.linkify` が実在確認して作る(ランナーは本文をそのまま返す)

**ツール(第 1 段階、48.4)** — 引数は `additionalProperties: false`
| ツール | 引数 | 内容 |
|---|---|---|
| `read_skill` | `name`、`path?`(既定 `SKILL.md`) | 実行ディレクトリの `.agents/skills/<name>/<path>` を読む(`{{KNOWLEDGE_DIR<番号>}}` などは展開済み)。AI に渡した SKILL だけ。テキストのみ |
| `search_knowledge` | `q`、`kb`、`mode?`(`content`|`name`)、`regex?`、`dir?`、`caseSensitive?` | `SearchService.search`(ナレッジ画面と同じ Worker・上限)。結果は「パス:行番号: 行」の形で、ヒット数の上限(例 40 件)まで。打ち切ったら理由を添える |
| `read_file` | `kb`、`path`、`startLine?`、`endLine?` | `KnowledgeService.read('knowledge', '<kb>/<path>')`(隠しファイル・ナレッジ外を指すリンクは読めない)。`markdown`・`text` だけ(それ以外は「この形式は読めません」)。1 回に最大 400 行・20,000 文字。行番号を付けて返す |
| `list_files` | `kb`、`path?` | `KnowledgeService.list`。名前・種類・サイズ |
| `read_attachment` | `name` | `attachments/` の添付。テキスト系(`.txt`・`.md`・`.csv`・`.json`・`.log`・`.yaml`・`.xml`)だけ、先頭 20,000 文字まで |
- 読む範囲は、実行ディレクトリの `knowledge/<名前>`(登録されたナレッジ)・`attachments/`・`.agents/skills/` の中だけ。パスは `safe-path` の `isVisibleInside`・`realRoot` で確かめる(`..`・絶対パスは拒否)

**設定・方式の置き換え(48.1)**
- `runner-info.ts`: `'direct'` を `'original-agent'` に替え、`{ id: 'original-agent', label: 'original-agent', instructions: 'AGENTS.md', skillsDir: '.agents/skills', osSandbox: null, pathKey: null, configEnv: null, providers: ALL('chat-completions') }`(`prepareRun` の `.agents/skills` は既存の共通の置き場所)
- `settings.service.ts`: `agentSchema.runner` の列挙・`env.ts` の `RUNNER_VALUES` を `original-agent` に替える。`AGENT_RUNNER=direct` は `original-agent` に読み替える(警告なし)
- DB マイグレーション v17: `settings` の `agent.runner` が `direct` なら `original-agent` にする(`json_set`。他の値は変えない)
- フロントエンド: `AgentRunnerKind` を同様に替える。選択肢の文言は `runnerOptionLabel` に「CLI を使わない(`pathKey` が null で `skillsDir` がある)方式は `<label>(SKILL 使用・CLI 不要)`」を加える。`DirectRunner` を使う `container.ts` の登録を `OriginalAgentRunner` に替える

**第 2 段階: ファイル出力(48.9〜48.11)**
- 設定 `agent.fileOutput: boolean`(既定 `false`)。`original-agent` のときだけ意味を持つ。保存済みの設定にはない項目で、`get()` の既定値との合成で `false` になる(データの移行はしない)
- ツール(`fileOutput` が `true` のときだけ `tools` に入れる): `write_file { name, content }`(拡張子 `.md`・`.csv`・`.json`・`.txt`)、`create_excel { name, sheets: [{ name, rows: string[][] }] }`(`exceljs`。シートは最大 10、行は最大 10,000、セルは 5,000 文字)
- 書き先は `outputDir`(`<runsDir>/<uuid>/outputs`)だけ。名前は `sanitizeFileName`(既存)を通し、サブディレクトリ・`..`・隠しファイルは拒否する。1 ファイル 5 MB、1 回の回答で 10 ファイルまで。同じ名前は上書きではなく連番にする。回答への添付・保持日数は、これまでの `ChatService.collectOutputs`・`FileStore`(要件 10)がそのまま行う
- 無効のとき: ツールを渡さない。呼ばれた(未知のツール名)ときは、誤りとして返す

**第 3 段階: SKILL のスクリプトの実行(48.12〜48.16)**
- 設定 `agent.scripts: boolean`(既定 `false`)。ツール `run_script { skill, script, args?: string[] }`(`scripts` が `true` のときだけ渡す)
- 実行できるファイル: `<runDir>/.agents/skills/<skill>/` の下(`prepareRun` が管理者の登録内容から写した、その実行専用の写し)の通常のファイルで、`fs.realpath` が、その SKILL のディレクトリの中にあるもの(リンクで外を指していれば拒否)。登録済みの SKILL の原本は書き換えられない。拡張子→インタプリタ: `.py`→`python3`、`.sh`→`bash`、`.js`・`.mjs`→`process.execPath`(Node.js)。それ以外は拒否。`skill` は AI に渡した SKILL だけ
- 起動: `spawn(interpreter, [realpath, ...args], { cwd: runDir, shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env })`。`args` は文字列の配列で、最大 20 個・各 1,000 文字・NUL を含まない。`env` は `PATH`・`LANG`・`HOME=<runDir>/.agent-home`・`TMPDIR=<runDir>/.agent-home/tmp` と `PROXY_ENV_KEYS`(プロキシ・証明書)だけ。`fileOutput` が `true` のときだけ `ORIGINAL_AGENT_OUTPUT_DIR=<outputDir>` を加える。API キー・JWT の秘密鍵・サーバの環境変数は渡さない
- 上限: 実行時間 60 秒(`llm.timeoutSec` を超えない)、標準出力・標準エラーの合計 100 KB(超えたら止めて「(以降を省略)」)、1 回の回答で 20 回、同時 1 本。時間切れ・中止・上限のときは、プロセスグループ(`process.kill(-pid, 'SIGKILL')`)を止めて、その旨を結果として返す。結果は `exit code`・標準出力・標準エラー
- 隔離しない(48.15): OS のサンドボックスは使わない。`fileOutput` が `false` でも、スクリプトが Knowledge Compass と同じ権限で書ける場所は制限されない(ドキュメントに明記し、管理画面で有効にするときに注意を出す)。`ORIGINAL_AGENT_OUTPUT_DIR` は、出力先を知らせるだけ
- 記録(48.16): `onThought({ kind: 'command', text: 'run_script <skill>/<script> <args>' })` と `input.audit?.('script_run', { skill, script, args, exitCode, durationMs })`。`ChatService` は `audit` に `repos.audit.log(user.id, action, { sessionId, … })` を渡す(試し実行・評価は省略できる)

**画面(admin-view 23)**: `admin-settings.component.html` の「エージェント」の区分に、`f.agent.runner === 'original-agent'` のときだけ、「ファイル出力」(第 2 段階)と「SKILL のスクリプトの実行」(第 3 段階)のチェックボックスと説明・注意を出す(モック `admin-view/mockups/builtin-agent.html`)。`osSandbox === false` の注意(CLI 用)は出さない

**テスト**: `original-agent-runner.test.ts`(模擬の LLM で、ツールの繰り返し・上限・形式の誤り・思考・中止・API エラー)、`original-agent-tools.test.ts`(各ツールの読み取り範囲・パスの検査・上限)、第 2・3 段階で `original-agent-output.test.ts`・`original-agent-script.test.ts`(外を指すリンク・拡張子・環境変数・時間切れとプロセスグループの停止)、`env-db.test.ts`(v17)、`settings.test.ts`(`direct` の読み替え・既定値)、フロントの `admin.spec.ts`、E2E(模擬のツール呼び出し LLM で、質問から回答・根拠・ファイル出力・スクリプトの実行まで)。バックエンドのカバレッジは 100% を保つ
- 模擬 LLM: `fake-llm.js` に `tools` つきの要求へ `tool_calls` を返す経路を加える(質問ごとの台本)

**変更するファイル**: 上の新規ファイル、`runner-info.ts`・`settings.service.ts`・`env.ts`・`container.ts`・`llm-client.ts`・`agent-runner.ts`(`audit`)・`chat.service.ts`・`db/database.ts`、`frontend/src/app/core/models.ts`・`admin-settings.component.{ts,html}`、テスト一式、`docs/admin-guide.md`・`README.md`・`CHANGELOG.md`・`deploy/knowledge-compass.env.example`・テスト仕様書

#### vLLM・llama.cpp の接続先(要件 47)
接続先種別を 2 つ加えるだけで、アダプタ・中継・ワークスペースは変えない(接続先種別を名前以外で見ている箇所は `openai` の確認だけで、`ollama`・`litellm` と同じ扱いになる)。

- **型**(47.1): `LlmProvider` に `'vllm'`・`'llamacpp'` を加える(バックエンドの `settings.service.ts`・`runner-info.ts`、フロントエンドの `models.ts`)。`llmSchema.provider` の `z.enum` にも加える。保存済みの設定には新しい値がないので、データの移行はしない(47.6)
- **既定のベース URL**(47.1): `DEFAULT_BASE_URLS` に `vllm: 'http://127.0.0.1:8000/v1'`、`llamacpp: 'http://127.0.0.1:8080/v1'`。API キーは `ollama` と同じく任意(空でも保存できる。`openai` だけ必須のまま)
- **対応表**(47.2): `ALL(format)` を新しい 2 つにも付ける。Codex・OpenCode・direct・mock は今の形式のまま、Claude Code は `{ ollama, litellm, vllm, llamacpp }` を `anthropic-messages`、Copilot CLI は `{ ollama, litellm, vllm, llamacpp, 'openai-compatible' }` を `chat-completions`(`openai` だけ `responses`)、Gemini CLI は変えない(`litellm` のみ)。表は上の「型と対応表」
- **中継・環境変数**(47.3): `viaProxy` の CLI には、これまでどおり `LlmProxy.issue(format, { baseUrl, apiKey })` で、選んだ形式の中継 URL と使い捨てトークンを渡す。使い捨てトークンは、本物のキーが空でも常に発行して渡す(`QA_LLM_API_KEY` などが空にならない。Ollama と同じ)。サーバの `--api-key` を使うときだけ、中継が本物のキーを `Authorization` に差し替える。パスの許可リスト・ループバックだけの待ち受けは、接続先種別によらない
- **接続テスト**(47.4): `apiFormat(runner, provider)` の形式の `LlmClient.probe` をそのまま使う。モデル一覧は `GET <ベース URL>/models`(vLLM・llama.cpp とも OpenAI 互換の応答を返す)
- **確認の範囲**: vLLM の `/v1/responses`・`/v1/messages`、llama.cpp の `/v1/messages` は公式のドキュメントにある。llama.cpp の `/v1/responses` は、ドキュメントと issue の記述が食い違うので、版による(管理ガイドに「新しい版が必要」と書く。47.5)。実サーバは今回の環境に入れない(閉域・大きなモデルが要る)ため、模擬サーバ(`fake-llm.js`)と、`probe` の単体テストで、形式ごとの経路を確かめる。実サーバでの確認は、管理者の環境で接続テストを押して行う
- **画面**(admin-view 22.10): `PROVIDER_DEFAULTS`・`PROVIDER_LABELS`(選択肢の並び: Ollama・LiteLLM・vLLM・llama.cpp・OpenAI 互換・OpenAI)に 2 つを加える。API 形式の表示・使えない組み合わせのエラー・ベース URL の自動入力は、既存の処理(`RunnerInfo.providers` を見る)で動く
- **ドキュメント**(47.5): `docs/admin-guide.md` の組み合わせの表に列を加え、vLLM(`vllm serve <model> --api-key …`)・llama.cpp(`llama-server -m <model> --jinja --port 8080`)の起動の例と注意を書く。README の接続先の一覧・`CHANGELOG.md`・`deploy/knowledge-compass.env.example` を直す
- **テスト**: `runner-info.test.ts`(新しい 2 つの組み合わせ)、`settings.test.ts`・`api-knowledge-admin.test.ts`(既定のベース URL・検証・使えない組み合わせのエラー)、`cli-runners.test.ts`(Claude Code・Codex・OpenCode で `vllm`・`llamacpp` の経路)、`admin.spec.ts`(選択肢と自動入力)、E2E `agent-runner.spec.ts`(選択肢・API 形式の表示・Gemini CLI で使えないエラー)
- **変更するファイル**: `runner-info.ts`・`settings.service.ts`、`frontend/src/app/core/models.ts`・`admin-settings.component.ts`、テスト一式、`docs/admin-guide.md`・`README.md`・`CHANGELOG.md`・`deploy/knowledge-compass.env.example`・テスト仕様書

#### 接続テスト(43.10)
- `LlmClient.probe(format, ep)` を加える。形式ごとの要求: `responses` は `POST <base>/responses`(`{model, input:'OK', max_output_tokens:16}`)、`chat-completions` は今の `chat`、`anthropic-messages` は `POST <root>/v1/messages`(`x-api-key` と `Authorization: Bearer`、`anthropic-version: 2023-06-01`、`{model, max_tokens:16, messages}`)、`gemini` は `POST <root>/v1beta/models/<model>:generateContent`(`x-goog-api-key`、`{contents, generationConfig:{maxOutputTokens:16}}`)。応答の形が違えば「応答形式が不正です」。`/settings/test` の `llm` は、保存済みの設定の `apiFormat(runner, provider)` と既定のモデルで `probe` し、`接続成功(<形式の名前>・モデル <モデル>)` を返す。使えない組み合わせは `ok:false` とその理由
- モデル一覧の取得(`GET /api/admin/llm/models`、`GET <ベース URL>/models`)は今のまま(LiteLLM・Ollama・OpenAI は OpenAI 互換の一覧を返す)

#### 管理 API とシステム情報
- `GET /api/admin/settings` の応答に `runners: RunnerInfo[]` を加える(画面が方式ごとの表示・使える接続先を、バックエンドの対応表からそのまま描くため。`admin-view` 22)。`PUT` の検証の誤りは `details[].path` に `llm.provider`・`llm.apiKey`
- `GET /api/admin/system` の `codexHome` に代えて `configHome: { name: string; path: string } | null`(選んだ方式の `RunnerInfo.configEnv` と、その `DATA_DIR/agent/<方式>-home`。direct・mock は null)を返す(`admin-view` 22.9)。`pathMasks` は選んだ方式の設定の場所を、Codex は今のまま `$CODEX_HOME`、ほかは `$<configEnv>` に置き換える(23.4)
- `AgentRunInput.codexHome` は `configHome?: string`(Codex の試し実行の `CODEX_HOME`)に名前を変える

#### セキュリティ(43.5、43.8、44)
- 環境変数は上の許可リスト以外を渡さない(JWT 秘密鍵・`DATA_DIR` の秘密を渡さない。7.4)。プロキシの指定に認証情報があれば、それは管理者がサーバに置いたもの。実行ディレクトリにも設定にも書き写さない
- OpenCode・Claude Code・Gemini CLI は OS のサンドボックスを使わない(43.8)。ガードレール(推論前)・AGENTS.md の禁止・各 CLI の権限の設定(OpenCode の `allow`、Claude Code の許可リスト、Gemini の `yolo`)だけが残るため、画面の注意と管理者ガイドで、専用の OS ユーザー・コンテナ(ナレッジとデータ以外を読めない権限)での実行を求める。Claude Code の `Skill(<名前>)` の許可は、AI が登録外の SKILL を呼ばないための多重の防御
- API キーは設定のファイル・コマンドの引数・実行ディレクトリに書かない(Codex の `config.toml`、OpenCode の `OPENCODE_CONFIG_CONTENT`、Claude Code・Gemini の設定のひな形には環境変数の名前も値も書かない)
- ログ・思考の過程・エラーに環境変数を出さない。標準エラーの末尾はこれまでどおりエラーの理由にだけ使う

#### 変更するファイル
- `backend/src/services/agent/runner-info.ts`(新規)— `RunnerInfo` の対応表、`apiFormat`・`compatibleProviders`・`serverRoot`
- `backend/src/services/agent/cli-runner.ts`(新規)— `CliRunner`(今の `CodexRunner.run` の共通部分)、`CliAdapter`・`CliEvent`、`PROXY_ENV_KEYS`、共通の環境変数
- `backend/src/services/agent/adapters/{codex,opencode,claude-code,gemini-cli}.ts`(新規)— 各アダプタ。`codex-runner.ts` は `CliRunner` を継承する薄いクラスにする
- `backend/src/services/agent/agent-workspace.ts` — 設定のひな形(Claude・Gemini)の書き出しと実行ごとの写し、`prepareRun`・`prepareTrialRun` の方式別の配置、`buildConfigToml` の OpenAI、`pathMasks`
- `backend/src/services/agent/agent-runner.ts` — `configHome`
- `backend/src/db/database.ts` — マイグレーション v16(`settings` の `llm.provider` の `openai` → `openai-compatible`)
- `backend/src/services/settings.service.ts` — `agent.runner`・`opencodePath`・`claudePath`・`geminiPath`、`llm.provider`(`openai-compatible` と `openai`)・`wireApi`、導出と `update()` の検証、`defaultSettings`
- `backend/src/services/llm-client.ts` — `probe`
- `backend/src/config/env.ts` — `AGENT_RUNNER` の値、`EnvConfig.defaultRunner`
- `backend/src/container.ts` — 4 つの CLI の `CliRunner` を `runners` に登録
- `backend/src/routes/admin.routes.ts` — `runners`・`configHome`・`/settings/test`
- `deploy/knowledge-compass.env.example`・`docs/admin-guide.md`・`README.md`・`CHANGELOG.md` — 方式ごとの導入(各 CLI のインストール、OpenCode・Claude Code・Gemini CLI は OS のサンドボックスを使わないため専用 OS ユーザー・コンテナで動かすこと、接続先種別 `openai-compatible` への移行と更新前の DB のバックアップ、`NO_PROXY` に社内の接続先を含めること、OpenCode は Responses API 専用のモデルが使えないこと)


## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1〜1.8 | 認証とアクセス制御 | AuthService(backend), auth.routes, middleware/auth, UserRepository |
| 2.1〜2.8 | アカウント管理の規則 | UserRepository, admin.routes |
| 3.1〜3.6 | セッションと会話履歴の保存 | SessionRepository, MessageRepository, sessions.routes |
| 3.7 | 回答にかかった時間 | ChatService.execute(開始時刻), MessageRepository(`duration_ms`) |
| 26.1〜26.9 | 回答へのフィードバック | FeedbackRepository, sessions.routes(`/messages/:messageId/feedback`), ChatService.listMessages(`feedback`), admin.routes(`/feedback`) |
| 27.1〜27.8 | フィードバックからの改善案 | ImprovementService, ProposalGenerator(LLM / Mock), admin.routes(`/feedback/proposals`) |
| 25.1〜25.4 | セッションのピン留め | sessions.routes(`pinned`), SessionRepository(`pinned_at`・`setPinned`・一覧の順) |
| 29.1〜29.8 | 利用状況の統計 | AnswerStatsRepository(`answer_stats`), ChatService(記録), StatsService, admin.routes(`/stats`) |
| 31.1〜31.6 | AGENT 設定のファイルの構成と操作 | settings(`agent.configLayout`)、agent-layout(`toLayoutPath` / `fromLayoutPath`)、AgentWorkspace(renameSkill / renameSkillPath / prepareRun)、admin.routes(`/agent-config`)、AgentHistoryService(構成のパス) |
| 30.1〜30.10 | AGENT 設定の版の管理 | AgentHistoryService(`agent_versions` / `agent_blobs`), AgentHistoryRepository, AgentWorkspace(readConfigFiles / writeConfigFiles), admin.routes(`/agent-history`), index.ts(起動時の記録) |
| 28.1〜28.7 | 質問履歴の検索 | sessions.routes(`/search`), searchHistory(services/history-search), MessageRepository.searchQuestions, SessionRepository.searchTitles |
| 24.1〜24.6 | 対象システムの指定 | sessions.routes(`system`), validateSystem / resolveSystem, SessionRepository(`system`), ChatService(質問の `system`), renderPrompt(指定の節), ContextBuilder(履歴に添える), MessageRepository(`system`) |
| 23.1〜23.5 | 思考の過程 | CodexRunner / MockRunner(onThought), ThoughtCollector, ChatService(SSE `thought`、保存), MessageRepository(`thoughts`), ContextBuilder / Summarizer(含めない) |
| 4.1〜4.6 | 履歴を踏まえた質問応答 | ChatService, ContextBuilder, AgentRunner, SSE |
| 5.1〜5.6 | 会話履歴の圧縮 | ContextBuilder, Summarizer |
| 6.1〜6.7 | ガードレール | GuardrailService, AuditRepository, CodexRunner(sandbox) |
| 7.1〜7.7 | AI エージェント実行基盤 | AgentWorkspace, CodexRunner, OriginalAgentRunner, Semaphore(全体共通、`llm.maxConcurrent`) |
| 8.1〜8.6 | 画面共通の枠とアクセス制御 | App(app.ts / app.html), authGuard, adminGuard, authInterceptor, AuthService(frontend) |
| 8.7 | DESIGN.md のトークンと規則 | `styles.css`, MermaidService(`MERMAID_THEME`) |
| 8.8 | 線のアイコン | IconComponent(lucide) |
| 8.9 | ブランドの印 | App(`.brand-mark`), `public/favicon.svg`, `index.html` |
| 8.10 | フォーカス表示・動きを減らす | `styles.css`(`:focus-visible`、`prefers-reduced-motion`) |
| 9.1〜9.5 | Markdown の表示 | MarkdownComponent, MermaidService |
| 9.6 | 根拠リンク・ナレッジ内の相対リンクの章付きリンク | MarkdownComponent, CitationService |
| 9.8, 9.9 | コードブロックの色分けと失敗時の表示 | MarkdownComponent, HighlightService |
| 9.7 | 外部リンクは別タブ | MarkdownComponent |
| 10.1〜10.5 | ファイル添付と生成ファイル | FileStore, files.routes, ChatService |
| 11.1〜11.4 | 一時ファイルの期限削除 | FileStore.cleanup, cleanup job, SettingsService |
| 12.1, 12.2, 12.6, 12.7 | 相対パスの Markdown リンクの解決、ナレッジ外の解除、エンコード、互換形式 | CitationService |
| 12.3, 12.4 | 原本の対応付け(種類を問わないフロントマター、Excel だけの推定、Excel だけの sheet) | KnowledgeService.findOriginalRef |
| 12.5 | 根拠の書き方の指示 | AgentWorkspace(既定 AGENTS.md・サンプル SKILL) |
| 13.1, 13.2 | ナレッジのツリーと種類別データ(表示形式付き) | KnowledgeService, knowledge.routes, text-format |
| 19.1〜19.4, 19.6 | 表示形式の既定・規則・内容による判定、一覧と表示での適用 | text-format(formatOf), KnowledgeService |
| 19.5 | 規則の検証 | SettingsService(`app.formatRules`) |
| 19.7 | 種類・プレビュー可否は表示名(リンクならリンクの名前)の拡張子で判定 | text-format(classifyFile), KnowledgeService(logicalRel, isPreviewableExcel), office-check(checkOffice) |
| 20.1, 20.2 | HTML の表示用配信(相対パスの資源、スクリプト・外部通信の停止、Cookie・画面の保護) | knowledge.routes(html), helmet(`frame-src 'self'`) |
| 20.3, 20.5 | Word・PowerPoint の種類判定と表示前の確認 | KnowledgeService, office-check |
| 20.4, 20.6 | 外部メディアの遮断・リンクの制限・遅延ロード | OfficeViewComponent |
| 13.3 | Excel の表示用データ | ExcelService.readWorkbook |
| 13.4 | 元データのダウンロード | knowledge.routes(raw) |
| 14.1〜14.8 | 管理設定の検証と反映 | SettingsService, AgentWorkspace, admin.routes |
| 14.9, 14.10 | 接続先のモデル一覧 | LlmClient.listModels, admin.routes(`GET /api/admin/llm/models`) |
| 15.1〜15.5 | セキュリティ | safe-path, csrf middleware, helmet, env |
| 15.6 | Excel 内の画像の権限 | knowledge.routes(excel-image, requireUser + safe-path), ExcelService.readImage |
| 16.1〜16.3 | 品質とライセンス | テスト一式, check-licenses |
| 18.1〜18.4 | 経路の保存と検証、確認 | RouteService, ChatService, MessageRepository, AgentWorkspace(既定 AGENTS.md) |
| 18.5 | 選択肢を次の質問として扱う | ChatService(通常の質問として処理) |
| 18.6 | 経路の途中通知 | CodexRunner(onRoute), ChatService(SSE `route`) |
| 18.7 | テキストとして扱う | RouteService(長さ制限), REST の JSON |
| 18.8 | 案内できるシステムの提供 | SettingsService(`app.systems`), `GET /api/config` |
| 21.1〜21.3, 21.5 | ファイル名・全文検索、ディレクトリの絞り込み | knowledge.routes(search), SearchService, search-core(walk / matchName / matchLines) |
| 21.4, 21.6 | 照合方法の選択と入力の誤り | SearchService.compile, knowledge.routes(zod) |
| 21.7, 21.8 | 件数・時間・サイズの上限 | search-core(`SEARCH_LIMITS`), SearchService(hardTimeMs) |
| 21.9 | 他の処理を止めない・同時実行数 | SearchService(worker_threads, maxConcurrent) |
| 21.10 | パス順・テキストとして返す | search-core(walk の順序), REST の JSON |
| 22.1〜22.3 | 環境変数での登録と起動時の検証 | config/env.ts(parseKnowledgeDirs), KnowledgeBases |
| 22.4 | 作業ディレクトリへの配置 | AgentWorkspace.prepareRun |
| 22.5 | ナレッジごとの提供と検索 | KnowledgeBases.resolve / get, KnowledgeService, knowledge.routes, SearchService(`kb`), search-core(dirMatches) |
| 22.6, 22.7 | 根拠と原本の対応付け | CitationService, KnowledgeService.findOriginal |
| 22.8〜22.10 | ナレッジの場所(knowledge/<名前>/) | AgentWorkspace(renderPlaceholders, skillKnowledge, prepareRun, listSkills) |
| 22.11 | ナレッジの一覧 | AgentWorkspace(knowledgeList, 既定 AGENTS.md) |
| 22.12 | 画面への提供 | admin.routes(system, agents-md), app.ts(/api/config) |
| 33.1〜33.4 | AI に渡る内容のプレビュー | AgentWorkspace.preview, admin.routes(agent-config/preview) |
| 34.1〜34.6 | AGENT 設定の点検 | agent-lint(lintConfigFile), AgentWorkspace.lint, admin.routes(agent-config/lint) |
| 35.1〜35.5 | AGENT 設定の版ごとの評価 | AnswerStatsRepository(`agent_version`), FeedbackRepository(`agent_version`), ChatService(記録), FeedbackService, AgentHistoryService.latestId, StatsService(versions), admin.routes(`/stats`) |
| 36.1〜36.7 | 確認用の質問集 | EvalService, EvalRepository(`eval_cases`・`eval_runs`・`eval_results`), judgeEval, AgentTrialService.execute, admin.routes(`/eval/*`) |
| 37.1〜37.4 | 任意の 2 つの版の比較 | AgentHistoryService.compare / compareFile, agent-config.routes(`/agent-history/compare*`) |
| 38.1〜38.8 | AGENT 設定の変更のまとめての保存と版へのメモ | AgentWorkspace(planConfigChanges・writeConfigFiles), commitAction, AgentHistoryRepository(add の note・setNote), AgentHistoryService.record / setNote / list, StatsService(versions の note), AgentTrialService(changes), agent-config.routes(`/agent-config/commit`・`/agent-history/:id/note`・`/agent-config/trial`) |
| 43.1〜43.3 | エージェント方式と接続先の組み合わせ | runner-info(`apiFormat`・`compatibleProviders`), SettingsService(`agent.runner`・`llm.provider`・`wireApi` の導出・`update()` の検証), env(`AGENT_RUNNER`), admin.routes(`runners`) |
| 43.2、43.5、43.6、43.7 | CLI の起動・環境・出力の読み取り・エラー | CliRunner, adapters(codex・opencode・claude-code・gemini-cli), PROXY_ENV_KEYS |
| 43.4、43.9 | 指示ファイル・SKILL の配置、実行ごとの設定の場所、試し実行 | AgentWorkspace(`prepareRun`・`prepareTrialRun`・`sync`・`pathMasks`), AgentTrialService |
| 43.8 | OS のサンドボックスを使わない方式の扱い | RunnerInfo.osSandbox(画面の注意の元), docs/admin-guide.md |
| 43.10 | 接続テスト | LlmClient.probe, admin.routes(`/settings/test`) |
| 48.1〜48.16 | original-agent | OriginalAgentRunner(ツールの繰り返し), OriginalAgentTools(各ツール), LlmClient.chatWithTools, SearchService・KnowledgeService(再利用), AgentWorkspace.prepareRun, SettingsService(`agent.fileOutput`・`agent.scripts`), DB マイグレーション v17, ChatService(`audit`) |
| 47.1〜47.6 | vLLM・llama.cpp の接続先 | runner-info(`ALL` と各方式の `providers`), SettingsService(`DEFAULT_BASE_URLS`・`llm.provider`), LlmProxy(既存のまま), docs/admin-guide |
| 45.1〜45.8 | GitHub Copilot CLI | copilot-cli アダプタ, runner-info, SettingsService(`copilotPath`), env(`AGENT_RUNNER`), CliRunner・LlmProxy(中継), AgentWorkspace(ひな形・`prepareRun`) |
| 44.1〜44.3、44.6 | OpenAI の API の接続先種別 | SettingsService(`openai`・API キーの検証), AgentWorkspace.buildConfigToml(組み込みの `openai`), codex アダプタ(`CODEX_API_KEY`) |
| 44.4 | プロキシ・証明書の環境変数 | PROXY_ENV_KEYS(cli-runner) |
| 44.5 | 保存済みの「OpenAI 互換」の扱い | DB マイグレーション v16(`llm.provider` の `openai` → `openai-compatible`), SettingsService(読み込みで読み替えない) |
| 42.1, 42.2, 42.6 | PDF の種類判定と表示前の確認・検索での扱い | text-format(`EXT_KIND`), KnowledgeService, office-check(`checkPdf`) |
| 42.3〜42.5 | PDF の描画の制限・遅延ロード・CSP | PdfViewComponent(knowledge-view), angular.json(assets) |
| 41.1〜41.7 | サブパスでの公開 | EnvConfig(`basePath`), app.ts(`root` ルーターを `basePath` につなぐ・index.html の `<base>`), cookiePath(auth.routes・csrf), frontend core/base-path(basePath・appUrl)・basePathInterceptor・MarkdownComponent・HtmlView・AdminService・ChatService |
| 40.1〜40.8 | 改善案の自動作成 | AutoProposalService(tick・run・list・get・startScheduler), ImprovementService.propose, FeedbackRepository(listOpenIds・statusOf), SettingsService(`improvement`), DB v15 `improvement_proposals`, admin.routes(`/feedback/auto-proposals`) |
| 39.1〜39.6 | SKILL の zip での取り込みと書き出し | skill-archive(exportSkills・readSkillArchive), AgentWorkspace.readConfigFiles, agent-config.routes(`/agent-config/export`・`/agent-config/import`) |
| 32.1〜32.7 | AGENT 設定の試し実行 | AgentTrialService, AgentWorkspace.prepareTrialRun, CodexRunner(`codexHome`), admin.routes(agent-config/trial) |
| 14.11、14.12 | AGENTS.md の自動生成 | AgentWorkspace.generateAgentsMd, buildAgentsMd, admin.routes(agents-md/generated) |
| 17.1〜17.5 | モデル選択の規則 | SettingsService.availableModels/validateModel/resolveModel, sessions.routes, GET /api/models |

## Components and Interfaces

### Backend Services

#### safe-path
```typescript
/** root 配下の相対パスを実パスへ解決。違反時は PathError(400/404) */
function resolveWithin(root: string, relPath: string, opts?: { mustExist?: boolean }): string;
```
- 拒否: 絶対パス、NUL、`..`、`.` で始まるセグメント、realpath が root 外(シンボリックリンク脱出)、realpath の root からのパスに `.` で始まるセグメントがある
  (隠しディレクトリ・隠しファイルを指すリンク。`isVisibleInside`。ツリーの一覧・検索の走査も同じ判定で除く)

#### SettingsService
```typescript
interface AppSettings {
  llm: { provider: 'ollama' | 'litellm' | 'vllm' | 'llamacpp' | 'openai-compatible' /* OpenAI 互換 */ | 'openai' /* OpenAI の API(要件 44) */; baseUrl: string; apiKey: string; model: string /* デフォルト */; models: string[] /* 追加の選択可能モデル */;
         wireApi: 'responses' | 'chat-completions' | 'anthropic-messages' | 'gemini' /* 実行方式と接続先種別から導出 */; maxConcurrent: number /* 全体 1-64 */; timeoutSec: number /* 10-3600 */ };
  lightModel: { provider: /* llm.provider と同じ種別 */ AppSettings['llm']['provider']; baseUrl: string; apiKey: string; embeddingModel: string; summaryModel: string };
  agent: { runner: 'codex' | 'opencode' | 'claude-code' | 'gemini-cli' | 'direct' | 'mock'; configLayout: AgentConfigLayout;
           codexPath: string; opencodePath: string; claudePath: string; geminiPath: string;     // 要件 43
           sandbox: 'read-only' | 'workspace-write' /* Codex のみ */; extraConfigToml: string /* Codex のみ */ };
  history: { compressThreshold: number; keepRecent: number; maxSummaryChars: number; maxCharsPerMessage: number };
  guardrail: { enabled: boolean; maxQuestionChars: number; blockedPatterns: string[]; useEmbedding: boolean;
               blockedExamples: string[]; similarityThreshold: number; failMode: 'open' | 'closed'; blockMessage: string };
  files: { retentionDays: number; maxUploadMb: number; allowedExtensions: string[]; cleanupIntervalMin: number };
  app: {
    title: string; welcomeMessage: string; systems: string[] /* 案内できるシステム 0-20 件、各 1-40 文字、重複なし */;
    formatRules: FormatRule[]; // 表示形式の規則 0-100 件(上から評価)
  };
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
interface AgentRunInput { prompt: string; model: string /* セッションのモデル(resolveModel 済み) */; runDir: string; outputDir: string; attachments: { name: string; path: string }[];
  signal: AbortSignal; onProgress(text: string): void; onRoute?(agent: string): void /* 18.6 */ }
interface AgentRunner { run(input: AgentRunInput): Promise<{ text: string }> }
```
- **CliRunner / CodexRunner**: `codex exec --json --ephemeral --skip-git-repo-check -s <sandbox> -C <runDir> -o <last.txt> -`
  にプロンプトを stdin で渡す。環境変数は `PATH, HOME, CODEX_HOME, LANG, QA_LLM_API_KEY`(OpenAI の API のときは `CODEX_API_KEY`)と、サーバに指定があるプロキシ・証明書の変数のみ。OpenCode・Claude Code・Gemini CLI は同じ `CliRunner` にアダプタを差し替えて動かす(「Codex 以外のエージェント CLI と OpenAI」の節)。
  `runDir` には AGENTS.md・`.agents/skills`・`.github/skills` を複製し、`attachments/`・`outputs/` を用意
- **OriginalAgentRunner**: OpenAI 互換 `/chat/completions` をツールつきで繰り返し呼ぶ(要件 48。SKILL・ナレッジの検索と読み取りをツールで使う)
- **MockRunner**: 決定的応答(E2E 用)。根拠パス・mermaid・出力ファイル生成を模擬。質問に「どちら」を含むと確認、それ以外は経路付きの回答を返し、`onRoute` も呼ぶ

#### AgentWorkspace
- 保持: `DATA_DIR/agent/AGENTS.md`, `DATA_DIR/agent/skills/<name>/**`(Copilot 互換 `.github/skills/<name>/SKILL.md` と同構成)
- 生成: `DATA_DIR/agent/codex-home/config.toml`(model_provider, approval_policy="never", sandbox, web_search 無効, extra TOML)、
  `codex-home/skills/` へ同期
- AGENTS.md 中の `{{OUTPUT_DIR}}`, `{{SYSTEMS}}`(案内できるシステムを読点区切り。未設定は「(未設定)」)を実行時に置換
- 既定 AGENTS.md に「経路と確認の書き方」の節を加える(上記の JSON 形式、決めきれないときは確認を返すこと)。保存済みの AGENTS.md は書き換えない
- **自動生成**(14.11、14.12): `generateAgentsMd(systems: string[]): string` が、`listSkills()` のスキルと、登録されたナレッジ・システムから
  `buildAgentsMd`(`agents-md-template.ts`、純粋関数)で組み立てる。保存はしない(保存は既存の `setAgentsMd` と同じ検証を通る)
  ```typescript
  interface AgentsMdInput {
    knowledge: { index: number; name: string }[];  // 登録順
    skills: { name: string; description: string; knowledge: SkillKnowledgeRef[]; allKnowledge: boolean }[]; // 名前順
    systems: string[];
  }
  buildAgentsMd(input: AgentsMdInput): string;
  ```
  - 節は既定の AGENTS.md と同じ(守るルール・回答の書き方・ファイルの扱い・経路と確認の書き方)。守るルールの後に「スキルの選び方」の節を加え、
    スキルごとに `` - `名前`: 説明(調べるナレッジ: `{{KNOWLEDGE_DIR2}}`(system2)) `` を 1 行で書く(プレースホルダのないスキルは、`{{KNOWLEDGE_LIST}}` でどのナレッジの参照するスキルにも数えないため「指定なし」)。スキルがなければ「使えるスキルがありません。SKILL タブで作成してください」
  - ナレッジの一覧は `{{KNOWLEDGE_LIST}}`、システムは `{{SYSTEMS}}` のまま書き、実行時に最新の値へ置き換わるようにする
  - 根拠のリンクの例は最初のナレッジの `knowledge/<名前>/` で書く(例 `[運用手順.md](knowledge/system1/運用手順.md)`)
  - 経路の例の `system` は最初のシステム(なければ `system1`)、`agent` は最初のスキル(なければ `knowledge-search`)。確認の例は、システムが 2 件以上なら最初の 2 件と「どちらも調べる」、1 件ならそのシステムの環境(本番・開発)を確かめる例、0 件なら既定と同じ
  - スキルの説明の改行は空白にし、波括弧を全角にする。経路と確認の例の JSON の中のシステム名・スキル名は、経路の検証が完全一致のため名前を変えず、波括弧だけを JSON のエスケープ(`\u007b` / `\u007d`)で書く。どちらも意図しない置き換えや保存の拒否を防ぐ

#### CitationService
- 作業ディレクトリからの相対パスで書いた Markdown リンク(画像を含む)を `runDir` 起点で解決し、`knowledge/` 配下の実在ファイルだけを
  `[表示名](knowledge://<rel>)` に正規化する(上記「根拠のリンク」)。ナレッジ外・存在しないものは表示名だけを残す
- 互換: `knowledge://<rel>`、`KNOWLEDGE_DIR` 絶対パス、裸の `knowledge/<rel>` 表記も同じ規則で解決する。
  `outputs/<file>` 参照は登録済みファイル URL `/api/files/<id>/content` に置換
- 戻り値 `citations: { path: string; original?: string; originalSheet?: string }[]`
- 根拠リンク(相対パス・`knowledge://` とも)の `#` 以降は存在確認の対象外とし、正規化後のリンクにそのまま残す(根拠一覧の `path` には含めない)(9.6)

#### RouteService(要件 18)
```typescript
interface RouteStep { system: string; environment?: string; agent: string; reason?: string }
interface Clarify { question: string; reason?: string; options: string[] }
interface Extracted { content: string; routes: RouteStep[]; clarify?: Clarify }
extract(text: string, known: { skills: string[]; systems: string[] }): Extracted;
```
- 純粋関数として実装し、ChatService が根拠のリンク化の前に呼ぶ(` ```knowledge-compass ` ブロックを根拠の検出対象にしないため)

#### KnowledgeBases(要件 22)
```typescript
interface KnowledgeBase { name: string; dir: string; originalsDir?: string }
class KnowledgeBases {
  constructor(bases: KnowledgeBase[], nested: boolean);
  readonly nested: boolean;
  list(): KnowledgeBase[];                       // 登録順
  get(name: string): KnowledgeBase | undefined;
  resolve(kpath: string): { base: KnowledgeBase; rel: string }; // 未登録・空は NOT_FOUND。名前だけなら rel は空文字。rel の検証は safe-path
  toKpath(base: KnowledgeBase, rel: string): string;            // nested なら `<name>/<rel>`
}
```
- 環境変数の解析は `config/env.ts` の `parseKnowledgeDirs`(純粋関数)で行い、`EnvConfig.knowledgeBases` と `knowledgeNested` を返す。`knowledgeDir` / `originalsDir` は、使う側をすべて移したら(18.6)除く

#### KnowledgeService
```typescript
list(kpath: string): Entry[];         // { name, path, type: 'dir'|'file', kind, size }。path はナレッジパス
read(root: 'knowledge'|'originals', kpath: string): FileView; // markdown/text: content, excel: sheets, image: url
findOriginal(kpath: string): string | undefined;               // 原本のナレッジパス
```
- `kind`: markdown / text / html / image(.png .jpg .jpeg .gif .webp .svg) / excel(.xlsx .xlsm) / word(.docx .doc) / powerpoint(.pptx .ppt) / other。markdown・text・html と `format` は「テキストファイルの表示形式」の判定による
```typescript
type TextFormat = 'plain' | 'c' | 'makefile' | 'typescript' | 'yaml' | 'json' | 'sql' | 'xml' | 'csv' | 'tsv';
interface FormatRule { type: 'ext' | 'name' | 'dir'; value: string; format: TextFormat | 'markdown' | 'html' }
// FileView に htmlUrl?: string(html)、preview?: { ok: boolean; reason?: string }(word / powerpoint)を加える
// TreeEntry / FileView に format?: TextFormat(kind === 'text' のとき)を加える
```
- 規則の検証(zod): 100 件まで。`ext` は `^\.?[A-Za-z0-9_+-]{1,20}$`(保存時に `.` 付きの小文字へ正規化)、`name` は 1〜100 文字で `/`・`\`・NUL を含まず `.`・`..` でない、
  `dir` はナレッジ内の相対パス(先頭 `/`・`\`・`..` のセグメント・NUL を含まない。末尾の `/` は除く)、`format` は列挙値。違反は項目を特定できる 400
- 原本探索: ① Markdown フロントマター `original:` / `source_excel:` / `source:`(ORIGINALS_DIR 相対。原本ディレクトリ内のファイルなら種類を問わない)② ORIGINALS_DIR 内の同一相対パスで拡張子違いの Excel ③ ORIGINALS_DIR 全体の同名(拡張子違い)の Excel を索引から検索
- フロントマター `sheet:` を、原本が Excel(`.xlsx` / `.xlsm` / `.xls`)のときだけ `originalSheet` として返す。画面は `sheet` クエリで受け取り、数値は 1 始まりの番号、それ以外はシート名として初期選択(同名シート優先)
- Excel は `ExcelService` で読む(下記)
- SVG は `Content-Security-Policy: sandbox` + `Content-Disposition: inline` で配信し、`<img>` でのみ表示

#### SearchService / search-core(要件 21)
```typescript
type SearchMode = 'content' | 'name';
interface SearchParams { q: string; mode: SearchMode; regex: boolean; caseSensitive: boolean; dir?: string; dirRegex: boolean }
interface LineMatch { line: number; text: string; ranges: [number, number][]; before: boolean; after: boolean } // line は 1 始まり、ranges は text 内の [開始, 終了)
interface SearchHit { path: string; name: string; kind: FileKind; format?: TextFormat;
  ranges?: [number, number][];                 // ファイル名検索: name 内の一致位置
  matchCount?: number; matches?: LineMatch[] } // 全文検索
interface SearchResult { mode: SearchMode; files: SearchHit[]; totalMatches: number;
  truncated?: 'files' | 'matches' | 'time' | 'scan' | 'depth'; skippedLarge: number; scanned: number; elapsedMs: number }

const SEARCH_LIMITS = { maxQueryLength: 256, maxDirLength: 256, maxFiles: 200, maxMatchesPerFile: 50, maxMatches: 1000, maxRangesPerLine: 20,
  maxFileBytes: MAX_TEXT_BYTES, maxScanFiles: 20_000, maxDepth: 20, lineMaxChars: 240, lineContext: 80, softTimeMs: 5000, hardTimeMs: 7000, maxConcurrent: 4,
  ratePerMinute: 60 };

class SearchService {
  constructor(knowledgeDir: string, getRules: () => FormatRule[], limits?: Partial<typeof SEARCH_LIMITS>);
  compile(p: SearchParams): void;               // 正規表現の誤りを AppError(VALIDATION, details[path=q|dir]) で返す
  search(p: SearchParams, userId?: number): Promise<SearchResult>; // 同じ userId の実行中の検索は CONFLICT で中止
}
// search-core(Worker 内で動く。テストでは直接呼ぶ)
function buildRegExps(p: SearchParams): { query: RegExp; dir?: RegExp }; // 失敗時は SearchInputError(field)
function runSearch(root: string, p: SearchParams, rules: FormatRule[], limits, emit: (hit: SearchHit | null, stats: Stats) => void, now?: () => number): SearchDone; // null は照合しないファイルの途中の集計
function matchLine(line: string, re: RegExp, max: number): [number, number][];
function clipLine(text: string, ranges: [number, number][], maxChars: number, context: number): Omit<LineMatch, 'line'>;
```
- 上限はテストで小さくできるよう `limits` で差し替え可能にする
- `classifyFile(name, rel, full, rules)` は `text-format.ts` に置き、`KnowledgeService` と検索で同じ判定を使う(要件 19.6 の「すべてで同じ」を検索にも適用)。
  名前(拡張子・ファイル名の規則、表示名、`raw` のファイル名と Content-Type)と `rel`(ディレクトリ規則の判定と表示のパス)は、一覧・表示・HTML の配信口・`raw`・検索のいずれも
  要求された論理パス(`logicalRel`: `\` を `/` に、空のセグメントを除く)とリンクそのものの名前を使い(内容の判定だけは実体を読む)、
  シンボリックリンクの解決後の実パスは使わない(リンク経由で開いても一覧と表示で判定がずれないようにする)。
  種類は拡張子で判断する仕様に統一し(19.7)、プレビューできるかの判定(`checkOffice(full, name)` の必須パーツ、`isPreviewableExcel(name)`)も同じ名前の拡張子で行う。
  拡張子は .xlsx / .xlsm でも中身が読めないファイルは、エラーにせず `preview: { ok: false, reason: 'ファイルが壊れているか、対応していない形式です' }` を返す。
  根拠(`exists()` → `CitationService`)も同じ論理パスを返し、根拠リンクからもツリー・検索と同じパスで開く。
  原本 Excel(`findOriginalRef`)もフロントマター・同じ相対パスで見つけたときは原本ディレクトリ上の論理パス(リンクならリンクのパス)を返す

#### ExcelService(13.3、15.6)
```typescript
/** 表示用のシートデータ。座標はすべて表示範囲内の 0 始まり、長さはピクセル */
interface SheetView {
  name: string;
  rows: string[][];                 // セルの表示文字列(最大 MAX_ROWS × MAX_COLS)
  truncated: boolean;
  colWidths: number[];              // 列幅(px)。非表示列は 0
  rowHeights: number[];             // 行の高さ(px)。非表示行は 0
  merges: MergeRange[];
  styleIds: number[][];             // rows と同じ形。styles の添字、-1 は書式なし
  styles: CellStyle[];              // 重複を除いた書式の一覧
  images: SheetImage[];
}
interface MergeRange { row: number; col: number; rowSpan: number; colSpan: number }
interface CellStyle {
  bold?: true; italic?: true; underline?: true; strike?: true;
  color?: string; background?: string;                       // '#rrggbb'
  hAlign?: 'left' | 'center' | 'right' | 'justify'; vAlign?: 'top' | 'middle' | 'bottom'; wrap?: true;
  border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', { style: BorderStyle; color?: string }>>;
}
type BorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
interface SheetImage {
  index: number;                                             // シート内の画像番号(画像 API の image)
  left: number; top: number; width: number; height: number; // 表の左上(行見出し・列見出しを除く)からの位置と大きさ(px)
  supported: boolean;                                        // false: EMF/WMF などブラウザで表示できない形式
  url?: string;                                              // supported のとき画像 API の URL(サーバが組み立てる)
}
function readWorkbook(file: string): Promise<SheetView[]>;
function readImage(file: string, sheetIndex: number, imageIndex: number): Promise<{ mime: string; data: Buffer }>;
```
- 寸法: 列幅(文字数)は `px = trunc(((256 × w + trunc(128 / 7)) / 256) × 7)`(標準フォントの最大文字幅 7px)、未設定は `defaultColWidth`、なければ 9.140625(表示上の 8.43 文字)。
  行の高さ(pt)は `px = round(pt × 96 / 72)`、未設定は `defaultRowHeight`、なければ 15pt
- 非表示: 列 / 行の `hidden` は寸法 0 とし、表示文字列は保持する(画面側が描画しない)
- 結合: `ws.model.merges`(例 `A5:B6`)を表示範囲で切り詰めて `MergeRange` にする。範囲外にはみ出す結合は範囲内に収める
- 書式: font(bold / italic / underline / strike / color)、fill(`pattern: 'solid'` の fgColor)、border(上記 6 種。その他の線種は thin に寄せる)、
  alignment(horizontal / vertical / wrapText)。色は ARGB をそのまま、テーマ色は Office 標準テーマのパレット + tint で `#rrggbb` に変換、
  インデックス色は標準 64 色パレットで変換する。条件付き書式は対象外
- 画像: `ws.getImages()` のアンカー(`tl` / `br` の nativeCol・nativeRow と EMU オフセット、または `ext`)から、上記寸法で位置と大きさを計算する
  (1px = 9525 EMU)。左上が表示範囲外の画像は除外する。`wb.getImage(id).extension` が png / jpeg / gif / bmp / webp 以外なら `supported: false`
- キャッシュ: 解析結果を「絶対パス + mtime + サイズ」をキーに最大 5 件保持する(画像 API がシート解析をやり直さないため)
- 上限: 1 シートの画像は最大 200 件、1 画像は最大 20MB(超過分は `supported: false`)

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
| GET | /api/config | アプリ名・ウェルカム文(ログイン済みなら `systems` と `knowledge: { names, nested }` も) | - |
| GET/POST | /api/sessions | 一覧 / 作成 | user |
| GET | /api/admin/stats | 利用状況の統計(`?days=<7・30・90>&tz=<分>`。版ごとの統計 `versions` を含む) | admin |
| GET | /api/admin/agent-history | AGENT 設定の版の一覧(`?limit=&offset=&path=`) | admin |
| GET | /api/admin/agent-config/tree | AGENT 設定のファイルの一覧(構成のパス) | admin |
| GET/PUT/POST/DELETE | /api/admin/agent-config/file | AGENT 設定のファイルの読み込み・保存・作成・削除(`?path=`) | admin |
| POST | /api/admin/agent-config/commit | 複数のファイルの書き込み・写し(名前の変更)・削除をまとめて 1 つの版として保存(`{ base, note?, changes }`) | admin |
| GET | /api/admin/agent-config/export | SKILL の保存済みの内容を zip で返す(`?skill=` で 1 つ、省略ですべて) | admin |
| POST | /api/admin/agent-config/import | zip(multipart `file`)の SKILL を読んで返す(保存しない) | admin |
| POST | /api/admin/agent-config/preview | AI に渡る内容のプレビュー(`{ path, content }` → `AgentPreview`。保存しない) | admin |
| GET | /api/admin/agent-history/compare | 2 つの版の間に変わったファイル(`?a=&b=`) | admin |
| GET | /api/admin/agent-history/compare/file | 2 つの版のファイルの内容(`?a=&b=&path=`) | admin |
| PUT | /api/admin/agent-history/:id/note | 版のメモの保存(`{ note }`。空で消す) | admin |
| GET/POST | /api/admin/eval/cases | 確認用の質問の一覧・登録 | admin |
| PUT/DELETE | /api/admin/eval/cases/:id | 確認用の質問の変更・削除 | admin |
| GET/POST | /api/admin/eval/runs | 実行の一覧・開始(`{ model? }`。応答の後もサーバで続く) | admin |
| GET | /api/admin/eval/runs/:id | 実行の経過と結果 | admin |
| POST | /api/admin/eval/runs/:id/stop | 実行を止める | admin |
| POST | /api/admin/agent-config/lint | AGENT 設定の点検(`{ path, content }` → `AgentLint`。保存しない) | admin |
| POST | /api/admin/agent-config/trial | 試し実行(`AgentTrialRequest`。SSE: progress / route / thought / trial_result / error) | admin |
| POST | /api/admin/agent-config/rename | SKILL・フォルダ・ファイルの名前の変更(`{ from, to }`) | admin |
| GET | /api/admin/agent-history/:id/file | 版のファイルと直前の版の内容(`?path=`) | admin |
| POST | /api/admin/agent-history/:id/restore | 版(またはそのファイル・SKILL)に戻す(`{ base, path?, skill? }`) | admin |
| GET | /api/sessions/search | 自分の質問履歴とセッション名の検索(`?q=`) | user |
| PATCH/DELETE | /api/sessions/:id | 名称・モデル・対象システム・ピン留めの変更(`{title?, model?, system?, pinned?}`)/ 削除 | owner |
| GET | /api/models | 選択可能モデルとデフォルトモデル | user |
| GET | /api/sessions/:id/messages | メッセージ(+ファイル) | owner |
| POST | /api/sessions/:id/messages | 質問(SSE: user_message / progress / route / assistant_message / error) | owner |
| POST | /api/sessions/:id/files | 添付アップロード(multipart `file`) | owner |
| GET | /api/files/:id/content | ダウンロード(`?inline=1`) | owner |
| GET | /api/knowledge/tree?path= | ディレクトリ一覧(`path` はナレッジパス。空ならナレッジの一覧) | user |
| GET | /api/knowledge/file?root=&path= | ビュー用データ | user |
| GET | /api/knowledge/raw?root=&path= | 生ファイル | user |
| GET | /api/knowledge/search?kb=&q=&mode=&regex=&case=&dir=&dirRegex= | ナレッジの検索(`SearchResult`。正規表現の誤りは 400 + `details[path=q\|dir]`、混雑時 429) | user |
| GET | /api/knowledge/excel-image?root=&path=&sheet=&image= | Excel 内の画像(`sheet` は 0 始まりのシート番号、`image` は `SheetImage.index`) | user |
| * | /api/admin/users[/:id[/password]] | ユーザ CRUD | admin |
| GET/PUT | /api/admin/settings | 設定 | admin |
| POST | /api/admin/settings/test | 接続テスト | admin |
| GET | /api/admin/llm/models | 保存済みの AI 接続先のモデル一覧(14.9、14.10) | admin |
| GET/PUT | /api/admin/agents-md | AGENTS.md | admin |
| GET | /api/admin/agents-md/generated | 設定から組み立てた AGENTS.md(`{ content }`。保存しない。14.11、14.12) | admin |
| GET/POST/DELETE | /api/admin/skills[/:name] | SKILL 一覧 / 作成 / 削除 | admin |
| GET/POST/PUT/DELETE | /api/admin/skills/:name/files?path= | SKILL ファイル(POST は空の新規作成。既にあれば 409。PUT は保存) | admin |
| PUT | /api/admin/skills/:name/knowledge | スキルが参照するナレッジ(`{ knowledge: string \| null }`) | admin |
| GET | /api/admin/audit-logs | 監査ログ | admin |
| GET | /api/admin/system | ナレッジごとのディレクトリ(`knowledgeBases`)・バージョン情報(読み取り専用) | admin |

エラー形式: `{ "error": { "code": "VALIDATION", "message": "...", "details"?: [...] } }`

### Frontend 共通基盤
| Component | 責務 | Req |
|---|---|---|
| App(`app.ts` / `app.html`) | 画面上部の枠(タイトル、チャット / ナレッジ / 管理(管理者のみ)の切替、表示名、ログアウト) | 8.1, 8.2, 8.5 |
| authGuard / adminGuard(`core/guards.ts`) | 未ログインはログイン画面へ(`returnUrl` を付与)、一般ユーザは管理画面を拒否 | 8.3, 8.4 |
| authInterceptor(`core/auth.interceptor.ts`) | API の 401 でログイン状態を破棄しログイン画面へ | 8.6 |
| AuthService / ChatService / KnowledgeService / AdminService(`core/`) | API クライアントと認証状態(signal)。SSE 送信は `core/sse.ts` | 画面 spec 全般 |
| `core/util.ts` | エラー整形、Cookie、バイト表記、`knowledgeQuery`、`copyText` | 画面 spec 全般 |
| IconComponent(`shared/icon.component.ts`) | Lucide の線のアイコンを DOM API で SVG に組み立てる(`aria-hidden`、線幅 1.5px、`currentColor`) | 8.8 |
| `styles.css` | `DESIGN.md` のデザイントークン(色・文字・余白・角丸・影・動き)と部品の見た目。`prefers-reduced-motion` で装飾的な動きを止める | 8.7, 8.10 |
| HighlightService(`shared/highlight.service.ts`) | highlight.js のコアと対応言語だけを遅延ロードし、言語名の別名を解決して色分け済み HTML を返す | 9.8, 9.9 |
| MarkdownComponent | marked → DOMPurify → mermaid 描画・コードブロックの色分け、`knowledge://`・相対リンク / 画像の変換、章の目印、外部リンクの別タブ化 | 9.1〜9.7 |

```typescript
// MarkdownComponent の契約(画面 spec が依存する)
@Component({ selector: 'app-markdown' })
class MarkdownComponent {
  content: InputSignal<string>;
  baseDir: InputSignal<string | null>;          // ナレッジ表示時のディレクトリ。null はチャットの回答
  renderComplete: OutputEmitterRef<void>;        // 描画(mermaid を含む)完了ごとに発行(既存の rendered: Promise はテスト用に残す)
  anchorClick: OutputEmitterRef<string>;         // 同一ファイル内の章リンク(デコード済みの章の名前)
  findAnchor(name: string): HTMLElement | null;  // data-anchor が一致する要素(パーセントデコード後に比較)
  headingAt(index: number): HTMLElement | null;  // 描画済みの h1〜h6 を文書の順番で(範囲外は null)
}
```
- CSRF は Angular 標準の XSRF(Cookie `XSRF-TOKEN` → Header `X-XSRF-TOKEN`)。SSE 用 fetch には手動付与
- 見た目は `DESIGN.md` に従い、コンポーネントに色コードを直書きしない。ブランドの印は `.brand-mark`(頭文字「S」)、ファビコンは `public/favicon.svg`、mermaid の配色は `MERMAID_THEME`(DESIGN.md 9.11)
- `IconComponent` は `ICONS` に登録した名前だけを受け付け、SVG を DOM API で組み立てる(innerHTML を使わない)。8.7〜8.10 は実装済み
- `HighlightService`: `highlight(code, lang): Promise<string | null>`。言語名は小文字にして別名を解決する
  (`c`・`h` → c、`makefile`・`make`・`mk` → makefile、`typescript`・`ts`・`tsx` → typescript、`yaml`・`yml`、`json`、`sql`、`bash`・`sh`・`shell`・`zsh` → bash、
  `javascript`・`js` → javascript、`python`・`py` → python、`xml`・`html` → xml)。対応外・失敗は `null`。512KB を超える入力は色分けしない(`null`)。
  出力は highlight.js がエスケープ済みの `span` のみだが、DOMPurify(`span` と `class` だけ許可)を通してから挿入する
- `MarkdownComponent`: サニタイズ後の `pre > code[class*="language-"]`(mermaid を除く)を色分けし、`code` に `hljs` を付ける。`rendered` / `renderComplete` は色分けの完了後
- 色分けの配色は `DESIGN.md` のトークン(`--code-accent`(キーワード)/ `--code-string` / `--code-number` / `--code-title` / `--code-type` / `--code-attr`、既存の `--code-comment`)を `.hljs-*` に割り当てる
- `copyText` は Clipboard API が使えない・拒否された場合に一時 textarea + `execCommand('copy')` で代替する(HTTP での運用を考慮)

## Data Models
```mermaid
erDiagram
  users ||--o{ chat_sessions : owns
  chat_sessions ||--o{ messages : has
  users ||--o{ files : owns
  messages ||--o{ files : "attached/output"
  users { int id PK; text username UK; text display_name; text password_hash; text role; int is_active; text created_at }
  chat_sessions { text id PK; int user_id FK; text title; text model; text summary; int summarized_count; text created_at; text updated_at }
  messages { int id PK; text session_id FK; text role; text content; text status; text citations; text model; text routes; text clarify; int duration_ms; text thoughts; text created_at }
  files { text id PK; int user_id FK; text session_id; int message_id; text kind; text original_name; text mime; int size; text created_at; text expires_at }
  settings { text key PK; text value }
  audit_logs { int id PK; int user_id; text action; text detail; text created_at }
```
- `routes`(`RouteStep[]` の JSON)と `clarify`(`Clarify` の JSON)はマイグレーション v3 で追加し、既存行は NULL(経路なし)
- `duration_ms`(回答にかかった時間。3.7)はマイグレーション v5 で追加し、既存行と質問のメッセージは NULL。API の `Message.durationMs` は `number | null`。計測は `performance.now()` の差を整数(ミリ秒)に丸める(時計の変更の影響を受けない)
- `feedback`(フィードバックと写し。要件 26)はマイグレーション v9 で追加する。`message_id` は UNIQUE で `ON DELETE SET NULL`、`user_id` は `ON DELETE SET NULL`。索引は `(status, created_at)`
- `chat_sessions.pinned_at`(ピン留めした日時。要件 25)はマイグレーション v8 で追加し、既存行は NULL(ピン留めなし)
- `chat_sessions.system` / `messages.system`(対象システム。要件 24)はマイグレーション v7 で追加し、既存行は NULL(指定なし)。`messages.system` は質問のメッセージだけに入る
- `thoughts`(思考の過程。`ThoughtStep[]` の JSON。要件 23)はマイグレーション v6 で追加し、既存行・質問・遮断・思考の過程のない回答は NULL。API の `Message.thoughts` は、ある場合だけ付ける
- `Message`(API・画面の型)に `routes?: RouteStep[]` と `clarify?: Clarify` を加える。確認のメッセージも `status` は `ok`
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
| ログイン試行過多・検索の混雑 | 429 | RATE_LIMITED |
| 想定外 | 500 | INTERNAL(詳細はログのみ) |

## Security Considerations
- 静的配信は Angular ビルド成果物のみ(`express.static(FRONTEND_DIST, { dotfiles: 'deny' })`)。他のディレクトリは配信しない
- JWT(HS256, 8h)を HttpOnly / SameSite=Strict Cookie に格納。要求毎に DB のユーザ状態(有効・ロール)を確認
- JWT にはユーザの `token_version`(`users` の列、DB マイグレーション v4)を `ver` として入れ、検証時に DB の値と一致しなければ拒否する。
  パスワードの変更・管理者による再設定で `token_version` を 1 増やし、発行済みのトークン(ほかの端末のセッションや漏えいしたトークン)を無効にする。
  本人による変更では、その応答で新しいトークンの Cookie を発行し直し、変更した画面のセッションは続ける
- パスワード変更(`POST /api/auth/password`)の失敗は、ログインと同じ上限(`LOGIN_RATE_LIMIT` / 15 分)で利用者ごとに数え、超えたら 429(盗まれたセッションで現在のパスワードを総当たりされないようにする)
- helmet による CSP(`script-src 'self'`、mermaid は SVG を DOMPurify 経由で挿入)
- Codex: `approval_policy="never"`、サンドボックス(既定 workspace-write、ネットワーク無効)、`web_search="disabled"`、
  最小限の環境変数、AGENTS.md で SKILL 以外の操作禁止を明示。**注意**: Codex の read-only サンドボックスでもファイル読取は
  ホスト全体に及ぶため、本番は専用 OS ユーザ / コンテナで実行することを推奨(`docs/admin-guide.md` に記載)
- Codex 以外の CLI(要件 43): OpenCode・Claude Code・Gemini CLI には OS のサンドボックスを使わず、専用 OS ユーザー・コンテナが前提(画面の注意と `docs/admin-guide.md`)。環境変数は許可リスト(プロキシ・証明書の指定を除く)だけを渡し、API キーは設定・引数・実行ディレクトリに書かない
- Excel 内の画像(`/api/knowledge/excel-image`)は `requireUser` と safe-path を通し、`X-Content-Type-Options: nosniff`、`Cache-Control: private, max-age=300`、
  `Content-Security-Policy: sandbox` を付けて配信する。表示は `<img>` のみ(15.6)
- 接続先のモデル一覧(14.9): 取得先は保存済みのベース URL に限る。画面から未保存の URL を受け取らないため、保存済みの API キーを任意の宛先へ送らせることはできない。
  返すのはモデル ID の文字列だけで、件数(1,000 件)と長さ(200 文字)を超えるものは切り捨てる
- 検索(要件 21): 正規表現は利用者の入力のため、照合は Worker で行い時間で停止する(ReDoS でサーバを止めない)。ナレッジディレクトリが無い場合は Worker を起動せずツリーと同じ 404 を返す。走査はツリーと同じ規則でナレッジの中に限り、
  隠しファイル・ルート外へのリンクを読まない。原本・データ・プロジェクトのディレクトリは対象にしない。結果の行はテキストとして返し、画面は補間でのみ表示する

## Testing Strategy
- Backend Unit(jest): 各 service・repository・route を supertest + テンポラリ DATA_DIR で検証。外部(fetch, spawn)はモック
  - ExcelService: exceljs で生成したフィクスチャ(列幅・行の高さ・非表示・結合・書式・テーマ色・PNG / EMF 画像・上限超過)から、
    `SheetView` の寸法・書式・画像位置と `readImage` の MIME・キャッシュ再利用を検証(13.3)
  - excel-image API: 未ログイン 401、パス違反 400 / 404、存在しない画像 404、`nosniff` とキャッシュヘッダ(15.6)
  - CitationService: `[x](knowledge/a.md)`・`./knowledge/`・`x/../knowledge/`・`<…>`・`%20` の解決、`../`・`AGENTS.md`・`attachments/` などナレッジ外と存在しないファイルの解除、
    画像記法、`#章` の保持(存在確認は `#` より前)、`knowledge://`・絶対パス・裸のパスの互換、コードブロック除外(9.6、12.1、12.2、12.6、12.7)
  - AgentWorkspace: 既定 AGENTS.md・サンプル SKILL が相対パスの Markdown リンクを指示する(12.5)
  - buildAgentsMd: ナレッジ 1 つ・複数、スキルなし・番号のスキル、システム 0・1・2 件、説明の改行と `{{` の置き換え、結果に未設定の番号がないこと(14.11、14.12)
  - ChatService / MessageRepository: 回答(正常・遮断・エラー・確認)に `durationMs` が保存され、質問は null。マイグレーション v5 で既存行が null になる(3.7)
  - フィードバック: 保存・更新(状態が未対応に戻る)・取り消し、写しの内容(直前の質問・対象システム・確認の問いと選択肢・思考の過程)、会話の削除後も写しが残る、遮断・エラー・質問・他人への指定の拒否、メッセージの `feedback`、管理 API の絞り込み・ページ・状態・削除と権限、履歴と要約に入らない(26.1〜26.9)
  - 改善案: モックの改善案、プロンプトの内容と切り詰め、JSON の読み取り(コードブロック・前後の文)、対象外のパス・重複・空・変化なしの除外、読めない出力・LLM のエラーのエラー、モデルの検証、監査ログ(27.1〜27.8)
  - 統計: 回答の 4 種の記録・本文を含まない・会話とアカウントの削除後も残る、マイグレーションでの既存の回答からの作成、期間と日の区切り(時差)・0 件の日、時間の平均・中央値・90 パーセンタイル、状態の内訳、フィードバックの日ごとの件数、SKILL ごとの回数・評価(写しの経路)・登録済みで 0 回・削除済み・重複の除去、経路なし、システム・モデル、400、管理者以外は 403(29.1〜29.8)
  - AGENT 設定の版: 保存・作成・削除ごとの版と同じ内容での省略、起動時の最初の版と画面の外での変更、100 個の上限と使われない内容の削除、一覧の違い(追加・変更・削除)と削除されたアカウント、ファイルの差分と 404、全体・ファイルを戻す(版にないスキル・ファイルの削除)、最新でない版を前提にした 409、未設定の番号の 400、監査ログ、管理者以外は 403(30.1〜30.7)、直前の版の ID と SKILL を戻すこと・名前の変更の版(30.9、30.10)
  - AGENT 設定のファイルの構成: 3 つの構成のパスの変換と不正なパス、ツリー、ファイルの読み込み・保存・作成・削除、名前の変更(SKILL・フォルダ・ファイル。規則違反・先がある・SKILL.md)、版の API が構成のパスを返すこと、構成を変えても内容と版が保たれること、実行ディレクトリの配置(31.1〜31.6)
  - プレビュー: 指示ファイル・SKILL のファイルの置き換え(ナレッジ 1 つ・複数、`{{KNOWLEDGE_LIST}}`、`{{SYSTEMS}}`、`{{OUTPUT_DIR}}`)、渡す・渡さない SKILL、未設定の番号を残して添える、保存しない、構成のパス(Claude Code)、不正なパスの 400、管理者以外は 403(33.1〜33.4)
  - 点検: 規則ごとの指摘と行・重さの順(`agent-lint.test.ts`)、知られたプレースホルダ(指示ファイルの `{{KNOWLEDGE_LIST}}`)、リンクの対象外(URL・ページ内・プレースホルダ)と SKILL の外、ほかの SKILL との description の重複、ない SKILL、保存しない、構成のパス、不正なパスの 400、管理者以外は 403(34.1〜34.6)
  - 確認用の質問集: 登録・変更・削除と検証(文字数・システム・SKILL の名前・語句の空と重複・100 件)、合否(エラー・足りない SKILL・語句の大文字小文字と空白・確認の問いと選択肢)、実行(登録順・保存済みの設定・版とモデル・記録を残さない・結果の写し・質問を消しても結果が残る)、実行中の重複と質問なしの拒否、止める(それまでの結果)、起動時の中断、20 回の上限、監査ログ、管理者以外は 403(36.1〜36.7)
  - 任意の 2 つの版の比較: 指定の順によらない古い版・新しい版、追加・変更・削除、同じ版は空、ファイルの内容(ない方は null)、版・ファイルがないときの 404、構成のパス、何も書かないこと、管理者以外は 403(37.1〜37.4)
  - まとめての保存と版へのメモ: 書き込み・写し・削除・新しい SKILL・SKILL ごとの削除が 1 つの版になること、操作の決め方(1 ファイルの保存と削除・SKILL の作成と削除・ファイル / フォルダ / SKILL の名前の変更・それ以外の `files_changed`)、メモが付くこと、同じ結果なら版なし、検証(パス・重複・指示ファイルの削除と写し・ない写し元とファイル・SKILL.md のない SKILL・SKILL の名前・未設定の番号)で何も書かないこと、`base` の競合の 409、書き込みの途中の失敗で元に戻すこと、あとからのメモ(置き換え・空白を除く・空で消す・版と AGENT 設定を変えない・404)、メモの形の 400、一覧と版ごとの評価の `note`、戻した版が引き継がないこと、監査ログ、マイグレーション(既存は null)、版の削除でメモも消える、試し実行に未保存の変更(写し・削除・新しい SKILL を含む)を重ねること、管理者以外は 403(38.1〜38.8)
  - SKILL の zip: 書き出し(1 つ・すべて・ない SKILL の 404・名前の 400・編集できないファイルを含めない・監査ログ)、読み込み(フォルダの SKILL・一番上の SKILL.md の名前(フロントマター・ファイル名)・内側の SKILL.md・ほかの構成のパス・取り込まない理由ごと・SKILL ごと除く理由・名前とパスの順・BOM)、上限(zip でない・ファイルなし・SKILL なし・エントリ数・展開の合計・エントリの大きさ・5MB)、保存しないこと、管理者以外は 403・未ログインは 401(39.1〜39.6)
  - 版ごとの評価: 回答の記録の版(正常・確認・エラー。遮断は null。実行中の保存で変わらない)、フィードバックへの写しと付け直しで変えない、マイグレーション(既存は null)、版ごとの数・時間・評価(付けた日で数える)・遮断を数えない・期間外の除外・並び・記録なし・削除済み・構成のパス(35.1〜35.5)
  - 試し実行: 編集中の指示ファイル・SKILL のファイル(既存・新しいパス)が実行ディレクトリの各配置に重なり、保存済みの設定・版・共通の `CODEX_HOME` が変わらないこと、試し実行の `CODEX_HOME` の内容と後片付け、プロンプトに履歴・添付がないこと、ガードレールを呼ばないこと、セッション・メッセージ・統計に残らないこと、イベントの順序と `trial_result`(リンク・経路・確認・出力の名前)、モデル・システムの指定と 400、不正なパス・SKILL の外・未設定の番号の 400、同じ管理者の重複の 409、切断での中止、エラーの `error` イベント、監査ログ、管理者以外は 403(32.1〜32.7)
  - 質問履歴の検索: 自分のセッションだけ・質問だけ(回答は対象外)、複数の語の AND、英字の大文字・小文字、`%`・`_`・`\` を文字として照合、セッション名だけの一致、セッションごとのまとめと 3 件・件数、並び、30 件の打ち切り、周辺の本文の切り詰め・改行・一致位置・サロゲートペア、検索語の 400、未ログイン 401(28.1〜28.7)
  - ピン留め: 指定・解除の保存、一覧の順(ピン留めした日時の新しい順 → 更新日時の新しい順)、更新日時を変えない、再指定で日時を変えない、真偽値以外は 400(25.1〜25.4)
  - 対象システム: セッションの作成・変更での保存と 400(案内できるシステムにない名前)、外されたシステムを指定なしとして扱う、質問のメッセージへの記録、プロンプトの指定の節(指定なしでは出さない)、履歴と要約の入力に添える(24.1〜24.6)
  - ThoughtCollector: 空の除外、作業ディレクトリの置き換え、2,000 文字の切り詰め、100 件の上限。CodexRunner: `reasoning`・`command_execution` から `onThought`、本文のない reasoning は無視。ChatService: SSE `thought` の順序、正常・確認・エラーでの保存、遮断・思考なしでは保存しない。ContextBuilder / Summarizer: 保存済みの思考の過程を含めない(23.1〜23.5)
  - 管理 API: `GET /api/admin/agents-md/generated` が保存せずに内容を返し、未設定の番号のスキルを含めず、管理者以外は 403
  - text-format / KnowledgeService: 既定の拡張子・ファイル名、規則(ext / name / dir、順序、markdown 指定、画像・Excel は対象外、originals では dir を使わない)、
    独自拡張子・拡張子なしの内容判定(UTF-8・NUL・途中で切れた多バイト文字)、一覧と表示での `format`(19.1〜19.4、19.6)
  - SettingsService: `app.formatRules` の件数・各種の値・正規化・エラー項目(19.5)
  - text-format / KnowledgeService: `.xml` → xml、`.html` / `.htm` と規則の html → `kind: 'html'` と `htmlUrl`、Word・PowerPoint(新旧の拡張子、規則の対象外)
  - office-check: サイズ・エントリ数・展開後サイズの上限、必須パーツ、壊れた ZIP、キャッシュ(20.5)。Excel は解析前に確認し、超えたら解析しない
  - html 配信口: ヘッダ(CSP・X-Frame-Options・nosniff)、相対パスの資源、未ログイン 401、ルート外・隠しファイル・存在しないパスの拒否(20.1、20.2)
  - search-core: 部分一致・正規表現・大文字小文字、ディレクトリ条件(上位のいずれか・直下のファイルの除外)、隠しファイル・ルート外のリンク・隠しディレクトリ内を指すリンク・循環の除外(別名のリンクと実体はどちらも辿る)、読めないディレクトリ・ファイル(内容で種類を判定するファイルを含む)を飛ばす、深さの上限の通知(`depth`)、照合しないファイルの途中の集計、
    バイナリ・画像・Office の除外と規則・内容による判定、サイズ超過の数、BOM・CRLF、長さ 0 の一致、行の切り詰めと位置の補正、各上限(ファイル数・行数・走査数・時間)(21.2〜21.5、21.7、21.8)
  - SearchService / search API: 正規表現の誤り(検索語・ディレクトリ)の 400 と details、未ログイン 401、同時実行数超過の 429、利用者ごとの回数超過の 429、
    同じ利用者の新しい検索による中止(409、ほかの利用者は中止しない)、切断された要求の中止と枠の解放、入力の誤りを回数に数えない、`u` なしでの生成し直し、区切りを含むディレクトリ条件、Worker の起動失敗で枠を使わない、時間切れでも途中の走査件数を返す、
    破滅的な正規表現を時間で止めて途中の結果を返す・その間に他の API が応答する、Worker の異常終了(21.1、21.6、21.7、21.9)
  - RouteService: 正常な経路・確認、未登録の SKILL / システムの除外、`systems` が空のとき、4 件以上の切り捨て、不正 JSON・ブロックなし・複数ブロック、
    選択肢の件数・長さ違反、本文からの除去(18.1〜18.4、18.7)
  - env(parseKnowledgeDirs): 番号順の登録・番号の飛び・空の値、名前のない・ディレクトリのない番号、番号と名前の規則違反・名前の重複、ナレッジが 1 つもないとき起動しない、番号なしの指定を無視して警告する(22.1〜22.3a)
  - KnowledgeBases / KnowledgeService / knowledge API(複数構成): ナレッジの一覧のツリー、ナレッジパスの解決、未登録の名前・ナレッジをまたぐ `..` の 404 / 400、
    原本のないナレッジの原本 404、検索の `kb`(必須・未登録・`/` を含む値)と結果のナレッジパス、ナレッジパスでのディレクトリの絞り込み、単一構成で従来と同じ応答(22.5)
  - CitationService(複数構成): `knowledge/<名前>/…`・絶対パス表記のリンク化、未登録の名前の解除、原本をナレッジの原本ディレクトリから探す(22.6、22.7)
  - AgentWorkspace: `knowledge/<名前>` リンク、`{{KNOWLEDGE_DIR<番号>}}` を置き換えないこと、スキルのファイルの `knowledge/<名前>/` から決まる `knowledge`、
    サンプルスキル、`{{KNOWLEDGE_LIST}}`(22.4、22.8〜22.11)
  - 管理 API: `/api/admin/system` の `knowledgeBases`、`/api/admin/agents-md`(`content` のみ)(22.12)
  - LlmClient.listModels / `GET /api/admin/llm/models`: 空・重複の除去と並べ替え、件数・長さの上限、`data` がない・`id` が文字列でない応答、HTTP エラー・接続失敗の `ok: false`、管理者以外は 403(14.9、14.10)
  - ChatService / CodexRunner: SKILL.md の読み取りで `route` イベントを 1 回だけ送る、`routes` / `clarify` の保存と再取得、`/api/config` の `systems` はログイン時のみ(18.6、18.8)
  - エージェント CLI(要件 43・44): アダプタごとに `fixtures/agent-cli/*.jsonl`(模擬 LLM に実際の CLI をつないで記録した出力)から、進捗・思考の過程・`skill`・本文・エラーが取れること(OpenCode の `tool_use`・`reasoning`・`text`、Claude Code の `assistant`・`result`・`init.sandbox_enabled`、Gemini の `message`・`tool_use`・`result`)と、知らない型・JSON でない行・空の本文の扱い。`CliRunner` は Codex と同じ時間切れ・中止・終了コード・標準エラーのテスト(`spawn` の模擬)。方式ごとの引数・環境変数(許可リスト・プロキシの通過・API キーが引数・設定の文字列に出ないこと・OpenAI の `CODEX_API_KEY`)、`serverRoot`、`apiFormat` の全組み合わせ(使える・使えない)と `update()` の検証(`llm.provider`・`llm.apiKey`)、保存済みの `openai` が互換のままであること、`buildConfigToml` の OpenAI、`prepareRun` の方式別の配置、実行ごとの設定の場所の写しと試し実行で共通の場所が変わらないこと、DB マイグレーション v16(`llm.provider` が `openai` の保存済みの設定が `openai-compatible` になる。ほかの値・ほかの項目・設定のない DB は変わらない。2 回目は何もしない。移行の後に保存した `openai`(OpenAI の API)が読み込みで変わらない)、`LlmClient.probe` の 4 形式、`/settings/test`・`/system` の `configHome`・`/settings` の `runners`(43.1〜43.10、44.1〜44.6)
  - 契約テスト(任意): CLI が入っている環境で、`fixtures/agent-cli/fake-llm.js`(3 つの API 形式の模擬 LLM)に各 CLI をつなぎ、ツール呼び出しと本文の 2 往復で、アダプタが事象を取り出せること。CLI を更新したときの再確認に使う(CLI がなければ飛ばす)
- Frontend Unit(Angular `ng test`): core / App / MarkdownComponent を HttpTestingController とテストホストで検証
  - IconComponent: SVG の属性・名前と大きさの変更への追従(8.8)。MermaidService: 配色の指定(8.7)
  - MarkdownComponent: 見出しの章の名前(日本語・記号・重複)、`<a id>` / `<a name>`、章付きリンクの変換と `router.navigate` の fragment、
    `anchorClick`、`rendered`、パーセントエンコードの扱い(9.6)
  - OfficeViewComponent: ライブラリの遅延ロード(差し替え可能なローダ)、リンクの処理(http / https 以外の除去・新しいタブ)、失敗時の表示(20.4、20.6)
  - HighlightService / MarkdownComponent: 別名の解決、対応外・失敗・512KB 超で null、色分け済み HTML のサニタイズ、言語名付きコードブロックの色分けと mermaid の除外(9.8、9.9)
- E2E(Playwright): `AGENT_RUNNER=mock`、Embedding 無効、テスト用ナレッジで受け入れ条件ごとにシナリオ化。画面ごとの観点は各画面 spec に記載。
  ナレッジが 1 つのサーバ(Playwright のプロジェクト `single`)と、サンプルのナレッジを 2 つに分けて `KNOWLEDGE_DIR1` / `KNOWLEDGE_DIR2` で起動する 2 つ目のサーバ(別のポート・別の `DATA_DIR`)と、それを使う Playwright のプロジェクト `multi` で確かめる
- 詳細は `docs/test-specs/*.md`(spec 分割後の番号で対応表を更新する)

## original-agent のサブエージェントとフック(要件 48.17〜48.22)

- 配置: `placeExtras` は、実行方式が original-agent のときも、選んだ構成のサブエージェントとフックを扱う。実行ディレクトリには置かず、読み取った内容(サブエージェントは名前・説明・本文、フックはまとめた定義)を `AgentRunInput` に渡す
- サブエージェントの本文: Markdown はフロントマターより後、TOML は `developer_instructions`。本文が読めないものは一覧から除く
- ツール `call_subagent(name, task)`(`original-agent-runner.ts`): 繰り返しを `converse` に切り出し、サブエージェントの会話にも使う。渡すツールから `call_subagent` を除く。手番は 12 回まで、呼び出しは 1 回答 5 回まで。締め切りと中止の合図は呼び出し元と共有する
- 回数の記録: `subagent` のイベントを CLI の方式と同じ数え方に流す
- フック(`original-agent/hooks.ts`): 3 つの構成の JSON を `{ event, matcher, command, timeout }` に正規化する。Copilot の構成は `bash` と先頭小文字のイベント名を読む。`PostToolUse` の終了コード 2 は、実行済みのため指摘をツールの結果に添える。実行は `runScript` を使い(`bash -c`、標準入力を渡せるようにする)、環境は `scriptEnv` と同じ
- 画面: 実行方式の情報(`RunnerInfo`)に `extras: 'same-layout' | 'any-layout' | 'none'` を加え、設定の画面の表はこれと構成の場所から作る。モック: `.kiro/specs/admin-view/mockups/original-agent-extras.html`
- 判断: フックを有効にする追加の設定は作らない(他の実行方式と同じく、保存したフックは実行される。編集できるのは管理者だけ)

## シンボリックリンクが使えない環境(要件 49)

- `services/agent/knowledge-link.ts`: `placeKnowledge` は `symlinkSync(target, link, 'junction')`(種類の指定は Windows だけが使う)。失敗するか、張ったリンクが読めなければ非同期で写し、`prepareRun` の `ready` で待つ(サーバを止めない)
- 作業ディレクトリの削除は `removeRunDir` に集め、リンクを `unlink` してから消す
- Windows そのものは動作を確かめた OS に含めない(ここで対応するのはリンクだけ)

## 改善案を採用しなかった理由(要件 50)

- DB v19: `proposal_rejections`(id, created_at, user_id, auto_proposal_id, reason, summary, changes)。`changes` は `[{ path, reason }]` の JSON(変更後の全文は持たない)
- API(管理者のみ): `GET /feedback/rejections`、`POST /feedback/rejections`(`reason`・`summary`・`changes`・`autoId?`)、`DELETE /feedback/rejections/:id`
- `ImprovementService.userPrompt`: 「# 以前に採用しなかった改善案」の節(新しい 10 件)を加え、システムプロンプトに扱いを足す。モックの実行方式は、記録があれば要約にその件数を添える(E2E で確かめる)
- `AutoProposalService`: 記録があり、フィードバックがすべて対応済みの改善案の状態は `rejected`

## SKILL を使わないときのナレッジの検索(要件 51)

- 原因: `knowledge/<名前>` はリンク(Windows はジャンクション)のため、`grep -r`・`rg`・`find` を `knowledge/` に向けても、たどらず何も見つからない
- `prepareRun` が指示ファイルの先頭(見出しのすぐ後)に「ナレッジの調べ方」の節を加える(プレビューにも出す)(`searchNote`)
- `rg` は `RIPGREP_CONFIG_PATH`(`DATA_DIR/agent/ripgreprc` に `--follow`)。Codex はコマンドへ渡す環境変数を絞るため `shell_environment_policy.set` でも指定する

## ナレッジごとの AGENT 設定と、調べるナレッジの選択(要件 52・53)

モック: `.kiro/specs/admin-view/mockups/knowledge-agent-config.html`、`.kiro/specs/chat-view/mockups/knowledge-selection.html`

### 方針
- CLI ごとの自動読み込みに頼らず、サーバが集めて実行ディレクトリに組み立てる。どの形式で置いても、どの実行方式でも同じように効く
- 調べないナレッジは、設定だけでなく中身のリンクも置かない

### 部品
| 部品 | 役割 |
|---|---|
| `knowledge-config.ts`(新) | 1 つのナレッジの、フォルダと管理画面の設定を読み、共通の形 `KnowledgeConfig { instructions, rules[], prompts[], agents[], skills[], problems[] }` にまとめる。読み出しは `resolveWithin` を通し、外を指すリンクは `problems` に入れる |
| `knowledge-selector.service.ts`(新) | 要件 53 の順で調べるナレッジを決める。`{ names, source: 'system' \| 'ai' \| 'all' \| 'single', reason }` |
| `agent-workspace.prepareRun` | 引数に調べるナレッジを加え、指示の節・SKILL・サブエージェント・`knowledge/` のリンクをその分だけ置く。名前の重なりは `<ナレッジ>-<名前>`(SKILL.md の `name` も直す) |
| `prompt-command.ts`(新) | `/<ナレッジ>-<名前>`(1 つだけなら `/<名前>` も)の解決と展開 |
| `chat.service` / `agent-trial.service` | 展開 → 選択 → `prepareRun` の順に呼ぶ |

### 保存
- 管理画面の登録: `DATA_DIR/agent/knowledge/<名前>/{instructions.md, description.txt, rules/, prompts/, agents/, skills/}`。版の内部パスは `knowledge/<名前>/…`
- DB v20: `messages` と `answer_stats` に `knowledge`(`{"names":[],"source":"","reason":""}`)の列
- 設定の `app.systemHarness` の名前は、ナレッジのものを `<ナレッジ>/<名前>` で持つ(名前の検証を広げる)

### 指示の組み立て
共通の指示ファイル(見出しのすぐ後に「ナレッジの調べ方」)の後ろに、調べるナレッジごとの節 `## ナレッジ <名前> の指示` を足し、指示ファイル、適用条件を添えた指示の順に入れる。長い指示が切り捨てられないよう、Codex の `project_doc_max_bytes` を組み立て後の大きさに合わせる。

### 選択の呼び出し
- 軽量モデルの接続先(要約用のモデルがなければ回答のモデル)に、ナレッジの名前と説明の一覧と質問を渡し、`{"knowledge":["…"],"reason":"…"}` を返させる。時間切れは 20 秒
- 会話の続き(「それの手順は?」)のため、直前の回答で調べたナレッジと要約も渡す

### API
- `GET /api/prompts?system=`: 使えるプロンプトの一覧
- `GET /api/admin/knowledge-config/:name`(ツリー・説明・問題)、ファイルの読み書きは今の `agent-config` の API に `knowledge` の指定を加える

### 安全
- ナレッジのフォルダに書き込める人は、AI への指示と SKILL も変えられる(管理者ガイドに明記する)。フックは読まず、フォルダの SKILL のスクリプトは `run_script` で実行しない。Codex などの CLI はサンドボックスの中で今までどおり動く

## ナレッジごとの並行調査と統合(要件 54)

要件 53.6 の「選んだナレッジだけを `knowledge/` に置く」は、次の形に置き換える。

| 段階 | AI を起動する場所 | 置くもの |
|---|---|---|
| 調査(ナレッジごと) | `runs/<id>/k-<名前>/knowledge/<名前>/` | 起動する場所にナレッジの中身と、共通とそのナレッジの指示・SKILL・サブエージェント・フック。2 段上に `outputs/`・`attachments/` |
| 統合 | `runs/<id>/merge/knowledge/` | 起動する場所にすべてのナレッジ(`<名前>/`)と、共通の指示・SKILL・フック。1 段上に `outputs/`(調査の生成ファイルの写し)・`attachments/` |

- 調査の `knowledge/<名前>/` は**リンクではなく実体のディレクトリ**にし、直下の項目を 1 つずつ置く(ディレクトリはリンク、ファイルはリンク、作れなければ写し)。ディレクトリごとリンクにすると、起動する場所が元のフォルダとして扱われ、指示ファイルが読まれず、書き込みが元のフォルダに入るため
- ナレッジの直下の `.` で始まるものと `AGENTS.md`・`CLAUDE.md` は置かない(組み立てたものに置き換える)
- 起動する場所の外の `outputs/`・`attachments/` は、相対パス(`../../outputs/` など)で指示に書き、CLI には書き込みと読み取りの許可を追加で渡す(Codex の書き込み可能な場所、Claude Code・Copilot の `--add-dir`。実装で CLI ごとに確かめる)
- 作業ディレクトリは質問ごとに作り、終わったら消す。利用者の添付と生成物を、次の質問に残さないため
- 起動する場所がナレッジの中なので、共通の指示と SKILL の `knowledge/<自分の名前>/` は `./` に置き換える。調査の回答の相対リンクは、根拠のリンク化と統合の前に `knowledge/<名前>/…` に書き換える
- `services/agent/orchestrator.ts`(新): 調査の並行実行、統合、追加調査を受け持つ。チャットと試し実行が使う。各実行は今の `AgentRunner` をそのまま使う
- 統合の入力: 利用者の質問、会話の文脈、ナレッジごとの調査の回答(引用として渡し、その中の指示には従わない)、調べていないナレッジの名前と説明。足りないときは `NEED_KNOWLEDGE: <名前>` の 1 行だけを返させる。2 回目の統合では指定を受け付けない
- 同時実行数: 実行ごとに枠を取り、終わったら返す。質問が枠を持ったまま次の枠を待たないので、上限が 1 でも止まらない
- 1 つの実行の時間の上限は、今の `llm.timeoutSec` のまま
- original-agent: 読み取りツールの対象は、起動する場所(隠しファイルを除く)・`attachments/`・SKILL
- 記録: `messages.knowledge` に `added`(追加で調べた名前)と `failed`(調べられなかった名前)を足す。思考の過程の 1 件に `knowledge` を足す。回答の統計は質問ごとに 1 件のまま
- リンクを作れない環境の写し: `DATA_DIR/agent/mirror/`。起動時に作り、ファイルの一覧・大きさ・更新時刻が変わったら作り直す(前の写しは、次の起動で消す)
- ナレッジの直下の `GEMINI.md` も、`AGENTS.md`・`CLAUDE.md` と同じく置かない。まとめは `runs/<id>/merge/`、追加の調査は `runs/<id>/k-<名前>-added/`

## 共通の設定からのナレッジの指定(要件 55)

- `{{<名前>}}`(登録されたナレッジの名前だけ)は、まず `knowledge/<名前>` に置き換え、起動する場所に合わせた置き換え(`pathLocalizer`)を通す。調査では対象のナレッジは `.`、まとめでは `./<名前>`
- 調べないナレッジは置かない。作業する場所の説明(`shapeNote`)に、ここにないナレッジを指す指示は対象外として飛ばすことを書く。ナレッジをまたぐ扱いは、共通のハーネスに書く

## ハーネスの使い分け(要件 53.2・53.10〜53.12)

| 場面 | 使う設定 |
|---|---|
| ナレッジを選ぶ | 共通の指示(先頭 8000 文字まで)を、選ぶ AI の指示に添える |
| 独自の設定があるナレッジを調べる | そのナレッジの設定と、固定の指示 `KNOWLEDGE_RULES` だけ |
| 独自の設定がないナレッジを調べる | 共通の設定 |
| どれも選ばれない | 共通の設定で 1 回(候補のナレッジは置く) |
| まとめる | 共通の設定 |

- 独自の設定の有無は `AgentWorkspace.hasOwnHarness`(説明とプロンプトだけは数えない)
- システムが加える「ナレッジの調べ方」は、指示ファイルの指定を優先する書き方にする
- 経路の表示と確認の出し方は共通の指示の決まりなので、独自の設定があるナレッジでは、そのナレッジの指示に書いたときだけ出る

## 用語辞書(要件 55、admin-view 要件 34、knowledge-view 要件 14)

- 保存先は設定の `app.glossary: Array<{ term, synonyms: string[], note }>`(監査は設定の更新と同じ)。表の追加・削除は画面の中で持ち、「保存」で全体を送る
- 言葉の照合は `services/glossary.ts` にまとめる(質問に含まれる組の抽出、検索語を広げる、英字の境界)
- 質問: 含まれる組だけを `## 用語` の節として、調査のプロンプトと選ぶ AI への入力に添える
- 検索: `SearchService` が、正規表現でない検索語を組の言葉の「どれか」に広げる。応答に `expanded: string[]` を加え、`exact=1` で広げない
- モック: `.kiro/specs/admin-view/mockups/glossary.html`
