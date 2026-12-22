# Research & Design Decisions

## Summary
- **Feature**: knowledge-qa-system
- **Discovery Scope**: New Feature(グリーンフィールド)

## Research Log

### Codex CLI の非対話実行
- `codex exec [PROMPT|-]` は stdin からプロンプトを受け付ける。`--json` で JSONL イベント(`thread.started`, `item.started/completed`(`agent_message`, `command_execution`, `reasoning` …), `turn.completed`, `error`)を出力
- `-s read-only|workspace-write`、`-C <dir>`、`--ephemeral`、`--skip-git-repo-check`、`-o <file>`(最終メッセージ)を利用
- custom provider は `config.toml` の `[model_providers.<id>]`(`base_url`, `env_key`, `wire_api`)で定義。Ollama/LiteLLM はいずれも OpenAI 互換
- **Implication**: 会話履歴は Codex のセッション再開ではなく、毎回プロンプトに「要約 + 直近履歴」を埋め込む(セッション状態をこちらで完全管理でき、圧縮も制御可能)

### Codex の wire_api(レビュー指摘対応時に確認)
- Codex CLI 0.177.1 は `wire_api = "chat"` を「no longer supported」として起動時に拒否する
- **Implication**: 接続先種別に関わらず `responses` 固定。管理画面の Wire API は接続先種別から自動入力し編集不可にする。Ollama / LiteLLM は Responses API 対応版が前提

