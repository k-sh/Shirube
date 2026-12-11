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
