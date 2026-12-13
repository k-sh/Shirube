# Requirements Document

## Introduction
社内ナレッジを根拠に回答するウェブ QA システム **Shirube**(以下「QA システム」)を構築する。
システムごとのナレッジ検索エージェント(SKILL)の中から、質問ごとにふさわしいものを見極めて選び取り、根拠の資料まで案内することを目指す。
ユーザはブラウザからログインし、セッション単位で AI と対話する。AI 推論はバックエンドから Codex CLI を起動し、
接続先は Ollama もしくは LiteLLM 経由の OpenAI 互換エンドポイントとする。AI は管理者が登録した SKILL
(GitHub Copilot 互換 Agent Skills 形式。主にナレッジ検索スキル)のみを利用する。

本 spec はシステム全体の振る舞い(認証・データ・AI 実行・セキュリティ・品質など、どの画面から使っても変わらない規則)と、
全画面に共通する UI(画面共通の枠・Markdown の表示)を扱う。各画面固有の表示と操作は画面ごとの spec に分ける。

## Boundary Context
- **In scope**: 認証とアクセス制御、アカウント管理の規則、セッション/履歴の保存、履歴を踏まえた質問応答、履歴圧縮、ガードレール、
  Codex 連携、ファイル添付・生成ファイルと期限削除、根拠リンク化と原本 Excel の対応付け、ナレッジ・原本の提供、管理設定の検証と反映、
  モデル選択の規則、選択経路と問い返し、テキストファイルの表示形式とコードの色分け、HTML・Word・PowerPoint の提供、ナレッジの検索、複数のナレッジディレクトリ、セキュリティ、品質とライセンス、画面共通の枠と見た目(DESIGN.md)、Markdown の表示
- **Out of scope**: ナレッジファイル自体の作成・Excel→Markdown 変換処理、LLM / Ollama / LiteLLM の構築、SSO 連携、
  ナレッジ検索 SKILL 本体の実装(別途作成済みのものを登録して使う)、AI の作業ディレクトリとその中のナレッジの置き場所の変更
  (作業ディレクトリは質問ごとに QA システムが用意し、ナレッジはその中の `knowledge` に置く)
- **画面ごとの spec(本 spec の規則を前提に、画面の表示と操作を定める)**:
  - `login-view`: ログイン画面
  - `account-view`: アカウント画面(パスワード変更)
  - `chat-view`: チャット画面
  - `knowledge-view`: ナレッジ画面(ナレッジブラウザ・根拠ファイル・原本 Excel の表示)
  - `admin-view`: 管理画面(アカウント / 設定 / AGENTS.md / SKILL / 監査ログ・システム情報)
- **Adjacent expectations**: Codex CLI がサーバにインストール済みであること。Ollama/LiteLLM が OpenAI 互換 API
  (Codex 用に `/v1/responses`、direct 方式・要約用に `/v1/chat/completions`、`/v1/embeddings`)を提供すること

## Requirements

### Requirement 1: 認証とアクセス制御
**Objective:** As a 利用者, I want ID とパスワードでログインしたい, so that 自分の会話履歴だけを安全に利用できる

#### Acceptance Criteria
1. When 有効なユーザ名とパスワードでログインした, the QA システム shall 認証 Cookie(HttpOnly)を発行する
2. If ユーザ名またはパスワードが誤っている, then the QA システム shall ログインを拒否し、どちらが誤りかを区別しないエラーを返す
3. If 未ログイン状態で保護された API にアクセスした, then the QA システム shall 401 を返す
4. When ログアウトを実行した, the QA システム shall 認証 Cookie を無効化する
5. If 無効化(停止)されたアカウントでログインまたは API 呼び出しを行った, then the QA システム shall アクセスを拒否する
6. When ログイン済みユーザが正しい現在のパスワードと規則を満たす新しいパスワードで変更を要求した, the QA システム shall パスワードを変更する
7. If 短時間にログイン失敗が設定回数を超えた, then the QA システム shall 一定時間ログイン試行を制限する
8. The QA システム shall パスワードを bcrypt でハッシュ化して保存し、平文で保存しない

### Requirement 2: アカウント管理の規則
**Objective:** As a 管理者, I want アカウントを追加・削除・権限変更したい, so that サーバにログインせずに利用者を管理できる

