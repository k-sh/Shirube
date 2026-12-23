# 運用・管理ガイド

Knowledge Compass を設置・運用する管理者向けに、環境変数、複数のナレッジ、サービスとしての起動、エージェント方式(Codex・OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI)と LLM の設定、SKILL の登録、原本の対応付け、セキュリティ、バックアップと更新を説明します。
導入の最短手順は [README のクイックスタート](../README.md#クイックスタート) を参照してください。

## 環境変数

| 変数 | 既定値 | 説明 |
|---|---|---|
| `PORT` / `HOST` | `3000` / `127.0.0.1` | 待ち受け。外部公開はリバースプロキシ(TLS)経由を推奨 |
| `DATA_DIR` | `./data` | SQLite・一時ファイル・エージェント作業領域 |
| `KNOWLEDGE_DIR<番号>` / `KNOWLEDGE_NAME<番号>` | **必須**(1 つ以上) | ナレッジのディレクトリと名前。必ずセットで指定する(例 `KNOWLEDGE_DIR1` と `KNOWLEDGE_NAME1`。Web から参照できるのはこの配下のみ。[複数のナレッジ](#複数のナレッジ))。1 つも指定されていないと起動しない |
| `ORIGINALS_DIR<番号>` | なし | 番号のナレッジの根拠ファイルに対応する原本(Excel・PDF など)を置くディレクトリ。フロントマター `original:` のパスの起点になる(原本のないナレッジは書かない。[原本の対応付け](#原本の対応付け)) |
| `FRONTEND_DIST` | なし | Angular のビルド成果物。指定時はこのディレクトリのみ静的配信 |
| `JWT_SECRET` | 自動生成 | 未指定時は `DATA_DIR/.jwt-secret` に生成・保存 |
| `BASE_PATH` | なし(ルートで公開) | サブパスで公開するときのパス(例 `/knowledge`)。[サブパスで公開する](#サブパスで公開する)を参照 |
| `COOKIE_SECURE` | なし | `1` で Cookie に Secure 属性を付与(HTTPS のみで運用するとき。付けると http ではログインできません) |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / 自動生成 | 初期管理者 |
| `AGENT_RUNNER` | `original-agent` | 初期のエージェント方式(`codex` / `opencode` / `claude-code` / `gemini-cli` / `copilot-cli` / `original-agent`)。以降は管理画面で変更 |
| `LOGIN_RATE_LIMIT` | `10` | 15 分あたりのログイン失敗の上限(IP ごと)。パスワード変更の失敗にも同じ上限を利用者ごとに適用 |
| `ALLOW_MOCK_AGENT` | なし | `1` でテスト用モックランナーを許可(**本番では設定しない**) |

ナレッジ・原本ディレクトリはセキュリティのため環境変数でのみ設定でき、管理画面からは変更できません。番号のない `KNOWLEDGE_DIR` / `ORIGINALS_DIR` は使われません。指定されていると、起動時にサーバのログへ `[warn]` を出して無視します。

## 複数のナレッジ

ナレッジは、番号付きの環境変数で、番号ごとにディレクトリと名前をセットで登録します(1 つだけでも同じです)。各ナレッジは別々に表示・検索され、AGENTS.md と SKILL からは番号のプレースホルダ `{{KNOWLEDGE_DIR<番号>}}` で参照します([SKILL の登録](#skillナレッジ検索スキルの登録))。

```bash
KNOWLEDGE_DIR1=/srv/knowledge-compass/knowledge/system1
KNOWLEDGE_NAME1=system1
ORIGINALS_DIR1=/srv/knowledge-compass/originals/system1
KNOWLEDGE_DIR2=/srv/knowledge-compass/knowledge/system2
KNOWLEDGE_NAME2=system2
KNOWLEDGE_DIR3=/srv/knowledge-compass/manual
KNOWLEDGE_NAME3=manual
```

- 番号は 1〜99 で、先頭に 0 を付けません。連続していなくてもかまいません。番号の小さい順に画面の選択欄に並び、最初のナレッジが既定で表示されます。
- 名前は英小文字・数字・ハイフン(先頭は英小文字か数字、64 文字以内)です。根拠リンクやナレッジ画面の URL に使われます。
- 値が空の変数は、書いていないものとして扱います。相対パスは起動したディレクトリからのパスです。
- 次の場合は、変数名を示すエラーで起動しません: 名前(`KNOWLEDGE_NAME<番号>`)のない `KNOWLEDGE_DIR<番号>`、`KNOWLEDGE_DIR<番号>` のない名前・原本、番号・名前の規則違反、名前の重複、ナレッジが 1 つも登録されていない。
- 存在しないディレクトリを登録しても起動はできます。そのナレッジを選ぶと、ツリーに「ディレクトリが見つかりません」と表示されます。
- 各番号に何が設定されているかは、管理画面 → 監査ログ / システムのシステム情報で確認できます。

ナレッジのパス(根拠リンク・ナレッジ画面の URL)は `<名前>/<ナレッジ内の相対パス>`(例 `system1/手順.md`)で、作業ディレクトリでは `knowledge/<名前>/` に置かれます。ナレッジが 1 つのときは、ナレッジ画面の選択欄を出しません。

- ナレッジはすべて、AI の実行ディレクトリの `knowledge/<名前>/` にリンクされます(名前は `KNOWLEDGE_NAME<番号>`)。環境変数の値(実際のディレクトリ)は AI には見えません。AGENTS.md・SKILL には、`knowledge/<名前>/`(例 `knowledge/system1/`)を直接書いてください。管理画面 → ハーネス設計 → AGENT 設定の説明の下の表で、環境変数・ナレッジの名前・実際のディレクトリ・AI から見える場所を確かめられます。
- スキルが参照するナレッジは、そのスキルのファイルに書いた `knowledge/<名前>/` で決まります(スキルのファイルを開くと表示されます)。既定のサンプルスキル `knowledge-search` は、登録されたすべてのナレッジの `knowledge/<名前>/` を並べて調べます。あとからナレッジを足したときは、スキルに `knowledge/<名前>/` を書き足してください。
- 以前の `{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_DIR}}`・`{{KNOWLEDGE_ROOT}}` は廃止しました。置き換えられないので、点検で警告します。
  - SKILL: そのスキルは AI に渡されません
  - AGENTS.md: 質問への回答がエラーになります
  - 起動時にも、それぞれをサーバのログに `[warn]` で出します
- 表示形式の規則(管理画面 → 設定)のディレクトリ条件は、ナレッジの名前から始まるパスで判定します。ナレッジ画面の検索のディレクトリの絞り込みは、ナレッジの名前から始まるパスでも、ナレッジ内の相対パスでも書けます。

### 番号なしの指定から移行する

以前の `KNOWLEDGE_DIR` / `ORIGINALS_DIR`(番号なし)は使われなくなりました。残っていても無視され、起動時に `[warn]` を出すだけで、ナレッジは登録されません。`KNOWLEDGE_DIR1` と `KNOWLEDGE_NAME1` を指定してから起動してください。

保存済みの回答の根拠リンク・ナレッジ画面の URL・表示形式の規則をそのまま使うには、以前の `KNOWLEDGE_DIR` の直下にあったシステムごとのディレクトリ(`system1/`、`system2/` …)を、同じ名前のナレッジとして登録します。

1. 直下のディレクトリごとに番号を決め、同じ名前で `KNOWLEDGE_DIR<番号>` と `KNOWLEDGE_NAME<番号>` を書く(例 `KNOWLEDGE_DIR1=/srv/knowledge-compass/knowledge/system1`、`KNOWLEDGE_NAME1=system1`)
2. 原本は `ORIGINALS_DIR<番号>` に書く。根拠ファイル(Markdown)のフロントマター `original:` は、そのナレッジの原本ディレクトリからのパスとして探します
3. `KNOWLEDGE_DIR` / `ORIGINALS_DIR`(番号なし)を消して再起動する
4. 管理画面 → ハーネス設計 → AGENT 設定で、システム別の SKILL に、そのシステムの `knowledge/<名前>/` を書く。AGENTS.md に `{{KNOWLEDGE_LIST}}` を加える(次の節)

初回起動時、管理者が存在しなければ `INITIAL_ADMIN_USERNAME`(既定 `admin`)を作成します。`INITIAL_ADMIN_PASSWORD` を省略するとランダムなパスワードを生成し、コンソールに 1 度だけ表示します。

## 動作環境の目安

| 項目 | 目安 |
|---|---|
| OS | Linux(systemd)または macOS(launchd) |
| ナレッジのリンク | 質問のたびに、作業ディレクトリからナレッジへリンクを張ります。Windows では管理者権限の要らないジャンクションを使います。リンクを作れない・読めない場所(ネットワーク共有のナレッジ、NTFS でない `DATA_DIR` など)では、質問のたびにナレッジを写すため、大きいと時間がかかります(ログに警告を出します)。写すのは、隠しファイルと外を指すリンクを除くファイルで、読めないファイルは飛ばします。Windows での動作は、全体としては確かめていません |
| Node.js | 24(LTS)。22.22.3 以上の 22 系でも動きます |
| CPU・メモリ | 2 コア・4GB 以上。同時に質問する人数が増えたら足します |
| ディスク | インストール中は空き 3GB 以上(ビルドが終わるまでは開発用の依存を含めて約 1.5GB 使います。終わって「アプリケーションの配置」の手順で消すと、約 0.5GB になります)。そのほかに、`DATA_DIR`(会話・履歴・添付ファイルで増える)とバックアップの分が要ります |
| LLM | Ollama を同じマシンに置く場合は、モデルの大きさ(例: 20B 級で 15GB 前後のメモリとディスク)と、できれば GPU が要ります。別のサーバーや LiteLLM 経由の外部サービスに置けば、上の表の範囲で足ります |
| ネットワーク | LLM の接続先に届くこと。外部に公開するときは、TLS を終端するリバースプロキシを置きます |

## サービスとして起動する

本番では、専用の OS ユーザーで、OS の起動時に自動で立ち上がるサービスとして動かします。
Linux は systemd、macOS は launchd を使います。設定ファイルの例は [`deploy/`](../deploy/) にあります。

| ファイル | 内容 |
|---|---|
| [`deploy/knowledge-compass.env.example`](../deploy/knowledge-compass.env.example) | 環境変数ファイルの例(Linux・macOS 共通) |
| [`deploy/linux/knowledge-compass.service`](../deploy/linux/knowledge-compass.service) | systemd のユニットファイル |
| [`deploy/macos/local.knowledge-compass.plist`](../deploy/macos/local.knowledge-compass.plist) | launchd のデーモン設定 |

どちらの OS でも、次の点は共通です。

- **Node.js と Codex CLI はシステム全体に入れる**: サービスの専用ユーザーからは、nvm などで個人のホームディレクトリに入れたものは使えません。Node.js は公式のインストーラ・パッケージマネージャ(Homebrew など)で入れ、`npm install -g @openai/codex` で Codex CLI を入れます(OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI を使うときは、「[エージェント方式](#エージェント方式と接続先の組み合わせ)」に書いた方法で同じように入れます)。両方のある場所を環境変数ファイルの `PATH` に書きます(Codex CLI は node で動くため、node も同じ `PATH` から見つかる必要があります)。
- **アプリケーションは専用ユーザーから書き込めない場所に置く**: 例では `/opt/knowledge-compass` に置き、所有者は root のままにします。専用ユーザーが書き込むのは `DATA_DIR` だけです。
- **ナレッジ・原本ディレクトリは読み取りだけを許す**: 専用ユーザーのグループに読み取り権限を与えます。
- **環境変数ファイルには秘密の値が入る**: 所有者を root、グループを専用ユーザーのグループにし、権限を 640 にします。`INITIAL_ADMIN_PASSWORD` は最初の起動で管理者を作ったら消してください。
- **停止は SIGTERM**: Knowledge Compass は SIGTERM を受けると新しい接続の受付を止め、DB を閉じてから終了します。

### アプリケーションの配置(共通)

```bash
sudo mkdir -p /opt/knowledge-compass
sudo git clone <リポジトリ> /opt/knowledge-compass      # またはリリースの一式を展開する
cd /opt/knowledge-compass
sudo git checkout v0.1.0                     # 使うバージョンのタグ
sudo npm ci                                  # 依存のインストール(backend / frontend / e2e も入る)
sudo npm run build                           # frontend のビルドと backend のコンパイル
sudo npm --prefix backend prune --omit=dev   # 動かすのに要らない開発用の依存を消す(約 1GB 減る)
sudo rm -rf frontend/node_modules e2e/node_modules node_modules
```

ビルドには開発用の依存が要るため、先にビルドしてから消します。動かすのに必要なのは、`backend/dist`・`backend/node_modules`(本番用の依存)・`frontend/dist` です。更新のときは `npm ci` から行い直します。

### Linux(systemd)

```bash
# 1. 専用ユーザー(ログインできないシステムユーザー)
sudo useradd --system --home-dir /var/lib/knowledge-compass --shell /usr/sbin/nologin knowledge-compass

# 2. ナレッジ・原本ディレクトリ(knowledge-compass グループに読み取りだけを許す)
sudo mkdir -p /srv/knowledge-compass/knowledge /srv/knowledge-compass/originals
sudo chgrp -R knowledge-compass /srv/knowledge-compass
sudo chmod -R g+rX,o-rwx /srv/knowledge-compass

# 3. 環境変数ファイル
sudo mkdir -p /etc/knowledge-compass
sudo cp deploy/knowledge-compass.env.example /etc/knowledge-compass/knowledge-compass.env
sudo chown root:knowledge-compass /etc/knowledge-compass/knowledge-compass.env
sudo chmod 640 /etc/knowledge-compass/knowledge-compass.env
sudoedit /etc/knowledge-compass/knowledge-compass.env            # PATH・ディレクトリ・初期パスワードなどを書く

# 4. サービスの登録と起動
sudo cp deploy/linux/knowledge-compass.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now knowledge-compass
```

| 操作 | コマンド |
|---|---|
| 状態の確認 | `systemctl status knowledge-compass` |
| ログ | `journalctl -u knowledge-compass -f` |
| 再起動 | `sudo systemctl restart knowledge-compass` |
| 停止 | `sudo systemctl stop knowledge-compass` |

- `DATA_DIR`(`/var/lib/knowledge-compass`)は、ユニットの `StateDirectory` で systemd が作り、所有者を knowledge-compass にします。別の場所にする場合は、`StateDirectory` の代わりに `ReadWritePaths=` でその場所を書き込み可能にしてください。
- ユニットは `ProtectSystem=strict` などでファイルシステムを読み取り専用にし、`ProtectHome=yes` でホームディレクトリを見えなくしています。ナレッジ・原本ディレクトリや Node.js を `/home` の下に置くと読めません。
- Codex CLI のサンドボックスが「起動できない」などのエラーで失敗する場合は、ユニットの強化設定(`[Service]` の後半)を一時的に外して原因を切り分けてください。

### macOS(launchd)

```bash
# 1. 専用ユーザー(ログインできない隠しユーザー)
#    ID は未使用の番号にする(dscl . -list /Users UniqueID と dscl . -list /Groups PrimaryGroupID で確かめる)
ID=450
sudo dscl . -create /Groups/_knowledge-compass
sudo dscl . -create /Groups/_knowledge-compass PrimaryGroupID $ID
sudo dscl . -create /Users/_knowledge-compass
sudo dscl . -create /Users/_knowledge-compass UniqueID $ID
sudo dscl . -create /Users/_knowledge-compass PrimaryGroupID $ID
sudo dscl . -create /Users/_knowledge-compass UserShell /usr/bin/false
sudo dscl . -create /Users/_knowledge-compass NFSHomeDirectory /var/empty
sudo dscl . -create /Users/_knowledge-compass RealName "Knowledge Compass"
sudo dscl . -create /Users/_knowledge-compass IsHidden 1

# 2. データ・ログ・ナレッジ・原本ディレクトリ
sudo mkdir -p /usr/local/var/knowledge-compass /usr/local/var/log/knowledge-compass
sudo chown _knowledge-compass:_knowledge-compass /usr/local/var/knowledge-compass /usr/local/var/log/knowledge-compass
sudo chmod 750 /usr/local/var/knowledge-compass /usr/local/var/log/knowledge-compass
sudo mkdir -p /usr/local/share/knowledge-compass/knowledge /usr/local/share/knowledge-compass/originals
sudo chgrp -R _knowledge-compass /usr/local/share/knowledge-compass
sudo chmod -R g+rX,o-rwx /usr/local/share/knowledge-compass

# 3. 環境変数ファイル(DATA_DIR などは macOS の例の行を使う)
sudo mkdir -p /usr/local/etc/knowledge-compass
sudo cp deploy/knowledge-compass.env.example /usr/local/etc/knowledge-compass/knowledge-compass.env
sudo chown root:_knowledge-compass /usr/local/etc/knowledge-compass/knowledge-compass.env
sudo chmod 640 /usr/local/etc/knowledge-compass/knowledge-compass.env
sudo nano /usr/local/etc/knowledge-compass/knowledge-compass.env

# 4. デーモンの登録と起動
sudo cp deploy/macos/local.knowledge-compass.plist /Library/LaunchDaemons/
sudo chown root:wheel /Library/LaunchDaemons/local.knowledge-compass.plist
sudo chmod 644 /Library/LaunchDaemons/local.knowledge-compass.plist
sudo launchctl bootstrap system /Library/LaunchDaemons/local.knowledge-compass.plist
```

| 操作 | コマンド |
|---|---|
| 状態の確認 | `sudo launchctl print system/local.knowledge-compass` |
| ログ | `tail -f /usr/local/var/log/knowledge-compass/knowledge-compass.log` |
| 再起動 | `sudo launchctl kickstart -k system/local.knowledge-compass` |
| 停止(登録の解除) | `sudo launchctl bootout system/local.knowledge-compass` |

- macOS のシステム領域は書き込めないため、例では `/opt` と `/usr/local` の下を使います。Apple Silicon の Mac で Homebrew の Node.js を使う場合は、環境変数ファイルの `PATH` の先頭に `/opt/homebrew/bin` を書きます。
- ナレッジ・原本ディレクトリを、ユーザーの「書類」「デスクトップ」「ダウンロード」や外付けディスクの下に置くと、macOS のプライバシー保護によりデーモンから読めないことがあります。上の例のように、ユーザーのホームディレクトリの外に置いてください。
- ログファイルは自動では切り詰められません。大きくなったら、`/etc/newsyslog.d/` に設定を置いてローテーションしてください。
- 設定ファイルの名前(`local.knowledge-compass`)は、組織の命名規則(例: `com.<組織のドメイン>.knowledge-compass`)に合わせて変えて構いません。その場合は、ファイル名と plist の `Label` の両方を変えます。

## サブパスで公開する

既存のサイトの `https://example.com/knowledge/` のように、サブパスで公開するときは、環境変数 `BASE_PATH` にそのパスを指定し、リバースプロキシからは**パスをそのまま**転送します。

- `BASE_PATH` は `/` で始まり、末尾に `/` を付けません(例 `/knowledge`、`/tools/knowledge-compass`)。使えるのは英数字と `-` `_` `.` `~` です。合わない値のときは、理由を表示して起動しません。
- 指定すると、画面と API は `BASE_PATH` の下(`/knowledge/`、`/knowledge/api/…`)だけで応答します。それ以外のパス(`/` や `/api/…`)は `NOT_FOUND` を返します。
- 指定しないとき(既定)は、これまでどおりルートで公開します。
- ログインの Cookie も `BASE_PATH` の下だけに送ります(同じホストの別のアプリには送りません)。

Apache の設定例です(`proxy`・`proxy_http`・`headers`・`ssl` のモジュールを有効にします)。

```apache
<VirtualHost *:443>
    ServerName example.com

    SSLEngine on
    SSLCertificateFile    /path/to/fullchain.pem
    SSLCertificateKeyFile /path/to/privkey.pem

    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto "https"

    # 回答の生成には時間がかかることがあるので、待ち時間を長めにする(秒)
    ProxyTimeout 600

    # パスはそのまま(/knowledge を取り除かずに)転送する
    ProxyPass        /knowledge http://127.0.0.1:3000/knowledge
    ProxyPassReverse /knowledge http://127.0.0.1:3000/knowledge
</VirtualHost>
```

- Knowledge Compass 側は `BASE_PATH=/knowledge`、`COOKIE_SECURE=1`(HTTPS のときだけ。http でもログインさせるなら書かない)を環境変数に書いて再起動します。http と https のどちらでも開けます(HSTS と `upgrade-insecure-requests` は Knowledge Compass 側では付けません)。`HOST` と `PORT` は変えません。
- 画面の読み込みが遅いなど、回答が最後にまとめて表示されるときは、`ProxyPass` の行に `flushpackets=on` を付けて試してください。
- サーバに直接つないで確かめるときも、パスを付けます(例 `curl http://127.0.0.1:3000/knowledge/api/health`)。
- 接頭辞を取り除いて転送する構成(`ProxyPass /knowledge/ http://127.0.0.1:3000/`)は使えません。

## エージェント方式と LLM の設定(管理画面 → 設定)

| 項目 | Ollama の例 | LiteLLM の例 |
|---|---|---|
| 接続先種別 | `ollama` | `litellm` |
| ベース URL | `http://127.0.0.1:11434/v1` | `http://litellm:4000/v1` |
| デフォルトモデル | `gpt-oss:20b` など(初期値は空) | LiteLLM の `model_name` |
| 選択可能なモデル(モデルの表で選ぶ) | `qwen3:8b` など | LiteLLM の `model_name` |
| API キー | 空欄 | LiteLLM の仮想キー |
| Wire API | `responses`(自動入力) | `responses`(自動入力) |
| 同時接続数 | `2` | `2` |
| タイムアウト(秒) | `300` | `300` |

- **モデル選択**: ユーザはチャット画面ヘッダのプルダウンで、会話(セッション)ごとにモデルを選べます。選択肢は「デフォルトモデル + 選択可能なモデル」です。未選択の会話や、管理者が一覧から外したモデルを選んでいた会話はデフォルトモデルで回答します。回答ごとに使用したモデルが表示されます(API: `GET /api/models`)。
- **接続先種別**: `ollama`・`litellm`・`vllm`・`llamacpp`(llama.cpp の `llama-server`)・`openai-compatible`(OpenAI 互換。上のどれでもない、OpenAI 互換の API を話すサーバ)・`openai`(OpenAI の公式 API)から選びます。選べる種類はエージェント方式で変わります(次の表)。ベース URL が空欄か既定値のままなら、接続先種別の既定 URL も自動入力されます。
- **Wire API**: エージェント方式と接続先種別から自動で決まります(編集不可。Codex は `responses`、OpenCode は `chat-completions`、Claude Code は `anthropic-messages`、Gemini CLI は `gemini`、GitHub Copilot CLI は `chat-completions`(接続先種別 `openai` のときだけ `responses`))。
- **同時接続数**: このソフト全体(全アカウント合計)で同時に実行する LLM 推論の上限です(1〜64)。超えた質問は順番待ちになり、画面に「順番待ち」と表示されます。
- **タイムアウト**: 1 回の推論の上限時間です(10〜3600 秒)。超えるとプロセスを停止してエラーを返します。
- 保存すると `DATA_DIR/agent/codex-home/config.toml` を再生成します(`approval_policy = "never"`、`web_search = "disabled"`、`[sandbox_workspace_write] network_access = false`)。API キーは設定ファイルに書かず、Codex プロセスの環境変数(`openai` では `CODEX_API_KEY`、それ以外は `QA_LLM_API_KEY`)だけで渡します。
- **デフォルトモデルの初期値は空**です。新しい環境では、モデルの表でデフォルトを選んで保存するまで質問に回答できません(「既定のモデルが設定されていません」と表示します)。保存済みのモデルは変わりません。
- 「接続テスト」で LLM / Embedding / 要約モデルへの疎通を確認できます。**保存していない画面の値(接続先種別・ベース URL・API キー・モデル)で確かめます**(API キーの欄が伏せ字のままなら、ベース URL が保存済みと同じときだけ保存済みのキーを使います。ベース URL を変えたときは API キーを入れ直してください)。要約用 chat モデルが空欄のときは「要約モデルテスト」は押せません。LLM は、選んだエージェント方式が使う API の形式で 1 回だけ短い要求を送り、`接続成功(Responses API・モデル <モデル>)` のように表示します。
- **モデルの表**: デフォルトモデルと選択可能なモデルは、AI 接続先の「モデル」の表で設定します。表には保存済みのデフォルト・選択可能なモデルが最初から出ており、各行のラジオボタンでデフォルト(1 つ)を、チェックボックスで選択可能(複数)を選びます。デフォルトモデルは常に選択可能です。選択可能にできるのは(デフォルトを除いて)50 件までで、表の上に件数を表示します。保存ボタンで保存します。
  - 「接続先からモデルを取得」で、保存済みの接続先(ベース URL・API キー)の `GET <ベース URL>/models`(OpenAI 互換)から一覧を取得し、表に行を加えます。ベース URL や API キーを変えたときは、先に保存してから取得してください。
  - 表の下の欄にモデル名を入れて「追加」(または Enter)で行を追加できます。追加した行は選択可能になります。一覧を取得できない接続先(LiteLLM の設定によってはモデル一覧を返さない場合など)では、こちらで設定します。
  - 各行の「接続先」の列に、接続先にある(✓)・接続先に見つからない(⚠)・未確認(—。まだ取得していない)を表示します。デフォルト・選択可能なモデルが接続先に見つからないときは、表の上にもまとめて警告します(LiteLLM の `model_name` を変えた・接続先からモデルが消えた場合など)。
  - 接続先にない行・未確認の行は削除(ごみ箱のボタン)できます。デフォルトモデルの行と、接続先にある行は削除できません(選択可能を外してください)。デフォルトを変えても、接続先にない(未確認の)前のデフォルトの行は削除するまで表に残ります。
  - 表はモデル名の一部で絞り込めます(大文字・小文字は区別しません)。取得する一覧は最大 1,000 件で、200 文字を超える名前は表示しません。一部を表示していないときはその旨を示し、一覧にない行は未確認として扱います。
  - 取得できないとき(接続できない・HTTP エラー・応答の形式が不正)は理由を表示します。行の追加で設定を続けられます。
- **軽量モデル(ガードレール・要約)**: AI 接続先と同じく「接続先種別」(`ollama`・`litellm`・`vllm`・`llamacpp`・`openai-compatible`・`openai`)を選べます。ベース URL が空欄か既定値のままなら種別の既定 URL を自動入力し、`openai` では API キーが必須です。どの種別も OpenAI 互換の Embeddings API(`/v1/embeddings`)と Chat Completions API を使います。
- エージェント方式 `original-agent` は CLI を使わず、Knowledge Compass 本体が OpenAI 互換の Chat Completions API を、ツール呼び出し(function calling)つきで繰り返し呼びます。AGENTS.md と SKILL は使えますが、シェルのコマンドは使えず、ナレッジの検索・読み取りなどのツールで行います(詳しくは「[original-agent](#original-agent)」)。

### エージェント方式と接続先の組み合わせ

エージェント方式は管理画面 → 設定 → エージェントで選びます(「AI 接続先」より上に表示します)。使えない組み合わせは、保存できません(接続先種別の欄にエラーを表示します)。

| エージェント方式 | 導入 | 使える接続先種別 | API の形式 | OS のサンドボックス |
|---|---|---|---|---|
| `codex`(Codex CLI) | `npm install -g @openai/codex` | `ollama` / `litellm` / `vllm` / `llamacpp` / `openai-compatible` / `openai` | Responses API | あり |
| `opencode`(OpenCode) | [OpenCode](https://opencode.ai/) の導入手順に従う(MIT) | 6 つすべて | Chat Completions API | **なし** |
| `claude-code`(Claude Code) | `npm install -g @anthropic-ai/claude-code`(Anthropic の利用条件に従う) | `ollama` / `litellm` / `vllm` / `llamacpp` | Anthropic Messages API | **なし** |
| `gemini-cli`(Gemini CLI) | `npm install -g @google/gemini-cli`(Apache-2.0) | `litellm` | Gemini API | **なし** |
| `copilot-cli`(GitHub Copilot CLI) | `npm install -g @github/copilot`([GitHub Copilot CLI のライセンス](https://github.com/github/copilot-cli/blob/main/LICENSE.md)に従う) | 6 つすべて | Chat Completions API(`openai` は Responses API) | **なし** |
| `original-agent` | 不要(Knowledge Compass 本体が動く) | 6 つすべて | Chat Completions API | 対象外(シェルのコマンドを実行しない) |

- 実行ファイルのパスは、設定の「エージェント」で `codexPath`・`opencodePath`・`claudePath`・`geminiPath`・`copilotPath` に指定できます(既定は `codex`・`opencode`・`claude`・`gemini`・`copilot`)。サービスの専用ユーザーから見つかる場所に入れてください。
- **vLLM・llama.cpp**: どちらも、サーバを自分で起動しておきます(Knowledge Compass は起動・モデルの読み込みをしません)。ベース URL の既定は vLLM が `http://127.0.0.1:8000/v1`、llama.cpp が `http://127.0.0.1:8080/v1` で、API キーは、サーバを `--api-key` 付きで起動したときだけ入れます。Gemini CLI からは使えません(Gemini API を提供しないため)。接続テスト(設定画面)で、選んだ方式が使う API の形式を確かめられます。
  - vLLM の起動の例: `vllm serve <モデル> --api-key <キー>`(Chat Completions・Responses・Anthropic Messages のどれも提供します)
  - llama.cpp の起動の例: `llama-server -m <モデル>.gguf --jinja --port 8080`。**`--jinja` を付けないとツール呼び出しが動きません**(SKILL の実行に必要)。Anthropic Messages API(Claude Code)は `/v1/messages` で使えます。Codex が使う Responses API(`/v1/responses`)は、新しい版でないと使えない場合があるため、接続テストで確かめ、使えなければ OpenCode など Chat Completions API の方式を選んでください
- **OpenCode**: OpenAI の API でも Chat Completions API を使います。Responses API でしか使えないモデルは、Codex で使ってください。
- **Claude Code**: 接続先は Anthropic Messages API を話すものに限ります。LiteLLM は `/v1/messages` を、Ollama は Anthropic 互換の API を提供している必要があります。
- **Gemini CLI**: LiteLLM の Gemini 互換の API(`/v1beta/models/<モデル>:streamGenerateContent`)が必要です。LiteLLM 側でそのエンドポイントを有効にしてください。
- **GitHub Copilot CLI**: 独自のモデル(BYOK)だけで使い、GitHub のアカウントでのサインインや、GitHub がホストするモデル(Copilot のサブスクリプション)は使いません。GitHub への認証・接続はしません(`COPILOT_OFFLINE`)。ウェブの取得・GitHub MCP・同梱の組み込みスキルも使いません。GPT-5 系のように Responses API が要るモデルは、接続先種別 `openai` で使います(OpenAI 互換の接続先では Chat Completions API です)。CLI 自身のサンドボックス(`--sandbox`)は使いません
- **OS のサンドボックスがない方式の注意**: OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI は、Codex のような OS のサンドボックスを使いません。コマンドの実行を制限するのは、推論の前のガードレール、AGENTS.md の禁止事項、各 CLI の権限の設定(OpenCode の許可、Claude Code の許可リストとウェブ取得の拒否、Gemini CLI の `yolo`、GitHub Copilot CLI の `--allow-tool shell`・`--allow-tool write`・使えるツールの許可リスト・ナレッジへのファイル書き込みの拒否・URL を許可しないこと)だけです。シェルからの書き込みは止められません。これらを選ぶと、管理画面に注意を表示します。**専用の OS ユーザー(ナレッジとデータ以外を読めない権限)か、コンテナで実行してください**。Claude Code のサンドボックスの機能は、導入に追加の部品(bubblewrap・socat)が要り、なくても警告だけで続行するため、このシステムでは使いません。
- 設定の場所は方式ごとに分けます。Codex は共通の `DATA_DIR/agent/codex-home`、ほかの方式は `DATA_DIR/agent/<方式>-home/` に秘密を含まないひな形を置き、質問のたびに実行ディレクトリの `.agent-home/` へ写して使います(同時に動く質問が状態を共有しません)。API キーはどの方式でも設定ファイルに書きません。
- **API キーの扱い**: OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI はシェルを実行できるため、本物の API キーを渡すと、利用者の指示(プロンプトインジェクション)で環境変数から読み出されるおそれがあります。そこでこれらには、質問ごとの**使い捨てトークン**だけを渡し、LLM への呼び出しは Knowledge Compass 本体の中継(`/internal/llm/`、同じプロセス内で追加のサービスは不要)が受けて、本物のキーを付けて接続先へ転送します。トークンは質問の終了(または時間切れ)で失効し、その質問の接続先・API の形式にしか使えません。中継はループバックからの要求だけを受け、`X-Forwarded-For` などのリバースプロキシ経由の要求は拒否します。リバースプロキシでは `/internal/` を外部へ公開しないでください。ただし中継が守るのは「CLI の環境変数」からの読み出しです。CLI のシェルは同じ OS ユーザーで動くため、そのユーザーが読める DB(`DATA_DIR/app.db` に API キーがあります)などは読めます。**専用の OS ユーザー・コンテナでの実行と、`DATA_DIR` の権限の制限は引き続き必要です**。Codex は、コマンドへ環境変数を渡さない設定(`shell_environment_policy`)でキーを守るため、中継を使いません
- 中継から接続先への通信は Knowledge Compass 本体の Node.js が行います。社内のプロキシ経由で届く場合は、サービスの環境変数に `NODE_USE_ENV_PROXY=1`(Node.js 22.21 以降または 24 以降)と `HTTPS_PROXY`・`NO_PROXY` を指定してください。CLI から中継(ループバック)への通信はプロキシを通しません
- CLI には、サーバの環境変数のうち `PATH`・`HOME`・`LANG` と、設定されているプロキシ・証明書の変数(`HTTPS_PROXY`・`HTTP_PROXY`・`NO_PROXY`・`https_proxy`・`http_proxy`・`no_proxy`・`SSL_CERT_FILE`・`NODE_EXTRA_CA_CERTS`)だけを渡します。社内のプロキシ経由で接続先へ届くときは、サービスの環境変数ファイルにこれらを書き、`NO_PROXY` に社内の接続先(LLM・LiteLLM など)を含めてください。

### original-agent

方式 `original-agent` は、外部の CLI を使わずに、Knowledge Compass 本体が LLM を繰り返し呼んで回答を作ります。CLI の導入や、OS のサンドボックスの代わりの専用ユーザーは要らず、閉域の環境でも Node.js だけで動きます。

- **使うもの**: AGENTS.md(システムプロンプト)と、AI に渡した SKILL(`read_skill` で SKILL.md や SKILL 内のファイルを読みます)。SKILL の手順にある `rg`・`sed`・`cat` などのコマンドは、同じことを下のツールで行うよう、システムプロンプトで案内します
- **ツール(読み取り専用)**: `read_skill`(SKILL の読み取り)、`search_knowledge`(ナレッジの検索。ナレッジ画面の検索と同じ上限)、`read_file`(Markdown・テキストを行番号つきで最大 400 行)、`list_files`(一覧)、`read_attachment`(添付のテキスト)。読めるのは、登録したナレッジ・添付・AI に渡した SKILL の中だけです(`..`・絶対パス・隠しファイル・外を指すリンクは読めません)。ファイルの作成やコマンドの実行はできません
- **モデルの条件**: ツール呼び出し(OpenAI 互換の `tools`)に対応したモデルが必要です。「接続テスト」は、`original-agent` のときに、実際にツールを呼べるかまで確かめます(返さなければ「ツール呼び出し(tool_calls)を返しませんでした」)。Ollama・vLLM・llama.cpp などは、モデルとサーバの設定(llama.cpp は `--jinja`)でツール呼び出しに対応させてください
- **ファイル出力(設定「ファイル出力」。既定は無効)**: 管理画面 → 設定 → エージェントで有効にすると、`write_file`(`.md`・`.csv`・`.json`・`.txt`)と `create_excel`(`.xlsx`。シート最大 10・行最大 10,000・セル 5,000 文字)が使え、作ったファイルは回答に添付されます。ファイルはデータディレクトリの下に一時的に置かれ、「一時ファイルの保持日数」が過ぎると消えます。1 ファイル 5MB・1 回の回答で 10 ファイルまでで、同じ名前は上書きせず連番にします。無効のときはツールを渡さず、AGENTS.md や SKILL にファイルを作る指示があっても作らないよう案内します
- **SKILL のスクリプトの実行(設定「SKILL のスクリプトの実行」。既定は無効)**: 有効にすると、`run_script`(`skill`・SKILL 内の相対パス `script`・引数の配列 `args`)で、AI に渡した SKILL のディレクトリの中のスクリプトを実行できます。拡張子でインタプリタを決めます(`.py` は `python3`、`.sh` は `bash`、`.js`・`.mjs` は Knowledge Compass を動かしている Node.js)。それ以外の拡張子・隠しファイル・SKILL の外を指すリンク・任意のコマンドは実行できません。シェルは通さず(パイプ・リダイレクトは使えません)、引数は配列で渡します(最大 20 個・各 1,000 文字)。実行するのは、その質問専用の SKILL の写しで、登録した内容は書き換えられません
  - 実行の条件: 作業ディレクトリが現在のディレクトリ、時間は 60 秒(LLM のタイムアウトが短ければそれ)、標準出力と標準エラーの合計は 100KB まで、1 回の回答で 20 回まで、同時に 1 本です。時間切れ・中止・出力の超過では、子のプロセスも含めて止めます。環境変数は `PATH`・`LANG`・`HOME`(作業ディレクトリの中)・`TMPDIR` とプロキシ・証明書の変数だけで、API キー・JWT の秘密鍵などは渡しません。「ファイル出力」が有効なときだけ、出力先を環境変数 `ORIGINAL_AGENT_OUTPUT_DIR` で知らせます
  - 記録: 実行したスクリプトと引数は、回答の思考の過程と、監査ログ(`script_run`。SKILL・スクリプト・引数・終了コード・時間)に残ります
  - **注意**: スクリプトは OS のサンドボックスで隔離されず、Knowledge Compass と同じ OS の権限で動きます(ファイルの読み書き・ネットワークは制限されません。「ファイル出力」を無効にしても、スクリプトが書ける場所は制限されません)。**専用の OS ユーザー(ナレッジとデータ以外を読めない権限)かコンテナで動かし、登録する SKILL のスクリプトの内容を確かめてください**。有効にしている間は、管理画面に注意を表示します
- **サブエージェント**: AGENT 設定のサブエージェントがあると、`call_subagent`(名前と依頼)が使えます。サブエージェントは、そのファイルの本文(TOML は `developer_instructions`)と依頼だけを持つ別の会話で、同じツールを使って調べ、回答を呼び出し元に返します。呼べるのは 1 回の回答で 5 回まで、1 回の手番は 12 回までで、サブエージェントから別のサブエージェントは呼べません。ファイルの `model`・`tools` などの指定は使いません
- **フック**: AGENT 設定のフックのうち、`command` のものを、`SessionStart`・`UserPromptSubmit`・`PreToolUse`・`PostToolUse`・`SubagentStop`・`Stop` で実行します(Claude Code・Codex の形と、Copilot の形の `bash`・`userPromptSubmitted`・`agentStop` などを読みます)
  - `matcher` は、original-agent のツール名(`read_file`・`search_knowledge`・`run_script`・`call_subagent` など)に合わせる正規表現です。`Bash` のような CLI のツール名は一致しません
  - フックには、イベントの内容(`hook_event_name`・`tool_name`・`tool_input`・`prompt`・`last_assistant_message` など)を JSON で標準入力に渡します。`SubagentStop` の `matcher` はサブエージェントの名前に合わせます。環境変数 `CLAUDE_PROJECT_DIR`(作業ディレクトリ)も渡します
  - 実行されないイベントや、どのツール名にも合わない `matcher` は、編集画面の点検が知らせます
  - 終了コード 0 は続けます(`SessionStart`・`UserPromptSubmit` の標準出力は AI への指示に加えます)。2 は止めます(`PreToolUse` はツールを実行せず標準エラーを AI に返し、`PostToolUse` は指摘として結果に添え、`UserPromptSubmit` は回答せず標準エラーを利用者に示し、`Stop`・`SubagentStop` は 1 回だけ回答し直させます)。ほかの終了コードと時間切れは、記録して続けます。JSON の出力による判定は使いません
  - 実行の条件は SKILL のスクリプトと同じです(作業ディレクトリ・環境変数・出力の上限)。時間は 1 回 60 秒までで、監査ログ(`hook_run`)に残ります(試し実行は残しません)
  - **注意**: フックは OS のサンドボックスで隔離されず、Knowledge Compass と同じ OS の権限で任意のコマンドを実行できます。保存したフックは追加の設定なしで実行されます。別の CLI 向けに保存したフックがある状態で `original-agent` に切り替えると、そのフックも実行されます
- **回数と時間**: LLM を呼ぶ手番は最大 24 回で、超えるとツールなしで「ここまでの内容での回答」を求めます。全体の時間は設定の LLM のタイムアウトです。ツールの結果は 1 件 20,000 文字までに切ります。形の誤ったツール呼び出しが 3 回続くと、エラーにします
- **思考の過程**: モデルが `reasoning_content`(または `reasoning`)を返せばその要約と、ツールの呼び出し(`search_knowledge({…})` の形)が残ります
- 以前の `direct` は廃止しました。保存済みの設定は自動で `original-agent` に移しますが、環境変数 `AGENT_RUNNER=direct` は不明な値として無視されます(`original-agent` に書き換えてください)

### OpenAI の API を使う

接続先種別 `openai` を選び、ベース URL(既定 `https://api.openai.com/v1`。社内のゲートウェイ経由なら変更できます)・モデル・API キーを入力します(API キーは必須です)。Codex では、組み込みの OpenAI の接続先を使い、API キーは環境変数 `CODEX_API_KEY` で渡します。

### 接続先種別 `openai-compatible` への移行

これまで `openai`(OpenAI 互換)だった接続先種別は、更新のときに、DB の移行で自動的に `openai-compatible` へ書き換わります(ベース URL・API キー・モデルは変わりません)。**更新の前に `DATA_DIR` の DB(`app.db`)のバックアップを取ってください**。古い版へ戻すと、`openai-compatible` を読めない版では設定が既定値に戻ります。

## SKILL(ナレッジ検索スキル)の登録

SKILL は Agent Skills の形式(`<スキル名>/SKILL.md` と付属ファイル)で `DATA_DIR/agent/skills/` に保存され、Codex 用(`codex-home/skills`)と実行ディレクトリ(`.agents/skills`、`.github/skills`、選んだディレクトリ構成の場所)へ同期されます。

### ディレクトリ構成

管理画面 → 設定 → エージェントの「AGENT 設定のディレクトリ構成」で、指示ファイルと SKILL をどの場所に置くかを選びます(既定は Codex)。

| 構成 | 指示ファイル | SKILL のディレクトリ |
|---|---|---|
| Codex | `AGENTS.md` | `.agents/skills` |
| Claude Code | `CLAUDE.md` | `.claude/skills` |
| GitHub Copilot | `.github/copilot-instructions.md` | `.github/skills` |

- ハーネス設計 → AGENT 設定のファイルツリー・履歴・改善案は、選んだ構成のパスで表示します。
- 保存の場所(`DATA_DIR/agent/AGENTS.md`・`DATA_DIR/agent/skills/`)と内容・版は構成によらず同じです。構成を変えても内容と履歴はそのまま使えます。
- 質問のたびに作る実行ディレクトリには、いつもの場所(`AGENTS.md`・`.agents/skills`・`.github/skills`)に加え、選んだ構成の指示ファイル・SKILL のディレクトリにも同じ内容を置きます。
- API の `GET/PUT/POST/DELETE /api/admin/agent-config/file`・`POST /api/admin/agent-config/rename`・版の API は、構成のパスで受け渡します(`GET /api/admin/agent-config/tree` で今の構成とファイルの一覧を得られます)。

### AGENT 設定の画面

質問のたびに、指示ファイルの先頭(見出しのすぐ後)へ「ナレッジの調べ方」を自動で加えます(「AI に渡る内容」で確かめられます。保存した指示ファイルは変わりません)。ふさわしい SKILL がない質問でも、AI は `knowledge/` のすべてのナレッジを検索して読みます。ナレッジの中にあるシンボリックリンクも検索がたどるため、公開しないファイルを指すリンクはナレッジに置かないでください。

管理画面 → ハーネス設計 → AGENT 設定で、指示ファイルと SKILL を 1 つの画面で編集します。左上にファイルツリー、左下に履歴(次の節)、右に編集エリアがあります(幅 900px 未満では、ツリー・編集エリア・履歴の順に縦に並びます)。

- **開く**: ツリーのファイルを左クリックすると編集エリアに開きます。フォルダは押すと開閉します。キーボードでは ↑↓ で移動、→← で開閉、Enter で開きます。保存していない変更は消えず、別のファイルを開いても残ります(下の「変更をまとめて保存」)。
- **右クリックのメニュー**(キーボードではメニューキーまたは Shift+F10): SKILL のディレクトリでは「新しい SKILL」(名前と説明を入れると作成して SKILL.md を開く)、SKILL のフォルダ・その中のフォルダでは「新しいファイル」(フォルダからの相対パス。`references/guide.md` のようにフォルダも作れる)「名前の変更」「削除」、ファイルでは「名前の変更」「削除」を選べます。指示ファイルと SKILL.md の名前の変更・削除はできません。これらの操作は保存するまでは API を呼ばず、「未保存の変更」として溜まります。削除したファイルは取り消し線でツリーに残り、「削除を取り消す」で戻せます。フォルダ・SKILL を削除すると、中のファイルすべてが削除の対象になります。
- **SKILL の zip での書き出しと取り込み**: SKILL のディレクトリを右クリックして「すべての SKILL を zip で書き出す」(`skills.zip`)、SKILL のフォルダを右クリックして「zip で書き出す」(`<SKILL 名>.zip`)を選ぶと、保存済みの内容を SKILL ごとのフォルダに入れた zip をダウンロードします(未保存の変更は含まれません。確認が出ます。保存していない新しい SKILL には出ません)。SKILL のディレクトリの「zip から取り込む」で zip を選ぶと、SKILL.md のあるフォルダを 1 つの SKILL として読み、SKILL ごとの「新規」「置き換え」とファイルの数、取り込まないファイル(不要なファイル・名前が「.」で始まるもの・テキストでないもの・1MB を超えるものなど)とその理由を確かめられます。「未保存の変更に加える」を押すと、新規は新しいファイル、置き換えは同じパスの変更・zip にないファイルの削除・ないパスの追加として未保存の変更に入り(メモが空なら「取り込み: <SKILL 名>」が入ります)、確かめて「変更を保存」で 1 つの版になります。Claude Code・GitHub Copilot 用の zip(`.claude/skills/<名前>/…` など)もそのまま取り込めます。zip は 5MB まで、展開後の合計は 1.5MB までです。未保存の変更がある SKILL を置き換えるときは、確認が出ます。
- **同時編集の警告**: AGENT 設定を開いている間、30 秒ごとと画面に戻ったときに、ほかの画面(ほかの管理者)が保存していないかを確かめます。未保存の変更がなければ、新しい版を読み込みます。未保存の変更があって、ほかの画面で変わったファイルと重ならなければ、その変更を取り込み(追加・削除されたファイルを含む)、未保存の変更はそのまま残します。重なるときは、未保存の変更の帯に「ほかの画面で版 N が保存されました(保存した人・日時)。重なるファイル: …」と「上書きを承知で続ける」が出て、それを押すまで「変更を保存」はできません。重なるファイルの名前を押すと、ほかの画面での変更の差分を確かめられます。相手の変更を採るときは、そのファイルを「元に戻す」(すべて戻せば警告は消えます)。「上書きを承知で続ける」で保存すると、重なるファイルは自分の内容になります。保存したときに先を越されていた場合も、同じように確かめます。
- **変更をまとめて保存**: ファイルの編集・作成・名前の変更・削除(SKILL ごとを含む)は、VS Code のように作業中の変更として溜まり、ツリーに M(変更)・A(追加)・R(名前の変更)・D(削除)の印が付きます。画面の上の帯に「未保存の変更 N 件」が出て、押すと一覧(差分・元に戻す)を開けます。「変更のメモ」(任意、200 文字まで)を書いて「変更を保存」(メモ欄で Enter も可)を押すと、すべての変更が 1 つの版になります。「すべて破棄」で変更とメモを捨てます。ほかの管理者の変更が先に保存されているときは保存せず、履歴を読み直すよう案内します(変更は残ります)。ブラウザを閉じようとすると警告します。
- **編集エリア**: (保存は上の帯で行います)指示ファイルでは「設定から自動生成」、、SKILL のファイルでは参照するナレッジ、設定されていない番号のプレースホルダの警告、折りたためる「プレースホルダの説明」(置き換え後の値の表)を出します。

- **AI に渡る内容**: 編集エリアの上の「編集」/「AI に渡る内容」で、編集欄の今の内容(保存していない変更を含む)を、プレースホルダを置き換えた姿で確かめられます。指示ファイルでは、AI に渡す SKILL と、設定されていない番号のために渡さない SKILL も出ます。置き換えられなかったプレースホルダがあれば警告します。保存はしません。「編集」に戻すと続きを編集できます。
- **点検**: 編集エリアの下の「点検」に、編集中の内容(保存していない変更を含む)の書き方の誤りや抜けが、重さ(エラー・警告・情報)と行とともに出ます。編集が止まって少しすると更新されます。指摘を押すと、編集欄のその行が選ばれます。点検の結果で保存は止まりません。主な指摘は次のとおりです。
  - エラー: SKILL.md の先頭のフロントマターがない、`name` がない・SKILL のフォルダの名前と違う、`description` がない、設定されていない番号の `{{KNOWLEDGE_DIR<番号>}}`
  - 警告: 知られていないプレースホルダ(書き間違い)、`description` が長すぎる(1024 文字超)・作ったときの既定のまま・ほかの SKILL と同じ、本文が空、SKILL の中にないファイルへの相対リンク
  - 情報: 本文が作ったときの既定のまま、500 行を超える、SKILL.md から参照されていないファイル
- **試し実行**: 左の列の履歴の下にある「試し実行」の「開く」で、試し実行の欄を開きます(開いている間は左の列が少し広がります)。質問・モデル・対象システムを選んで「実行」(質問の欄で Ctrl+Enter・⌘+Enter)を押すと、チャットと同じように進捗・選んだ SKILL・思考の過程を出し、回答・確認・かかった時間・作られたファイルの名前を表示します。
  - 「編集中の内容で試す」を選ぶと(未保存の変更があるときは最初から選ばれています)、保存済みの AGENT 設定に、未保存の変更(編集・作成・名前の変更・削除)をすべて重ねて実行します。外すと保存済みの設定のまま実行します。どちらで実行したかは結果の上に出ます。
  - 保存済みの指示ファイル・SKILL・版は変わりません。会話の履歴・添付は使わず、ガードレールの判定もしません。結果は会話・統計・フィードバックに残りません(監査ログには「agent_trial」として、質問の文字数・重ねたファイル・モデル・結果だけを残します)。
  - チャットの質問と同じ同時実行数の枠を使います。1 人の管理者が同時に実行できるのは 1 つです。「止める」で止められ、欄を閉じても止まります。別のファイルを開いても、結果は欄に残ります。

既存の Copilot 用ナレッジ検索スキルは、次のどちらかで登録します。

1. 管理画面 → ハーネス設計 → AGENT 設定のファイルツリーで、SKILL のディレクトリを右クリックして「新しい SKILL」を選び、`SKILL.md` や付属ファイル(SKILL のフォルダを右クリックして「新しいファイル」)の内容を貼り付ける
2. スキルのディレクトリを `DATA_DIR/agent/skills/<スキル名>/` にコピーし、管理画面で何か保存する(または再起動)して同期する

SKILL と AGENTS.md の中のプレースホルダは、同期・実行のときに次のように置換されます。

| プレースホルダ | SKILL のファイル | AGENTS.md |
|---|---|---|
| `{{KNOWLEDGE_LIST}}` | (置換しない) | ナレッジごとの場所と参照するスキルの箇条書き(例 `` - `knowledge/system1/`(system1、KNOWLEDGE_DIR1): スキル system1-search が参照する ``) |
| `{{SYSTEMS}}` | 案内できるシステム | 案内できるシステム |
| `{{OUTPUT_DIR}}` | 生成ファイルの出力先 | 生成ファイルの出力先 |

- SKILL は `SKILL.md` だけでなく、付属ファイル(1MB 以下のテキスト)も置換します。
- 使えるプレースホルダと置き換え後の値は、管理画面 → ハーネス設計 → AGENT 設定で指示ファイル・SKILL のファイルを開いたときの「プレースホルダの説明」の表で確認できます。設定されていない番号のプレースホルダは保存できません([複数のナレッジ](#複数のナレッジ))。
- 参照するスキルは、スキルのファイルに書かれた `knowledge/<名前>/` から決まります。
- 既定の AGENTS.md は「ナレッジは作業ディレクトリの `knowledge/` にあります。各スキルは、次のナレッジだけを調べてください。」の後に `{{KNOWLEDGE_LIST}}` を置いています。すでに AGENTS.md を保存している環境では書き換わらないので、必要なら同じ行を追記してください。

### AGENTS.md の自動生成

管理画面 → ハーネス設計 → AGENT 設定で指示ファイルを開いたときの「設定から自動生成」で、今の設定から AGENTS.md を組み立てて編集欄に入れられます。AI は使いません。

- 既定の AGENTS.md と同じ節(守るルール・回答の書き方・ファイルの扱い・経路と確認の書き方)に、「スキルの選び方」の節を加えます。AI に渡せるスキルごとに、名前・説明(SKILL.md の `description`)・調べるナレッジ(`knowledge/<名前>/`。ナレッジの場所のないスキルは「指定なし」)を 1 行で書きます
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

Knowledge Compass の狙いどおりに、質問ごとにふさわしいナレッジを選ぶには、SKILL を次の 2 層で登録します。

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
- AI は回答の最後に ```` ```knowledge-compass ```` のコードブロック(JSON)で経路または確認を書きます。書き方は既定の AGENTS.md の「経路と確認の書き方」にあります。登録されていない SKILL 名・システム名の経路や、形式の誤りは無視され、回答はそのまま表示されます。
- **既存の環境を更新する場合**: 既定の AGENTS.md は、AGENTS.md がまだ保存されていない新しい環境にだけ使われます。すでに AGENTS.md を保存している環境では、管理画面 → ハーネス設計 → AGENT 設定の指示ファイルに「経路と確認の書き方」の節(`backend/src/services/agent/agent-workspace.ts` の `DEFAULT_AGENTS_MD` を参照)を追記してください。追記しなくても回答はできますが、経路と確認は表示されません。

### 対象システムの指定

「案内できるシステム」を登録すると、チャット画面の上部(モデルの隣)に「対象システム」の選択欄が出て、利用者が質問の対象システムを指定できます(ウェルカム画面のシステムを押しても選べます)。既定は「自動(質問から判断)」で、AI が質問から見極めます。

- 指定は会話(セッション)ごとに保存され、以後その会話の質問に使われます。指定して送った質問には、吹き出しにシステム名が表示されます。
- 指定があると、AI に渡す質問の前に「ユーザは対象システムとして『<名前>』を指定しています。<名前> についてだけ調べて回答し、システムを確かめる確認は返さない(環境を決めきれないときの確認は返してよい)」という指示を加えます。AGENTS.md を書き換える必要はありません。
- これは AI への指示です。指示に反して別のシステムを経路に書いた場合も、経路はそのまま表示されます。システムごとに調べるナレッジを確実に分けたいときは、スキルごとの「参照するナレッジ」も合わせて設定してください。
- 会話の途中で対象システムを変えたときに取り違えないよう、AI に渡す会話履歴と要約の入力では、各質問に「[対象システム: <名前>]」を添えます。
- 管理者が「案内できるシステム」から外したシステムは、その会話では「自動」として扱います。

### システムごとの構成(スキル・サブエージェント・フックの紐付け)

管理画面 → ハーネス設計 → 「システムごとの構成」(AGENT 設定の次。旧「システムとスキル」)で、スキルごとに、どの案内できるシステムで使うかを選びます。行は保存済みのスキル、列は「設定」タブの「案内できるシステム」です。スキルがシステムより多くなることを想定して、スキルごとにチェックを入れます。「保存」を押すまで反映せず、保存は監査ログ(設定の更新)に残ります。

- **対象システムを選んだ質問**: そのシステムにチェックのあるスキルの中から選んで使うよう、AI に渡す質問の前の指示に「<システム> では、次のスキルの中から選んで使ってください: …。ほかのスキルは使わないでください。」と書きます。これは指示だけで、実行ディレクトリからスキルを外すことも、経路の検証を変えることもしません。
- **対象システムを指定しない質問**: 何も足さず、チェックの有無にかかわらず、すべてのスキルから選べます。どのシステムにもチェックのないスキルは、この場合だけ使われます。
- **チェックのあるスキルが 1 つもないシステム**は、すべてのスキルから選びます(従来どおり)。
- スキルを削除・名前変更したときや、システムを案内できるシステムから外したときは、存在しないものを除いて読みます(読むだけでは保存済みの設定を書き換えません。このタブで保存し直すと、外したシステムの分は消えます)。
- 案内できるシステムが 0 件のときは、表の代わりに追加の案内が出ます。
- **AGENTS.md の自動生成**: どれかのスキルにシステムを紐付けているときだけ、「スキルの選び方」の各スキルの行に「(使うシステム: …)」(紐付けのないスキルは「指定なし。対象システムを指定しない質問だけ」)と、対象システムがあるときの選び方の一文を加えます。
- サブエージェント・フックがあるときは、スキルの表の下に同じ形の表が出ます。サブエージェントは、スキルと同じく AI への指示だけです(「次のサブエージェントの中から選んで使ってください」)。フックは、実行時にそのシステムで選んだものだけを置きます(どれも選ばなければ全部)。
- 設定は `app.systemHarness`(システム名ごとの `skills`・`subagents`・`hooks`)に保存します。試し実行(確認用の質問集・AGENT 設定の試し実行)にも同じ指示を加えます。

### サブエージェントとフック

AGENT 設定のファイルツリーには、「AGENTS.md」「SKILL」のほかに「サブエージェント」「フック」のフォルダが並びます(場所は選んだ構成による)。右クリックで新規作成・名前の変更・削除ができ、保存・履歴・差分・試し実行は SKILL と同じです。

| 構成 | サブエージェント | フック |
|---|---|---|
| Codex | `.codex/agents/<名前>.toml` | `.codex/hooks/<名前>.json` → 実行時に `.codex/hooks.json` へまとめて置く |
| Claude Code | `.claude/agents/<名前>.md` | `.claude/hooks/<名前>.json` → `.claude/settings.json` の `hooks` へ |
| Copilot CLI | `.github/agents/<名前>.md` | `.github/hooks/<名前>.json` → `.github/hooks/knowledge-compass.json` |

- **形式の変換はしません**。各 CLI の形式のまま書いてください(新規作成の雛形は、選んだ構成の形式です)。構成を切り替えると、形式の違いは点検で警告します。
- **使われる実行方式**: Codex・Claude Code・Copilot CLI は、構成が合うときだけ使います。original-agent はどの構成のものも使います(扱いは「[original-agent](#original-agent)」)。OpenCode・Gemini CLI では使いません。今の組み合わせで使われるかは、「設定」タブの表で確かめられます。
- Claude Code の実行では、サブエージェントがあるときだけ `Agent` / `Task` ツールを許可します。
- **CLI の信頼の指定**: Codex と Copilot CLI は、信頼したディレクトリのサブエージェント・フックだけを読み込むため、置いた実行では実行ディレクトリ(実行のたびに作るもの)を信頼して起動します。Codex でフックがあるときは `--dangerously-bypass-hook-trust` も付けます。動作を確かめた版は、Codex CLI 0.179.0・GitHub Copilot CLI 1.0.129・Claude Code 2.1.355 です。これらの指定がない古い版では、サブエージェント・フックを置いた質問が失敗します。
- **呼び出し回数**: 「統計」タブの「サブエージェントごと」で確かめられます。呼び出すたびに 1 回と数え、CLI の組み込みのサブエージェントは「登録なし」と出ます。Codex では、数えるためのフックを Knowledge Compass が足します。
- **呼び出し回数の数え方の制限**: 失敗した呼び出しも数えます。Codex では、サブエージェントを 1 つも保存していないと、組み込みのサブエージェントの呼び出しは数えません。
- **Codex のフックとサンドボックス**: フックはサンドボックスの外で動きます。フックから実行ディレクトリの中のスクリプトを呼ばないでください(AI が書き換えられます)。`DATA_DIR` は `/tmp` の下に置かないでください。
- **フックは任意のコマンドを実行できます**。編集できるのは管理者だけです。内容(コマンド)の検査はしないため、取り込みや編集の前によく確かめてください。
- フックは、実行時にイベントごとにまとめて 1 つの設定にして置きます(ルートのキーで引き継ぐのは `version` だけで、権限・環境変数などの設定は持ち込みません)。original-agent 以外で、構成の CLI と今の実行方式が違うときは、サブエージェント・フックは置かず、AI への案内にも加えません。システムごとに選ぶ方法は、上の「システムごとの構成」を参照してください。
- 名前は小文字の英数字とハイフン(64 文字まで)、それぞれ 100 ファイルまでです。zip の取り込み・書き出しの対象は SKILL だけです。

### 思考の過程の表示

チャット画面では、AI が回答を作る間に受け取った「思考の過程」(AI の思考の要約と、AI が実行したコマンド)を進捗の下に順に表示し、回答の上に「思考の過程(N 件)」として折りたたんで残します(再読み込み後も開けます)。

- 思考の要約が出るかは、接続先のモデルと Codex の設定によります。思考の要約を返さないモデルでは、実行したコマンド(ナレッジの検索など)だけが並びます。要約が出ないときは、管理画面 → 設定 → エージェントの「追加 config.toml」で、モデルに合わせて Codex の設定(例 `model_reasoning_summary = "auto"`)を試してください。
- Codex はまとまり(アイテム)ごとに出力するため、思考は 1 文字ずつではなく、まとまりごとに増えます。
- 思考の過程は回答とは別に保存し、AI に渡す会話履歴と、会話履歴の要約には含めません。回答のコピーにも含めません。
- 1 件は 2,000 文字、1 回答あたり 100 件までです。作業ディレクトリとナレッジディレクトリの絶対パス(シンボリックリンクの実体のパスを含む)は、作業ディレクトリからの相対表記(`./`、`./knowledge/<名前>/`)に、Codex の HOME と CODEX_HOME は `~`・`$CODEX_HOME` に置き換えて表示します。それ以外のサーバのパス(コマンドが独自に参照した場所など)は置き換わりません。
- 思考には AGENTS.md・SKILL の指示の内容が書かれることがあります。利用者に見せたくない情報を AGENTS.md・SKILL に書かないでください。

### ナレッジごとの AGENT 設定

ナレッジごとに、次の設定を持てます。調べる対象に選ばれたナレッジの設定だけが使われます。

| 種類 | Copilot の形 | Claude Code の形 | Codex の形 |
|---|---|---|---|
| 指示ファイル | `.github/copilot-instructions.md` | `CLAUDE.md`・`.claude/CLAUDE.md` | `AGENTS.md` |
| 適用条件つきの指示 | `.github/instructions/**/*.instructions.md` | `.claude/rules/**/*.md` | `.codex/instructions/**/*.md` |
| プロンプト | `.github/prompts/*.prompt.md` | `.claude/commands/*.md` | `.codex/prompts/*.md` |
| サブエージェント | `.github/agents/*.md` | `.claude/agents/*.md` | `.codex/agents/*.toml` |
| SKILL | `.github/skills/<名前>/` | `.claude/skills/<名前>/` | `.agents/skills/<名前>/`・`.codex/skills/<名前>/` |

登録の方法は 2 つです。

- **ナレッジのフォルダに置く**: 上の場所に置くと、そのまま読みます(管理画面では読み取り専用)。3 つの形式はすべて読み、同じ名前があるときは、選んでいるディレクトリ構成の形式を使います
- **管理画面で登録する**: 「ハーネス設計」→「AGENT 設定」の「対象」でナレッジを選び、右クリックで作ります。変更は版の履歴に残り、戻せます。フォルダのものと同じ名前なら、登録したものを使います

知っておくこと:

- ほかのナレッジや共通の設定と名前が重なる SKILL・サブエージェントは、`<ナレッジ>-<名前>` という名前で使います
- サブエージェントのツールやモデルの指定、フックは引き継ぎません(フックは共通の設定だけです)
- ナレッジのフォルダから読んだ SKILL のスクリプトは、original-agent の `run_script` では実行しません。ほかのエージェント方式では、そのエージェントの権限の中で実行される可能性があるため、**ナレッジのフォルダに書き込める人を、管理者と同じように信頼できる人に限ってください**
- ナレッジの外を指すリンク、1MB を超えるファイル、ファイルが 100 を超える SKILL などは使いません。理由は管理画面の「使えないファイル」に出ます

### 調べるときの AI の起動

調べるナレッジごとに、質問専用の作業ディレクトリを作り、その中の `knowledge/<名前>/` で AI を起動します。置くのは、共通の設定と、そのナレッジの設定だけです。ナレッジの直下の `.` で始まるものと `AGENTS.md`・`CLAUDE.md`・`GEMINI.md` は置かず、元のフォルダには何も書き込みません。生成ファイルは作業ディレクトリの直下の `outputs/` に書き出させます(共通の指示や SKILL の `outputs/`・`knowledge/<名前>/` は、起動する場所に合わせて書き換えます)。

2 つ以上調べたときは、すべてのナレッジが見える `knowledge/` で、もう一度 AI を起動してまとめます。AI の起動はナレッジが 2 つなら 3 回、追加の調査があれば 5 回になります。「LLM 同時実行数」は起動 1 回を 1 件と数え、超えた分は順番待ちになります。時間の上限は起動 1 回ごとです。

リンクを作れない場所(ネットワーク共有など)のナレッジは、`DATA_DIR/agent/mirror/` に写しを作って使い回します。サーバの起動時に作り、ファイルの一覧・大きさ・更新時刻が変わると作り直します。

### 共通の設定からナレッジのファイルを指定する

書き方の例と、ほかの置き換えは「[共通のハーネス設計の書き方](#共通のハーネス設計の書き方)」にまとめています。

共通の指示・SKILL・サブエージェント・フックでは、`{{system1}}` のように書くと、system1 のディレクトリを指すパスに置き換わります(例 `最初に {{system1}}/docs/index.md の目次を読む`)。AI を起動する場所がどこでも同じ書き方で届きます。プレビューには置き換えた後の形(`knowledge/system1/…`)を表示し、登録されていない名前は点検で警告します。ナレッジごとの設定では使いません(ナレッジのルートからの相対パスで書きます)。

調べないナレッジは置きません。それを指す指示は、対象外として飛ばすように AI へ伝えます。`{{名前}}` を書いた SKILL は、そのナレッジを参照する SKILL として扱います(調べないときは渡しません)。

AI が実際にそのファイルを読むかは、管理画面の「試し実行」で、思考の過程にファイルを読むコマンドが出るかを確かめてください。

## 共通のハーネス設計の書き方

「ハーネス設計」→「AGENT 設定」の「対象: 共通」で作る設定は、どのナレッジを調べる質問にも使います。特定のナレッジだけの決まりは、[ナレッジごとの AGENT 設定](#ナレッジごとの-agent-設定)に書きます。

### 何をどこに書くか

| 種類 | 書くこと | いつ使われるか |
|---|---|---|
| 指示ファイル(`AGENTS.md` など) | 回答の書き方、守るルール、SKILL の選び方 | すべての質問で AI に渡ります |
| SKILL | システムや作業ごとの調べ方の手順 | 説明(`description`)が質問に合うと AI が判断したときに読みます |
| サブエージェント | 一部の調べものを任せる相手の指示 | AI が呼び出したときに使います |
| フック | 決まったタイミングで実行するコマンド | 実行のたびに自動で動きます |

SKILL の 2 層の分け方は「[システムごとのエージェントを選び取る構成](#システムごとのエージェントを選び取る構成)」、サブエージェントとフックの置き場所と使える実行方式は「[サブエージェントとフック](#サブエージェントとフック)」を参照してください。

### ナレッジのファイルを指す(`{{ナレッジ名}}`)

`{{system1}}` のように、`{{}}` の中にナレッジの名前を書くと、そのナレッジのディレクトリを指すパスに置き換わります。指示ファイル・SKILL・サブエージェント・フックのどれでも使えます。

```markdown
調べる前に、最初に {{system1}}/docs/index.md の目次を読んで、読むファイルを決めてください。
手順の書式は {{manual}}/templates/procedure.md に合わせます。
```

- 名前は、環境変数で登録したナレッジの名前です。AGENT 設定の「プレースホルダの説明」の表で確かめられます
- AI を起動する場所がどこでも同じ書き方で届きます。`knowledge/system1/…` と直接書くより、この書き方を使ってください
- その質問で調べないナレッジを指す指示は、対象外として飛ばすように AI へ伝えます。`{{名前}}` を書いた SKILL は、そのナレッジを参照する SKILL になり、調べないときは渡しません
- 登録されていない名前は、点検で警告します
- ナレッジごとの AGENT 設定では使いません。ナレッジのルートからの相対パス(`docs/index.md`)で書きます

### そのほかの置き換え

| 書き方 | 置き換わる内容 | 使える場所 |
|---|---|---|
| `{{KNOWLEDGE_LIST}}` | ナレッジごとの場所と、参照する SKILL の一覧 | 指示ファイル |
| `{{SYSTEMS}}` | 「設定」タブの「案内できるシステム」 | 指示ファイル・SKILL |
| `{{OUTPUT_DIR}}` | 生成ファイルの出力先 | 指示ファイル・SKILL |

### 確かめる

1. 編集エリアの「AI に渡る内容」で、置き換えた後の形を確かめます
2. 「点検」の指摘を直します
3. 「試し実行」で、保存する前の内容のまま質問して、選ばれた SKILL と回答を確かめます

## 調べるナレッジの選び方

ナレッジが 2 つ以上あるときは、質問ごとに次の順で決めます。

1. 対象システムを選んでいて、紐づくナレッジがあれば、それを調べます。紐付けは「システムごとの構成」のチェックで決まります(チェックしたスキルが参照するナレッジと、チェックしたナレッジの SKILL・サブエージェントのナレッジ)
2. それ以外は、AI が質問とナレッジの説明から選びます(要約用の軽量モデルがあればそれ、なければ回答のモデル。20 秒で打ち切ります)
3. 選べなければ、すべて調べます

ナレッジの説明は、「対象」でナレッジを選んだ画面の上の欄に入力してください。未入力のときは、指示ファイルの冒頭と SKILL の説明を使います。

## AGENT 設定の変更履歴

AGENTS.md と SKILL(SKILL.md・`references/` などスキルのすべてのファイル)を保存・作成・削除・名前の変更するたびに、その時点の全体を**版**として残します。改善案の適用も同じく残ります。管理画面 → ハーネス設計 → AGENT 設定の左下の履歴で、版の一覧と差分を確かめ、前の状態に戻せます(監査ログに `agent_config_restored` を残します)。

- **メモ**: 版にはメモを添えられます(保存するときに書くか、版を開いて「メモを書く」「メモを直す」)。一覧に 2 行まで出て(全文は項目にマウスを載せると)、統計の「版ごと」の表の操作の列にも出ます。空で保存すると消えます。複数のファイルを変えた版の操作は「N 個のファイルを変更」と出ます。
- 一覧には、版の番号・日時・操作した管理者・操作(「AGENTS.md を保存」「SKILL「knowledge-search」の references/a.md を保存」「… を … に名前を変更」など)・変わったファイルの数が、新しい順に並びます。最新の版に「現在」が付きます。パスは選んだ構成のパスです。
- 版を押すと、その版で追加・変更・削除されたファイルが履歴の中に出ます(もう一度押すと閉じます)。ファイルを押すと、右の編集エリアに直前の版からの差分(追加は +、削除は −)を出します。差分を出している間も編集欄の内容は保たれ、「差分を閉じる」で戻ります。
- **別の版と比べる**: 版を開くと出る「比べる版」の選択欄で別の版(最新の版は「現在」)を選ぶと、履歴の中の一覧が「版 2 → 版 4 で変わったファイル」のように、2 つの版の間で変わったファイルに切り替わります(古い方から新しい方への差分です。どちらを開いても同じ結果です)。ファイルを押すと、2 つの版の差分を編集エリアに出し、「このファイルを版 N に戻す」(N は開いている版)で、そのファイルを開いている版の内容に戻せます(開いている版にそのファイルがないときと、最新の版を開いているときは出ません)。「直前の版」を選ぶか、版を閉じる・開き直すと、通常の表示に戻ります。
- **全体をこの版の状態に戻す**: 指示ファイルと SKILL の全体をその版の内容にします。その版になかった SKILL・ファイルは削除され、削除されていた SKILL・ファイルは戻ります。
- **このファイルをこの版に戻す**: 差分を出しているファイルだけを、その版の内容にします。
- **このファイルを削除前に戻す**: その版で削除されたファイルを、削除する直前の版の内容で戻します。
- **この SKILL を削除前に戻す**: SKILL を削除した版で、その SKILL のすべてのファイルを削除する直前の版の内容で戻します。
- 戻すと、ファイルツリー・履歴・開いているファイルを読み直します(開いていたファイルがなくなったら編集エリアを閉じます)。未保存の変更があるときは、それが破棄されることを確認で示します。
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
- 不要になったフィードバックは、管理画面 → ハーネス設計 → フィードバック・改善案の「削除」で消せます(監査ログに `feedback_deleted` を残します)。

### フィードバックの一覧

管理画面 → ハーネス設計 → フィードバック・改善案で、新しい順に 50 件ずつ一覧します(既定は「すべての評価・未対応」)。評価・状態・「メモありのみ」で絞り込めます。質問を押すと、質問・対象システム・経路・思考の過程・回答・メモ・モデルを確かめられます。行ごとに「対応済みにする」「未対応に戻す」「削除」ができます。

### 改善案を作る

一覧のチェックで 1〜20 件を選び、モデルを選んで「選んだ N 件から改善案を作る」を押すと、AI が今の AGENTS.md・スキルのファイルとフィードバックを読んで、指示書の変更案を作ります(数分かかることがあります。監査ログに `feedback_proposal` を残します)。

- 変更の対象は `AGENTS.md`、既存のスキルの `SKILL.md`、既存のスキルの `references/` の下の Markdown(新規を含む)だけです。それ以外のファイル・空の内容・同じファイルの重複・今と同じ内容は除き、「除外した変更: N 件」と表示します。スキルの新規作成・削除は提案しません。
- AI には、長い手順・事例・用語集・システムごとの細目は `skills/<スキル名>/references/<名前>.md` に分け、SKILL.md には参照先と読む条件(「〜のときは references/<名前>.md を読む」)だけを書くよう指示しています。references はスキルのディレクトリの下にあるため、AGENTS.md の「ナレッジ以外のファイルは読まない」ルールを変える必要はありません。
- `{{KNOWLEDGE_LIST}}` などのプレースホルダ、AGENTS.md の「絶対に守るルール」「経路と確認の書き方」の節、SKILL.md のフロントマターは残すよう指示しています。
- AI に渡す長さには上限があります(質問・メモは 2,000 文字、回答・思考の過程は 6,000 文字、ファイルは 1 つ 20,000 文字・合計 120,000 文字。超えた部分は省きます)。途中までしか渡せなかったファイル・省いたファイルは、見ていない部分を消さないよう、変更の提案を受け付けません(除外した変更に数えます)。大きくなったファイルは、手で references に分けてください。
- 確認(問い返し)に選択肢で答えた後の回答へのフィードバックでは、質問の写しに元の質問と、確認の問いと選んだ答えを残します。
- 改善案は保存されません。画面を離れると消えます。
- 実行方式が「mock」のときは AI を呼ばず、決まった改善案(AGENTS.md への 1 行の追記と、先頭のスキルの `references/feedback-notes.md`)を返します。

### 改善案を仮適用する

変更ごとに、理由と今の内容との差分(追加は +、削除は −。変わらない行は畳みます)が表示されます。**AI による提案です。仮適用して確かめてから保存してください。** フィードバックのメモは利用者の入力のため、AI がメモに書かれた指示に引きずられた変更を提案することがあります。

- 「修整を仮適用」を押すと、すべての変更が AGENT 設定の未保存の変更に入り、AGENT 設定の画面に移ります(最初の変更のファイルと、未保存の変更の一覧が開きます)。保存済みの設定はまだ変わりません。変更のメモが空なら「改善案: 要約」が入ります。
- AGENT 設定の画面で、点検・「AI に渡る内容」・試し実行などで確かめ、手直ししてから「変更を保存」を押します。保存できたら、使ったフィードバックが対応済みになります。「すべて破棄」や、未保存の変更を捨てる復元では、対応済みになりません。
- 改善案を作った後に、変更先のファイルの保存済みの内容が変わっていた場合(新規のファイルが既にできていた場合を含む)は、何も加えずにパスを表示します。改善案を作り直してください。変更先のファイルに未保存の変更があるときは、確認してから改善案の内容で置き換えます。
- 元に戻すときは、AGENT 設定の履歴で保存する前の版を選んで戻します(下の「AGENT 設定の変更履歴」)。
- 改善案を取り入れない場合は、「採用しない…」を押して「対応完了にする」で、使ったフィードバックを対応済みにします。理由(任意)を書くと、改善案の要約・対象のファイルと一緒に保存し、次からの改善案(手動・自動)を作るときに新しい 10 件を AI に伝えて、同じ趣旨の提案を避けるようにします。AI への指示なので、同じ提案がまた出ることはあります。保存した理由は「採用しなかった改善案」で確かめられ、合わなくなったものは削除してください(新しい 50 件まで残します。一覧にある自動の改善案の分は、超えても残します)。

### 改善案の自動作成

管理画面 → 設定の「改善案の自動作成」にチェックを入れると、毎日 1 回、決めた時刻(サーバの時刻。既定 03:00)に、未対応のフィードバックから改善案を自動で作って保存します(既定は無効)。

- 対象は、状態が未対応で、まだ自動の改善案に使っていないフィードバックです。古いものから最大 20 件を使います。対象が無い日は何も作りません。
- モデルは設定で選べます(空なら LLM の既定のモデル)。
- 改善案は保存するだけです。AGENT 設定もフィードバックの状態も変えません。新しい 30 件を残し、古いものから消えます。
- 失敗した場合は理由を保存し、その日はやり直しません。失敗のときに使ったフィードバックは、次回の対象に残ります。
- 設定の時刻にサーバが止まっていた場合は、起動したときにその日の分を作ります。同じ日に 2 回は作りません(再起動しても同じです)。
- 管理画面 → ハーネス設計 → フィードバック・改善案の「自動で作った改善案」に新しい順に出ます。「開く」と、手で作った改善案と同じ表示(仮適用・採用しない)になります。状態は、確かめていないものが「未確認」、理由を付けて採用しなかったものが「不採用」、使ったフィードバックがすべて対応済みか削除済みなら「対応済み」、作れなかったものが「失敗」です。未確認の数は、サブタブ「フィードバック・改善案」に出ます。
- 監査ログに `feedback_proposal_auto` を残します(自動の実行は利用者なし)。

## 確認用の質問集

管理画面 → ハーネス設計 → 確認用の質問集で、AGENT 設定(指示ファイル・SKILL)を変えたあとも答えられるべき質問を登録しておき、まとめて実行して確かめられます。試し実行と同じく保存済みの設定の写しで実行し、結果は会話・統計・フィードバックに残りません。

- **質問の登録**: 「質問を追加」で、質問・対象システム(任意)・選ばれるはずの SKILL・回答に含まれるはずの語句(1 行に 1 つ)・メモを入れて保存します。100 件まで登録でき、「編集」「削除」で直せます。削除した SKILL を期待している質問は、SKILL の名前に「(削除済み)」が付きます。
- **合否**: 期待した SKILL がすべて経路にあり、期待した語句がすべて回答(確認なら問いと選択肢を含む)にあれば合格です。語句の大文字と小文字は区別しません。実行のエラーは不合格です。SKILL・語句を指定しない質問は、エラーにならなければ合格です。
- **実行**: モデルを選んで「すべて実行」を押すと、登録順に 1 件ずつ実行し、「n / m 件目: <質問>」の経過を表示します。同時に実行できるのは 1 つだけで、「止める」で止められます(止めた質問の結果は残りません)。実行中に画面を閉じてもサーバで続き、次に開いたときに経過から表示します。実行中にサーバを止めた実行は「中断」になります。
- **結果**: 実行した日時・AGENT 設定の版・モデル・状態と「合格 n / m」、質問ごとの合否・選ばれなかった SKILL・含まれなかった語句・経路・時間・エラーを表示し、「回答を見る」で回答を確かめられます。質問の一覧の「最新の結果」には、最新の実行での合否を表示します。
- **過去の実行**: 「過去の実行」で最新の 20 回から選べます。結果は実行したときの質問の写しで残るため、質問を変えたり消したりしても確かめられます。
- 監査ログに、質問の登録・変更・削除(`eval_case_created` / `eval_case_updated` / `eval_case_deleted`)と、実行の開始・終了(`eval_run_started` / `eval_run_finished`)を残します。

## 利用状況の統計

管理画面 → 統計で、直近 7 日・30 日・90 日(既定は 30 日)の利用状況を確かめられます。日の区切りは、画面を開いたブラウザの時差で数えます。

- **主な数値**: 質問(回答の数)、利用者(質問したアカウントの数。削除されたアカウントは数えません)、平均応答時間(中央値と 90 パーセンタイルを添えます)、役に立った率(役に立った ÷ 評価の件数。評価がなければ「—」)、遮断・エラーの件数。
- **日ごとの推移**: 質問の数(縦棒)、平均応答時間(折れ線。記録のない日は線を切ります)、評価(役に立ったを上、役に立たなかったを下に伸ばす縦棒)。ポインタを重ねるか、グラフを選んで ←/→ を押すと、その日の値が出ます。「表で見る」で同じ値を表で確かめられます。
- **SKILL ごと**: 利用回数・役に立った・役に立たなかった・役に立った率・平均応答時間を、利用回数の多い順に表示します。使われていない登録済みのスキルも 0 回で表示し、削除したスキルには「削除済み」を付けます。スキルを使わなかった回答(遮断・エラー・経路のない回答)は「(経路なし)」の行に数えます。評価の低い SKILL を見つけたら、ハーネス設計 → フィードバック・改善案でメモを確かめ、改善案を作るとよいでしょう。
- **AGENT 設定の版ごと**: 指示ファイルや SKILL を保存した版ごとに、回答・確認・エラーの数、平均応答時間、役に立った・役に立たなかった・役に立った率を、新しい版から表示します。役に立った率の横には、次に古い、評価のある版との差(例 `+25 pt`)が出ます。設定を変えたあとで回答の評価が良くなったか悪くなったかを確かめ、悪くなっていたら履歴からその前の版に戻せます。古い版を消したために残っていない版は「版 n(削除済み)」、この機能より前の回答・評価は「記録なし(この機能より前)」の行に数えます。
- **システムごと・モデルごと**: 回答で案内したシステムごとの回答の数と、モデルごとの回答の数・平均応答時間。

数え方:

- 回答ごとに、状態・確認かどうか・モデル・対象システム・経路・応答時間・日時の**記録**を残し、統計はこの記録から数えます。質問や回答の本文は記録しません。記録は会話やアカウントを削除しても残ります。
- この機能を入れたバージョンへの更新時に、残っている回答から記録を作ります。それより前に削除された会話は含まれません。
- 1 つの回答で複数の SKILL を使ったときは、それぞれに 1 回ずつ数えます。
- 版ごとの表では、回答は質問の処理を始めたときの版で数え(処理の途中で設定を保存しても、始めたときの版のままです)、評価はその回答の版で数えます。ガードレールで遮断した回答と、試し実行は数えません。
- 評価は、フィードバックを最初に付けた日で数え、フィードバックに残した経路の SKILL に数えます。後から評価を変えたときは今の評価で数え、取り消された評価は数えません。

## 原本の対応付け

`ORIGINALS_DIR<番号>` は、番号が同じナレッジの根拠ファイルに対応する原本を置くディレクトリです。フロントマター `original:` に書くパスは、このディレクトリからの相対パスです(Markdown のあるディレクトリからではありません。`..` や絶対パスは使えません)。探すのは、根拠ファイルが属するナレッジの原本ディレクトリの中だけです。

配置の例(`KNOWLEDGE_DIR1` と `ORIGINALS_DIR1` を、同じ構成にそろえる):

```text
KNOWLEDGE_DIR1/運用/手順.md      ← フロントマター original: 運用/手順.xlsx
ORIGINALS_DIR1/運用/手順.xlsx
```

次の順に探し、見つかったものを原本にします。

1. `original:`(または `source_excel:` / `source:`)に書かれたパス。原本ディレクトリの中のファイルなら、Excel・PDF・Word・PowerPoint など種類を問いません
2. Markdown と同じ相対パスで、拡張子が `.xlsx` / `.xlsm` / `.xls` のファイル(上の例なら `運用/手順.xlsx`)
3. 原本ディレクトリ全体で、拡張子を除いた名前が同じファイル(例 `手順.xlsx`。同じ名前が複数あれば最初に見つけたもの)

2 と 3 で探すのは Excel だけです。2 と 3 で見つかるときは、`original:` を省略できます。Excel 以外の原本、名前が違うとき、同じ名前のファイルが複数あるときは、`original:` で指定してください。

ナレッジ画面のボタンとチャットの根拠のリンクには、原本の種類(拡張子)に応じて「原本 Excel」「原本 PDF」「原本 Word」「原本 PowerPoint」、それ以外は「原本」と表示します。

原本が Excel で、フロントマターに `sheet:` があれば、原本の何シート目に対応するかを示します(Excel 以外の原本では無視します)。数値は 1 始まりのシート番号、それ以外はシート名として扱います(数値と同名のシートがあればシート名を優先)。原本リンクを開くと、そのシートが選択された状態で表示されます。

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
- **AI の実行制限**: 推論の前にガードレールで判定。Codex は承認なし・ネットワーク無効のサンドボックスで起動し、配置されるのは管理者が登録した AGENTS.md と SKILL だけです。OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI は OS のサンドボックスがないため、専用の OS ユーザー・コンテナでの実行が前提です。環境変数は最小限(`PATH`・`HOME`・`LANG`・方式の設定の場所・API キー(OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI は使い捨てトークン)・設定されているプロキシ・証明書の変数)で、JWT 秘密鍵などは渡しません。
- **運用上の推奨**:
  - Codex のサンドボックス(`read-only` / `workspace-write`)は書き込みとネットワークを制限しますが、ホスト上のファイルの**読み取り**は OS の権限に依存します(OpenCode・Claude Code・Gemini CLI・GitHub Copilot CLI は書き込みとネットワークも OS では制限されません)。本システムは専用の OS ユーザー(ナレッジ・データ以外を読めない権限)か、コンテナで実行してください。設定例は「[サービスとして起動する](#サービスとして起動する)」にあります。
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
sudo systemctl stop knowledge-compass
sudo tar -C /var/lib -czf /backup/knowledge-compass-$(date +%Y%m%d).tar.gz knowledge-compass
sudo systemctl start knowledge-compass
```

ナレッジ・原本ディレクトリは Knowledge Compass が書き換えないため、それぞれの管理元で保存してください。

### 更新

1. [`CHANGELOG.md`](../CHANGELOG.md) で、今のバージョンから更新先のバージョンまでの変更を読みます。特に「更新時の作業」を確かめてください
2. 上の手順で `DATA_DIR` をバックアップします
3. サービスを止めます
4. アプリケーションを入れ替えてビルドします

   ```bash
   cd /opt/knowledge-compass
   sudo git fetch --tags
   sudo git checkout v<更新先のバージョン>
   sudo npm ci
   sudo npm run build
   ```

5. CHANGELOG の「更新時の作業」があれば行います
6. サービスを起動し、ログにエラーがないこと、画面にログインできることを確かめます

うまく動かないときは、サービスを止め、前のバージョンのタグに戻してビルドし直し、バックアップした `DATA_DIR` を戻してから起動します。
