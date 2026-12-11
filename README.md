# ナレッジ QA システム

社内ナレッジ(Excel から変換した Markdown など)を根拠に回答する Web QA システムです。
AI の実行には **Codex CLI** と **GitHub Copilot 互換の SKILL** を使い、LLM には **Ollama** または **LiteLLM 経由の任意の API** を接続します。

- 仕様(cc-sdd): [`.kiro/specs/knowledge-qa-system/`](.kiro/specs/knowledge-qa-system/)(要件・設計・タスク)
- テスト仕様書: [`docs/test-specs/`](docs/test-specs/)

## 主な機能

| 分類 | 内容 |
|---|---|
| アカウント | ログイン/ログアウト、パスワード変更、管理者によるアカウント追加・削除・ロール変更・停止・パスワード再設定 |
| チャット | ユーザごとの会話履歴をセッション単位で表示(作成・改名・削除)。質問時に同一セッションの履歴をコンテキストとして渡す。セッションごとに使用モデルを選択 |
| 履歴圧縮 | 履歴件数が閾値を超えたら古い部分を要約(軽量モデル / Embedding 抽出 / 先頭抽出)し、「要約 + 直近履歴」で送る |
| ガードレール | 推論前に「最大文字数 → 禁止パターン(正規表現) → Embedding 類似度」で判定し、コマンド実行要求やプロンプトインジェクションを遮断。監査ログに記録 |
| AI 実行 | Codex CLI を非対話・承認なし・サンドボックス・ネットワーク無効で起動。管理者が設定した AGENTS.md と SKILL のみを配置 |
| 表示 | Markdown・mermaid・画像をレンダリング(DOMPurify でサニタイズ、CSP でスクリプト実行を禁止) |
| ファイル | 質問へのファイル添付、AI が生成したファイルのダウンロード。設定日数で自動削除(期限切れ表示) |
| 根拠 | 回答中のナレッジファイル参照をリンク化し、ビューアで表示。変換元の原本 Excel も表示(フロントマター `sheet` で対応シートを選択) |
| ナレッジブラウザ | ナレッジディレクトリをツリー表示し、Markdown / 画像 / テキスト / Excel(参照専用)を表示 |
| 管理画面 | LLM 接続先・デフォルトモデル/選択可能モデル・全体の同時接続数・タイムアウト・圧縮閾値・ガードレール・ファイル保持日数などの設定、AGENTS.md / SKILL の編集、監査ログ |

## 構成

```mermaid
flowchart LR
  B[ブラウザ<br/>Angular] -- HTTPS / Cookie + CSRF --> S[Node.js + Express<br/>REST / SSE]
  S --> DB[(SQLite)]
  S --> G[ガードレール]
  G -- Embedding --> L[軽量モデル<br/>Ollama 等]
  S --> A[Codex CLI<br/>sandbox]
  A -- SKILL --> K[(ナレッジ<br/>ディレクトリ)]
  A -- Responses API --> M[LLM<br/>Ollama / LiteLLM]
  S -- 参照のみ --> K
  S -- 参照のみ --> O[(原本 Excel<br/>ディレクトリ)]
```

| ディレクトリ | 内容 |
|---|---|
| `backend/` | Node.js 22 + TypeScript + Express 5 + better-sqlite3(jest で単体テスト) |
| `frontend/` | Angular 22(standalone / zoneless / signals、Vitest で単体テスト) |
| `e2e/` | Playwright による E2E テスト |
| `scripts/check-licenses.mjs` | 依存ライブラリのライセンス確認 |
| `docs/test-specs/` | テスト仕様書(バックエンド / フロントエンド / E2E) |

## 必要なもの