#### Acceptance Criteria
1. When 管理者がユーザ名・表示名・パスワード・ロールを指定して追加した, the QA システム shall アカウントを作成する
2. If 既存と重複するユーザ名で追加しようとした, then the QA システム shall 作成を拒否する
3. When 管理者がアカウントを削除した, the QA システム shall そのアカウントと会話履歴・一時ファイルを削除する
4. When 管理者がロール(admin / user)や有効状態を変更した, the QA システム shall 次回以降の要求から新しい権限を適用する
5. When 管理者が他ユーザのパスワードをリセットした, the QA システム shall 新しいパスワードを設定する
6. If 管理者が自分自身の削除・降格・停止、または最後の管理者を失う操作を行おうとした, then the QA システム shall 操作を拒否する
7. If 一般ユーザが管理 API にアクセスした, then the QA システム shall 403 を返す
8. Where 初回起動で管理者が存在しない, the QA システム shall 環境変数で指定された初期管理者アカウントを作成する

### Requirement 3: セッションと会話履歴の保存
**Objective:** As a 利用者, I want 会話をセッションごとに分けて保存したい, so that 過去の質問と回答を話題別に見返せる

#### Acceptance Criteria
1. The QA システム shall ログインユーザ自身のセッションだけを、更新日時の新しい順に提供する
2. When 新しいセッションで最初の質問を送信した, the QA システム shall 質問文の先頭からセッションタイトルを自動設定する
3. The QA システム shall セッションのメッセージを時系列順に提供する
4. When 利用者がセッション名を変更または削除した, the QA システム shall 変更を保存する
5. If 他ユーザのセッション ID を指定してアクセスした, then the QA システム shall 404 を返し内容を開示しない
6. The QA システム shall 会話履歴をサーバ側(SQLite)に永続化し、再ログイン後も提供する

### Requirement 4: 履歴を踏まえた質問応答
**Objective:** As a 利用者, I want 前の会話を踏まえて続けて質問したい, so that 毎回前提を説明しなくてよい

#### Acceptance Criteria
1. When 利用者が質問を送信した, the QA システム shall 同一セッションの会話履歴をコンテキストとして AI に渡して回答を生成する
2. While 同一セッションで回答を生成中, the QA システム shall 同じセッションへの新たな質問を受け付けない
3. When 回答生成が完了した, the QA システム shall 回答をメッセージとして保存する
4. If AI 実行がエラーまたはタイムアウトした, then the QA システム shall エラー状態のメッセージとして保存し、エラーを通知する
5. The QA システム shall 他セッション・他ユーザの会話内容をコンテキストに含めない
6. While 回答を生成中, the QA システム shall 処理の進捗(順番待ちを含む)を通知する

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
2. If 質問が管理者設定の禁止パターン(正規表現)に一致した, then the QA システム shall AI を呼び出さず、遮断メッセージを遮断状態の回答として保存する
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
6. The QA システム shall ソフト全体(全アカウント合計)の LLM 同時実行数を設定値以下に制限し、超過分を順番待ちにする
7. Where エージェント方式が「direct」に設定されている, the QA システム shall Codex を使わず OpenAI 互換 chat API を直接呼び出す

### Requirement 8: 画面共通の枠とアクセス制御
**Objective:** As a 利用者, I want どの画面からでも同じ操作で画面を切り替えたい, so that 迷わずに使える

#### Acceptance Criteria
1. While ログイン済み, the QA システム shall 全画面の上部に、管理者が設定したタイトル、チャット・ナレッジへの切替、表示名(アカウント画面への入口)、ログアウトを表示する
2. Where ログインユーザが管理者である, the QA システム shall 画面上部に管理画面への切替を表示する
3. If 未ログイン状態でログイン画面以外を開いた, then the QA システム shall 開こうとした画面を保持したままログイン画面へ移動する
4. If 一般ユーザが管理画面を開こうとした, then the QA システム shall 管理画面を表示しない
5. When 利用者がログアウトを押した, the QA システム shall ログイン画面へ移動する
6. If 操作中に認証が切れた(API が 401 を返した), then the QA システム shall ログイン状態を破棄しログイン画面へ移動する
7. The QA システム shall 全画面の色・文字・余白・角丸・影・部品の見た目を、プロジェクト直下の `DESIGN.md` に定めたデザイントークンと規則に従って表示する
8. The QA システム shall アイコンを絵文字ではなく、無料・商用利用可のライセンスの線のアイコン(SVG)で表示し、アイコンだけの操作には読み上げ用の名前を付ける
9. The QA システム shall 画面上部の左端にブランドの印(ワインレッドの角丸四角に頭文字)とタイトルを表示し、ブラウザのタブにも同じ印を表示する
10. The QA システム shall キーボード操作中のフォーカス位置を常に見えるようにし、`prefers-reduced-motion` が指定された環境では装飾的な動きを止める

