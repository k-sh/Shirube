# Requirements Document

## Introduction
社内ナレッジを根拠に回答する ChatGPT ライクなウェブ QA システム(以下「QA システム」)を構築する。
ユーザはブラウザからログインし、セッション単位で AI と対話する。AI 推論はバックエンドから Codex CLI を起動し、
接続先は Ollama もしくは LiteLLM 経由の OpenAI 互換エンドポイントとする。AI は管理者が登録した SKILL
(GitHub Copilot 互換 Agent Skills 形式。主にナレッジ検索スキル)のみを利用する。

## Boundary Context
- **In scope**: 認証・アカウント管理、セッション/履歴管理、履歴圧縮、ガードレール、Codex 連携、回答レンダリング、
  ファイル添付・ダウンロードと期限削除、根拠リンクと原本 Excel 表示、ナレッジブラウザ、管理画面(設定・AGENTS.md・SKILL)
- **Out of scope**: ナレッジファイル自体の作成・Excel→Markdown 変換処理、LLM / Ollama / LiteLLM の構築、SSO 連携、
  ナレッジ検索 SKILL 本体の実装(別途作成済みのものを登録して使う)
- **Adjacent expectations**: Codex CLI がサーバにインストール済みであること。Ollama/LiteLLM が OpenAI 互換 API
  (`/v1/responses` または `/v1/chat/completions`、`/v1/embeddings`)を提供すること

## Requirements

### Requirement 1: 認証
**Objective:** As a 利用者, I want ID とパスワードでログインしたい, so that 自分の会話履歴だけを安全に利用できる

#### Acceptance Criteria
1. When 有効なユーザ名とパスワードでログインした, the QA システム shall 認証 Cookie(HttpOnly)を発行しチャット画面へ遷移する
2. If ユーザ名またはパスワードが誤っている, then the QA システム shall ログインを拒否し、どちらが誤りかを区別しないエラーメッセージを表示する
3. If 未ログイン状態で保護された画面または API にアクセスした, then the QA システム shall 画面ではログイン画面へリダイレクトし、API では 401 を返す
4. When ログアウトを実行した, the QA システム shall 認証 Cookie を無効化しログイン画面へ遷移する
5. If 無効化(停止)されたアカウントでログインまたは API 呼び出しを行った, then the QA システム shall アクセスを拒否する
6. When ログイン済みユーザが現在のパスワードと新しいパスワードを入力した, the QA システム shall パスワードを変更する
7. If 短時間にログイン失敗が設定回数を超えた, then the QA システム shall 一定時間ログイン試行を制限する
8. The QA システム shall パスワードを bcrypt でハッシュ化して保存し、平文で保存しない

### Requirement 2: アカウント管理(管理者)
**Objective:** As a 管理者, I want ウェブからアカウントを追加・削除・権限変更したい, so that サーバにログインせずに利用者を管理できる

#### Acceptance Criteria
1. When 管理者がユーザ名・表示名・パスワード・ロールを入力して追加した, the QA システム shall アカウントを作成し一覧に表示する
2. If 既存と重複するユーザ名で追加しようとした, then the QA システム shall 作成を拒否しエラーを表示する
3. When 管理者がアカウントを削除した, the QA システム shall そのアカウントと会話履歴・一時ファイルを削除する
4. When 管理者がロール(admin / user)や有効状態を変更した, the QA システム shall 次回以降の要求から新しい権限を適用する
5. When 管理者が他ユーザのパスワードをリセットした, the QA システム shall 新しいパスワードを設定する
6. If 管理者が自分自身の削除・降格・停止、または最後の管理者を失う操作を行おうとした, then the QA システム shall 操作を拒否する
7. If 一般ユーザが管理画面または管理 API にアクセスした, then the QA システム shall 画面を表示せず API では 403 を返す
8. Where 初回起動で管理者が存在しない, the QA システム shall 環境変数で指定された初期管理者アカウントを作成する

### Requirement 3: セッションと会話履歴
**Objective:** As a 利用者, I want 会話をセッションごとに分けて保存・表示したい, so that 過去の質問と回答を話題別に見返せる

