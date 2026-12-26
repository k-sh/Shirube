# サンプル: Knowledge Compass 自身のナレッジ

Knowledge Compass の使い方と運用を質問できるサンプルです。ナレッジと、それを調べるためのハーネス(GitHub Copilot の形)が入っています。

```
knowledge/
├── 目次.md、概要.md、困ったとき.md、用語.md
├── 利用者向け/  管理者向け/
└── .github/                     ← このナレッジを調べるときだけ使う設定
    ├── copilot-instructions.md  調べ方と回答の書き方
    ├── instructions/            管理者向けの資料に関する追加の指示
    ├── prompts/                 /knowledge-compass-howto、/knowledge-compass-trouble
    ├── agents/                  fact-checker(回答の案を資料と突き合わせる)
    └── skills/                  answer-how-to、troubleshoot
```

資料は `docs/` を質問向けに短くまとめたものです。くわしい仕様は `docs/` が正です。機能を変えたら、こちらも直してください。

## 使い方

1. ナレッジとして登録して起動する(番号は空いているものを使う)

   ```bash
   export KNOWLEDGE_DIR1=<リポジトリ>/samples/knowledge-compass/knowledge
   export KNOWLEDGE_NAME1=knowledge-compass
   ```

   ハーネスはフォルダから自動で読みます。名前を変えると、プロンプトの呼び出し名も変わります。

2. 「ハーネス設計」→「AGENT 設定」で「対象」に `knowledge-compass` を選び、「このナレッジの説明」に次を入力する(ほかのナレッジと並べるとき、選ぶ AI の手がかりになる)

   > このアプリ(Knowledge Compass)自体の使い方と運用。画面の操作、検索、起動と環境変数、LLM とエージェント方式の設定、ハーネス設計、困ったときの対処。業務システムの質問では調べない。

3. 「ハーネス設計」→「用語辞書」に次を登録する(任意)

   | 用語 | 同じ意味の言葉 | 説明 |
   |---|---|---|
   | ナレッジ | ナレッジベース | 質問の対象になる資料のまとまり |
   | SKILL | スキル | 特定の作業の手順をまとめたもの |
   | 指示ファイル | AGENTS.md、システムプロンプト | すべての質問で AI に渡す指示 |
   | 原本 | オリジナルファイル | 資料のもとになった Excel・PDF など |
   | 起動 | 立ち上げ | |

4. 「ハーネス設計」→「確認用の質問集」に次を登録して、答えを確かめる(任意)

   | 質問 | 回答に含まれるはずの語句 |
   |---|---|
   | ナレッジを追加するには? | `KNOWLEDGE_NAME` |
   | Excel の中身は全文検索できますか? | Markdown |
   | 「既定のモデルが設定されていません」と出ます | デフォルトモデル |
   | 回答を途中で止めるには? | Esc |
   | バックアップは何を保存すればいい? | `DATA_DIR` |