### Requirement 9: Markdown の表示
**Objective:** As a 利用者, I want 回答やナレッジを見やすく表示したい, so that 表・図・画像を含む内容を理解しやすい

**対象範囲:** Markdown を表示するすべての画面(チャットの回答、ナレッジ画面の Markdown ファイル)。

#### Acceptance Criteria
1. The QA システム shall Markdown(見出し・表・リスト・コードブロック・リンク)をレンダリングして表示する
2. When Markdown に mermaid コードブロックが含まれる, the QA システム shall 図としてレンダリングする
3. When Markdown に画像(Markdown 画像記法)が含まれる, the QA システム shall 画像を表示する
4. The QA システム shall レンダリング結果をサニタイズし、スクリプト実行を防止する
5. If mermaid の構文が不正, then the QA システム shall 元のコードを表示しエラーで画面を壊さない
6. When Markdown にナレッジファイルへのリンク(要件 12 でリンク化した根拠、またはナレッジ画面で表示中の Markdown からの相対リンク)が含まれる, the QA システム shall ナレッジ画面でそのファイルを開くリンクとして表示する(`#章` が付いていれば章の指定も引き継ぐ)
7. When Markdown に外部 URL(http / https)へのリンクが含まれる, the QA システム shall 別タブで開くリンクとして表示する
8. When Markdown のコードブロックに対応する言語名(要件 19 のコード形式に加え bash / shell・javascript・python・xml)が付いている, the QA システム shall 要件 19 と同じ配色で色分けして表示する(チャットの回答を含む)
9. If コードブロックの言語名が無い・対応外、または色分けに失敗した, then the QA システム shall 色分けせずにコードをそのまま表示する(mermaid と経路・確認のブロックは従来どおり扱う)

### Requirement 10: ファイル添付と生成ファイル
**Objective:** As a 利用者, I want ファイルを添付して質問し、AI が作成したファイルを受け取りたい, so that 資料を元にした作業ができる

#### Acceptance Criteria
1. When 利用者が添付したファイルとともに質問を送信した, the QA システム shall ファイルを保存し AI が参照できるようにして回答を生成する
2. If 添付ファイルが設定の最大サイズまたは許可拡張子に違反する, then the QA システム shall アップロードを拒否する
3. When AI が出力ディレクトリにファイルを作成した, the QA システム shall そのファイルを回答に紐付けてダウンロード可能にする
4. If ファイルの所有者以外がダウンロードしようとした, then the QA システム shall 404 を返す
5. The QA システム shall 添付ファイル・生成ファイルを一時ファイルとして扱い、有効期限(作成日時 + 設定日数)を記録する

### Requirement 11: 一時ファイルの期限削除
**Objective:** As a 管理者, I want 一時ファイルが一定日数で自動削除されるようにしたい, so that サーバのディスクと情報漏えいリスクを抑えられる

#### Acceptance Criteria
1. When 定期クリーンアップが実行された, the QA システム shall 有効期限を過ぎたファイルをディスクと DB から削除する
2. The QA システム shall 起動時および設定間隔ごとにクリーンアップを実行する
3. If 期限切れのファイルにアクセスした, then the QA システム shall 404 を返す
4. When 管理者が保持日数を変更した, the QA システム shall 変更後に作成されるファイルに新しい保持日数を適用する

### Requirement 12: 根拠のリンク化と原本 Excel の対応付け
**Objective:** As a 利用者, I want 回答の根拠ファイルと原本 Excel を辿りたい, so that 回答の正しさを検証できる

#### Acceptance Criteria
1. When 回答に、AI の作業ディレクトリからの相対パスで書かれた Markdown リンク(例 `[運用手順](knowledge/system1/運用手順.md)`、`#章` 付き、画像記法を含む)でナレッジ配下のファイルが示される, the QA システム shall ナレッジ画面でそのファイルを開くリンクとして表示し、回答の根拠一覧として保存する
2. If リンクのパスが存在しない、または作業ディレクトリ内のナレッジの外(`../` などで外に出る場合を含む)を指す, then the QA システム shall リンク化せず、リンクの表示名を本文として残す
3. The QA システム shall 根拠ファイルに対応する原本 Excel を、フロントマターの指定(`original` / `source_excel` / `source`)、原本ディレクトリ内の同一相対パス、同名ファイルの順に探して対応付ける
4. Where 根拠ファイルのフロントマターに `sheet`(1 始まりのシート番号またはシート名)がある, the QA システム shall 原本 Excel の対応シートとして提供する
5. The QA システム shall 既定の AGENTS.md とサンプルの SKILL で、根拠を作業ディレクトリからの相対パスによる Markdown リンクで書くよう AI に指示し、作業ディレクトリ内でのナレッジの置き場所(`knowledge/`)を示す
6. The QA システム shall リンクのパスに含まれるパーセントエンコード(`%20` など)と `<…>` で囲んだリンク先を、エンコードしない表記と同じパスとして扱う
7. Where 回答中の根拠が `knowledge://<ナレッジ内の相対パス>`、ナレッジディレクトリの絶対パス、または Markdown リンクでないパスの表記で書かれている, the QA システム shall これまでの回答・保存済みの AGENTS.md との互換のため、要件 12.1・12.2 と同じ規則でリンク化する

