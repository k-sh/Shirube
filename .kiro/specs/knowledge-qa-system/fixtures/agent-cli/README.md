# エージェント CLI の出力の例(要件 43・44)

模擬の LLM(`fake-llm.js`)に各 CLI をつなぎ、「SKILL を読むシェルを 1 回呼ぶ → 本文を返す」の 2 往復をさせて記録した、非対話の出力。
アダプタの単体テストの入力と、CLI を更新したときの形式の再確認に使う。

| ファイル | CLI(確認した版) | 記録したときの呼び出し |
|---|---|---|
| `opencode.jsonl` | OpenCode 1.19.6 | `opencode run "<依頼>" --format json -m qa/my-model --dir <runDir> --title t -f .prompt.md` |
| `claude-code.jsonl` | Claude Code 2.1.352 | `claude -p --output-format stream-json --verbose --model my-model --settings <json> --setting-sources project --permission-mode dontAsk --allowedTools … `(プロンプトは stdin)。この記録はサンドボックスの依存がない環境のため `init.sandbox_enabled` が `false`(本システムは Claude Code のサンドボックスを使わないので参照しない) |
| `gemini-cli.jsonl` | Gemini CLI 0.74.1 | `gemini -p "" -o stream-json -m my-model --approval-mode yolo --skip-trust`(プロンプトは stdin) |
| `copilot-cli.jsonl` | GitHub Copilot CLI 1.0.129 | `copilot --output-format json --allow-tool shell --allow-tool write --no-ask-user --disable-builtin-mcps --disable-client-telemetry --no-auto-update`(プロンプトは stdin。接続先は `COPILOT_PROVIDER_*` の BYOK と `COPILOT_OFFLINE=true`) |
| `copilot-cli-error.jsonl` | 同上 | 接続先に届かないとき(終了コード 1、`session.error`) |

- `fake-llm.js`: `node fake-llm.js`(127.0.0.1:18081)。`POST /v1/chat/completions`(OpenCode・Copilot CLI)、`POST /v1/messages`(Claude Code)、`POST /v1beta/models/<model>:streamGenerateContent`(Gemini CLI)に応え、ツールの結果がまだなければシェルを呼び、結果が来たら「回答です。」を返す
- 作業ディレクトリは `/work/run` に置き換えてある。セッション ID・時刻は記録したときのもの
- Claude Code の `init.skills` には、Claude Code に組み込みの SKILL も並ぶ(`Skill(<名前>)` の許可で、登録した SKILL だけを使わせる)
