# Product Overview

**Knowledge Compass** — その問いに、たどるべき知を。(ナレッジの AI 司書)

ナレッジ(Markdown 化された Excel 資料など)を根拠に回答するウェブ QA システム。
システムごとのナレッジ検索エージェント(SKILL)の中から、質問ごとにふさわしいものを見極めて選び取り、根拠の資料まで案内することを目指す。
図書館の司書のレファレンスサービス(問いを聞き、ふさわしい棚を選び、資料まで案内する)にならい、「AI 司書」を役割の説明に使う(製品名は Knowledge Compass のまま)。
AI エージェント(Codex CLI)が SKILL(GitHub Copilot 互換の Agent Skills 形式)を使ってナレッジを検索し、根拠ファイルへのリンク付きで回答する。

## Core Capabilities
- ユーザごとのセッション単位の会話履歴と、履歴を踏まえた連続した対話(古い履歴は自動圧縮)
- セッションごとのモデル選択(管理者が選択肢とデフォルトを決める)、回答の Markdown コピー
- ナレッジ検索スキルによる根拠付き回答、根拠ファイル・原本 Excel の閲覧
- 入力ガードレール(任意コマンド実行・プロンプトインジェクション要求の遮断)
- 一時ファイル(添付・AI 生成物)の自動期限切れ削除
- 管理者による アカウント / 設定 / AGENTS.md / SKILL のウェブ管理

## Target Use Cases
- 社員が業務システム・製品マニュアルについて自然文で質問し、根拠資料を確認する
- 管理者が LLM 接続先(Ollama / LiteLLM)、選択可能なモデル、全体の同時接続数・タイムアウト、圧縮閾値、ガードレールをチューニングする

## Value Proposition
- ローカル LLM(Ollama)や自前の LiteLLM ゲートウェイだけで完結し、データを外部に出さない
- Copilot 向けに作成済みの SKILL をそのまま流用できる
- 根拠ファイルと原本 Excel を同じ画面で確認でき、回答の検証が容易

---
_Focus on patterns and purpose, not exhaustive feature lists_
