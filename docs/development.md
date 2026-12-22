# 開発者ガイド

Knowledge Compass の開発に加わる人向けに、リポジトリの構成、開発の進め方、Node.js のバージョン、開発時の起動、テスト、整形とリンタ、ブランチの運用、バージョンとリリース、ライセンス確認を説明します。
Knowledge Compass 自身のライセンスは Apache License 2.0 です(ルートの [`LICENSE`](../LICENSE))。
製品の概要は [README](../README.md)、運用時の設定は [運用・管理ガイド](admin-guide.md) を参照してください。

## 関連資料

- 仕様(cc-sdd): [`.kiro/specs/`](../.kiro/specs/)(システム全体: `knowledge-qa-system`、画面ごと: `login-view` / `account-view` / `chat-view` / `knowledge-view` / `admin-view`)
- プロジェクトの規約(steering): [`.kiro/steering/`](../.kiro/steering/)
- デザイン: [`DESIGN.md`](../DESIGN.md)
- テスト仕様書: [`test-specs/`](test-specs/)

## 開発の進め方

Knowledge Compass は、仕様を先に書いて承認してから実装する、仕様駆動(cc-sdd)で開発します。
AI(Claude Code)と進めることを前提に、手順は [`CLAUDE.md`](../CLAUDE.md)・[`.kiro/steering/`](../.kiro/steering/)・`.claude/skills/kiro-*` にまとめています。人が確かめる関門は、**仕様の承認**と**プルリクエストのマージ**の 2 つです。

```mermaid
flowchart LR
  A[仕様を書く] --> B[画面イメージ案<br/>画面を変えるとき] --> C[承認] --> D[タスクごとに実装] --> E[締めのレビュー] --> F[プルリクエスト<br/>→ develop] --> G[リリース<br/>→ main]
```

1. **仕様を書く**: `.kiro/specs/<spec>/` に、要件(`requirements.md`)→ 設計(`design.md`)→ タスク(`tasks.md`)の順に書きます。システム全体は `knowledge-qa-system`、画面ごとは画面の spec(`chat-view` など)です。進め方の相談は `/kiro-discovery`、まとめて作るなら `/kiro-spec-quick` を使います。この段階では、`spec.json` の `approvals` は `false` です。
2. **画面イメージ案(モック)を作る**: 画面を加える・変える機能だけです。詳しくは下の「画面イメージ案」を参照してください。
3. **承認する**: 要件・設計・タスクを人が確かめ、承認したら `approvals` を `true` にしてコミットします。承認の前には実装しません。
4. **タスクごとに実装する**: `tasks.md` のタスクを 1 つずつ実装し、テストを足し、コミットして、タスクを `[x]` にします(`/kiro-impl`)。コミットの題名は `feat(<spec>): 内容 (<タスク番号>)` の形です。コミットすると pre-commit フックが整形と ESLint を行います。テストは backend のカバレッジ 100% を保ち、テスト仕様書(`docs/test-specs/`)・ドキュメント・`CHANGELOG.md` も、タスクの一部として直します。
5. **締めのレビューをする**: ソースコードを変えたら、`/code-review` と `/security-review` を行い、指摘は実際にコードで確かめてから直します([`.kiro/steering/review.md`](../.kiro/steering/review.md))。画面を変えたときは、実際の画面のスクリーンショットをモックと見比べます。
6. **プルリクエストを出す**: 作業用ブランチから `develop` へ、Squash and merge で取り込みます(下の「ブランチの運用」)。
7. **リリースする**: `develop` から `main` へのプルリクエストで、バージョンを上げて出します(下の「バージョンとリリース」)。

小さな変更(誤字・文言・ドキュメントだけの変更)は、1〜3 と 5 を省き、`develop` に直接コミットして構いません。

### 画面イメージ案

画面を加える・変える機能では、discovery の後に画面イメージ案(モック)を作り、要件・設計と合わせて確かめます。
モックは画面の spec の `mockups/<機能>.html` に置き、アプリの `frontend/src/styles.css` を読むので、リポジトリの中でブラウザで開くとアプリと同じ見た目で表示されます。
作り方は [`.kiro/steering/mockups.md`](../.kiro/steering/mockups.md) を参照してください。

## ディレクトリ構成

| ディレクトリ | 内容 |
|---|---|
| `backend/` | Node.js + TypeScript + Express 5 + node:sqlite(jest で単体テスト) |
| `frontend/` | Angular 22(standalone / zoneless / signals、Vitest で単体テスト) |
| `e2e/` | Playwright による E2E テスト |
| `scripts/check-licenses.mjs` | 依存ライブラリのライセンス確認 |
| `scripts/coverage-badge.mjs` | カバレッジのバッジ用の JSON を作る |
| `docs/test-specs/` | テスト仕様書(バックエンド / フロントエンド / E2E) |
| `deploy/` | サービスとして起動する設定の例(systemd・launchd・環境変数ファイル) |