### Requirement 13: ナレッジ・原本の提供
**Objective:** As a 利用者, I want ナレッジと原本の中身を取得したい, so that 画面で資料を確認できる

#### Acceptance Criteria
1. The QA システム shall ナレッジディレクトリ配下のディレクトリとファイルを、隠しファイルを除いて提供する
2. The QA システム shall ファイルの種類(Markdown・テキスト・HTML・画像・Excel・Word・PowerPoint・その他)を判定し、種類に応じた表示用データを提供する(テキストは要件 19 の表示形式を付ける)
3. The QA システム shall Excel(.xlsx / .xlsm)をシートごとの表データ(参照専用)として提供し、表示上限を超える部分は省略した旨とともに提供する
4. The QA システム shall ナレッジ・原本ファイルの元データを、ログイン済み利用者にのみダウンロード可能にする

### Requirement 14: 管理設定の検証と反映
**Objective:** As a 管理者, I want 各種設定・AGENTS.md・SKILL を安全に変更したい, so that 運用をサーバ操作なしで調整できる

#### Acceptance Criteria
1. When 管理者が設定(接続先・デフォルトモデル・選択可能モデル・同時接続数・タイムアウト・圧縮閾値・ガードレール・ファイル保持日数 など)を保存した, the QA システム shall 値を検証して保存し即時反映する
2. If 設定値が不正(範囲外・形式不正), then the QA システム shall 保存を拒否し、不正な項目を特定できるエラーを返す
3. When 管理者が AGENTS.md を保存した, the QA システム shall 内容を保存しエージェントワークスペースへ反映する
4. When 管理者が SKILL を作成・ファイル編集・削除した, the QA システム shall Copilot 互換構成で保存し同期する
5. If SKILL 名やファイルパスが規則(英小文字・数字・ハイフン、相対パス)に違反する, then the QA システム shall 保存を拒否する
6. The QA システム shall API キーなどの秘密値を平文で返さず、未変更で保存した場合は既存の値を保持する
7. When 管理者が接続テストを要求した, the QA システム shall LLM / Embedding / 要約モデルへの疎通結果を返す
8. The QA システム shall Wire API を接続先種別から決定し(Codex の対応上 `responses`)、同時接続数を 1〜64、タイムアウトを 10〜3600 秒の範囲で受け付ける
9. When 管理者が接続先のモデル一覧を要求した, the QA システム shall 保存済みの AI 接続先(ベース URL・API キー)の OpenAI 互換 API(`GET <ベース URL>/models`)から取得したモデル ID を、空と重複を除いて名前順に返す
10. If 接続先からモデル一覧を取得できない(接続できない・時間切れ・HTTP エラー・応答の形式が不正), then the QA システム shall 取得できなかったことと理由を返し、設定は変更しない
11. When 管理者が AGENTS.md の自動生成を要求した, the QA システム shall 既定の AGENTS.md と同じ構成(守るルール・回答の書き方・ファイルの扱い・経路と確認の書き方)に、登録されたナレッジ、AI に渡せるスキル(名前・説明・参照するナレッジ)、案内できるシステム(`app.systems`)を当てはめた内容を返し、保存はしない(AI は使わない)
12. The QA システム shall 自動生成した AGENTS.md で、ナレッジの場所を `{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_ROOT}}`、ナレッジの一覧を `{{KNOWLEDGE_LIST}}`、案内できるシステムを `{{SYSTEMS}}`、出力先を `{{OUTPUT_DIR}}` のプレースホルダで書き、設定されていない番号を含めない(そのまま保存でき、後でナレッジやシステムを変えても実行時の置き換えで追随する)。設定されていない番号のあるスキル(要件 22.10)は含めない

### Requirement 15: セキュリティ
**Objective:** As a 運用者, I want サーバ上の不要なファイルがウェブから見えないようにしたい, so that 情報漏えいを防げる