### Codex 以外のエージェント CLI(要件 43・44 の追加時に確認。2026-12-17、各 CLI を npm で入れてヘルプと同梱物から確認)
- 確かめた版: OpenCode 1.19.6(`opencode-ai`)、Claude Code 2.1.352(`@anthropic-ai/claude-code`)、Gemini CLI 0.74.1(`@google/gemini-cli`)、Codex CLI 0.178.0
- **OpenCode**: `opencode run [message] --format json -m <provider>/<model> --dir <dir>`。JSON は生のイベントの行。接続先は設定ファイル(`OPENCODE_CONFIG` / `OPENCODE_CONFIG_CONTENT`)の `provider` に OpenAI 互換のものを定義する。`OPENCODE_DISABLE_AUTOUPDATE`・`OPENCODE_DISABLE_MODELS_FETCH`・`OPENCODE_DISABLE_EXTERNAL_SKILLS`・`OPENCODE_DISABLE_CLAUDE_CODE`(.claude の読み込み)などで外部通信と外の設定を止められる。権限(`permission`)で確認なし・ウェブ取得の拒否を設定する。コマンドを OS で制限するサンドボックスはない
- **Claude Code**: `claude -p --output-format stream-json --verbose --model <model> --settings <file> --setting-sources ""`。接続先は `ANTHROPIC_BASE_URL`・`ANTHROPIC_AUTH_TOKEN`(Anthropic Messages API 互換。Ollama・LiteLLM は `/v1/messages` を持つ)。`CLAUDE_CONFIG_DIR` で設定の場所を分け、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` で不要な通信を止める。設定の `sandbox`(Linux は bubblewrap、macOS は Seatbelt)でコマンドの書き込み・ネットワークを制限でき、`permissions.deny` で WebFetch・WebSearch を拒否できる。SKILL は `.claude/skills/` から読み、Skill ツールの呼び出しとして出力に現れる
- **Gemini CLI**: `gemini -p <prompt> -o stream-json -m <model> --approval-mode yolo`。接続先は `GOOGLE_GEMINI_BASE_URL`・`GEMINI_API_KEY`(Gemini API の形式)で、Ollama・OpenAI 互換には直接つながらない。LiteLLM の Gemini API 互換のエンドポイント(`/v1beta/models/<model>:streamGenerateContent`)を使う(下の模擬サーバでの確認)。`GEMINI_CLI_HOME` で設定の場所を分ける。SKILL は `.gemini/skills/` と `.agents/skills/`。指示ファイルは既定で `GEMINI.md`。サンドボックスは Docker・Podman(macOS は Seatbelt)が要る
- **OpenAI の API(Codex)**: Codex の組み込みの接続先 `openai` を使うと、OpenAI に固有の機能(思考の要約など)が既定のまま使える。API キーは環境変数 `CODEX_API_KEY` で渡す(確認済み。下の模擬サーバでの確認)
- **模擬サーバでの確認(2026-12-18。各 CLI を模擬の HTTP サーバにつなぎ、届いたリクエストを記録)**
  - Codex 組み込みの `openai`: `model_provider = "openai"` と `openai_base_url` で接続先を変えられ、`POST <ベース URL>/responses`(最初に WebSocket を試して GET が届く)が来る。**`OPENAI_API_KEY` は読まれず(認証ヘッダなし)、`CODEX_API_KEY` を環境変数で渡すと `Authorization: Bearer` になる**(`codex exec` 用)。今の `[model_providers.qa]` + `env_key` でも `POST /v1/responses` に Bearer が付く
  - Claude Code: `ANTHROPIC_BASE_URL` に **`/v1` を含めず**サーバのルートを渡すと `POST /v1/messages?beta=true`。`ANTHROPIC_AUTH_TOKEN` は `Authorization: Bearer`
  - Gemini CLI: 非対話では認証方式を設定ファイル(`$GEMINI_CLI_HOME/.gemini/settings.json` の `security.auth.selectedType = "gemini-api-key"`)で選ばないと「Invalid auth method selected.」で止まる。`GOOGLE_GEMINI_BASE_URL` に **`/v1` を含めず**ルートを渡し、`GEMINI_API_KEY` を渡すと `POST /v1beta/models/<model>:streamGenerateContent?alt=sse`(`x-goog-api-key`)。LiteLLM の Gemini 互換のパスに当たる
  - OpenCode: 設定の `provider.<id>.npm = "@ai-sdk/openai-compatible"` と `options.baseURL`・`options.apiKey`(`{env:名前}`)で `POST <baseURL>/chat/completions`(Bearer)。追加のパッケージ取得は確認されなかった。会話の題名を作る LLM 呼び出しが本体の呼び出しとは別に 1 回出る
- **模擬 LLM での出力イベントの確認(2026-12-18。3 つの API 形式を話す模擬 LLM に、ツール呼び出し(シェル)→本文の 2 往復をさせて、各 CLI の非対話の出力を記録)**
  - OpenCode(`opencode run <メッセージ> --format json -m qa/<model> --dir <dir> --title t -f <ファイル>`): 1 行 1 JSON。`step_start` / `tool_use`(`part.tool`=`bash`、`part.state.input.command`、`part.state.output`。**ツールが終わったときに 1 回だけ**出る)/ `step_finish` / `text`(`part.text`)。思考は `reasoning` 型の `part`。`--title` を付けると題名作成の LLM 呼び出しが出ない。`-f` は配列の引数で、**後ろのメッセージを取り込むため、メッセージを先に置く**。`-f` のファイルの中身はモデルの入力に入る(Read ツールの結果として)。ツールに `skill` がある。実行ディレクトリの `.opencode/skills/<名前>/SKILL.md` と `AGENTS.md` を読む(`OPENCODE_DISABLE_EXTERNAL_SKILLS=1`・`OPENCODE_DISABLE_CLAUDE_CODE=1` を付けても同じ。リクエストの内容で確認)。`OPENCODE_CONFIG_CONTENT`(JSON)で実行ごとに設定を渡せ、`apiKey` は `{env:名前}` で環境変数を参照できる
  - Claude Code(`claude -p --output-format stream-json --verbose --model <m> --settings <json> --setting-sources project --permission-mode dontAsk --allowedTools … --disallowedTools WebFetch WebSearch --no-session-persistence`、プロンプトは stdin): 1 行 1 JSON。`system`(`subtype: init` に `skills`・`sandbox_enabled`・`mcp_servers`・`permissionMode`)/ `assistant`(`message.content[]` が `text` / `thinking` / `tool_use`(`name`=`Bash`、`input.command`))/ `user`(`tool_result`)/ `result`(`subtype`・`is_error`・`result`=最終の本文)。`--verbose` で `stream_event`(部分の出力)も混ざるため読み飛ばす。**`--setting-sources ""` では `.claude/skills` の SKILL が読まれない(`project` が要る)**。モデル名が未知でも動く(標準エラーに警告だけ)。**サンドボックスの依存(bubblewrap・socat)がないと、警告だけを出してサンドボックスなしで続行する**(`init.sandbox_enabled` が `false`)。Claude Code に組み込みの SKILL(`loop`・`simplify` など)も `init.skills` に並ぶ
  - Gemini CLI(`gemini -p "" -o stream-json -m <m> --approval-mode yolo --skip-trust`、プロンプトは stdin): 1 行 1 JSON。`init` / `message`(`role`=`user`|`assistant`、アシスタントは `delta: true` の断片を連結)/ `tool_use`(`tool_name`=`run_shell_command`、`parameters.command`)/ `tool_result` / `result`(`status`)。SKILL を使うツールは `activate_skill`。`tools.exclude`(`web_fetch`・`google_web_search`)でウェブのツールが消える(設定の `tools.exclude` は非推奨で 1.0 で廃止予定と標準エラーに出る)。標準エラーに端末の色などの警告が出る
- **判断(2026-12-18)**: Claude Code にはサンドボックスの機能があるが、依存の導入が要り、なければ警告だけで続行するため、OpenCode・Gemini CLI と同じく OS のサンドボックスは使わず、管理画面の注意だけにする(要件 43.8)。接続先種別の値は、`openai-compatible`(OpenAI 互換)と `openai`(OpenAI の API)にし、従来の `openai` は DB マイグレーションで移す(要件 44.5)
- **Implication**: 方式ごとに使える API の形式が違うため、接続先種別との組み合わせを検証する(要件 43.3)。指示ファイル・SKILL の置き場所も方式ごとに置く(要件 43.4)。OS のサンドボックスの有無が方式で違うため、画面とドキュメントで示す(要件 43.8)

### クリップボード(回答のコピー)
- `navigator.clipboard` は安全なコンテキスト(HTTPS / localhost)でのみ利用可能。HTTP での運用では undefined になる
- **Implication**: Clipboard API が無い・拒否された場合は一時 textarea + `document.execCommand('copy')` で代替する

### SKILL 互換性
- GitHub Copilot の Agent Skills は `.github/skills/<name>/SKILL.md`(YAML フロントマター `name`, `description`)。Codex も同じ Agent Skills 形式を `.agents/skills` と `$CODEX_HOME/skills` から読む
- **Implication**: 変換不要。正本を Copilot 構成で保持し、Codex 探索パスへ複製するだけでよい

### 軽量モデルでの要約・ガードレール
- Embedding モデル(例: `nomic-embed-text`, `bge-m3`)は生成ができないため、要約は抽出型(文 Embedding の重心類似度)で代替し、任意で超小型 chat モデル(例: `qwen2.5:0.5b`)を指定できるようにした
- ガードレールは「正規表現(確実に止めたい表現)」+「禁止例文との類似度(言い換え対策)」の 2 段構え

### Excel 読み込み
- SheetJS の npm 配布は古く CDN 配布が正であるため、MIT の exceljs を採用(.xls 旧形式は非対応 → ダウンロードのみ)

## Design Decisions
### Decision: SSE で進捗通知
- **Alternatives**: ポーリング / WebSocket / SSE
- **Selected**: POST のレスポンスを SSE にする(fetch + ReadableStream で受信)
- **Rationale**: 追加ライブラリ不要、1 リクエストで完結、プロキシにも比較的強い

### Decision: ナレッジディレクトリは環境変数のみ
- **Rationale**: 管理画面から `/` 等を指定されるとサーバ全体が公開されるため。管理画面では読み取り専用表示

## Risks & Mitigations
- Codex の read-only サンドボックスはファイル読取をホスト全体に許す → 専用ユーザ / コンテナ実行を README で推奨、AGENTS.md で参照範囲を限定
- 小型モデルの SKILL 実行精度 → DirectRunner へ切替可能、AGENTS.md を管理画面で調整可能

## spec 分割(2026-12-12)
- 画面ごとの spec(login-view / account-view / chat-view / knowledge-view / admin-view)に分割。本 spec はシステム全体の規則と画面共通の UI を持つ
- **Decision**: フロントエンドの `core/` と `MarkdownComponent` は本 spec が所有し、画面 spec は依存のみ(一方向)。`ExcelViewComponent` は
  ナレッジ画面だけが使うため `knowledge-view` が所有する
- **Decision**: Excel の寸法・書式・画像位置はサーバで px に変換して `SheetView` で返し、画像 URL もサーバが組み立てる
  (画面 spec から core の変更を不要にする。詳細は `knowledge-view/research.md`)
- **Decision**: 見出しの章の名前は github-slugger(ISC)を採用し、DOM には `id` ではなく `data-anchor` を付ける

## 選択経路と問い返し(2026-12-12)
- **Context**: Knowledge Compass のコンセプト(問いにふさわしいエージェントを選び取り、資料まで案内する)に合わせ、選んだ経路と問い返しを画面に出す(要件 18)
- **Decision: AI の出力に構造化ブロックを書かせる**
  - **Alternatives**: (A) 回答末尾の ` ```knowledge-compass ` JSON ブロック / (B) MCP ツールで経路を報告させる / (C) 回答後に別の LLM 呼び出しで経路を推定する
  - **Selected**: (A)
  - **Rationale**: Codex はネットワーク無効のサンドボックスで動かしており、MCP サーバを足すと攻撃面が増える(B)。(C) は呼び出しが増え、
    実際に選んだものではなく後付けの推定になる。(A) は既存の根拠(`knowledge://`)と同じ「本文に書かせてサーバで検証する」方式で、DirectRunner でも同じ形で使える
  - **Trade-off**: 小型モデルは形式を守らないことがある → 不正なら経路なしで回答を保存(18.3)。AGENTS.md は管理画面で調整できる
