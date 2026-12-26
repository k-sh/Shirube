# LLM の接続先とエージェント方式

管理画面の「設定」で指定します。

## LLM の接続先

接続先種別は `ollama`・`litellm`・`vllm`・`llamacpp`・`openai-compatible`・`openai` です。
ベース URL とモデルを設定して「接続テスト」で確かめます。
**デフォルトモデルの初期値は空**で、保存するまで質問に回答できません。

## エージェント方式

| 方式 | 使える接続先 | OS のサンドボックス |
|---|---|---|
| `original-agent`(組み込み) | すべて | 対象外(シェルを実行しない) |
| `codex` | `ollama`・`litellm`・`vllm`・`llamacpp`・`openai-compatible`・`openai` | あり |
| `opencode` | すべて | なし |
| `claude-code` | `ollama`・`litellm`・`vllm`・`llamacpp` | なし |
| `gemini-cli` | `litellm` | なし |
| `copilot-cli` | すべて | なし |

サンドボックスのない方式は、専用の OS ユーザーかコンテナで実行してください。

## original-agent

外部の CLI を使わず、Knowledge Compass が LLM を呼びます。ツール呼び出し(function calling)に対応したモデルが必要です。
ナレッジの検索と読み取りはツールで行います。ファイルの作成と SKILL のスクリプトの実行は、設定で有効にしたときだけ使えます。

## ディレクトリ構成

指示ファイルと SKILL の置き場所を、Codex・Claude Code・GitHub Copilot の形から選びます。内容と版の履歴は構成を変えても同じです。
