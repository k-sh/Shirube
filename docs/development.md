# 開発者ガイド

Shirube の開発に加わる人向けに、リポジトリの構成、Node.js のバージョン、開発時の起動、テスト、整形とリンタ、ブランチの運用、バージョンとリリース、ライセンス確認を説明します。
Shirube 自身のライセンスは Apache License 2.0 です(ルートの [`LICENSE`](../LICENSE))。
製品の概要は [README](../README.md)、運用時の設定は [運用・管理ガイド](admin-guide.md) を参照してください。

## 関連資料

- 仕様(cc-sdd): [`.kiro/specs/`](../.kiro/specs/)(システム全体: `knowledge-qa-system`、画面ごと: `login-view` / `account-view` / `chat-view` / `knowledge-view` / `admin-view`)
- プロジェクトの規約(steering): [`.kiro/steering/`](../.kiro/steering/)
- デザイン: [`DESIGN.md`](../DESIGN.md)
- テスト仕様書: [`test-specs/`](test-specs/)

## ディレクトリ構成

| ディレクトリ | 内容 |
|---|---|
| `backend/` | Node.js + TypeScript + Express 5 + better-sqlite3(jest で単体テスト) |
| `frontend/` | Angular 22(standalone / zoneless / signals、Vitest で単体テスト) |
| `e2e/` | Playwright による E2E テスト |
| `scripts/check-licenses.mjs` | 依存ライブラリのライセンス確認 |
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
- better-sqlite3 は Node.js の版ごとにビルドされます。Node.js の版を変えたら `npm --prefix backend rebuild better-sqlite3` を実行してください。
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

## ブランチの運用

| ブランチ | 役割 |
|---|---|
| `develop` | 開発用。ふだんの変更はすべてここにコミットする |
| `main` | リリース用。リリースした状態だけを置く。直接コミットしない |

- 変更は `develop` にコミットし、push します。大きな変更は `develop` から作業用のブランチ(例: `feature/<内容>`)を切り、終わったら `develop` へ取り込みます。
- `main` を更新するのはリリースのときだけで、`develop` から `main` へのプルリクエストをマージして行います(下の「リリースの手順」)。
- リリース後に見つかった不具合も、`develop` で直して次のリリース(パッチバージョン)として出します。

## バージョンとリリース

- バージョン番号は [セマンティック バージョニング](https://semver.org/lang/ja/) に従い、リポジトリ全体で 1 つの番号を使います。ルート・`backend`・`frontend`・`e2e` の `package.json` と `package-lock.json` の `version` は、いつも同じ番号にします。
- 変更は [`CHANGELOG.md`](../CHANGELOG.md) の `[Unreleased]` に、作業のたびに書き足します。既存の環境の更新で管理者の作業が要る変更(AGENTS.md への追記、設定・データの移行など)は、必ず「更新時の作業」に書きます。

タグと GitHub のリリースは、GitHub Actions のワークフロー([`.github/workflows/release.yml`](../.github/workflows/release.yml))が作ります。
`main` に push されるたびに、ルートの `package.json` の番号のタグ(`vx.y.z`)があるかを確かめ、なければ次を行います。

- 4 つの `package.json` と `package-lock.json` の番号が揃っているかを確かめる(揃っていなければ失敗)
- `CHANGELOG.md` の `## [x.y.z]` の節をリリースの本文として取り出す(節がないか空なら失敗)
- `npm run check`・バックエンドとフロントエンドの単体テスト・`npm run check:licenses` を通す(E2E は手元で通す)
- 注釈付きのタグ `vx.y.z` をそのコミットに打ち、リリース「Shirube x.y.z」を作る

番号を上げずに push したときは、タグがすでにあるので何もしません。Actions の画面から手動で実行することもできます(`workflow_dispatch`)。

リリースの手順:

1. `CHANGELOG.md` の `[Unreleased]` の内容を、新しいバージョンの見出し(`## [x.y.z] - YYYY-MM-DD`)の下へ移す
2. 4 つの `package.json` の `version` を新しい番号にし、`package-lock.json` を揃える

   ```bash
   V=x.y.z
   for d in . backend frontend e2e; do npm --prefix "$d" version "$V" --no-git-tag-version --allow-same-version; done
   ```

3. 手元で全テスト(`npm test`。E2E を含む)を通す
4. 「Release vx.y.z」として `develop` にコミットして push し、`develop` から `main` へのプルリクエスト(題名「Release vx.y.z」)を作ってマージする。マージは「Create a merge commit」で行う。タグとリリースは、マージで `main` が更新されたときにワークフローが作る(手元でタグを打たない)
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
- 外部ツールのライセンス: Codex CLI(Apache-2.0)、Ollama(MIT)、LiteLLM(MIT。`enterprise/` 配下を除く)。