- Node.js 22 以上
- [Codex CLI](https://github.com/openai/codex)(`npm install -g @openai/codex`。Apache-2.0)
- LLM の接続先(いずれか)
  - Ollama(例: `gpt-oss:20b`)… OpenAI 互換 API `http://<host>:11434/v1`
  - LiteLLM Proxy … 任意のプロバイダを OpenAI 互換 API として公開
- 軽量モデル(推奨): Embedding モデル(例: Ollama の `nomic-embed-text`)。ガードレールの類似度判定と要約に使います。要約専用の chat モデルも指定できます。

## セットアップ

```bash
npm run install:all      # backend / frontend / e2e の依存をインストール
npm run build            # frontend をビルドし、backend をコンパイル
```

起動例:

```bash
cd backend
export KNOWLEDGE_DIR=/srv/knowledge/markdown      # ナレッジ(Markdown など)
export ORIGINALS_DIR=/srv/knowledge/excel         # 原本 Excel(任意)
export DATA_DIR=/var/lib/knowledge-qa             # DB・一時ファイル・エージェント作業領域
export FRONTEND_DIST=../frontend/dist/frontend/browser
export INITIAL_ADMIN_PASSWORD='初期管理者のパスワード'
npm start
```

初回起動時、管理者が存在しなければ `INITIAL_ADMIN_USERNAME`(既定 `admin`)を作成します。`INITIAL_ADMIN_PASSWORD` を省略するとランダムなパスワードを生成し、コンソールに 1 度だけ表示します。

開発時は `npm --prefix backend run dev` と `npm --prefix frontend start`(`/api` を `127.0.0.1:3000` へプロキシ)を使います。
動作確認用のサンプルナレッジは `npx --prefix backend tsx backend/scripts/generate-samples.ts samples` で生成できます。

### 環境変数

| 変数 | 既定値 | 説明 |
|---|---|---|
| `PORT` / `HOST` | `3000` / `127.0.0.1` | 待ち受け。外部公開はリバースプロキシ(TLS)経由を推奨 |
| `DATA_DIR` | `./data` | SQLite・一時ファイル・エージェント作業領域 |
| `KNOWLEDGE_DIR` | `./knowledge` | ナレッジディレクトリ(Web から参照できるのはこの配下のみ) |
| `ORIGINALS_DIR` | なし | 原本 Excel ディレクトリ |
| `FRONTEND_DIST` | なし | Angular のビルド成果物。指定時はこのディレクトリのみ静的配信 |
| `JWT_SECRET` | 自動生成 | 未指定時は `DATA_DIR/.jwt-secret` に生成・保存 |
| `COOKIE_SECURE` | なし | `1` で Cookie に Secure 属性を付与(HTTPS 運用時は必須) |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / 自動生成 | 初期管理者 |
| `AGENT_RUNNER` | `codex` | 初期のエージェント方式(`codex` / `direct`)。以降は管理画面で変更 |
| `LOGIN_RATE_LIMIT` | `10` | 15 分あたりのログイン試行上限(IP ごと) |
| `ALLOW_MOCK_AGENT` | なし | `1` でテスト用モックランナーを許可(**本番では設定しない**) |

ナレッジ・原本ディレクトリはセキュリティのため環境変数でのみ設定でき、管理画面からは変更できません。

## LLM / Codex の設定(管理画面 → 設定)

| 項目 | Ollama の例 | LiteLLM の例 |
|---|---|---|
| 接続先種別 | `ollama` | `litellm` |
| ベース URL | `http://127.0.0.1:11434/v1` | `http://litellm:4000/v1` |
| デフォルトモデル | `gpt-oss:20b` | LiteLLM の `model_name` |
| 選択可能なモデル(1 行 1 つ) | `qwen3:8b` など | LiteLLM の `model_name` |
| API キー | 空欄 | LiteLLM の仮想キー |
| Wire API | `responses`(自動入力) | `responses`(自動入力) |
| 同時接続数 | `2` | `2` |
| タイムアウト(秒) | `300` | `300` |

- **モデル選択**: ユーザはチャット画面ヘッダのプルダウンで、会話(セッション)ごとにモデルを選べます。選択肢は「デフォルトモデル + 選択可能なモデル」です。未選択の会話や、管理者が一覧から外したモデルを選んでいた会話はデフォルトモデルで回答します。回答ごとに使用したモデルが表示されます(API: `GET /api/models`)。
- **Wire API**: 接続先種別を選ぶと自動入力されます(編集不可)。Codex CLI は `wire_api = "chat"` をサポートしなくなったため、どの接続先でも `responses` を使います。ベース URL が空欄か既定値のままなら、接続先種別の既定 URL も自動入力されます。
- **同時接続数**: このソフト全体(全アカウント合計)で同時に実行する LLM 推論の上限です(1〜64)。超えた質問は順番待ちになり、画面に「順番待ち」と表示されます。
- **タイムアウト**: 1 回の推論の上限時間です(10〜3600 秒)。超えるとプロセスを停止してエラーを返します。
- 保存すると `DATA_DIR/agent/codex-home/config.toml` を再生成します(`approval_policy = "never"`、`web_search = "disabled"`、`[sandbox_workspace_write] network_access = false`)。API キーは設定ファイルに書かず、Codex プロセスの環境変数 `QA_LLM_API_KEY` だけで渡します。
- 「接続テスト」で LLM / Embedding / 要約モデルへの疎通を確認できます。
- エージェント方式 `direct` は Codex を使わず、OpenAI 互換の chat API を直接呼び出します(SKILL は使えません)。

### SKILL(ナレッジ検索スキル)の登録

SKILL は GitHub Copilot 互換の形式(`<スキル名>/SKILL.md` と付属ファイル)で `DATA_DIR/agent/skills/` に保存され、Codex 用(`codex-home/skills`)と実行ディレクトリ(`.agents/skills`、`.github/skills`)へ同期されます。

既存の Copilot 用ナレッジ検索スキルは、次のどちらかで登録します。

1. 管理画面 → SKILL でスキルを追加し、`SKILL.md` や付属ファイルの内容を貼り付ける
2. スキルのディレクトリを `DATA_DIR/agent/skills/<スキル名>/` にコピーし、管理画面で何か保存する(または再起動)して同期する

SKILL と AGENTS.md の中の `{{KNOWLEDGE_DIR}}` はナレッジディレクトリ、`{{OUTPUT_DIR}}` は生成ファイルの出力先に置換されます。
回答の根拠は `knowledge://<ナレッジ内の相対パス>` 形式(またはナレッジディレクトリの絶対パス)で書くようにすると、画面でリンクになります。

### 原本 Excel の対応付け

根拠ファイルに対応する原本 Excel は次の順で探します。

1. Markdown のフロントマター `original:`(または `source_excel:` / `source:`)に書かれた原本ディレクトリ内の相対パス
2. 原本ディレクトリ内の同じ相対パスで拡張子が `.xlsx` / `.xlsm` / `.xls` のファイル
3. 原本ディレクトリ内の同じファイル名(拡張子違い)のファイル

フロントマターに `sheet:` があれば、原本の何シート目に対応するかを示します。数値は 1 始まりのシート番号、それ以外はシート名として扱います(数値と同名のシートがあればシート名を優先)。原本リンクを開くと、そのシートが選択された状態で表示されます。

```markdown
---
original: system1/運用手順.xlsx
sheet: 2
---
```

## セキュリティについて

- **公開範囲**: Web から参照できるのは、フロントエンドのビルド成果物と、API 経由のナレッジ / 原本ディレクトリ配下だけです。パスは正規化と `realpath` で検証し、`..`・絶対パス・隠しファイル・ルート外を指すシンボリックリンクを拒否します。プロジェクトディレクトリ、`DATA_DIR`、ナレッジの親ディレクトリは配信しません。
- **認証**: bcrypt でパスワードをハッシュ化。JWT は HttpOnly / SameSite=Strict の Cookie。状態変更 API は Double Submit Cookie で CSRF 対策。ログイン試行はレート制限。
- **ヘッダ**: helmet による CSP(`script-src 'self'`、インラインスクリプト禁止)、`X-Content-Type-Options: nosniff` など。生成ファイル・ナレッジの生ファイルは `CSP: sandbox` 付きで配信します。
- **AI の実行制限**: 推論の前にガードレールで判定。Codex は承認なし・ネットワーク無効のサンドボックスで起動し、配置されるのは管理者が登録した AGENTS.md と SKILL だけです。環境変数は最小限(`PATH`・`HOME`・`CODEX_HOME`・`LANG`・`QA_LLM_API_KEY`)で、JWT 秘密鍵などは渡しません。
- **運用上の推奨**:
  - Codex のサンドボックス(`read-only` / `workspace-write`)は書き込みとネットワークを制限しますが、ホスト上のファイルの**読み取り**は OS の権限に依存します。本システムは専用の OS ユーザー(ナレッジ・データ以外を読めない権限)か、コンテナで実行してください。
  - 外部に公開する場合は TLS を終端するリバースプロキシの背後に置き、`COOKIE_SECURE=1` を設定してください。
  - `ALLOW_MOCK_AGENT` は本番で設定しないでください。

## テスト

```bash
npm run test:backend    # jest(カバレッジ 100%)
npm run test:frontend   # Angular 標準のテストランナー(Vitest)+ カバレッジ
npm run test:e2e        # Playwright(フロントエンドをビルドし、モック AI でサーバを起動)
```

- E2E はサンプルナレッジを `e2e/.work/` に生成し、`ALLOW_MOCK_AGENT=1`・`AGENT_RUNNER=mock` でバックエンドを起動します(LLM は不要)。フロントエンドを作り直すときは `E2E_REBUILD=1` を付けます。
- テスト観点・ケース・カバレッジ結果・未達理由は [`docs/test-specs/`](docs/test-specs/) を参照してください。

## ライセンス確認

```bash
npm run check:licenses
```

`backend` / `frontend` / `e2e` の `node_modules` 配下にある全パッケージ(開発依存を含む)のライセンスを確認し、許可リスト外があれば失敗します。
許可しているのは MIT・ISC・BSD・Apache-2.0 などの寛容なライセンスと、弱いコピーレフトの MPL-2.0 / EPL-2.0(ライブラリを改変して配布しない限り商用利用可)です。

補足:
- `exceljs` が依存する `unzipper@0.10` 経由の `buffers` にはライセンス表記がないため、`backend/package.json` の `overrides` で `unzipper@0.12.5` に置き換えています。
- `dompurify` は `MPL-2.0 OR Apache-2.0` のため Apache-2.0 として利用します。`elkjs`(mermaid の依存)は `EPL-2.0 OR GPL-3.0` のため EPL-2.0 として利用します。
- 外部ツールのライセンス: Codex CLI(Apache-2.0)、Ollama(MIT)、LiteLLM(MIT。`enterprise/` 配下を除く)。