#### Acceptance Criteria
1. If ナレッジ API に `..`、絶対パス、隠しファイル、シンボリックリンク経由でルート外を指すパスが指定された, then the QA システム shall 400 または 404 を返し内容を返さない
2. The QA システム shall ナレッジディレクトリの親、プロジェクトディレクトリ、データディレクトリの内容をウェブから参照可能にしない
3. The QA システム shall 状態変更 API に CSRF 対策(Double Submit Cookie)を適用する
4. The QA システム shall セキュリティヘッダ(CSP、X-Content-Type-Options など)を付与する
5. The QA システム shall ナレッジディレクトリ・原本ディレクトリを環境変数でのみ設定可能とし、管理画面から変更させない
6. The QA システム shall Excel 内の画像を、ナレッジ・原本ファイルと同じ権限(ログイン済み利用者)でのみ取得可能にする

### Requirement 16: 品質とライセンス
**Objective:** As a 開発者, I want テストとライセンス確認を自動化したい, so that 品質と商用利用可否を担保できる

#### Acceptance Criteria
1. The QA システム shall フロントエンド(Angular 標準のテストランナー)、バックエンド(jest)のユニットテストと Playwright による E2E テストを持つ
2. The QA システム shall ユニットテストでカバレッジ 100% を目標とし、未達箇所の理由をテスト仕様書に記載する
3. The QA システム shall 無料かつ商用利用可能なライセンスのライブラリのみを使用し、確認スクリプトを提供する

### Requirement 17: モデル選択の規則
**Objective:** As a 管理者, I want 利用者が選べるモデルを管理したい, so that 用途に応じたモデルを安全に使い分けさせられる

#### Acceptance Criteria
1. The QA システム shall 利用者が選べるモデルを「デフォルトモデル + 管理者が設定した選択可能モデル」とし、ログイン済み利用者に提供する
2. When 利用者がセッションのモデルを指定した, the QA システム shall その指定をセッションに保存し、以後そのセッションの質問に使用する
3. The QA システム shall 回答ごとに使用したモデルを記録する
4. If 選択可能モデル以外のモデルが指定された, then the QA システム shall 400 を返し保存しない
5. If セッションのモデルが管理者により選択可能モデルから外された, then the QA システム shall デフォルトモデルで回答する

### Requirement 18: 選択経路と問い返し
**Objective:** As a 利用者, I want どのシステム・環境・エージェントを選んで答えたのかを知り、決めきれないときは確かめてほしい, so that 回答の出どころを信頼でき、見当違いの答えを避けられる

#### Acceptance Criteria
1. When AI が回答を生成した, the QA システム shall 回答に、選んだシステム・環境・エージェント(SKILL)と選んだ理由からなる「経路」(0〜3 件)を付けて保存する
2. The QA システム shall 経路のエージェントを登録済みの SKILL 名と、システムを管理設定「案内できるシステム」と照合し、一致しない経路は保存しない
3. If AI の出力に経路が含まれない、または形式が不正, then the QA システム shall 経路なしで回答を保存し、回答自体はエラーにしない
4. If AI が対象のシステムや環境を決めきれない, then the QA システム shall 回答の代わりに、問い・迷った理由・選択肢(2〜4 件)からなる「確認」を保存する
5. When 利用者が確認の選択肢を選んだ, the QA システム shall 選択肢の文言を同じセッションの次の質問として扱う
6. While 回答を生成中, the QA システム shall 経路が決まった時点でその経路を進捗として通知する(途中で取得できない場合は回答の完了時に通知する)
7. The QA システム shall 経路・理由・確認の文言を長さを制限したテキストとして扱い、HTML として解釈しない
8. The QA システム shall 管理設定「案内できるシステム」(表示名の一覧、0〜20 件)を、ログイン済みの利用者に画面設定として提供する

### Requirement 19: テキストファイルの表示形式
**Objective:** As a 利用者, I want ソースコードや設定ファイル・表形式のテキストを種類に合った形で見たい, so that 資料を読み違えずに確認できる

**表示形式:** コード形式(C・Makefile・TypeScript・YAML・JSON・SQL・XML)、表形式(CSV・TSV)、プレーンテキスト、Markdown、HTML。

