# Shirube(しるべ)

**その問いに、たどるべき知を。**

Shirube は、システムごとに用意したナレッジ検索エージェントの中から、質問ごとにふさわしいものを見極めて選び取り、根拠となる資料まで案内する Web QA システムです。
AI の実行には **Codex CLI** と **GitHub Copilot 互換の SKILL** を使い、LLM には **Ollama** または **LiteLLM 経由の任意の API** を接続します。

- 仕様(cc-sdd): [`.kiro/specs/`](.kiro/specs/)(システム全体: `knowledge-qa-system`、画面ごと: `login-view` / `account-view` / `chat-view` / `knowledge-view` / `admin-view`)
- デザイン: [`DESIGN.md`](DESIGN.md)
- テスト仕様書: [`docs/test-specs/`](docs/test-specs/)

## Shirube に込めた思い

### 解きたい課題
社内のナレッジは、システムごとに別々に育ってきました。手順書も、設定値の一覧も、障害対応の記録も、システムごとに置き場所と書き方が違います。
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

### 大切にしていること
- **選んだ理由が見える**: 答えには、どのシステムのどの資料に基づくかを必ず添え、利用者が自分で確かめられるようにします。
- **迷ったら確かめる**: 対象のシステムや環境が質問から判断できないときは、推測で選ばず、利用者に確認します(入口の SKILL の手順として定める)。
- **安全に任せる**: AI は登録された SKILL しか使えず、推論前のガードレールとサンドボックスで任意のコマンド実行を防ぎます。
- **社内で完結する**: ローカル LLM(Ollama)や社内の LiteLLM だけで動かせ、データを外に出しません。
- **育てやすい**: 既存の Copilot 用 SKILL をそのまま登録でき、システムごとに独立して改善できます。

## 主な機能

| 分類 | 内容 |
|---|---|
| アカウント | ログイン/ログアウト、パスワード変更、管理者によるアカウント追加・削除・ロール変更・停止・パスワード再設定 |
| チャット | ユーザごとの会話履歴をセッション単位で表示(作成・改名・削除)。質問時に同一セッションの履歴をコンテキストとして渡す。セッションごとに使用モデルを選択 |
| 履歴圧縮 | 履歴件数が閾値を超えたら古い部分を要約(軽量モデル / Embedding 抽出 / 先頭抽出)し、「要約 + 直近履歴」で送る |
| ガードレール | 推論前に「最大文字数 → 禁止パターン(正規表現) → Embedding 類似度」で判定し、コマンド実行要求やプロンプトインジェクションを遮断。監査ログに記録 |
| AI 実行 | Codex CLI を非対話・承認なし・サンドボックス・ネットワーク無効で起動。管理者が設定した AGENTS.md と SKILL のみを配置 |
| 表示 | Markdown・mermaid・画像をレンダリング(DOMPurify でサニタイズ、CSP でスクリプト実行を禁止)。言語名付きのコードブロックは highlight.js で色分け(C・Makefile・TypeScript・YAML・JSON・SQL・bash・JavaScript・Python・XML)。回答はボタンで Markdown のままコピー可能。見た目は [`DESIGN.md`](DESIGN.md)(ワインレッドを道しるべの目印に使う「静かな書斎」)に従い、アイコンは Lucide の線のアイコン |
| ファイル | 質問へのファイル添付、AI が生成したファイルのダウンロード。設定日数で自動削除(期限切れ表示) |
| 根拠 | 回答中のナレッジファイル参照をリンク化し、ビューアで表示(`[名前](knowledge/<パス>#<章>)` で章を指定可)。変換元の原本 Excel も表示(フロントマター `sheet` で対応シートを選択) |
| ナレッジブラウザ | ナレッジディレクトリをツリー表示し、Markdown / 画像 / テキスト / HTML / Excel・Word・PowerPoint(参照専用)を表示。Excel は列幅・行の高さ・非表示・結合・基本書式・埋め込み画像を反映し、Markdown は見出しの章へのリンク(同じファイル内・別ファイル)で移動できる。テキストファイルは表示形式ごとに行番号付きで表示し、コード(C ソース・ヘッダ、Makefile、TypeScript、YAML、JSON、SQL)は色分け、CSV / TSV は表とテキストを切り替えられる(表示形式の決め方は下記)。HTML はスクリプトを止めた隔離枠で表示し、Word はページの体裁で、PowerPoint はスライドごとに表示する(下記) |
| ナレッジの検索 | ナレッジ画面のサイドバーから、全文検索(テキスト系のファイルのみ)とファイル名検索。部分一致と正規表現、大文字・小文字の区別、ディレクトリでの絞り込み(正規表現可)に対応し、一致した行からコードの該当行・Markdown の章へ移動できる(下記) |
| 管理画面 | LLM 接続先・デフォルトモデル/選択可能モデル・全体の同時接続数・タイムアウト・圧縮閾値・ガードレール・ファイル保持日数などの設定、表示形式の規則、AGENTS.md / SKILL の編集、監査ログ |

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
npm install              # ルートと backend / frontend / e2e の依存をインストールし、git の pre-commit フックを有効にする
npm run build            # frontend をビルドし、backend をコンパイル
```

起動例:

```bash
cd backend
export KNOWLEDGE_DIR=/srv/knowledge/markdown      # ナレッジ(Markdown など)
export ORIGINALS_DIR=/srv/knowledge/excel         # 原本 Excel(任意)
export DATA_DIR=/var/lib/shirube                  # DB・一時ファイル・エージェント作業領域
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
| `LOGIN_RATE_LIMIT` | `10` | 15 分あたりのログイン失敗の上限(IP ごと)。パスワード変更の失敗にも同じ上限を利用者ごとに適用 |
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
回答の根拠は、Codex の作業ディレクトリからの相対パスで書いた通常の Markdown リンクにします。作業ディレクトリは質問ごとに用意され、ナレッジはその中の `knowledge/` にあります。