- **Decision: 途中の経路は SKILL.md の読み取りから検出する**
  - Codex の JSONL はアイテム単位で、AI の考えは途中で取れない。`command_execution` のコマンドに `skills/<name>/SKILL.md` が現れた時点で、そのエージェントを選んだと分かる
  - システム・環境は回答の完了時にしか分からないため、途中はエージェントの段だけを先に出し、残りは「見極め中」とする(chat-view 7.3)
- **Decision: `app.systems` が空のときはシステム名を照合しない**
  - 18.2 は「案内できるシステム」との照合を求めるが、未設定の導入直後に経路が一切出なくなるのを避ける。設定後は照合する
- **Decision: 確認のメッセージに専用の状態を作らない**
  - `status` の CHECK 制約を変えるとテーブルの作り直しが必要になる。`clarify` 列の有無で判別し、本文には問いと理由を入れて履歴の文脈に残す
- **Risk**: 既存環境の AGENTS.md は保存済みのため、既定文面の更新が届かない → README に追記の方法を書く。経路が出ないだけで回答は動く

## 根拠のリンク形式(2026-12-12)
- **Context**: 根拠を `knowledge://` で書かせる方式は、AGENTS.md / SKILL で教えないと AI が使わず、既存の Copilot 用 SKILL がそのまま使えない
- **Decision**: AI には作業ディレクトリからの相対パスで書いた通常の Markdown リンク(`[x](knowledge/a.md#章)`)を書かせ、サーバで `runDir` 起点に解決する。
  `knowledge://` は保存時の内部形式と互換の入力としてだけ残す