#### Acceptance Criteria
1. The QA システム shall ログインユーザ自身のセッション一覧のみを、更新日時の新しい順にサイドバーへ表示する
2. When 利用者が「新しいチャット」を押した, the QA システム shall 新規チャット画面に切り替え、最初の質問送信またはファイル添付の時点でセッションを作成して選択状態にする(空のセッションを一覧に残さない)
3. When 新しいセッションで最初の質問を送信した, the QA システム shall 質問文の先頭からセッションタイトルを自動設定する
4. When 利用者がセッションを選択した, the QA システム shall そのセッションのメッセージを時系列順に表示する
5. When 利用者がセッション名を変更または削除した, the QA システム shall 変更を保存し一覧に反映する
6. If 他ユーザのセッション ID を指定してアクセスした, then the QA システム shall 404 を返し内容を開示しない
7. The QA システム shall 会話履歴をサーバ側(SQLite)に永続化し、再ログイン後も表示する

### Requirement 4: 履歴を踏まえた質問応答
**Objective:** As a 利用者, I want 前の会話を踏まえて続けて質問したい, so that 毎回前提を説明しなくてよい

#### Acceptance Criteria
1. When 利用者が質問を送信した, the QA システム shall 同一セッションの会話履歴をコンテキストとして AI に渡して回答を生成する
2. While 回答を生成中, the QA システム shall 進捗(処理中表示)を表示し、同一セッションでの重複送信を禁止する
3. When 回答生成が完了した, the QA システム shall 回答をメッセージとして保存し画面に表示する
4. If AI 実行がエラーまたはタイムアウトした, then the QA システム shall エラーメッセージを表示し、エラー状態のメッセージとして保存する
5. The QA システム shall 他セッション・他ユーザの会話内容をコンテキストに含めない

### Requirement 5: 会話履歴の圧縮
**Objective:** As a 管理者, I want 長い会話でもコンテキスト量が一定以上増えないようにしたい, so that 軽量モデルでも安定して動作する

#### Acceptance Criteria
1. While セッションの履歴件数が設定値「圧縮閾値」以下, the QA システム shall 履歴をそのまま AI に渡す
2. When 履歴件数が圧縮閾値を超えた, the QA システム shall 直近の設定件数を除く古い履歴を要約し、「要約 + 直近履歴」を AI に渡す
3. When 既に要約が存在する状態で再度閾値を超えた, the QA システム shall 既存要約と新たに古くなった履歴を統合して要約を更新する
4. The QA システム shall 要約の長さを設定値「要約最大文字数」以下に制限する
5. Where 要約用 chat モデルが設定されていない, the QA システム shall Embedding モデルを用いた抽出型要約を行い、Embedding も利用不可なら先頭抽出で要約する
6. The QA システム shall 要約結果をセッションに保存し、同じ範囲を再要約しない

### Requirement 6: ガードレール
**Objective:** As a 管理者, I want AI に任意コマンド実行などを要求する入力を推論前に遮断したい, so that サーバを安全に保てる

#### Acceptance Criteria
1. When 質問が送信された, the QA システム shall AI 推論の前にガードレール判定を行う
2. If 質問が管理者設定の禁止パターン(正規表現)に一致した, then the QA システム shall AI を呼び出さず、遮断メッセージを回答として表示する
3. If 質問の Embedding と禁止例文の Embedding の類似度が設定閾値以上, then the QA システム shall AI を呼び出さずに遮断する
4. If 質問が設定された最大文字数を超えた, then the QA システム shall 遮断する
5. If Embedding サービスが利用できない, then the QA システム shall 設定(fail-open / fail-closed)に従って通過または遮断する
6. When 遮断した, the QA システム shall 監査ログに利用者・理由を記録する
7. The QA システム shall AI エージェントを読み取り専用もしくはワークスペース限定書込みのサンドボックス・ネットワーク無効・承認なしモードで実行し、登録 SKILL 以外の操作を指示しない

### Requirement 7: AI エージェント実行基盤
**Objective:** As a 管理者, I want Codex CLI を Ollama / LiteLLM に接続して SKILL を使わせたい, so that 既存の Copilot 用 SKILL を流用できる

