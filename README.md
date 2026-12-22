# Knowledge Compass

[![backend coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fk-sh%2FShirube%2Fbadges%2Fbackend.json)](https://github.com/k-sh/Shirube/actions/workflows/coverage.yml)
[![frontend coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fk-sh%2FShirube%2Fbadges%2Ffrontend.json)](https://github.com/k-sh/Shirube/actions/workflows/coverage.yml)

<img src="docs/images/social-preview.png" alt="Knowledge Compass ― その問いに、たどるべき知を。ナレッジの AI 司書" width="640" />

**その問いに、たどるべき知を。** ― ナレッジの AI 司書

Knowledge Compass は、システムごとに用意したナレッジ検索エージェント(SKILL)の中から、質問にふさわしいものを選び、根拠となる資料まで案内する Web QA システムです。
AI の実行には、エージェント CLI(**Codex CLI**・**OpenCode**・**Claude Code**・**Gemini CLI**・**GitHub Copilot CLI** から選びます)と **GitHub Copilot 互換の SKILL** を使い、LLM には Ollama・LiteLLM・OpenAI 互換の API・OpenAI の API を接続します。

## 主な機能

### チャット
質問に合うシステムと環境を見極めて、経路・根拠とともに回答します。

<img src="docs/images/screen-chat.png" alt="チャット画面。質問に対して、選んだシステムと環境、思考の過程、回答、根拠の資料へのリンクが表示される" width="720" />

- **会話**: セッション単位で管理し、同じセッションの履歴を踏まえて回答します。会話ごとに使用モデルを選べ、長い履歴は自動で要約して送ります。回答は Markdown・mermaid・画像・色分けしたコードで表示し、Markdown のままコピーできます。
- **道案内**: 質問から対象のシステムと環境を見極め、ふさわしいナレッジ検索エージェント(SKILL)を選んで回答します。選んだ経路と理由を表示し、判断できないときは選択肢で確認します。
- **根拠**: 回答中のナレッジ参照をリンク化し、章の位置まで開けます。Excel などの文書を AI 用に Markdown へ変換してナレッジにした場合は、変換元の原本(Excel・PDF など)も表示し、Excel は対応するシートで開きます。
- **ファイル**: 質問へのファイル添付と、AI が生成したファイルのダウンロードができます(設定日数で自動削除)。
- **安全性**: 推論前のガードレール(文字数・禁止パターン・Embedding 類似度)で危険な要求を遮断します。AI は登録された SKILL だけを使い、ネットワーク無効のサンドボックスで実行します。

### ナレッジブラウザ
根拠の資料やナレッジを、そのまま開いて確かめられます。

<img src="docs/images/screen-knowledge.png" alt="ナレッジ画面。ツリーで選んだ Markdown の手順書が、表と図つきで表示される" width="720" />

- ナレッジをツリー表示し、Markdown・画像・テキスト(コードは色分け、CSV / TSV は表)・HTML・Excel・Word・PowerPoint・PDF を表示します。
- 全文検索とファイル名検索ができます(正規表現・ディレクトリでの絞り込み可)。

### 管理画面
利用者のフィードバックを確かめ、そこから AGENTS.md・SKILL の改善案を作れます(毎日の自動作成も可能)。

<img src="docs/images/screen-admin.png" alt="管理画面のフィードバック・改善案。評価とメモのついたフィードバックの一覧と、改善案を作る操作が表示される" width="720" />

- **設定**: LLM 接続先・モデル・同時接続数・タイムアウト・ガードレール・表示形式の規則などを画面から設定します。
- **AGENT 設定**: AGENTS.md / SKILL を編集します。
- **アカウント**: ログイン、パスワード変更。管理者によるアカウントの追加・削除・ロール変更・停止・パスワード再設定。
- **監査ログ**: 管理者の操作を記録します。

見た目は [`DESIGN.md`](DESIGN.md)(ワインレッドを道しるべの目印に使う「静かな書斎」)に従います。

## クイックスタート

### 必要なもの

- Node.js 24(LTS。22.22.3 以上の 22 系でも動きます)
- エージェント CLI(使う方式のものを 1 つ以上。管理画面の設定で選びます。接続先との組み合わせと詳しい導入は[運用・管理ガイド](docs/admin-guide.md#エージェント方式と接続先の組み合わせ))
  - [Codex CLI](https://github.com/openai/codex)(`npm install -g @openai/codex`。Apache-2.0)… OS のサンドボックスがあります
  - [OpenCode](https://opencode.ai/)(MIT)
  - Claude Code(`npm install -g @anthropic-ai/claude-code`。Anthropic の利用条件に従う)
  - [Gemini CLI](https://github.com/google-gemini/gemini-cli)(`npm install -g @google/gemini-cli`。Apache-2.0)
  - [GitHub Copilot CLI](https://github.com/github/copilot-cli)(`npm install -g @github/copilot`。GitHub のライセンスに従う)… 独自のモデルだけで使い、GitHub のアカウントは使いません
  - 方式 `original-agent`(**既定**)なら CLI は不要です。Knowledge Compass 自身が LLM をツール呼び出し(function calling)つきで呼び、SKILL・AGENTS.md に従ってナレッジの検索と読み取りを行います(ツール呼び出しに対応したモデルが必要です)
  - OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI は OS のサンドボックスがないため、専用の OS ユーザーかコンテナで動かしてください
- LLM の接続先(いずれか)
  - Ollama(例: `gpt-oss:20b`)… OpenAI 互換 API `http://<host>:11434/v1`
  - LiteLLM Proxy … 任意のプロバイダを OpenAI 互換 API として公開
  - vLLM・llama.cpp(`llama-server`)、その他の OpenAI 互換の API、または OpenAI の API

あると良いもの:

- 軽量モデル: Embedding モデル(例: Ollama の `nomic-embed-text`)。ガードレールの類似度判定と要約に使います。要約専用の chat モデルも指定できます。
- 動作環境の目安(CPU・メモリ・ディスクなど)は[運用・管理ガイド](docs/admin-guide.md#動作環境の目安)にあります。

### インストールと起動

ビルドして、環境変数を指定して起動します。

```bash
npm install              # 依存をインストール
npm run build            # frontend をビルドし、backend をコンパイル

cd backend
export KNOWLEDGE_DIR1=/srv/knowledge/markdown     # ナレッジ(Markdown など)のディレクトリ
export KNOWLEDGE_NAME1=knowledge                  # ナレッジの名前(KNOWLEDGE_DIR1 とセットで必ず指定)
export ORIGINALS_DIR1=/srv/knowledge/excel        # 原本(Excel・PDF など)を置くディレクトリ(任意。original: のパスの起点)
export DATA_DIR=/var/lib/knowledge-compass                  # DB・一時ファイル・エージェント作業領域
export FRONTEND_DIST=../frontend/dist/frontend/browser
export INITIAL_ADMIN_PASSWORD='初期管理者のパスワード'
npm start
```

`KNOWLEDGE_DIR<番号>` と `KNOWLEDGE_NAME<番号>` は必ずセットで指定します(どちらかだけだと起動しません)。ナレッジが複数あるときは、`KNOWLEDGE_DIR2` と `KNOWLEDGE_NAME2` のように番号を変えて足します([複数のナレッジ](docs/admin-guide.md#複数のナレッジ))。番号のない `KNOWLEDGE_DIR` / `ORIGINALS_DIR` は使われません(無視されます)。

`http://127.0.0.1:3000` を開き、ユーザ名 `admin` と `INITIAL_ADMIN_PASSWORD` でログインします(省略した場合は、生成されたパスワードがコンソールに 1 度だけ表示されます)。

### 最初の設定

1. 管理画面 → 設定で、LLM の接続先(接続先種別・ベース URL・デフォルトモデル)を設定し、「接続テスト」で疎通を確かめる
2. 管理画面 → ハーネス設計 → AGENT 設定のファイルツリーで、ナレッジ検索スキル(既存の Copilot 用 SKILL をそのまま使える)を登録する
3. チャット画面で質問する

設定項目の詳細、SKILL の構成のしかた、本番でサービスとして動かす方法(Linux の systemd・macOS の launchd)、バックアップと更新は [運用・管理ガイド](docs/admin-guide.md) を参照してください。

## Knowledge Compass に込めた思い

### 解きたい課題
ナレッジはシステムごとに別々に育ち、置き場所も書き方もばらばらです。システムごとに検索エージェント(Copilot 用の SKILL)を用意すれば各システムには詳しく答えられますが、数が増えると「この質問はどれに聞けばいいのか」「本番か開発か」という迷いが生まれ、選び間違えれば的外れな答えが返ります。どこを調べるべきかの判断が、利用者の負担になっていました。

### 目指す姿
Knowledge Compass は、その判断を引き受けます。質問から関係するシステムと環境(本番・セカンダリ・開発など)を見極め、ふさわしいエージェントを選んで調べ、根拠の資料と原本まで案内します。利用者はシステムを意識せずに質問でき、新しいシステムは SKILL を登録すれば道が 1 本増えます。

### 名前の由来
**Knowledge Compass** は「知識の羅針盤」です。どこを調べればよいか迷ったときに向かう先を指し示し、まず正しい場所へ案内するという役割を名前に込めました。

### AI 司書として
Knowledge Compass のふるまいは、図書館の司書のレファレンスサービスに近いものです。答えを自分で作るのではなく、問いを聞いてふさわしい棚を選び、資料まで案内します。「ナレッジの AI 司書」は、その役割の説明です。

### 大切にしていること
- **選んだ理由が見える**: 答えには、どのシステムのどの資料に基づくかを必ず添え、利用者が自分で確かめられるようにします。
- **迷ったら確かめる**: 対象のシステムや環境が質問から判断できないときは、推測で選ばず、利用者に確認します(入口の SKILL の手順として定める)。
- **安全に任せる**: AI は登録された SKILL しか使えず、推論前のガードレールとサンドボックスで任意のコマンド実行を防ぎます。
- **手元で完結する**: ローカル LLM(Ollama)や自前の LiteLLM だけで動かせ、データを外に出しません。
- **育てやすい**: 既存の Copilot 用 SKILL をそのまま登録でき、システムごとに独立して改善できます。

## 構成

```mermaid
flowchart LR
  B[ブラウザ<br/>Angular] -- HTTPS / Cookie + CSRF --> S[Node.js + Express<br/>REST / SSE]
  S --> DB[(SQLite)]
  S --> G[ガードレール]
  G -- Embedding --> L[軽量モデル<br/>Ollama 等]
  S --> A[エージェント CLI<br/>Codex / OpenCode / Claude Code / Gemini CLI]
  A -- SKILL --> K[(ナレッジ<br/>ディレクトリ)]
  A -- LLM の API --> M[LLM<br/>Ollama / LiteLLM / vLLM / llama.cpp / OpenAI 等]
  S -- 参照のみ --> K
  S -- 参照のみ --> O[(原本<br/>ディレクトリ)]
```

## ドキュメント

| 資料 | 対象 | 内容 |
|---|---|---|
| [利用ガイド](docs/user-guide.md) | 利用者 | ファイルの表示形式、HTML・Word・PowerPoint・PDF の表示、ナレッジの検索 |
| [運用・管理ガイド](docs/admin-guide.md) | 管理者 | 環境変数、サービスとしての起動(systemd・launchd)、エージェント方式と LLM の設定、SKILL の登録、原本の対応付け、セキュリティ、バックアップと更新 |
| [`CHANGELOG.md`](CHANGELOG.md) | 管理者・開発者 | バージョンごとの変更と、更新時の作業 |
| [開発者ガイド](docs/development.md) | 開発者 | 開発の進め方(仕様駆動)、ディレクトリ構成、Node.js のバージョン、開発時の起動、テスト、整形とリンタ、バージョンとリリース、ライセンス確認 |
| [`DESIGN.md`](DESIGN.md) | 開発者 | デザインシステム |
| [`.kiro/specs/`](.kiro/specs/) | 開発者 | 仕様(要件・設計・タスク) |
| [`docs/test-specs/`](docs/test-specs/) | 開発者 | テスト仕様書 |

## ライセンス

Knowledge Compass は [Apache License 2.0](LICENSE) で提供します。
依存ライブラリと外部ツールのライセンスは、[開発者ガイドの「ライセンス確認」](docs/development.md#ライセンス確認) を参照してください。