- **作業ディレクトリを設定可能にしない理由**: workspace-write サンドボックスは作業ディレクトリに書き込めるため、ナレッジや共通の場所を作業ディレクトリにすると
  ナレッジの書き換え・質問間での添付や生成ファイルの混在・親ディレクトリの露出が起きる。既存 SKILL のパス前提に合わせる必要が出た場合は、
  作業ディレクトリ内のナレッジの置き場所(既定 `knowledge`)を設定にする方式で対応する(今回は範囲外)
- **ナレッジ外のリンク**: `../` や `AGENTS.md`・`attachments/` を指す相対リンクはリンクにせず表示名だけを残す(実行ディレクトリの中身を画面から辿らせない)

## テキストファイルの表示形式とコードの色分け(2026-12-12)
- **色分けのライブラリ**: highlight.js(BSD-3-Clause)を採用。C・Makefile・TypeScript・YAML・JSON・SQL・bash・JavaScript・Python・XML に対応し、
  コアと言語を個別に読み込めるため遅延ロードで初期表示の容量を増やさない。Shiki(MIT)は TextMate 文法と WASM の正規表現エンジンを含み容量が大きく、
  Prism(MIT)は Makefile・SQL などが別プラグインで管理が分散するため見送った
- **規則の評価順**: 「上から順に最初に一致」とした。具体度(ファイル名 > ディレクトリ > 拡張子)で自動的に決める方式は、管理者が結果を予想しにくいため
- **画像・Excel を規則の対象外にする理由**: バイナリをテキストとして読ませる設定ミスを防ぐ
- **内容による判定**: 先頭 4KB の UTF-8 検証と NUL の有無で判定する(拡張子なしの README や独自拡張子のログを表示できるようにする)。
  Shift_JIS などのテキストは「その他」になる(今回の範囲外。必要になれば文字コードの判定を追加する)