## Node.js のバージョン

| 指定 | 値 | 場所 |
|---|---|---|
| 推奨(開発・本番で使う版) | 24(LTS) | ルートの `.nvmrc` |
| 動作を認める範囲 | `^22.22.3 \|\| ^24.15.0` | 各 `package.json` の `engines` |

- 範囲の下限は Angular 22 の要件(`^22.22.3 || ^24.15.0 || >=26.0.0`)に合わせています。26 系は未確認のため含めていません。
- nvm を使う場合は、リポジトリのルートで `nvm use` とすると `.nvmrc` の版に切り替わります。
- 範囲外の版で `npm install` すると、npm が `EBADENGINE` の警告を出します。
- SQLite は Node.js 組み込みの `node:sqlite` を使うため、ネイティブのビルドや、版を変えたときの再ビルドは要りません。起動時に「SQLite is an experimental feature」という警告(ExperimentalWarning)が 1 回出ますが、動作には影響しません。
- 推奨する版を変えるときは、全テスト(`npm test`)を新しい版で通し、`.nvmrc`・各 `package.json` の `engines`・各 `package-lock.json` の先頭の `engines`・README の「必要なもの」・`.kiro/steering/tech.md` を揃えて直します。

## 開発時の起動

```bash
npm install                       # ルートと backend / frontend / e2e の依存をインストールし、git の pre-commit フックを有効にする
npm --prefix backend run dev      # バックエンド(127.0.0.1:3000)
npm --prefix frontend start       # フロントエンドの開発サーバ(/api を 127.0.0.1:3000 へプロキシ)
```

動作確認用のサンプルナレッジは `npx --prefix backend tsx backend/scripts/generate-samples.ts samples` で生成できます。

## テスト

```bash
npm run test:backend    # jest(カバレッジ 100%)
npm run test:frontend   # Angular 標準のテストランナー(Vitest)+ カバレッジ
npm run test:e2e        # Playwright(フロントエンドをビルドし、モック AI でサーバを起動)
```

- E2E はサンプルナレッジを `e2e/.work/` に生成し、`ALLOW_MOCK_AGENT=1`・`AGENT_RUNNER=mock` でバックエンドを起動します(LLM は不要)。フロントエンドを作り直すときは `E2E_REBUILD=1` を付けます。
- テスト観点・ケース・カバレッジ結果・未達理由は [`test-specs/`](test-specs/) を参照してください。

### カバレッジのバッジ

README の先頭のバッジは、`develop` の最新のコミットでの、backend と frontend の命令網羅率(statements)です。

- `develop` に push されるたびに、GitHub Actions のワークフロー([`.github/workflows/coverage.yml`](../.github/workflows/coverage.yml))が単体テストをカバレッジ付きで実行します。
- [`scripts/coverage-badge.mjs`](../scripts/coverage-badge.mjs) が `coverage-summary.json` からバッジ用の JSON(shields.io の endpoint 形式)を作り、ワークフローが `badges` ブランチに置きます。値が変わらなければ何もしません。
- バッジの画像は shields.io がその JSON から作ります。値は小数第 1 位で切り捨て、色は 95% 以上が緑で、下がるほど黄・橙・赤になります。
- `badges` ブランチはワークフロー専用です。手で変更しないでください(毎回 1 つのコミットだけを持つ形で上書きされます)。
- テストが失敗した実行では、バッジは更新されません。反映まで、GitHub と shields.io のキャッシュで数分かかることがあります。

## 整形とリンタ

```bash
npm run format          # Prettier で整形(backend / frontend / e2e)
npm run lint            # ESLint(TypeScript・Angular のテンプレートとアクセシビリティの規則)
npm run check           # 整形の確認 + ESLint
```