#### Acceptance Criteria
1. The QA システム shall テキストファイルの表示形式を次の既定で判定する: C(`.c` / `.h`)、Makefile(ファイル名 `Makefile` / `makefile` / `GNUmakefile`、拡張子 `.mk`)、TypeScript(`.ts` / `.tsx` / `.mts` / `.cts`)、YAML(`.yaml` / `.yml`)、JSON(`.json`)、SQL(`.sql`)、XML(`.xml`)、CSV(`.csv`)、TSV(`.tsv`)、プレーンテキスト(`.txt` / `.log`)、HTML(`.html` / `.htm`)
2. The QA システム shall 管理設定「表示形式の規則」として、拡張子・ファイル名・ナレッジ内のディレクトリ(配下のファイルすべて)のいずれかを条件に表示形式を指定でき、規則を既定の判定より優先して適用する
3. When 複数の規則がファイルに一致する, the QA システム shall 設定された順に評価し、最初に一致した規則の表示形式を使う
4. If 既定の判定にも規則にも一致しないファイル(独自の拡張子・拡張子なしを含む)が、テキストとして読める(先頭部分が UTF-8 として正しく NUL 文字を含まない), then the QA システム shall プレーンテキストとして提供し、読めない場合は「その他」とする
5. The QA システム shall 表示形式の規則を 100 件まで受け付け、表示形式は上記の一覧(HTML を含む)から、ディレクトリはナレッジ内の相対パス(`..`・絶対パスを含まない)に限り、違反する設定は保存しない
6. The QA システム shall 表示形式の規則を、ナレッジのツリー・ファイルの表示・根拠の判定のすべてで同じように適用する
7. The QA システム shall ファイルの種類・表示形式とプレビューできるか(Word・PowerPoint・Excel の形式)を、画面に表示するファイル名(シンボリックリンクの場合はリンクの名前)の拡張子・ファイル名で判定し、内容による判定は 19.4 の場合に限る

### Requirement 20: HTML・Word・PowerPoint の提供
**Objective:** As a 利用者, I want ナレッジに置かれた HTML・Word・PowerPoint の資料を、ファイルを開くアプリなしで確認したい, so that 形式を問わず資料を参照できる

**対象外:** 旧形式(`.doc` / `.ppt`)の表示、Word・PowerPoint の編集、マクロ・埋め込みオブジェクトの実行、AI によるナレッジ検索での Word・PowerPoint の中身の読み取り。

#### Acceptance Criteria
1. The QA システム shall HTML ファイルを、スクリプト・フォーム送信・外部サイトへの通信を止めた状態で表示できる形で提供し、同じ HTML からの相対パスで参照された画像・スタイルシート・フォント(ナレッジ・原本ディレクトリ内に限る)を読み込めるようにする
2. The QA システム shall HTML の表示で、アプリの画面・ログイン情報(Cookie)に HTML の内容から触れられないようにする
3. The QA システム shall Word(`.docx`)と PowerPoint(`.pptx`)を種類として判定し、ログイン済みの利用者に表示用の元データを提供する
4. The QA システム shall Word・PowerPoint の表示で、文書内の外部の画像・メディアを読み込まず、リンクは http / https のものだけを新しいタブで開けるようにする
5. If Word・PowerPoint のファイルが表示の上限(ファイルサイズ・展開後のサイズ)を超える、または壊れていて読めない, then the QA システム shall 画面を壊さずに表示できない旨を示し、ダウンロードを案内する
6. The QA システム shall Word・PowerPoint の表示に使うライブラリを、画面の初期表示では読み込まず、これらのファイルを開いたときに読み込む

### Requirement 21: ナレッジの検索
**Objective:** As a 利用者, I want ナレッジをファイル名や本文の文字列・正規表現で検索したい, so that AI を介さずに目的の資料と該当箇所を素早く見つけられる

**対象:** ナレッジディレクトリ配下のファイル(隠しファイル・隠しディレクトリを除く、ツリーと同じ範囲)。原本ディレクトリは対象外。
**全文検索の対象:** 要件 13.2 の種類(表示形式の規則・内容による判定を含む)が Markdown・テキスト・HTML のファイル。画像・Excel・Word・PowerPoint・その他(バイナリ)は対象外とする。