```markdown
[運用手順.md](knowledge/system1/運用手順.md)
[日次バッチ](knowledge/system1/運用手順.md#日次バッチ)   ← 章の指定
[手順書](<knowledge/system 1/手順 書.md>)               ← 空白を含むパスは <> で囲む
```

- ナレッジ内に実在するファイルだけがリンクと根拠一覧になります。`../AGENTS.md` や `attachments/` などナレッジ外を指すリンク、存在しないファイルへのリンクは表示名だけが残ります。
- 既定の AGENTS.md とサンプルの SKILL はこの書き方を指示します。既存の SKILL で、根拠を別の形式で書くよう指示している場合は書き換えてください。
- 互換のため `knowledge://<ナレッジ内の相対パス>` やナレッジディレクトリの絶対パスもリンクになります(以前の既定 AGENTS.md を保存したままの環境でも動きます)。

#### システムごとのエージェントを選び取る構成

Shirube の狙いどおりに、質問ごとにふさわしいナレッジを選ぶには、SKILL を次の 2 層で登録します。

| 層 | 役割 | 例 |
|---|---|---|
| 入口(道しるべ)の SKILL | 質問から対象のシステムと環境を見極め、使うべきシステム別 SKILL を選ぶ。判断できないときは利用者に確認する | `qa-router` |
| システム別の SKILL | 担当システムのナレッジを、そのシステムに合ったやり方で検索する(既存の Copilot 用 SKILL をそのまま使える) | `system1-search`、`system2-search`、`manual-search` |

- AGENTS.md で「ナレッジに関する質問では、まず入口の SKILL を使う」ことを指示しておくと、どの質問でも同じ手順で選ぶようになります。
- システムが増えたら、システム別の SKILL を追加し、入口の SKILL の選択肢に加えます。他のシステムの SKILL を変更する必要はありません。
- 入口の SKILL には、各システムの担当範囲(扱う業務・画面・用語)と、環境の見分け方を具体的に書くと、選び間違いが減ります。

#### 経路と確認の表示

回答の上には、AI が選んだ「システム › 環境 › エージェント(SKILL)」の経路と選んだ理由が表示されます。対象を決めきれないときは、回答の代わりに選択肢付きの確認が表示されます。

