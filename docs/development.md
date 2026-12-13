# 開発者ガイド

Shirube の開発に加わる人向けに、リポジトリの構成、開発時の起動、テスト、整形とリンタ、ライセンス確認を説明します。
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
| `backend/` | Node.js 22 + TypeScript + Express 5 + better-sqlite3(jest で単体テスト) |
| `frontend/` | Angular 22(standalone / zoneless / signals、Vitest で単体テスト) |
| `e2e/` | Playwright による E2E テスト |
| `scripts/check-licenses.mjs` | 依存ライブラリのライセンス確認 |
| `docs/test-specs/` | テスト仕様書(バックエンド / フロントエンド / E2E) |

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