#### Acceptance Criteria
1. The QA システム shall ログイン済みの利用者に、ファイル名検索と全文検索を提供する
2. When ファイル名検索を要求された, the QA システム shall ファイル名(ディレクトリを含まない名前)が検索語に一致するファイルを、パス・種類・表示形式とともに返す
3. When 全文検索を要求された, the QA システム shall 全文検索の対象のファイルを UTF-8 として読み、検索語に一致した行ごとに、ファイルのパス・行番号・行の内容・行内の一致位置を返す(長い行は一致箇所の周辺に切り詰める)
4. The QA システム shall 検索語の照合方法として、文字列の部分一致(既定)と正規表現(JavaScript の正規表現の書き方)を選べるようにし、どちらも英字の大文字・小文字を区別するかを選べるようにする(既定は区別しない)
5. Where ディレクトリの絞り込みが指定された, the QA システム shall ファイルの上位ディレクトリのいずれか(ナレッジ内の相対パス。例 `system1`、`system1/本番`)が条件に一致するファイルだけを検索の対象とし、条件は文字列の部分一致または正規表現で指定できるようにする
6. If 正規表現が書き方の誤りで解釈できない、または検索語・条件が長さの上限を超える, then the QA システム shall 検索を行わず、誤りの箇所(検索語かディレクトリの条件か)と理由を返す
7. The QA システム shall 1 回の検索で返す件数(ファイル数・1 ファイルあたりの一致行数・全体の一致行数)と処理時間に上限を設け、上限に達した場合は打ち切った旨と途中までの結果を返す
8. The QA システム shall 全文検索で、サイズの上限を超えるファイルを読まずに対象外とし、対象外としたファイルの数を返す
9. The QA システム shall 正規表現による検索が長引いても、チャット・画面表示など他の処理を止めないようにし、同時に実行できる検索の数と、1 人の利用者が実行できる検索の数・回数を制限する
10. The QA システム shall 検索結果をファイルのパス順に返し、行の内容をテキストとして扱い HTML として解釈しない

### Requirement 22: 複数のナレッジディレクトリ
**Objective:** As a 管理者, I want システムごとに分かれた複数のナレッジディレクトリを番号付きの環境変数で登録し、AGENTS.md・スキルからその変数で参照したい, so that システムごとのナレッジ検索スキルが、それぞれのナレッジだけを調べて回答できる

**用語:** 「ナレッジ」は、番号と名前を付けて登録した 1 つのナレッジディレクトリを指す。番号は 1 以上の整数(先頭に 0 を付けない、99 まで)、名前は英小文字・数字・ハイフンからなり、64 文字以内とする。
**従来の指定:** ナレッジディレクトリを番号なしで 1 つだけ指定する従来の方法(`KNOWLEDGE_DIR` / `ORIGINALS_DIR`)も引き続き使える。この場合は番号 1 のナレッジが 1 つだけ登録されているものとして扱い(名前は不要)、作業ディレクトリ内の置き場所・根拠リンク・保存済みの回答はこれまでどおりとする。

#### Acceptance Criteria
1. The QA システム shall ナレッジを、番号付きの環境変数 `KNOWLEDGE_DIR<番号>`(ナレッジディレクトリ)と `KNOWLEDGE_NAME<番号>`(名前)の組で複数指定できるようにし、番号の小さい順を登録順とする(画面からは変更できない。要件 15.5)。番号は連続していなくてよい
2. If `KNOWLEDGE_DIR<番号>` に対応する `KNOWLEDGE_NAME<番号>` がない、`KNOWLEDGE_NAME<番号>` に対応する `KNOWLEDGE_DIR<番号>` がない、名前が規則に違反する・重複する、番号が規則に違反する、または番号付きの指定と従来の指定が両方ある, then the QA システム shall 起動せず、誤りの内容(変数名)を示すエラーを出力する
3. The QA システム shall 原本ディレクトリを `ORIGINALS_DIR<番号>` で指定できるようにし、原本ディレクトリのないナレッジも認める。対応する `KNOWLEDGE_DIR<番号>` のない原本ディレクトリが指定された場合は起動しない
4. The QA システム shall AI の作業ディレクトリで、各ナレッジを `knowledge/<名前>/` に置く(従来の指定では `knowledge/`)
5. The QA システム shall ナレッジ・原本の提供(要件 13)と検索(要件 21)を、指定されたナレッジの中で行い、登録されていないナレッジの指定は「見つからない」として扱う。検索のナレッジの指定は名前だけを受け付ける
6. When 回答に `knowledge/<名前>/<ナレッジ内の相対パス>` を指すリンク(要件 12.1・12.7 の表記を含む)がある, the QA システム shall そのナレッジのファイルとしてリンク化し、根拠一覧に保存する。登録されていない名前は要件 12.2 と同じくリンク化しない
7. The QA システム shall 根拠ファイルに対応する原本 Excel(要件 12.3)を、根拠ファイルと同じ名前のナレッジの原本ディレクトリの中から探す
8. The QA システム shall AGENTS.md と SKILL のファイルの中の `{{KNOWLEDGE_DIR<番号>}}` を、その番号のナレッジの作業ディレクトリ内の場所(例 `knowledge/system1/`。従来の指定では `knowledge/`)に置き換える。番号のない `{{KNOWLEDGE_DIR}}` は `{{KNOWLEDGE_DIR1}}` と同じに扱う。すべてのナレッジの場所(`knowledge/`)を指す `{{KNOWLEDGE_ROOT}}` も用意する。AGENTS.md とスキルで同じ値に置き換え、サンプルスキルは `{{KNOWLEDGE_ROOT}}` ですべてのナレッジを調べる
9. If 管理者が保存しようとした AGENTS.md・SKILL のファイルに、設定されていない番号の `{{KNOWLEDGE_DIR<番号>}}` がある, then the QA システム shall 保存せず、設定されていない環境変数の名前を示すエラーを返す
10. If 保存済みの AGENTS.md・SKILL のファイルに、設定されていない番号の `{{KNOWLEDGE_DIR<番号>}}` がある(環境変数からナレッジを外した場合など), then the QA システム shall そのスキルを AI に渡さず、AGENTS.md の場合は質問への回答を、設定されていない環境変数の名前を示すエラーにする。管理者には、どのスキル・AGENTS.md が、どの変数のために使えないかを管理画面と起動時のログで示す
11. The QA システム shall AGENTS.md に、登録されたナレッジの一覧(名前・作業ディレクトリ内の場所・プレースホルダ・それを参照するスキル)を埋め込めるプレースホルダ `{{KNOWLEDGE_LIST}}` を用意し、既定の AGENTS.md で、スキルが参照するナレッジの外を調べないよう AI に指示する。参照するスキルは、スキルのファイルに書かれた `{{KNOWLEDGE_DIR<番号>}}` から決める(`{{KNOWLEDGE_ROOT}}` はすべてのナレッジを参照する)
12. The QA システム shall 管理者に、登録されたナレッジごとの番号・環境変数の名前と値(`KNOWLEDGE_NAME<番号>`・`KNOWLEDGE_DIR<番号>`・`ORIGINALS_DIR<番号>`)・プレースホルダと置き換え後の値を提供する