- 管理画面 → 設定 → 画面の「案内できるシステム」に、システムの表示名を 1 行 1 件(最大 20 件)で登録します。ウェルカム画面に一覧が表示され、AGENTS.md の `{{SYSTEMS}}` にも埋め込まれます。未登録のときはシステム名の照合を行いません。
- AI は回答の最後に ```` ```shirube ```` のコードブロック(JSON)で経路または確認を書きます。書き方は既定の AGENTS.md の「経路と確認の書き方」にあります。登録されていない SKILL 名・システム名の経路や、形式の誤りは無視され、回答はそのまま表示されます。
- **既存の環境を更新する場合**: 既定の AGENTS.md は、AGENTS.md がまだ保存されていない新しい環境にだけ使われます。すでに AGENTS.md を保存している環境では、管理画面 → AGENTS.md に「経路と確認の書き方」の節(`backend/src/services/agent/agent-workspace.ts` の `DEFAULT_AGENTS_MD` を参照)を追記してください。追記しなくても回答はできますが、経路と確認は表示されません。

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
- **認証**: bcrypt でパスワードをハッシュ化。JWT は HttpOnly / SameSite=Strict の Cookie。パスワードを変更・再設定すると、そのユーザの発行済みのセッション(ほかの端末を含む)は無効になります(変更した画面はそのまま使えます)。状態変更 API は Double Submit Cookie で CSRF 対策。ログインとパスワード変更の失敗はレート制限(パスワード変更は利用者ごと)。
- **ヘッダ**: helmet による CSP(`script-src 'self'`、インラインスクリプト禁止)、`X-Content-Type-Options: nosniff` など。生成ファイル・ナレッジの生ファイルは `CSP: sandbox` 付きで配信します。
- **生成ファイルの上限**: AI の生成ファイルは 1 回の回答で 20 件まで、1 ファイルは添付と同じサイズ上限(`maxUploadMb`)までを登録します。超えたものは登録せず、監査ログ(`output_too_large`)に残します。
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

## 整形とリンタ

```bash
npm run format          # Prettier で整形(backend / frontend / e2e)
npm run lint            # ESLint(TypeScript・Angular のテンプレートとアクセシビリティの規則)
npm run check           # 整形の確認 + ESLint
```

- Prettier の設定はルートの `.prettierrc.json`、ESLint の設定は各パッケージの `eslint.config.mjs` です。ルートの `scripts/` は backend の Prettier・ESLint(`backend/eslint.tools.config.mjs`)で確かめます。
- Angular のテンプレート(`.html` と `@Component` の `template`)は、空白が表示に影響するため Prettier では整形しません(`.prettierignore` でエディタの保存時の整形からも外します)。ESLint の確認は行います。
- git の pre-commit フック([husky](https://typicode.github.io/husky/)・[lint-staged](https://github.com/lint-staged/lint-staged)。どちらも MIT)が、コミットするファイルだけを、属するパッケージの Prettier で整形し ESLint を通します。frontend だけを変えたときは frontend の確認だけが走ります。
  - フックはルートで `npm install` したとき(`prepare` スクリプト)に自動で有効になります。clone した人が別の手順を行う必要はありません。
  - 整形の修正はそのままコミットに含まれます。ESLint のエラーが残るとコミットは中止され、作業ツリーは元に戻ります。
  - 設定は `.husky/pre-commit`、各パッケージの `.lintstagedrc.json`、ルートの `.lintstagedrc.mjs`(`scripts/` 用)です。

## テキストファイルの表示形式

ナレッジのテキストファイルは、次の順で表示形式を決めます(画像・Excel は拡張子だけで決まり、規則の対象外)。

1. 管理画面の「設定 > 画面 > 表示形式の規則」を上の行から評価し、最初に一致した規則を使う。条件は「拡張子」(例: `.ddl` → SQL)・「ファイル名」(例: `Jenkinsfile` → プレーンテキスト)・「ディレクトリ」(ナレッジ内の相対パス。例: `system1/sql` → SQL)。表示形式に Markdown も選べる
2. 既定の表

   | 表示形式 | 拡張子・ファイル名 |
   |---|---|
   | C | `.c` `.h` |
   | Makefile | `Makefile` `makefile` `GNUmakefile` `.mk` |
   | TypeScript | `.ts` `.tsx` `.mts` `.cts` |
   | YAML / JSON / SQL / XML | `.yaml` `.yml` / `.json` / `.sql` / `.xml` |
   | CSV / TSV | `.csv` / `.tsv` |
   | プレーンテキスト | `.txt` `.log` |
   | HTML | `.html` `.htm` |
   | Markdown | `.md` `.markdown` |

3. どれにも当たらないファイルは、先頭 4KB が UTF-8 で読めて NUL を含まなければプレーンテキスト(拡張子なし・独自拡張子のテキスト)、それ以外はプレビュー非対応

種類(Word・PowerPoint・Excel のプレビューの可否を含む)は、画面に出るファイル名の拡張子で決めます。シンボリックリンクはリンクの名前で決め、リンク先の名前は使いません。

色分けは 512KB までのファイルに行い、CSV / TSV の表は先頭 2,000 行まで表示します(全体は「テキスト」で確認できます)。

## HTML・Word・PowerPoint の表示

- **HTML**: スクリプトを許可しない枠(`sandbox="allow-same-origin"`)で表示します。配信口 `/api/knowledge/html/<root>/<パス>` は
  `Content-Security-Policy: sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; …` を付けるため、
  URL を直接開いてもスクリプトは動かず、外部サイトの画像・CSS は読み込まれません。HTML からの相対パスで参照された画像・CSS・フォント(ナレッジ内)は表示されます。
  枠の中のリンクは、ナレッジ内のファイルならナレッジ画面で開き、http / https は新しいタブで開きます。「ソース」で色分けした HTML も確認できます
- **Word(.docx)**: docx-preview(Apache-2.0)でページの体裁(用紙・余白・見出し・表・画像・ヘッダー / フッター)を再現します
- **PowerPoint(.pptx)**: @aiden0z/pptx-renderer(Apache-2.0)でスライドを縦に並べ、図形・テキスト・画像・表・グラフを表示します。外部メディアは読み込みません
- Word・PowerPoint はサーバで事前に確認し(50MB 以下、展開後 300MB 以下、エントリ 10,000 以下)、超えるもの・壊れたもの・旧形式(.doc / .ppt)はダウンロードを案内します。
- Excel(.xlsx / .xlsm)も表示の前に確認し(10MB 以下、展開後 100MB 以下、エントリ 10,000 以下)、超えるもの・壊れたものはダウンロードを案内します。
  表示ライブラリはこれらのファイルを開いたときだけ読み込みます
- AI のナレッジ検索(SKILL)は Word・PowerPoint の中身を読みません。検索対象にする場合は、Markdown などへ変換したものをナレッジに置いてください

## ナレッジの検索

ナレッジ画面のサイドバー上部の検索欄から検索します。

| 指定 | 内容 |
|---|---|
| 全文 / ファイル名 | 全文はファイルの中身を行ごとに、ファイル名は名前(ディレクトリを含まない)を検索します |
| 正規表現 | オフ(既定)は部分一致。オンは JavaScript の正規表現(Unicode モード。`\_`・`\<` など Unicode モードで誤りになる書き方は通常のモードで解釈します)。例: `E\d{3}`、`^## `、`timeout\s*[:=]` |
| 大文字・小文字を区別 | 英字の大文字・小文字を区別します(既定は区別しない)。ディレクトリの条件にも適用します |
| ディレクトリで絞り込み | ファイルの上位ディレクトリ(ナレッジ内の相対パス)のどれかが一致するファイルだけを検索します。例: `system1`(配下すべて)、`code/logs/`(末尾・先頭の `/` も可)、正規表現で `本番$`(各システムの「本番」ディレクトリ)、`^(system1\|manual)/` |

- **全文検索の対象**: 表示形式の判定(上記)で Markdown・テキスト・HTML になるファイルだけです。画像・Excel・Word・PowerPoint・その他のバイナリは読みません。2MB を超えるファイルも読まず、その数を表示します
- **結果からの移動**: 一致した行を押すと、コード・テキスト・CSV / TSV(「テキスト」)・HTML(「ソース」)は該当行に帯を付けて表示し、Markdown はその行の直前の見出しへ移動します。URL に `line=<行番号>` が付くので共有できます
- **上限**: 1 回の検索で一致したファイル 200 件、1 ファイルあたり 50 行、全体で 1,000 行、走査するファイル 20,000 件、ディレクトリの階層 20、処理時間 5 秒。上限に達したら途中までの結果と、その旨の案内を表示します
- **安全性**: 照合はサーバの別スレッド(`worker_threads`)で行い、時間を超えたら止めます。正規表現が極端に遅くなっても、チャットなど他の処理は止まりません。同時に実行できる検索は全体で 4 件、1 人 1 件までで(新しく検索すると実行中の検索は中止します)、1 人 1 分あたり 60 回までです。
  隠しファイルと、ナレッジの外・隠しディレクトリの中を指すシンボリックリンクは、ツリーと同じく検索しません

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