- Prettier の設定はルートの `.prettierrc.json`、ESLint の設定は各パッケージの `eslint.config.mjs` です。文書コメント(TSDoc)の規則は共通の `eslint.tsdoc.mjs`(eslint-plugin-jsdoc)にあり、書き方は `.kiro/steering/tech.md` の「コメントの書き方」に従います。ルートの `scripts/` は backend の Prettier・ESLint(`backend/eslint.tools.config.mjs`)で確かめます。
- Angular のテンプレート(`.html` と `@Component` の `template`)は、空白が表示に影響するため Prettier では整形しません(`.prettierignore` でエディタの保存時の整形からも外します)。ESLint の確認は行います。
- git の pre-commit フック([husky](https://typicode.github.io/husky/)・[lint-staged](https://github.com/lint-staged/lint-staged)。どちらも MIT)が、コミットするファイルだけを、属するパッケージの Prettier で整形し ESLint を通します。frontend だけを変えたときは frontend の確認だけが走ります。
  - フックはルートで `npm install` したとき(`prepare` スクリプト)に自動で有効になります。clone した人が別の手順を行う必要はありません。
  - 整形の修正はそのままコミットに含まれます。ESLint のエラーが残るとコミットは中止され、作業ツリーは元に戻ります。
  - 設定は `.husky/pre-commit`、各パッケージの `.lintstagedrc.json`、ルートの `.lintstagedrc.mjs`(`scripts/` 用)です。

## ブランチの運用

### ブランチの役割

| ブランチ | 役割 | 直接のコミット |
|---|---|---|
| `develop` | 開発の本流。次のリリースに入る変更が集まる | 小さな変更なら可 |
| 作業用ブランチ(`feature/…` など) | 1 つの変更(機能・修正)を進める。`develop` から切り、`develop` へ戻す | 可 |
| `main` | リリース用。リリースした状態だけを置く。マージされるたびに Release ワークフローが動く | **不可**(保護されていて、プルリクエストでしか変えられない) |

- GitHub の既定のブランチ(Default branch)は `main` です。リポジトリのトップページと `git clone` の直後は、リリース済みの状態になります。
- 開発を始めるときは、必ず `develop` に切り替えてください。

  ```bash
  git clone https://github.com/k-sh/Shirube.git && cd Knowledge Compass
  git switch develop
  ```

### 作業用ブランチの名前

`develop` から切り、`<種類>/<内容>` の形で、内容は英小文字とハイフンで短く書きます。

| 種類 | 使いどころ | 例 |
|---|---|---|
| `feature/` | 機能の追加・変更 | `feature/knowledge-search-history` |
| `fix/` | 不具合の修正 | `fix/excel-merged-cell` |
| `docs/` | ドキュメントだけの変更 | `docs/admin-guide-backup` |
| `chore/` | 依存の更新・ツールの設定など、動作に関わらない変更 | `chore/update-angular` |

ドキュメントの誤字の修正など、小さな変更は作業用ブランチを作らず、`develop` に直接コミットして push して構いません。
それ以外は作業用ブランチで進め、プルリクエストで `develop` に取り込みます。

### `develop` へのプルリクエスト

1. `develop` を最新にしてから作業用ブランチを切る

   ```bash
   git switch develop && git pull
   git switch -c feature/<内容>
   ```

2. 変更してコミットする。コミットするときは pre-commit フックが整形と ESLint を行う(「整形とリンタ」)
3. プルリクエストを出す前に、次を済ませる
   - `npm run check` と、関係するテスト(「テスト」)を通す
   - ソースコード(backend / frontend / e2e / scripts)を変えたときは、[`.kiro/steering/review.md`](../.kiro/steering/review.md) に従ってコードレビューとセキュリティレビューを行い、指摘に対応する
   - 利用者・管理者から見える変更は、`CHANGELOG.md` の `[Unreleased]` に書く。既存の環境の更新で管理者の作業が要る変更は「更新時の作業」に書く
   - 使い方・設定・運用が変わるときは、README・`docs/` のガイド・`.kiro/` の仕様を合わせて直す
4. ブランチを push し、**マージ先(base)を `develop` にして**プルリクエストを作る。既定のブランチが `main` のため、GitHub の画面ではマージ先が `main` になっています。必ず `develop` に変えてください

   ```bash
   git push -u origin feature/<内容>
   gh pr create --base develop --title "<変更の要約>" --body "<本文>"
   ```

   - 題名: 何をしたかを 1 行で書く(例: 「ナレッジ検索に検索履歴を追加」)
   - 本文: 「目的」「変更内容」「確認したこと(実行したテスト・レビューの結果)」「更新時の作業(あれば)」を書く。関係する Issue があれば `Refs #<番号>` を書く(Issue は `main` に入ったときではなく、自分で閉じる)
5. 内容を確かめ、**「Squash and merge」**でマージする。1 つの変更が `develop` 上で 1 つのコミットになる。マージしたら作業用ブランチは消す

### `main` へのプルリクエスト(リリース)

`main` へのプルリクエストは、リリースのときに `develop` から出すものだけです。作業用ブランチから `main` へ直接出してはいけません。
手順は下の「リリースの手順」にあります。マージは必ず**「Create a merge commit」**で行います。
「Squash and merge」や「Rebase and merge」を使うと、`main` に `develop` と別のコミットができ、次のリリースのプルリクエストで同じ変更がぶつかります。
マージ後に `main` を `develop` へ取り込み直す必要はありません。

### リリース後に見つかった不具合

`main` で直接直さず、`fix/…` ブランチで直して `develop` に取り込み、パッチバージョン(例: 0.1.0 → 0.1.1)としてリリースします。

## バージョンとリリース

- バージョン番号は [セマンティック バージョニング](https://semver.org/lang/ja/) に従い、リポジトリ全体で 1 つの番号を使います。ルート・`backend`・`frontend`・`e2e` の `package.json` と `package-lock.json` の `version` は、いつも同じ番号にします。
- 変更は [`CHANGELOG.md`](../CHANGELOG.md) の `[Unreleased]` に、作業のたびに書き足します。既存の環境の更新で管理者の作業が要る変更(AGENTS.md への追記、設定・データの移行など)は、必ず「更新時の作業」に書きます。

タグと GitHub のリリースは、GitHub Actions のワークフロー([`.github/workflows/release.yml`](../.github/workflows/release.yml))が作ります。
`main` に push されるたびに、ルートの `package.json` の番号のタグ(`vx.y.z`)があるかを確かめ、なければ次を行います。

- 4 つの `package.json` と `package-lock.json` の番号が揃っているかを確かめる(揃っていなければ失敗)
- `CHANGELOG.md` の `## [x.y.z]` の節をリリースの本文として取り出す(節がないか空なら失敗)
- `npm run check`・バックエンドとフロントエンドの単体テスト・`npm run check:licenses` を通す(E2E は手元で通す)
- 注釈付きのタグ `vx.y.z` をそのコミットに打ち、リリース「Knowledge Compass x.y.z」を作る

番号を上げずに push したときは、タグがすでにあるので何もしません。Actions の画面から手動で実行することもできます(`workflow_dispatch`)。

リリースの手順:

1. `CHANGELOG.md` の `[Unreleased]` の内容を、新しいバージョンの見出し(`## [x.y.z] - YYYY-MM-DD`)の下へ移す
2. 4 つの `package.json` の `version` を新しい番号にし、`package-lock.json` を揃える

   ```bash
   V=x.y.z
   for d in . backend frontend e2e; do npm --prefix "$d" version "$V" --no-git-tag-version --allow-same-version; done
   ```

3. 手元で全テスト(`npm test`。E2E を含む)を通す
4. 「Release vx.y.z」として `develop` にコミットして push し、`develop` から `main` へのプルリクエストを作る。本文にはその版の CHANGELOG の節を貼る

   ```bash
   gh pr create --base main --head develop --title "Release vx.y.z" --body "<CHANGELOG の節>"
   ```

   差分が `develop` の変更どおりであることを確かめ、「Create a merge commit」でマージする。タグとリリースは、マージで `main` が更新されたときにワークフローが作る(手元でタグを打たない)
5. Actions の「Release」の実行が成功し、GitHub の Releases に `vx.y.z` ができたことを確かめる。手元には `git fetch --tags` で取り込む

ワークフローがタグを push するには、リポジトリの Settings → Actions → General → Workflow permissions が「Read and write permissions」である必要があります(ワークフローは `permissions: contents: write` を求めます)。

## ライセンス確認

```bash
npm run check:licenses
```

`backend` / `frontend` / `e2e` の `node_modules` 配下にある全パッケージ(開発依存を含む)のライセンスを確認し、許可リスト外があれば失敗します。
許可しているのは MIT・ISC・BSD・Apache-2.0 などの寛容なライセンスと、弱いコピーレフトの MPL-2.0 / EPL-2.0(ライブラリを改変して配布しない限り商用利用可)です。

補足:
- `exceljs` が依存する `unzipper@0.10` 経由の `buffers` にはライセンス表記がないため、`backend/package.json` の `overrides` で `unzipper@0.12.5` に置き換えています。
- `dompurify` は `MPL-2.0 OR Apache-2.0` のため Apache-2.0 として利用します。`elkjs`(mermaid の依存)は `EPL-2.0 OR GPL-3.0` のため EPL-2.0 として利用します。
- 外部ツールのライセンス: Codex CLI(Apache-2.0)、OpenCode(MIT)、Gemini CLI(Apache-2.0)、GitHub Copilot CLI(GitHub のライセンス。本システムには同梱せず、使うときに利用者が導入)、Ollama(MIT)、LiteLLM(MIT。`enterprise/` 配下を除く)。Claude Code は Anthropic の利用条件に従う外部ツールで、本システムには同梱せず、使うときに利用者が導入します。いずれも依存ライブラリではなく、`check:licenses` の対象外です。