#### Acceptance Criteria
1. The QA システム shall Codex CLI を非対話モードで起動し、設定された接続先(Ollama / LiteLLM / OpenAI 互換)と、セッションで選択されたモデル(未選択時はデフォルトモデル)を使用する
2. When 管理者が接続先設定・AGENTS.md・SKILL を保存した, the QA システム shall Codex 用設定ファイルとワークスペースを再生成し次回の質問から反映する
3. The QA システム shall SKILL を GitHub Copilot 互換のディレクトリ構成(`<name>/SKILL.md`)で保持し、Codex が読み込める場所へ同期する
4. The QA システム shall AI プロセスに API キー以外のサーバ秘密情報(JWT 秘密鍵など)を環境変数として渡さない
5. If AI 実行時間が LLM 設定のタイムアウトを超えた, then the QA システム shall プロセスを停止しエラーとする
6. The QA システム shall ソフト全体(全アカウント合計)の LLM 同時実行数を設定値以下に制限し、超過分は順番待ちとして利用者に表示する
7. Where エージェント方式が「direct」に設定されている, the QA システム shall Codex を使わず OpenAI 互換 chat API を直接呼び出す

### Requirement 8: 回答のレンダリング
**Objective:** As a 利用者, I want 回答を見やすく表示したい, so that 表・図・画像を含む回答を理解しやすい

#### Acceptance Criteria
1. The QA システム shall 回答の Markdown(見出し・表・リスト・コードブロック・リンク)をレンダリングして表示する
2. When 回答に mermaid コードブロックが含まれる, the QA システム shall 図としてレンダリングする
3. When 回答に画像(Markdown 画像記法)が含まれる, the QA システム shall 画像を表示する
4. The QA システム shall レンダリング結果をサニタイズし、スクリプト実行を防止する
5. If mermaid の構文が不正, then the QA システム shall 元のコードを表示しエラーで画面を壊さない

### Requirement 9: ファイル添付とダウンロード
**Objective:** As a 利用者, I want ファイルを添付して質問し、AI が作成したファイルをダウンロードしたい, so that 資料を元にした作業ができる

#### Acceptance Criteria
1. When 利用者がファイルを選択して質問を送信した, the QA システム shall ファイルを保存し AI が参照できるようにして回答を生成する
2. If 添付ファイルが設定の最大サイズまたは許可拡張子に違反する, then the QA システム shall アップロードを拒否しエラーを表示する
3. When AI が出力ディレクトリにファイルを作成した, the QA システム shall そのファイルを回答に紐付けてダウンロードリンクを表示する
4. If ファイルの所有者以外がダウンロードしようとした, then the QA システム shall 404 を返す
5. The QA システム shall 添付ファイル・生成ファイルを一時ファイルとして扱い、有効期限(作成日時 + 設定日数)を記録する

### Requirement 10: 一時ファイルの期限削除
**Objective:** As a 管理者, I want 一時ファイルが一定日数で自動削除されるようにしたい, so that サーバのディスクと情報漏えいリスクを抑えられる

#### Acceptance Criteria
1. When 定期クリーンアップが実行された, the QA システム shall 有効期限を過ぎたファイルをディスクと DB から削除する
2. The QA システム shall 起動時および設定間隔ごとにクリーンアップを実行する
3. If 期限切れのファイルにアクセスした, then the QA システム shall 404 を返し、画面では「期限切れ」と表示する
4. The QA システム shall 保持日数を管理画面から変更可能にする(変更後に作成されるファイルに適用)

### Requirement 11: 根拠ファイルのリンクと原本 Excel
**Objective:** As a 利用者, I want 回答の根拠ファイルを開いて中身を確認したい, so that 回答の正しさを検証できる

#### Acceptance Criteria
1. When 回答にナレッジディレクトリ配下のファイルパスが根拠として含まれる, the QA システム shall それをナレッジビューアへのリンクに変換し、回答下部に根拠一覧を表示する
2. When 根拠リンクを開いた, the QA システム shall ファイル内容をレンダリングして表示する
3. Where 根拠ファイルに対応する原本 Excel が存在する(フロントマターの指定、または原本ディレクトリ内の同一相対パス・同名の Excel), the QA システム shall 原本 Excel へのリンクを表示し、表形式で参照できるようにする。フロントマターに `sheet`(1 始まりのシート番号またはシート名)がある場合は、そのシートを選択した状態で表示する
4. If 根拠として示されたパスが存在しない、またはナレッジディレクトリ外を指す, then the QA システム shall リンク化しない

### Requirement 12: ナレッジブラウザ
**Objective:** As a 利用者, I want ナレッジディレクトリの中身を一覧・閲覧したい, so that AI を介さずに資料を確認できる