## 旧番号との対応
画面ごとの spec へ分割する前の番号(テスト名・テスト仕様書で使用)との対応。「→ 画面 spec」は移した先を示す。

| 旧 | 新(本 spec) | 画面 spec へ移した部分 |
|---|---|---|
| 1.1〜1.8 | 1.1〜1.8 | 1.1 遷移・1.2 表示 → login-view、1.6 入力 → account-view |
| 1.3(画面)・1.4(遷移) | 8.3、8.5 | — |
| 2.1〜2.8 | 2.1〜2.8 | 画面操作 → admin-view 1 |
| 2.7(画面) | 8.4 | — |
| 3.1、3.3〜3.7 | 3.1〜3.6 | 表示・操作 → chat-view 1 |
| 3.2 | — | chat-view 1.2 |
| 4.1〜4.5 | 4.1〜4.6 | 表示 → chat-view 2 |
| 5.1〜5.6 | 5.1〜5.6 | — |
| 6.1〜6.7 | 6.1〜6.7 | 遮断表示 → chat-view 2.4 |
| 7.1〜7.7 | 7.1〜7.7 | 順番待ち表示 → chat-view 2.2 |
| 8.1〜8.5 | 9.1〜9.5 | — |
| 8.6 | — | chat-view 3 |
| 9.1〜9.5 | 10.1〜10.5 | 添付・ダウンロード表示 → chat-view 4 |
| 10.1〜10.4 | 11.1〜11.4 | 期限切れ表示 → chat-view 4.4、保持日数入力 → admin-view 2 |
| 11.1、11.3、11.4 | 12.1〜12.4 | 根拠一覧・原本リンク表示 → chat-view 5、内容表示 → knowledge-view |
| 11.2、12.1〜12.6 | 13.1〜13.4 | 表示 → knowledge-view 1・2 |
| 13.1〜13.8 | 14.1〜14.8 | 画面操作 → admin-view 2〜4 |
| 14.1〜14.5 | 15.1〜15.5 | — |
| 15.1〜15.3 | 16.1〜16.3 | — |
| 16.1〜16.5 | 17.1〜17.5 | 選択・表示 → chat-view 6 |
| 17(案)1〜7 | 15.6(画像の権限) | knowledge-view 3 |
| 18(案)1〜9 | 9.6(根拠リンクの章) | knowledge-view 4 |
| —(新規) | 8.7〜8.10(DESIGN.md の反映)、18(選択経路と問い返し) | 表示 → chat-view 2.7・7・8、設定 → admin-view 2.10 |
