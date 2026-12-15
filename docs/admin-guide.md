# 運用・管理ガイド

Shirube を設置・運用する管理者向けに、環境変数、複数のナレッジ、サービスとしての起動、LLM と Codex の設定、SKILL の登録、原本 Excel の対応付け、セキュリティ、バックアップと更新を説明します。
導入の最短手順は [README のクイックスタート](../README.md#クイックスタート) を参照してください。

## 環境変数

| 変数 | 既定値 | 説明 |
|---|---|---|
| `PORT` / `HOST` | `3000` / `127.0.0.1` | 待ち受け。外部公開はリバースプロキシ(TLS)経由を推奨 |
| `DATA_DIR` | `./data` | SQLite・一時ファイル・エージェント作業領域 |
| `KNOWLEDGE_DIR` | `./knowledge` | ナレッジディレクトリ(Web から参照できるのはこの配下のみ)。ナレッジが 1 つのときに使う |
| `ORIGINALS_DIR` | なし | 原本 Excel ディレクトリ(`KNOWLEDGE_DIR` と組で使う) |
| `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` | なし | 複数のナレッジのディレクトリと名前(例 `KNOWLEDGE_DIR1` と `KNOWLEDGE_NAME1`。[複数のナレッジ](#複数のナレッジ))。番号のない `KNOWLEDGE_DIR` とは同時に指定できない |
| `ORIGINALS_DIR<番号>` | なし | 番号のナレッジの原本 Excel ディレクトリ(原本のないナレッジは書かない) |
| `FRONTEND_DIST` | なし | Angular のビルド成果物。指定時はこのディレクトリのみ静的配信 |
| `JWT_SECRET` | 自動生成 | 未指定時は `DATA_DIR/.jwt-secret` に生成・保存 |
| `COOKIE_SECURE` | なし | `1` で Cookie に Secure 属性を付与(HTTPS 運用時は必須) |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / 自動生成 | 初期管理者 |
| `AGENT_RUNNER` | `codex` | 初期のエージェント方式(`codex` / `direct`)。以降は管理画面で変更 |
| `LOGIN_RATE_LIMIT` | `10` | 15 分あたりのログイン失敗の上限(IP ごと)。パスワード変更の失敗にも同じ上限を利用者ごとに適用 |
| `ALLOW_MOCK_AGENT` | なし | `1` でテスト用モックランナーを許可(**本番では設定しない**) |

ナレッジ・原本ディレクトリはセキュリティのため環境変数でのみ設定でき、管理画面からは変更できません。

## 複数のナレッジ

システムごとにナレッジディレクトリが分かれている場合は、番号付きの環境変数で、番号ごとにディレクトリと名前を登録します。各ナレッジは別々に表示・検索され、AGENTS.md と SKILL からは番号のプレースホルダ `{{KNOWLEDGE_DIR<番号>}}` で参照します([SKILL の登録](#skillナレッジ検索スキルの登録))。

```bash
KNOWLEDGE_DIR1=/srv/shirube/knowledge/system1
KNOWLEDGE_NAME1=system1
ORIGINALS_DIR1=/srv/shirube/originals/system1
KNOWLEDGE_DIR2=/srv/shirube/knowledge/system2
KNOWLEDGE_NAME2=system2
KNOWLEDGE_DIR3=/srv/shirube/manual
KNOWLEDGE_NAME3=manual
```

- 番号は 1〜99 で、先頭に 0 を付けません。連続していなくてもかまいません。番号の小さい順に画面の選択欄に並び、最初のナレッジが既定で表示されます。
- 名前は英小文字・数字・ハイフン(先頭は英小文字か数字、64 文字以内)です。根拠リンクやナレッジ画面の URL に使われます。
- 値が空の変数は、書いていないものとして扱います。相対パスは起動したディレクトリからのパスです。
- 次の場合は、変数名を示すエラーで起動しません: 名前(`KNOWLEDGE_NAME<番号>`)のない `KNOWLEDGE_DIR<番号>`、`KNOWLEDGE_DIR<番号>` のない名前・原本、番号・名前の規則違反、名前の重複、番号付きと番号なしの `KNOWLEDGE_DIR` / `ORIGINALS_DIR` の併用。
- 存在しないディレクトリを登録しても起動はできます。そのナレッジを選ぶと、ツリーに「ディレクトリが見つかりません」と表示されます。
- 各番号に何が設定されているかは、管理画面 → 監査ログ / システムのシステム情報で確認できます。

番号付きで登録すると(1 つだけでも)、ナレッジのパスの先頭がナレッジの名前になります。

| | 作業ディレクトリ内の置き場所 | 根拠リンク・ナレッジ画面の URL のパス |
|---|---|---|
| 番号なし(`KNOWLEDGE_DIR`) | `knowledge/` | ナレッジ内の相対パス(例 `system1/手順.md`) |
| 番号付き(`KNOWLEDGE_DIR<番号>`) | `knowledge/<名前>/` | `<名前>/<ナレッジ内の相対パス>`(例 `system1/手順.md`) |

- スキルが参照するナレッジは、そのスキルのファイルに書いた `{{KNOWLEDGE_DIR<番号>}}` で決まります(管理画面 → SKILL の各スキルに表示されます)。`{{KNOWLEDGE_ROOT}}`(`knowledge/`)を書いたスキルは、すべてのナレッジを参照します。既定のサンプルスキル `knowledge-search` はこれを使い、すべてのナレッジを調べます。
- 設定されていない番号の `{{KNOWLEDGE_DIR<番号>}}` を含む AGENTS.md・SKILL のファイルは保存できません。環境変数からナレッジを外したなどで、保存済みのファイルに設定されていない番号が残った場合は、次のようになります。管理画面の SKILL・AGENTS.md タブに警告が出るので、プレースホルダを直してください。
  - SKILL: そのスキルは AI に渡されません
  - AGENTS.md: 質問への回答がエラーになります
  - 起動時にも、それぞれをサーバのログに `[warn]` で出します
- 表示形式の規則(管理画面 → 設定)のディレクトリ条件は、ナレッジの名前から始まるパスで判定します。ナレッジ画面の検索のディレクトリの絞り込みは、ナレッジの名前から始まるパスでも、ナレッジ内の相対パスでも書けます。

### 1 つのナレッジから移行する

以前の `KNOWLEDGE_DIR` の直下にシステムごとのディレクトリ(`system1/`、`system2/` …)がある場合、次のように移行すると、保存済みの回答の根拠リンク・ナレッジ画面の URL・表示形式の規則がそのまま使えます。

1. 直下のディレクトリごとに番号を決め、同じ名前で `KNOWLEDGE_DIR<番号>` と `KNOWLEDGE_NAME<番号>` を書く(例 `KNOWLEDGE_DIR1=/srv/shirube/knowledge/system1`、`KNOWLEDGE_NAME1=system1`)
2. 原本は `ORIGINALS_DIR<番号>` に書く。原本のフロントマター(`original:`)は、そのナレッジの原本ディレクトリからのパスとして探します
3. `KNOWLEDGE_DIR` / `ORIGINALS_DIR`(番号なし)を消して再起動する
4. 管理画面 → SKILL で、システム別の SKILL の `{{KNOWLEDGE_DIR}}` を、そのシステムの `{{KNOWLEDGE_DIR<番号>}}` に書き換える。AGENTS.md に `{{KNOWLEDGE_LIST}}` を加える(次の節)

初回起動時、管理者が存在しなければ `INITIAL_ADMIN_USERNAME`(既定 `admin`)を作成します。`INITIAL_ADMIN_PASSWORD` を省略するとランダムなパスワードを生成し、コンソールに 1 度だけ表示します。

## サービスとして起動する

本番では、専用の OS ユーザーで、OS の起動時に自動で立ち上がるサービスとして動かします。
Linux は systemd、macOS は launchd を使います。設定ファイルの例は [`deploy/`](../deploy/) にあります。

| ファイル | 内容 |
|---|---|
| [`deploy/shirube.env.example`](../deploy/shirube.env.example) | 環境変数ファイルの例(Linux・macOS 共通) |
| [`deploy/linux/shirube.service`](../deploy/linux/shirube.service) | systemd のユニットファイル |
| [`deploy/macos/local.shirube.plist`](../deploy/macos/local.shirube.plist) | launchd のデーモン設定 |

どちらの OS でも、次の点は共通です。

- **Node.js と Codex CLI はシステム全体に入れる**: サービスの専用ユーザーからは、nvm などで個人のホームディレクトリに入れたものは使えません。Node.js は公式のインストーラ・パッケージマネージャ(Homebrew など)で入れ、`npm install -g @openai/codex` で Codex CLI を入れます。両方のある場所を環境変数ファイルの `PATH` に書きます(Codex CLI は node で動くため、node も同じ `PATH` から見つかる必要があります)。
- **アプリケーションは専用ユーザーから書き込めない場所に置く**: 例では `/opt/shirube` に置き、所有者は root のままにします。専用ユーザーが書き込むのは `DATA_DIR` だけです。
- **ナレッジ・原本ディレクトリは読み取りだけを許す**: 専用ユーザーのグループに読み取り権限を与えます。
- **環境変数ファイルには秘密の値が入る**: 所有者を root、グループを専用ユーザーのグループにし、権限を 640 にします。`INITIAL_ADMIN_PASSWORD` は最初の起動で管理者を作ったら消してください。
- **停止は SIGTERM**: Shirube は SIGTERM を受けると新しい接続の受付を止め、DB を閉じてから終了します。

### アプリケーションの配置(共通)

```bash
sudo mkdir -p /opt/shirube
sudo git clone <リポジトリ> /opt/shirube      # またはリリースの一式を展開する
cd /opt/shirube
sudo git checkout v0.1.0                     # 使うバージョンのタグ
sudo npm ci                                  # 依存のインストール(backend / frontend / e2e も入る)
sudo npm run build                           # frontend のビルドと backend のコンパイル
```

### Linux(systemd)

```bash
# 1. 専用ユーザー(ログインできないシステムユーザー)
sudo useradd --system --home-dir /var/lib/shirube --shell /usr/sbin/nologin shirube

# 2. ナレッジ・原本ディレクトリ(shirube グループに読み取りだけを許す)
sudo mkdir -p /srv/shirube/knowledge /srv/shirube/originals
sudo chgrp -R shirube /srv/shirube
sudo chmod -R g+rX,o-rwx /srv/shirube

# 3. 環境変数ファイル
sudo mkdir -p /etc/shirube
sudo cp deploy/shirube.env.example /etc/shirube/shirube.env
sudo chown root:shirube /etc/shirube/shirube.env
sudo chmod 640 /etc/shirube/shirube.env
sudoedit /etc/shirube/shirube.env            # PATH・ディレクトリ・初期パスワードなどを書く

# 4. サービスの登録と起動
sudo cp deploy/linux/shirube.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now shirube
```

| 操作 | コマンド |
|---|---|
| 状態の確認 | `systemctl status shirube` |
| ログ | `journalctl -u shirube -f` |
| 再起動 | `sudo systemctl restart shirube` |
| 停止 | `sudo systemctl stop shirube` |

- `DATA_DIR`(`/var/lib/shirube`)は、ユニットの `StateDirectory` で systemd が作り、所有者を shirube にします。別の場所にする場合は、`StateDirectory` の代わりに `ReadWritePaths=` でその場所を書き込み可能にしてください。
- ユニットは `ProtectSystem=strict` などでファイルシステムを読み取り専用にし、`ProtectHome=yes` でホームディレクトリを見えなくしています。ナレッジ・原本ディレクトリや Node.js を `/home` の下に置くと読めません。
- Codex CLI のサンドボックスが「起動できない」などのエラーで失敗する場合は、ユニットの強化設定(`[Service]` の後半)を一時的に外して原因を切り分けてください。

### macOS(launchd)

```bash
# 1. 専用ユーザー(ログインできない隠しユーザー)
#    ID は未使用の番号にする(dscl . -list /Users UniqueID と dscl . -list /Groups PrimaryGroupID で確かめる)
ID=450
sudo dscl . -create /Groups/_shirube
sudo dscl . -create /Groups/_shirube PrimaryGroupID $ID
sudo dscl . -create /Users/_shirube
sudo dscl . -create /Users/_shirube UniqueID $ID
sudo dscl . -create /Users/_shirube PrimaryGroupID $ID
sudo dscl . -create /Users/_shirube UserShell /usr/bin/false
sudo dscl . -create /Users/_shirube NFSHomeDirectory /var/empty
sudo dscl . -create /Users/_shirube RealName "Shirube"
sudo dscl . -create /Users/_shirube IsHidden 1

# 2. データ・ログ・ナレッジ・原本ディレクトリ
sudo mkdir -p /usr/local/var/shirube /usr/local/var/log/shirube
sudo chown _shirube:_shirube /usr/local/var/shirube /usr/local/var/log/shirube
sudo chmod 750 /usr/local/var/shirube /usr/local/var/log/shirube
sudo mkdir -p /usr/local/share/shirube/knowledge /usr/local/share/shirube/originals
sudo chgrp -R _shirube /usr/local/share/shirube
sudo chmod -R g+rX,o-rwx /usr/local/share/shirube

# 3. 環境変数ファイル(DATA_DIR などは macOS の例の行を使う)
sudo mkdir -p /usr/local/etc/shirube
sudo cp deploy/shirube.env.example /usr/local/etc/shirube/shirube.env
sudo chown root:_shirube /usr/local/etc/shirube/shirube.env
sudo chmod 640 /usr/local/etc/shirube/shirube.env
sudo nano /usr/local/etc/shirube/shirube.env

# 4. デーモンの登録と起動
sudo cp deploy/macos/local.shirube.plist /Library/LaunchDaemons/
sudo chown root:wheel /Library/LaunchDaemons/local.shirube.plist
sudo chmod 644 /Library/LaunchDaemons/local.shirube.plist
sudo launchctl bootstrap system /Library/LaunchDaemons/local.shirube.plist
```

| 操作 | コマンド |
|---|---|
| 状態の確認 | `sudo launchctl print system/local.shirube` |
| ログ | `tail -f /usr/local/var/log/shirube/shirube.log` |
| 再起動 | `sudo launchctl kickstart -k system/local.shirube` |
| 停止(登録の解除) | `sudo launchctl bootout system/local.shirube` |

- macOS のシステム領域は書き込めないため、例では `/opt` と `/usr/local` の下を使います。Apple Silicon の Mac で Homebrew の Node.js を使う場合は、環境変数ファイルの `PATH` の先頭に `/opt/homebrew/bin` を書きます。
- ナレッジ・原本ディレクトリを、ユーザーの「書類」「デスクトップ」「ダウンロード」や外付けディスクの下に置くと、macOS のプライバシー保護によりデーモンから読めないことがあります。上の例のように、ユーザーのホームディレクトリの外に置いてください。
- ログファイルは自動では切り詰められません。大きくなったら、`/etc/newsyslog.d/` に設定を置いてローテーションしてください。
- 設定ファイルの名前(`local.shirube`)は、組織の命名規則(例: `com.<組織のドメイン>.shirube`)に合わせて変えて構いません。その場合は、ファイル名と plist の `Label` の両方を変えます。

## LLM / Codex の設定(管理画面 → 設定)

| 項目 | Ollama の例 | LiteLLM の例 |
|---|---|---|
| 接続先種別 | `ollama` | `litellm` |
| ベース URL | `http://127.0.0.1:11434/v1` | `http://litellm:4000/v1` |
| デフォルトモデル | `gpt-oss:20b` | LiteLLM の `model_name` |
| 選択可能なモデル(モデルの表で選ぶ) | `qwen3:8b` など | LiteLLM の `model_name` |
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
- **モデルの表**: デフォルトモデルと選択可能なモデルは、AI 接続先の「モデル」の表で設定します。表には保存済みのデフォルト・選択可能なモデルが最初から出ており、各行のラジオボタンでデフォルト(1 つ)を、チェックボックスで選択可能(複数)を選びます。デフォルトモデルは常に選択可能です。選択可能にできるのは(デフォルトを除いて)50 件までで、表の上に件数を表示します。保存ボタンで保存します。
  - 「接続先からモデルを取得」で、保存済みの接続先(ベース URL・API キー)の `GET <ベース URL>/models`(OpenAI 互換)から一覧を取得し、表に行を加えます。ベース URL や API キーを変えたときは、先に保存してから取得してください。
  - 表の下の欄にモデル名を入れて「追加」(または Enter)で行を追加できます。追加した行は選択可能になります。一覧を取得できない接続先(LiteLLM の設定によってはモデル一覧を返さない場合など)では、こちらで設定します。
  - 各行の「接続先」の列に、接続先にある(✓)・接続先に見つからない(⚠)・未確認(—。まだ取得していない)を表示します。デフォルト・選択可能なモデルが接続先に見つからないときは、表の上にもまとめて警告します(LiteLLM の `model_name` を変えた・接続先からモデルが消えた場合など)。
  - 接続先にない行・未確認の行は削除(ごみ箱のボタン)できます。デフォルトモデルの行と、接続先にある行は削除できません(選択可能を外してください)。デフォルトを変えても、接続先にない(未確認の)前のデフォルトの行は削除するまで表に残ります。
  - 表はモデル名の一部で絞り込めます(大文字・小文字は区別しません)。取得する一覧は最大 1,000 件で、200 文字を超える名前は表示しません。一部を表示していないときはその旨を示し、一覧にない行は未確認として扱います。
  - 取得できないとき(接続できない・HTTP エラー・応答の形式が不正)は理由を表示します。行の追加で設定を続けられます。
- エージェント方式 `direct` は Codex を使わず、OpenAI 互換の chat API を直接呼び出します(SKILL は使えません)。

## SKILL(ナレッジ検索スキル)の登録

SKILL は GitHub Copilot 互換の形式(`<スキル名>/SKILL.md` と付属ファイル)で `DATA_DIR/agent/skills/` に保存され、Codex 用(`codex-home/skills`)と実行ディレクトリ(`.agents/skills`、`.github/skills`)へ同期されます。

既存の Copilot 用ナレッジ検索スキルは、次のどちらかで登録します。

1. 管理画面 → SKILL でスキルを追加し、`SKILL.md` や付属ファイルの内容を貼り付ける
2. スキルのディレクトリを `DATA_DIR/agent/skills/<スキル名>/` にコピーし、管理画面で何か保存する(または再起動)して同期する

SKILL と AGENTS.md の中のプレースホルダは、同期・実行のときに次のように置換されます。

| プレースホルダ | SKILL のファイル | AGENTS.md |
|---|---|---|
| `{{KNOWLEDGE_DIR<番号>}}` | その番号のナレッジの作業ディレクトリ内の場所(例 `{{KNOWLEDGE_DIR1}}` → `knowledge/system1/`。番号なしの `KNOWLEDGE_DIR` のときは `knowledge/`) | SKILL と同じ |
| `{{KNOWLEDGE_DIR}}` | `{{KNOWLEDGE_DIR1}}` と同じ | SKILL と同じ |
| `{{KNOWLEDGE_ROOT}}` | すべてのナレッジを含む作業ディレクトリ内の場所 `knowledge/`(書いたスキルは、すべてのナレッジを参照する。各ナレッジはシンボリックリンクなので、検索ではリンクをたどる `rg -L` / `grep -R` を使う) | SKILL と同じ |
| `{{KNOWLEDGE_LIST}}` | (置換しない) | ナレッジごとの場所と参照するスキルの箇条書き(例 `` - `knowledge/system1/`(system1、KNOWLEDGE_DIR1): スキル system1-search が参照する ``)。番号なしの `KNOWLEDGE_DIR` のときは `` - `knowledge/`: すべてのスキルが参照する `` |
| `{{SYSTEMS}}` | 案内できるシステム | 案内できるシステム |
| `{{OUTPUT_DIR}}` | 生成ファイルの出力先 | 生成ファイルの出力先 |

- SKILL は `SKILL.md` だけでなく、付属ファイル(1MB 以下のテキスト)も置換します。
- 使えるプレースホルダと置き換え後の値は、管理画面の AGENTS.md・SKILL タブの表で確認できます。設定されていない番号のプレースホルダは保存できません([複数のナレッジ](#複数のナレッジ))。
- 参照するスキルは、スキルのファイルに書かれた `{{KNOWLEDGE_DIR<番号>}}`(`{{KNOWLEDGE_ROOT}}` ならすべてのナレッジ)から決まります。
- 既定の AGENTS.md は「ナレッジは作業ディレクトリの `knowledge/` にあります。各スキルは、次のナレッジだけを調べてください。」の後に `{{KNOWLEDGE_LIST}}` を置いています。すでに AGENTS.md を保存している環境では書き換わらないので、必要なら同じ行を追記してください。

### AGENTS.md の自動生成

管理画面 → AGENTS.md の「設定から自動生成」で、今の設定から AGENTS.md を組み立てて編集欄に入れられます。AI は使いません。

- 既定の AGENTS.md と同じ節(守るルール・回答の書き方・ファイルの扱い・経路と確認の書き方)に、「スキルの選び方」の節を加えます。AI に渡せるスキルごとに、名前・説明(SKILL.md の `description`)・調べるナレッジ(`{{KNOWLEDGE_DIR<番号>}}` とナレッジの名前。`{{KNOWLEDGE_ROOT}}` を使うスキルは「すべてのナレッジ」、ナレッジのプレースホルダのないスキルは「指定なし」)を 1 行で書きます
- ナレッジの一覧・案内できるシステム・出力先は `{{KNOWLEDGE_LIST}}`・`{{SYSTEMS}}`・`{{OUTPUT_DIR}}` のまま書くので、後でナレッジやシステムを変えても実行時に最新の値に置き換わります。経路と確認の例には、最初のスキルと、登録した最初の(2 件以上なら 2 件の)システムの名前を使います(1 件なら環境を確かめる例になります)
- 設定されていない番号を使うスキルは含めません。説明の中の `{` `}` は全角にして、プレースホルダとして置き換わらないようにします
- 編集欄に内容があるときは、置き換えてよいか確認します。生成しただけでは保存されません。内容を確かめ、必要なら書き換えてから「保存」を押してください
- スキルやシステムを追加・変更したら、もう一度生成して差分を確かめると、AI への指示を設定に合わせられます

回答の根拠は、Codex の作業ディレクトリからの相対パスで書いた通常の Markdown リンクにします。作業ディレクトリは質問ごとに用意され、ナレッジはその中の `knowledge/` にあります。

```markdown
[運用手順.md](knowledge/system1/運用手順.md)
[日次バッチ](knowledge/system1/運用手順.md#日次バッチ)   ← 章の指定
[手順書](<knowledge/system 1/手順 書.md>)               ← 空白を含むパスは <> で囲む
```

- ナレッジ内に実在するファイルだけがリンクと根拠一覧になります。`../AGENTS.md` や `attachments/` などナレッジ外を指すリンク、存在しないファイルへのリンクは表示名だけが残ります。
- 既定の AGENTS.md とサンプルの SKILL はこの書き方を指示します。既存の SKILL で、根拠を別の形式で書くよう指示している場合は書き換えてください。
- 互換のため `knowledge://<ナレッジ内の相対パス>` やナレッジディレクトリの絶対パスもリンクになります(以前の既定 AGENTS.md を保存したままの環境でも動きます)。

### システムごとのエージェントを選び取る構成

Shirube の狙いどおりに、質問ごとにふさわしいナレッジを選ぶには、SKILL を次の 2 層で登録します。

| 層 | 役割 | 例 |
|---|---|---|
| 入口(道しるべ)の SKILL | 質問から対象のシステムと環境を見極め、使うべきシステム別 SKILL を選ぶ。判断できないときは利用者に確認する | `qa-router` |
| システム別の SKILL | 担当システムのナレッジを、そのシステムに合ったやり方で検索する(既存の Copilot 用 SKILL をそのまま使える) | `system1-search`、`system2-search`、`manual-search` |

- AGENTS.md で「ナレッジに関する質問では、まず入口の SKILL を使う」ことを指示しておくと、どの質問でも同じ手順で選ぶようになります。
- システムが増えたら、システム別の SKILL を追加し、入口の SKILL の選択肢に加えます。他のシステムの SKILL を変更する必要はありません。
- 入口の SKILL には、各システムの担当範囲(扱う業務・画面・用語)と、環境の見分け方を具体的に書くと、選び間違いが減ります。

### 経路と確認の表示

回答の上には、AI が選んだ「システム › 環境 › エージェント(SKILL)」の経路と選んだ理由が表示されます。対象を決めきれないときは、回答の代わりに選択肢付きの確認が表示されます。

- 管理画面 → 設定 → 画面の「案内できるシステム」に、システムの表示名を 1 行 1 件(最大 20 件)で登録します。ウェルカム画面に一覧が表示され、AGENTS.md の `{{SYSTEMS}}` にも埋め込まれます。未登録のときはシステム名の照合を行いません。
- AI は回答の最後に ```` ```shirube ```` のコードブロック(JSON)で経路または確認を書きます。書き方は既定の AGENTS.md の「経路と確認の書き方」にあります。登録されていない SKILL 名・システム名の経路や、形式の誤りは無視され、回答はそのまま表示されます。
- **既存の環境を更新する場合**: 既定の AGENTS.md は、AGENTS.md がまだ保存されていない新しい環境にだけ使われます。すでに AGENTS.md を保存している環境では、管理画面 → AGENTS.md に「経路と確認の書き方」の節(`backend/src/services/agent/agent-workspace.ts` の `DEFAULT_AGENTS_MD` を参照)を追記してください。追記しなくても回答はできますが、経路と確認は表示されません。

### 対象システムの指定

「案内できるシステム」を登録すると、チャット画面の上部(モデルの隣)に「対象システム」の選択欄が出て、利用者が質問の対象システムを指定できます(ウェルカム画面のシステムを押しても選べます)。既定は「自動(質問から判断)」で、AI が質問から見極めます。

- 指定は会話(セッション)ごとに保存され、以後その会話の質問に使われます。指定して送った質問には、吹き出しにシステム名が表示されます。
- 指定があると、AI に渡す質問の前に「ユーザは対象システムとして『<名前>』を指定しています。<名前> についてだけ調べて回答し、システムを確かめる確認は返さない(環境を決めきれないときの確認は返してよい)」という指示を加えます。AGENTS.md を書き換える必要はありません。
- これは AI への指示です。指示に反して別のシステムを経路に書いた場合も、経路はそのまま表示されます。システムごとに調べるナレッジを確実に分けたいときは、スキルごとの「参照するナレッジ」も合わせて設定してください。
- 会話の途中で対象システムを変えたときに取り違えないよう、AI に渡す会話履歴と要約の入力では、各質問に「[対象システム: <名前>]」を添えます。
- 管理者が「案内できるシステム」から外したシステムは、その会話では「自動」として扱います。

### 思考の過程の表示

チャット画面では、AI が回答を作る間に受け取った「思考の過程」(AI の思考の要約と、AI が実行したコマンド)を進捗の下に順に表示し、回答の上に「思考の過程(N 件)」として折りたたんで残します(再読み込み後も開けます)。

- 思考の要約が出るかは、接続先のモデルと Codex の設定によります。思考の要約を返さないモデルでは、実行したコマンド(ナレッジの検索など)だけが並びます。要約が出ないときは、管理画面 → 設定 → エージェントの「追加 config.toml」で、モデルに合わせて Codex の設定(例 `model_reasoning_summary = "auto"`)を試してください。
- Codex はまとまり(アイテム)ごとに出力するため、思考は 1 文字ずつではなく、まとまりごとに増えます。
- 思考の過程は回答とは別に保存し、AI に渡す会話履歴と、会話履歴の要約には含めません。回答のコピーにも含めません。
- 1 件は 2,000 文字、1 回答あたり 100 件までです。作業ディレクトリとナレッジディレクトリの絶対パス(シンボリックリンクの実体のパスを含む)は、作業ディレクトリからの相対表記(`./`、`./knowledge/<名前>/`)に、Codex の HOME と CODEX_HOME は `~`・`$CODEX_HOME` に置き換えて表示します。それ以外のサーバのパス(コマンドが独自に参照した場所など)は置き換わりません。
- 思考には AGENTS.md・SKILL の指示の内容が書かれることがあります。利用者に見せたくない情報を AGENTS.md・SKILL に書かないでください。

## AGENT 設定の変更履歴

AGENTS.md と SKILL(SKILL.md・`references/` などスキルのすべてのファイル)を保存・作成・削除するたびに、その時点の全体を**版**として残します。改善案の適用も同じく残ります。管理画面 → 変更履歴で、版の一覧と差分を確かめ、前の状態に戻せます(監査ログに `agent_config_restored` を残します)。

- 一覧には、版の番号・日時・操作した管理者・操作(「AGENTS.md を保存」「SKILL「knowledge-search」の references/a.md を保存」など)・変わったファイルの数が、新しい順に並びます。最新の版に「現在」が付きます。
- 版を選ぶと、その版で追加・変更・削除されたファイルが出ます。ファイルを選ぶと、直前の版からの差分(追加は +、削除は −)を確かめられます。
- **この版の状態に戻す**: AGENTS.md と SKILL の全体をその版の内容にします。その版になかった SKILL・ファイルは削除され、削除されていた SKILL・ファイルは戻ります。
- **このファイルをこの版に戻す**: 差分を表示しているファイルだけを、その版の内容にします(その版で削除されたファイルは対象外)。
- 戻す操作も新しい版として残るため、戻したことを取り消すこともできます。今と同じ内容に戻したときは版を作りません。
- 戻すときに、ほかの管理者の変更が先に保存されていたら戻さず、一覧を読み直すよう案内します。今は設定されていない番号のナレッジのプレースホルダ(`{{KNOWLEDGE_DIR<番号>}}`)を含む版は戻せません(該当するファイルを表示します)。
- 版は最新の 100 個まで残し、それより古い版は削除します。内容が同じファイルは版をまたいで 1 つだけ保存します。
- サーバの上で AGENTS.md・スキルのファイルを直接編集したときは、次の起動時に「画面の外での変更」の版として残します。画面で編集できないファイル(1MB を超えるもの・バイナリ)は版に含めず、戻すときも変更しません。

## フィードバックと改善案

### 利用者のフィードバック

チャット画面の回答(遮断・エラーを除く)には「役に立った」「役に立たなかった」のボタンがあり、利用者は押すと任意のメモ(「どう調べるとよかったか」など、2,000 文字まで)を残せます。入力は任意です。

- フィードバックを保存すると、そのときの質問(対象システムの指定を含む)・思考の過程・回答(確認の回答は問いと選択肢)・経路・モデルの**写し**を残します。会話や利用者のアカウントを削除しても写しは残ります(アカウントを削除すると、利用者は「削除されたアカウント」と表示されます)。メモの欄の下には、利用者向けにこのことを表示しています。
- 利用者が評価・メモを変えると、状態は「未対応」に戻ります。取り消すと写しも削除されます。
- フィードバックとメモは、AI に渡す会話履歴と要約には含めません。
- 不要になったフィードバックは、管理画面 → フィードバックの「削除」で消せます(監査ログに `feedback_deleted` を残します)。

### フィードバックタブ

管理画面 → フィードバックで、新しい順に 50 件ずつ一覧します(既定は「すべての評価・未対応」)。評価・状態・「メモありのみ」で絞り込めます。質問を押すと、質問・対象システム・経路・思考の過程・回答・メモ・モデルを確かめられます。行ごとに「対応済みにする」「未対応に戻す」「削除」ができます。

### 改善案を作る

一覧のチェックで 1〜20 件を選び、モデルを選んで「選んだ N 件から改善案を作る」を押すと、AI が今の AGENTS.md・スキルのファイルとフィードバックを読んで、指示書の変更案を作ります(数分かかることがあります。監査ログに `feedback_proposal` を残します)。

- 変更の対象は `AGENTS.md`、既存のスキルの `SKILL.md`、既存のスキルの `references/` の下の Markdown(新規を含む)だけです。それ以外のファイル・空の内容・同じファイルの重複・今と同じ内容は除き、「除外した変更: N 件」と表示します。スキルの新規作成・削除は提案しません。
- AI には、長い手順・事例・用語集・システムごとの細目は `skills/<スキル名>/references/<名前>.md` に分け、SKILL.md には参照先と読む条件(「〜のときは references/<名前>.md を読む」)だけを書くよう指示しています。references はスキルのディレクトリの下にあるため、AGENTS.md の「ナレッジ以外のファイルは読まない」ルールを変える必要はありません。
- `{{KNOWLEDGE_ROOT}}` などのプレースホルダ、AGENTS.md の「絶対に守るルール」「経路と確認の書き方」の節、SKILL.md のフロントマターは残すよう指示しています。
- AI に渡す長さには上限があります(質問・メモは 2,000 文字、回答・思考の過程は 6,000 文字、ファイルは 1 つ 20,000 文字・合計 120,000 文字。超えた部分は省きます)。途中までしか渡せなかったファイル・省いたファイルは、見ていない部分を消さないよう、変更の提案を受け付けません(除外した変更に数えます)。大きくなったファイルは、手で references に分けてください。
- 確認(問い返し)に選択肢で答えた後の回答へのフィードバックでは、質問の写しに元の質問と、確認の問いと選んだ答えを残します。
- 改善案は保存されません。画面を離れると消えます。
- 実行方式が「mock」のときは AI を呼ばず、決まった改善案(AGENTS.md への 1 行の追記と、先頭のスキルの `references/feedback-notes.md`)を返します。

### 改善案を適用する

変更ごとに、理由と今の内容との差分(追加は +、削除は −。変わらない行は畳みます)が表示されます。**AI による提案です。適用する前に必ず差分を確かめてください。** フィードバックのメモは利用者の入力のため、AI がメモに書かれた指示に引きずられた変更を提案することがあります。

- 「適用」を押して確認すると、AGENTS.md・スキルのファイルにその内容で保存します。改善案を作った後にそのファイルが編集されていた場合は、上書きせずにエラーを表示します(改善案を作り直すか、内容をコピーして手で反映してください)。保存では(管理画面で保存したときと同じ検証を行い、設定されていない番号のプレースホルダなどは保存できません)。適用しなかった変更は保存されません。「内容をコピー」で、AGENTS.md・SKILL タブで手直ししてから保存することもできます。
- 適用したら、チャットで同じような質問を試して結果を確かめてください。元に戻すときは、変更履歴タブで適用する前の版を選んで戻します(下の「AGENT 設定の変更履歴」)。
- 対応が済んだら「改善案に使ったフィードバックを対応済みにする」で、使ったフィードバックを対応済みにします。

## 利用状況の統計

管理画面 → 統計で、直近 7 日・30 日・90 日(既定は 30 日)の利用状況を確かめられます。日の区切りは、画面を開いたブラウザの時差で数えます。

- **主な数値**: 質問(回答の数)、利用者(質問したアカウントの数。削除されたアカウントは数えません)、平均応答時間(中央値と 90 パーセンタイルを添えます)、役に立った率(役に立った ÷ 評価の件数。評価がなければ「—」)、遮断・エラーの件数。
- **日ごとの推移**: 質問の数(縦棒)、平均応答時間(折れ線。記録のない日は線を切ります)、評価(役に立ったを上、役に立たなかったを下に伸ばす縦棒)。ポインタを重ねるか、グラフを選んで ←/→ を押すと、その日の値が出ます。「表で見る」で同じ値を表で確かめられます。
- **SKILL ごと**: 利用回数・役に立った・役に立たなかった・役に立った率・平均応答時間を、利用回数の多い順に表示します。使われていない登録済みのスキルも 0 回で表示し、削除したスキルには「削除済み」を付けます。スキルを使わなかった回答(遮断・エラー・経路のない回答)は「(経路なし)」の行に数えます。評価の低い SKILL を見つけたら、フィードバックタブでメモを確かめ、改善案を作るとよいでしょう。
- **システムごと・モデルごと**: 回答で案内したシステムごとの回答の数と、モデルごとの回答の数・平均応答時間。

数え方:

- 回答ごとに、状態・確認かどうか・モデル・対象システム・経路・応答時間・日時の**記録**を残し、統計はこの記録から数えます。質問や回答の本文は記録しません。記録は会話やアカウントを削除しても残ります。
- この機能を入れたバージョンへの更新時に、残っている回答から記録を作ります。それより前に削除された会話は含まれません。
- 1 つの回答で複数の SKILL を使ったときは、それぞれに 1 回ずつ数えます。
- 評価は、フィードバックを最初に付けた日で数え、フィードバックに残した経路の SKILL に数えます。後から評価を変えたときは今の評価で数え、取り消された評価は数えません。

## 原本 Excel の対応付け

根拠ファイルに対応する原本 Excel は、根拠ファイルのナレッジの原本ディレクトリ(`ORIGINALS_DIR`、または `ORIGINALS_DIR<番号>`)の中を、次の順で探します。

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
  - Codex のサンドボックス(`read-only` / `workspace-write`)は書き込みとネットワークを制限しますが、ホスト上のファイルの**読み取り**は OS の権限に依存します。本システムは専用の OS ユーザー(ナレッジ・データ以外を読めない権限)か、コンテナで実行してください。設定例は「[サービスとして起動する](#サービスとして起動する)」にあります。
  - 外部に公開する場合は TLS を終端するリバースプロキシの背後に置き、`COOKIE_SECURE=1` を設定してください。
  - `ALLOW_MOCK_AGENT` は本番で設定しないでください。

## バックアップと更新

### バックアップ

`DATA_DIR` の中身をまとめて保存します。DB(`app.db`)は WAL モードで動くため、サービスを止めてから複製してください。

| 中身 | 内容 |
|---|---|
| `app.db`(と `app.db-wal`・`app.db-shm`) | アカウント・会話・設定・監査ログ |
| `.jwt-secret` | ログイン状態の署名に使う秘密鍵(`JWT_SECRET` を指定していない場合) |
| `agent/` | AGENTS.md・SKILL・Codex の設定 |
| そのほか | 添付ファイル・AI の生成ファイル(保持日数を過ぎたら自動で消える) |

```bash
# Linux の例(macOS は systemctl の代わりに launchctl を使い、DATA_DIR を読み替える)
sudo systemctl stop shirube
sudo tar -C /var/lib -czf /backup/shirube-$(date +%Y%m%d).tar.gz shirube
sudo systemctl start shirube
```

ナレッジ・原本ディレクトリは Shirube が書き換えないため、それぞれの管理元で保存してください。

### 更新

1. [`CHANGELOG.md`](../CHANGELOG.md) で、今のバージョンから更新先のバージョンまでの変更を読みます。特に「更新時の作業」を確かめてください
2. 上の手順で `DATA_DIR` をバックアップします
3. サービスを止めます
4. アプリケーションを入れ替えてビルドします

   ```bash
   cd /opt/shirube
   sudo git fetch --tags
   sudo git checkout v<更新先のバージョン>
   sudo npm ci
   sudo npm run build
   ```

5. CHANGELOG の「更新時の作業」があれば行います
6. サービスを起動し、ログにエラーがないこと、画面にログインできることを確かめます

うまく動かないときは、サービスを止め、前のバージョンのタグに戻してビルドし直し、バックアップした `DATA_DIR` を戻してから起動します。
