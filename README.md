<img src="docs/images/social-preview.png" alt="Shirube ― その問いに、たどるべき知を。ナレッジの AI 司書" width="640" />

# Shirube(しるべ)

[![backend coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fk-sh%2FShirube%2Fbadges%2Fbackend.json)](https://github.com/k-sh/Shirube/actions/workflows/coverage.yml)
[![frontend coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fk-sh%2FShirube%2Fbadges%2Ffrontend.json)](https://github.com/k-sh/Shirube/actions/workflows/coverage.yml)

**その問いに、たどるべき知を。** ― ナレッジの AI 司書

Shirube は、システムごとに用意したナレッジ検索エージェントの中から、質問ごとにふさわしいものを見極めて選び取り、根拠となる資料まで案内する Web QA システムです。
図書館の司書が、問いを聞いてふさわしい棚を選び、資料まで案内するように、Shirube は問いに合うシステムのナレッジを選び、根拠の資料まで案内します。
AI の実行には **Codex CLI** と **GitHub Copilot 互換の SKILL** を使い、LLM には **Ollama** または **LiteLLM 経由の任意の API** を接続します。

## Shirube に込めた思い

### 解きたい課題
ナレッジは、システムごとに別々に育ってきました。手順書も、設定値の一覧も、障害対応の記録も、システムごとに置き場所と書き方が違います。
そこで、システムごとにナレッジ検索エージェント(Copilot 用の SKILL)を用意すれば、そのシステムのことには詳しく答えられるようになります。

ところが、エージェントが増えるほど、新しい迷いが生まれます。「この質問はどのエージェントに聞けばいいのか」「本番の話か、開発環境の話か」。
聞く相手を間違えれば、もっともらしいけれど的外れな答えが返ってきます。どのナレッジを使うべきかを判断すること自体が、利用者の負担になっていました。

### 目指す姿
Shirube は、その「どこを調べるべきか」の判断を引き受けます。

1. 質問を読み、関係するシステムと環境(本番・セカンダリ・開発など)を見極める
2. 数あるナレッジ検索エージェントの中から、その問いにふさわしいものを選び取る
3. 選んだエージェントで調べ、答えを返す
4. どのシステムのどの資料に基づくかを根拠として示し、原本の Excel まで道案内する

利用者は、どのシステムの資料かを意識せずに質問できます。エージェントを作る人は、担当システムのエージェントを磨くことに集中できます。
新しいシステムが加わっても、そのシステムのエージェント(SKILL)を登録すれば、Shirube が選べる道が 1 本増えます。

### 名前の由来
**しるべ(標・導)** は、道しるべの「しるべ」です。分かれ道に立ち、行き先ごとに進むべき方向を示す目印のことで、
「導く」「手引き」という意味も持ちます。本に挟む「しおり」も、もとは「枝折り(しおり)」と呼ばれる、山道で枝を折って帰り道の目印にしたものでした。

- 分かれ道 …… システムごとに枝分かれしたナレッジ
- 道しるべ …… 問いに応じて、たどるべき道(ナレッジ)を選んで示す Shirube
- たどり着く先 …… 根拠の資料と、その原本

答えそのものを作り込むよりも先に、まず「正しい場所へ案内する」こと。その役割を名前に込めました。
テーマカラーのワインレッドは、道標や栞紐に使われてきた赤い目印にならい、「ここをたどればよい」という印の色として使っています。

### AI 司書として
Shirube のふるまいは、図書館の司書のレファレンスサービスに近いものです。司書は自分の知識で答えを作るのではなく、問いを聞き、ふさわしい棚を選び、資料まで案内します。

| 司書の仕事 | Shirube |
|---|---|
| 問いの分野から、どの棚・どの専門の資料を見るかを決める | 問いに合うシステムのナレッジ検索エージェントを選ぶ(経路の表示) |
| 何を知りたいのかを聞き返して絞り込む(レファレンスインタビュー) | 対象を決めきれないときは選択肢で確認する |
| 答えだけでなく、資料の場所を示す | 根拠の資料と原本へのリンクを添える |
| どう調べたかを伝える | 思考の過程を見せる |
| 利用者の声で案内の仕方を良くしていく | フィードバックから AGENTS.md・SKILL の改善案を作る |

名前は道しるべの Shirube のまま、「ナレッジの AI 司書」をその役割の説明として使います。

### 大切にしていること
- **選んだ理由が見える**: 答えには、どのシステムのどの資料に基づくかを必ず添え、利用者が自分で確かめられるようにします。
- **迷ったら確かめる**: 対象のシステムや環境が質問から判断できないときは、推測で選ばず、利用者に確認します(入口の SKILL の手順として定める)。
- **安全に任せる**: AI は登録された SKILL しか使えず、推論前のガードレールとサンドボックスで任意のコマンド実行を防ぎます。
- **手元で完結する**: ローカル LLM(Ollama)や自前の LiteLLM だけで動かせ、データを外に出しません。
- **育てやすい**: 既存の Copilot 用 SKILL をそのまま登録でき、システムごとに独立して改善できます。

## 主な機能

| 分類 | 内容 |
|---|---|
| チャット | 会話をセッション単位で管理し、同じセッションの履歴を踏まえて回答。会話ごとに使用モデルを選択。長い履歴は自動で要約して送る。回答は Markdown・mermaid・画像・色分けしたコードで表示し、Markdown のままコピーできる |
| 道案内 | 質問から対象のシステムと環境を見極め、ふさわしいナレッジ検索エージェント(SKILL)を選んで回答。選んだ経路と理由を表示し、判断できないときは選択肢で確認する |
| 根拠 | 回答中のナレッジ参照をリンク化し、章の位置まで開ける。変換元の原本 Excel も対応するシートで表示 |
| ナレッジブラウザ | ナレッジをツリー表示し、Markdown・画像・テキスト(コードは色分け、CSV / TSV は表)・HTML・Excel・Word・PowerPoint を表示。全文検索とファイル名検索(正規表現・ディレクトリでの絞り込み可) |
| ファイル | 質問へのファイル添付、AI が生成したファイルのダウンロード(設定日数で自動削除) |
| 安全性 | 推論前のガードレール(文字数・禁止パターン・Embedding 類似度)で危険な要求を遮断。AI は登録された SKILL だけを使い、ネットワーク無効のサンドボックスで実行 |
| アカウント | ログイン、パスワード変更。管理者によるアカウントの追加・削除・ロール変更・停止・パスワード再設定 |
| 管理画面 | LLM 接続先・モデル・同時接続数・タイムアウト・ガードレール・表示形式の規則などの設定、AGENTS.md / SKILL の編集、監査ログ |

見た目は [`DESIGN.md`](DESIGN.md)(ワインレッドを道しるべの目印に使う「静かな書斎」)に従います。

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

## クイックスタート

### 必要なもの

- Node.js 24(LTS。22.22.3 以上の 22 系でも動きます)
- [Codex CLI](https://github.com/openai/codex)(`npm install -g @openai/codex`。Apache-2.0)
- LLM の接続先(いずれか)
  - Ollama(例: `gpt-oss:20b`)… OpenAI 互換 API `http://<host>:11434/v1`
  - LiteLLM Proxy … 任意のプロバイダを OpenAI 互換 API として公開
- 動作環境の目安(CPU・メモリ・ディスクなど)は[運用・管理ガイド](docs/admin-guide.md#動作環境の目安)にあります
- 軽量モデル(推奨): Embedding モデル(例: Ollama の `nomic-embed-text`)。ガードレールの類似度判定と要約に使います。要約専用の chat モデルも指定できます。

### インストールと起動

```bash
npm install              # 依存をインストール
npm run build            # frontend をビルドし、backend をコンパイル
# 動かすだけなら、ビルドのあとで開発用の依存を消すのがおすすめです(約 1GB 減ります)
npm --prefix backend prune --omit=dev
rm -rf frontend/node_modules e2e/node_modules node_modules

cd backend
export KNOWLEDGE_DIR1=/srv/knowledge/markdown     # ナレッジ(Markdown など)のディレクトリ
export KNOWLEDGE_NAME1=knowledge                  # ナレッジの名前(KNOWLEDGE_DIR1 とセットで必ず指定)
export ORIGINALS_DIR1=/srv/knowledge/excel        # 原本 Excel(任意)
export DATA_DIR=/var/lib/shirube                  # DB・一時ファイル・エージェント作業領域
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

## ドキュメント

| 資料 | 対象 | 内容 |
|---|---|---|
| [利用ガイド](docs/user-guide.md) | 利用者 | ファイルの表示形式、HTML・Word・PowerPoint の表示、ナレッジの検索 |
| [運用・管理ガイド](docs/admin-guide.md) | 管理者 | 環境変数、サービスとしての起動(systemd・launchd)、LLM / Codex の設定、SKILL の登録、原本 Excel の対応付け、セキュリティ、バックアップと更新 |
| [`CHANGELOG.md`](CHANGELOG.md) | 管理者・開発者 | バージョンごとの変更と、更新時の作業 |
| [開発者ガイド](docs/development.md) | 開発者 | ディレクトリ構成、Node.js のバージョン、開発時の起動、テスト、整形とリンタ、バージョンとリリース、ライセンス確認 |
| [`DESIGN.md`](DESIGN.md) | 開発者 | デザインシステム |
| [`.kiro/specs/`](.kiro/specs/) | 開発者 | 仕様(要件・設計・タスク) |
| [`docs/test-specs/`](docs/test-specs/) | 開発者 | テスト仕様書 |

## ライセンス

Shirube は [Apache License 2.0](LICENSE) で提供します。
依存ライブラリと外部ツールのライセンスは、[開発者ガイドの「ライセンス確認」](docs/development.md#ライセンス確認) を参照してください。