- **大きなファイル**: 色分けは 512KB まで(highlight.js は大きな入力で数秒かかることがある)。超えたものは色分けせずに表示する

## HTML・Word・PowerPoint の表示(2026-12-12)
- **Word**: docx-preview(Apache-2.0、依存は jszip のみ)を採用。ページの体裁(用紙・余白)、見出し・段落の書式、番号付き箇条書き、表の罫線、画像、ヘッダー / フッターを再現する。
  mammoth(BSD-2)は意味的な HTML(見出し・表)への変換で体裁を再現しないため見送った
- **PowerPoint**: @aiden0z/pptx-renderer(Apache-2.0、依存は jszip・echarts(Apache-2.0)・zrender(BSD-3)・mtx-decompressor(MPL-2.0))を採用。
  図形・テキスト・画像・表・グラフ・SmartArt を HTML / SVG で描画し、ZIP 展開の上限(`RECOMMENDED_ZIP_LIMITS`)と外部メディアの遮断(`externalMedia: 'block'`)を持つ。
  pptx-preview(ISC)はソースの公開先が不明なため、pptx2html(MIT)は jQuery 依存で 2022 年以降更新がないため見送った
- 試験表示(python-docx / python-pptx で作成したサンプル): Word は見出し・番号付き箇条書き・表、PowerPoint は色付き図形と矢印・箇条書き・棒グラフ・表が元の配置で表示された
- **LibreOffice による PDF 変換**は見た目の再現性が最も高いが、サーバへの導入と変換プロセスの管理が必要なため採用しない(将来の選択肢)
- **HTML の隔離**: `sandbox allow-same-origin`(allow-scripts なし)の iframe と、配信時の CSP `sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline' …`。
  allow-scripts と allow-same-origin を同時に与えると隔離が無効になるが、今回はスクリプトを許可しないため同一オリジンでも安全。
  同一オリジンにすることで、SameSite=Strict の Cookie で相対パスの画像・CSS を取得でき、画面から文書の高さの取得とリンクの押下の処理ができる。
  別オリジン(opaque)にすると Cookie が送られず、署名付き URL などの別の認証が必要になる


## ナレッジの検索(2026-12-12)
- **正規表現の安全な実行**: JavaScript の正規表現は照合中に止める手段がなく、破滅的なバックトラック(例 `^(a+)+$`)でイベントループが止まる。
  - `worker_threads` で検索ごとに Worker を起動し、時間を超えたら `terminate()` する方式を採用。V8 は照合中でも停止できることを確認した(`/^(a+)+$/` を 500ms で停止)
  - RE2(`re2`、BSD-3-Clause)は線形時間で安全だが、ネイティブモジュールのビルド・配布が必要で、後方参照・先読みが使えないため見送った
  - `vm` の `timeout` は照合を止められるが同じスレッドで動くため、待つ間ほかの API が止まる
  - 外部コマンド(ripgrep / grep)は、任意のコマンドを実行しない方針と、配布物への追加が必要なため使わない
- **Worker の起動**: 検索ごとに起動すると約 40ms(tsx 経由の開発時は約 200ms)かかるが、停止時に状態が残らず、メモリの上限も Worker ごとに設定できるため、常駐させない
- **索引を作らない理由**: ナレッジは数千ファイル規模を想定し、毎回の走査で数百 ms 程度に収まる。索引は正規表現と相性が悪く、更新の管理が必要になる。規模が大きくなれば検討する
- **u フラグ**: 日本語の補助漢字・絵文字を正しく 1 文字として扱い、Unicode のプロパティ指定を使えるようにするため付ける。代わりに `\_` などの不要なエスケープはエラーになる(エラー理由を表示する)