#### Acceptance Criteria
1. The QA システム shall ナレッジディレクトリ配下のディレクトリとファイルをツリーで表示する(隠しファイルは除外)
2. When Markdown ファイルを選択した, the QA システム shall レンダリングして表示し、相対パスの画像も表示する
3. When 画像ファイルを選択した, the QA システム shall 画像を表示する
4. When テキストファイルを選択した, the QA システム shall テキストをそのまま表示する
5. When Excel ファイルを選択した, the QA システム shall シートごとの表として参照専用で表示する
6. If 対応外の形式, then the QA システム shall 「プレビュー非対応」と表示する

### Requirement 13: 管理者設定
**Objective:** As a 管理者, I want ウェブから各種設定・AGENTS.md・SKILL を管理したい, so that 運用をサーバ操作なしで調整できる

#### Acceptance Criteria
1. When 管理者が設定(接続先・デフォルトモデル・選択可能モデル・同時接続数・タイムアウト・圧縮閾値・ガードレール・ファイル保持日数 など)を保存した, the QA システム shall 値を検証して保存し即時反映する
2. If 設定値が不正(範囲外・形式不正), then the QA システム shall 保存を拒否しエラー箇所を表示する
3. When 管理者が AGENTS.md を編集して保存した, the QA システム shall 内容を保存しエージェントワークスペースへ反映する
4. When 管理者が SKILL を作成・ファイル編集・削除した, the QA システム shall Copilot 互換構成で保存し同期する
5. If SKILL 名やファイルパスが規則(英小文字・数字・ハイフン、相対パス)に違反する, then the QA システム shall 保存を拒否する
6. The QA システム shall API キーなどの秘密値を管理画面に平文で再表示しない
7. When 管理者が接続テストを実行した, the QA システム shall LLM / Embedding への疎通結果を表示する
8. When 管理者が接続先種別を選択した, the QA システム shall Wire API(Codex の対応上 `responses`)を自動入力し編集不可とし、ベース URL が空欄または既定値の場合は接続先種別の既定 URL を自動入力する。同時接続数(1〜64)とタイムアウト(10〜3600 秒)は LLM 設定として入力・検証する

### Requirement 14: セキュリティ
**Objective:** As a 運用者, I want サーバ上の不要なファイルがウェブから見えないようにしたい, so that 情報漏えいを防げる

#### Acceptance Criteria
1. If ナレッジ API に `..`、絶対パス、隠しファイル、シンボリックリンク経由でルート外を指すパスが指定された, then the QA システム shall 400 または 404 を返し内容を返さない
2. The QA システム shall ナレッジディレクトリの親、プロジェクトディレクトリ、データディレクトリの内容をウェブから参照可能にしない
3. The QA システム shall 状態変更 API に CSRF 対策(Double Submit Cookie)を適用する
4. The QA システム shall セキュリティヘッダ(CSP、X-Content-Type-Options など)を付与する
5. The QA システム shall ナレッジディレクトリ・原本ディレクトリを環境変数でのみ設定可能とし、管理画面から変更させない

### Requirement 16: モデル選択
**Objective:** As a 利用者, I want 質問に使うモデルを選びたい, so that 用途に応じて速度と精度を使い分けられる

#### Acceptance Criteria
1. The QA システム shall チャット画面で、デフォルトモデルと管理者が設定した選択可能モデルの中からモデルを選べるようにし、デフォルトモデルには「(既定)」と表示する
2. When 利用者がモデルを選択した, the QA システム shall その選択をセッションに保存し、以後そのセッションの質問に使用する(新規セッションは作成時の選択を引き継ぐ)
3. The QA システム shall 回答ごとに使用したモデルを記録し表示する
4. If 選択可能モデル以外のモデルが API で指定された, then the QA システム shall 400 を返し保存しない
5. If セッションのモデルが管理者により選択可能モデルから外された, then the QA システム shall デフォルトモデルで回答する

### Requirement 15: 品質とライセンス
**Objective:** As a 開発者, I want テストとライセンス確認を自動化したい, so that 品質と商用利用可否を担保できる

#### Acceptance Criteria
1. The QA システム shall フロントエンド(Angular 標準のテストランナー)、バックエンド(jest)のユニットテストと Playwright による E2E テストを持つ
2. The QA システム shall ユニットテストでカバレッジ 100% を目標とし、未達箇所の理由をテスト仕様書に記載する
3. The QA システム shall 無料かつ商用利用可能なライセンスのライブラリのみを使用し、確認スクリプトを提供する
