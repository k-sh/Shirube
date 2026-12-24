# Implementation Plan

> 前提: `knowledge-qa-system` のタスク 10.3(案内できるシステムの設定と検証)、17.1(接続先のモデル一覧の API)。

- [x] 1. 既存の管理画面(spec 分割前に実装済み)
- [x] 1.1 アカウントタブ(追加・一覧・ロール / 有効状態の変更・パスワード再設定・削除、自分の行の保護、エラー表示)
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8_
- [x] 1.2 設定タブ(区分ごとの表示、保存・検証エラー、接続先種別の自動入力、モデル・同時接続数・タイムアウト、1 行 1 件、API キーの伏せ字、接続テスト、モック方式)
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9_
- [x] 1.3 AGENTS.md タブと SKILL タブ
  - _Requirements: 3.1, 3.2, 3.3, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
- [x] 1.4 監査ログ・システム情報タブと期限切れファイルの即時削除
  - _Requirements: 5.1, 5.2, 5.3_
- [x] 1.5 DESIGN.md に合わせた管理画面の見た目(下線タブ・カード・2 列の並び・下端の保存の帯・表)
  - _Requirements: 2.1, 2.2_

- [x] 2. 案内できるシステム
- [x] 2.1 設定タブの「画面」に「案内できるシステム」を 1 行 1 件で入力できるようにする
  - 入力した行が空行を除いて設定に保存され、再表示で 1 行 1 件に戻る。上限違反は保存されず不正な項目がエラーで示される。単体テストが通る
  - _Requirements: 2.10_
- [x] 2.2 案内できるシステムの E2E を追加する
  - 管理画面で保存した一覧が、ログイン済みのアプリ設定に反映されることを確認でき、既存の E2E がすべて通る
  - _Requirements: 2.10_

- [x] 3. 表示形式の規則
- [x] 3.1 設定タブの「画面」に「表示形式の規則」の編集欄を追加する
  - 行ごとに条件の種類・値・表示形式を選べ、行の追加・削除・上下の移動(端では無効)ができ、上から評価されることが示される
  - 保存した規則が再表示で同じ順に戻り、検証エラーの項目が該当する行に示される。単体テストが通る
  - _Boundary: FormatRulesComponent, AdminSettingsComponent_
  - _Requirements: 2.11_
- [x] 3.2 表示形式の規則の E2E を追加する
  - 管理画面で保存した規則がナレッジ画面の表示形式に反映されることを確認でき、既存の E2E がすべて通る
  - _Depends: 3.1_
  - _Requirements: 2.11_

- [x] 4. 接続先のモデル一覧からの選択
- [x] 4.1 AI 接続先に、接続先から取得したモデルの一覧から選ぶ欄を追加する
  - 「接続先からモデルを取得」で一覧が表示され、保存済みの接続先から取得することが示される。名前の部分一致で絞り込める
  - 一覧で既定のモデル(1 つ)と選択可能モデル(複数)を選ぶと入力欄に反映され、保存で設定に入る。既定のモデルは選択可能の一覧に重ねて入れない
  - 取得した一覧にない既定・選択可能モデルが「接続先に見つからない」と示される。取得に失敗すると理由が表示され、手入力はそのまま使える
  - 単体テストが通る
  - _Boundary: ProviderModelsComponent, AdminSettingsComponent, AdminService_
  - _Requirements: 2.12, 2.13, 2.14, 2.15, 2.16_
- [x] 4.2 接続先のモデル一覧の E2E を追加する
  - テスト用のモデル一覧を返す口に向けて、一覧から選んで保存したモデルが利用者のモデルの選択肢に反映されることを確認でき、既存の E2E がすべて通る
  - _Depends: 4.1_
  - _Requirements: 2.12, 2.13_
- [x] 4.3 既定のモデルと選択可能モデルの入れ口をモデルの表だけにする
  - 既定のモデルの入力欄と選択可能モデルの 1 行 1 件の欄がなくなり、表に保存済みの既定・選択可能モデルの行が最初から出る。保存で設定に入る
  - モデル名を入力して行を追加でき(選択可能になる)、接続先にない行・未確認の行を削除できる(既定の行は削除できない)
  - 各行に接続先にある・見つからない・未確認のアイコンが出る。接続先に見つからない既定・選択可能モデルがまとめて警告される
  - 単体テストが通り、E2E(表で選んで保存・取得できないときに行を追加して保存)がすべて通る
  - _Depends: 4.2_
  - _Boundary: ProviderModelsComponent, AdminSettingsComponent_
  - _Requirements: 2.5, 2.12, 2.13, 2.14, 2.15, 2.16_

- [x] 5. 複数のナレッジディレクトリ
  > 前提: `knowledge-qa-system` のタスク 18.4(スキルの参照ナレッジ API)・18.5(`/api/config` の `knowledge`、`knowledgeBases`、`setSkillKnowledge`)。
- [x] 5.1 SKILL タブにスキルごとの参照するナレッジを加える
  - 各スキルに「すべてのナレッジ」と登録順の名前の選択欄が出て、選ぶとその場で保存されて完了メッセージが出る。失敗するとエラーが出て選択が元に戻る
  - (参照するナレッジは、のちにファイルの `knowledge/<名前>/` から決める方式に変わった)単体テストが通る
  - _Boundary: AdminSkillsComponent_
  - _Requirements: 4.8, 4.9, 4.10_
- [x] 5.2 (P) AGENTS.md タブとシステム情報をナレッジに対応させる
  - AGENTS.md タブに `{{KNOWLEDGE_LIST}}` の説明が出る。システム情報にナレッジごとの名前・ナレッジディレクトリ・原本ディレクトリ(なければ「なし」)の表が出て、単一構成では名前の列が出ない。単体テストが通る
  - _Boundary: AdminAgentsComponent, AdminAuditComponent_
  - _Requirements: 3.1, 5.1_
- [x] 5.3 複数構成の E2E を追加する
  - `multi` プロジェクトで、スキルの参照するナレッジを選ぶと `GET /api/admin/skills` に反映され、システム情報にナレッジごとのディレクトリが出ることを確認できる。既存の E2E がすべて通る
  - _Depends: 5.1, 5.2_
  - _Requirements: 4.8, 5.1_

- [x] 6. ナレッジを番号付きの環境変数で指定する
  > 前提: `knowledge-qa-system` のタスク 18.7・18.8(番号付きの環境変数、`KnowledgeBaseInfo`、`missingVars`、参照ナレッジの設定の廃止)。
- [x] 6.1 SKILL タブ・AGENTS.md タブをプレースホルダの番号に対応させる
  - AGENTS.md タブと SKILL タブに、プレースホルダ・環境変数・名前・置き換え後の値の表が出る(単一構成では名前の列が出ない)
  - 各スキルに、ファイルに書かれた番号から決まる参照するナレッジが出て、未設定の番号のスキルには警告が出る。AGENTS.md に未設定の番号があれば警告が出る
  - 未設定の番号を含む保存はエラーになり、編集欄の内容が残る。参照するナレッジの選択欄はなくなる。単体テストが通る
  - _Boundary: KnowledgeVarsComponent, AdminSkillsComponent, AdminAgentsComponent, AdminService_
  - _Requirements: 3.1, 3.3, 3.4, 3.5, 4.8, 4.9, 4.10, 4.11_
- [x] 6.2 (P) システム情報にナレッジごとの環境変数の名前と値を出す
  - 番号・名前・ナレッジディレクトリ・原本ディレクトリの各セルに変数名と値が出る。原本がなければ「なし」。単一構成では名前の列が出ず、変数名は番号なし。単体テストが通る
  - _Boundary: AdminAuditComponent_
  - _Requirements: 5.1_
- [x] 6.3 複数構成の E2E を番号付きの指定に合わせる
  - `multi` プロジェクトで、`knowledge/system2/` を書いたスキルの参照するナレッジの表示、ナレッジの場所の表、システム情報の変数名を確認できる。既存の E2E がすべて通る
  - _Depends: 6.1, 6.2_
  - _Requirements: 3.4, 4.8, 4.11, 5.1_

- [x] 7. AGENTS.md の自動生成
  > 前提: `knowledge-qa-system` のタスク 19.1(`GET /api/admin/agents-md/generated`)。
- [x] 7.1 AGENTS.md タブに「設定から自動生成」ボタンを加える
  - 押すと生成した内容が編集欄に入り、案内のメッセージが出る。保存はされない。編集欄が空でなければ確認が出て、取り消すと編集欄は変わらない。失敗するとエラーが出て編集欄は変わらない。単体テストが通る
  - _Boundary: AdminAgentsComponent, AdminService_
  - _Requirements: 3.6, 3.7, 3.8_
- [x] 7.2 E2E を追加する
  - 自動生成した内容が編集欄に入り、保存するまで AGENTS.md が変わらず、保存すると反映されることを確認できる。既存の E2E がすべて通る
  - _Depends: 7.1_
  - _Requirements: 3.6, 3.7_

- [x] 8. フィードバックと改善案
  > 前提: `knowledge-qa-system` のタスク 24.1・24.2(フィードバックの管理 API、改善案の API)。
- [x] 8.1 フィードバックタブを加える
  - 「フィードバック」タブで、一覧(新しい順・50 件ずつ)・絞り込み・詳細(質問・経路・思考の過程・回答・メモ・モデル)・状態の切り替え・削除ができる。単体テストが通る
  - _Boundary: AdminPage, AdminFeedbackComponent, AdminService_
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
- [x] 8.2 改善案の作成と適用を加える
  - 1〜20 件を選んでモデルを選び、改善案を作れる。作成中の表示、要約・除外の件数・変更ごとの差分と理由が出て、確認のうえ適用(新規・更新)できる。失敗はエラーが出る。使ったフィードバックを対応済みにできる。単体テストが通る
  - _Depends: 8.1_
  - _Boundary: AdminFeedbackComponent, DiffViewComponent, AdminService_
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
- [x] 8.3 E2E を追加する
  - チャットで付けたフィードバックが一覧と詳細に出て、モックの改善案を AGENTS.md と references に適用でき、AGENTS.md・SKILL タブに反映され、対応済みにすると未対応の一覧から消えることを確認できる。既存の E2E がすべて通る
  - _Depends: 8.2_
  - _Requirements: 6.1, 6.4, 7.3, 7.4, 7.6_

- [x] 9. 統計タブ
  > 前提: `knowledge-qa-system` のタスク 26.2(`GET /api/admin/stats`)。
- [x] 9.1 統計タブに主な数値と表を加える
  - 「統計」タブで期間を選べ、主な数値(質問・利用者・応答時間・役に立った率・遮断とエラー)、SKILL の表(棒・削除済み・経路なし・0 回)、システム・モデルの表、数え方の注記が出る。空と失敗の表示が出る。単体テストが通る
  - _Boundary: AdminPage, AdminStatsComponent, AdminService_
  - _Requirements: 8.1, 8.2, 8.5, 8.6, 8.7, 8.8_
- [x] 9.2 日ごとの推移のグラフを加える
  - 質問の数(縦棒)・平均応答時間(折れ線。記録のない日は切れる)・評価(上下の縦棒と凡例)が目盛りと日付付きで出て、ポインタとキーボードで日付と値の吹き出しが出て、表でも見られる。色を検証スクリプトで確かめ、DESIGN.md に加える。単体テストが通る
  - _Depends: 9.1_
  - _Boundary: StatsChartComponent, AdminStatsComponent_
  - _Requirements: 8.3, 8.4_
- [x] 9.3 E2E を追加する
  - チャットで質問してフィードバックを付けると、統計タブの質問の数・SKILL の利用回数・評価に反映され、会話を削除しても数が変わらないことを確認できる。既存の E2E がすべて通る
  - _Depends: 9.2_
  - _Requirements: 8.1, 8.2, 8.5_

- [x] 10. AGENT 設定の変更履歴タブ
  > 前提: `knowledge-qa-system` のタスク 27.2(`/api/admin/agent-history`)。
- [x] 10.1 変更履歴タブに版の一覧と差分を加える
  - 「変更履歴」タブで版の一覧(日時・管理者・操作・ファイル数・現在の印・続きの読み込み)が出て、版を選ぶと変わったファイルと直前の版との差分が見られる。説明に 100 個までと出る。単体テストが通る
  - _Boundary: AdminPage, AdminHistoryComponent, AdminService_
  - _Requirements: 9.1, 9.2, 9.6_
- [x] 10.2 版・ファイルを戻せるようにする
  - 確認の後で全体・ファイルを戻せ、完了の表示と一覧の読み直しがある。最新の版・削除されたファイルには戻すボタンが出ない。409・400・失敗のエラーが出る。単体テストが通る
  - _Depends: 10.1_
  - _Boundary: AdminHistoryComponent, AdminService_
  - _Requirements: 9.3, 9.4, 9.5_
- [x] 10.3 E2E を追加する
  - AGENTS.md の保存と SKILL の削除が版として並び、差分を確かめ、ファイルを戻すと AGENTS.md タブに前の内容が出て、全体を戻すと削除した SKILL が戻ることを確認できる。既存の E2E がすべて通る
  - _Depends: 10.2_
  - _Requirements: 9.1, 9.2, 9.3, 9.4_

- [x] 11. ハーネス設計タブ
  > 前提: `knowledge-qa-system` のタスク 27.4(`?path=` で絞った版の一覧)。
- [x] 11.1 AGENTS.md・SKILL・変更履歴・フィードバックをハーネス設計タブにまとめる
  - 上のタブが「アカウント」「設定」「ハーネス設計」「統計」「監査ログ / システム」になり、ハーネス設計タブの中で「AGENTS.md」「SKILL」「変更履歴」「フィードバック・改善案」を切り替えられる。既存の E2E がサブタブの操作に追随して通る。単体テストが通る
  - _Boundary: AdminPage, AdminHarnessComponent, e2e_
  - _Requirements: 10.1_
- [x] 11.2 AGENTS.md・SKILL の編集欄の横にファイルの履歴を加える
  - 開いているファイルを変えた版が編集欄の横(狭い画面では下)に並び、選ぶと差分が出て、確認(保存していない変更の注意を含む)の後でそのファイルを戻せ、編集欄と履歴が読み直される。保存すると履歴が読み直される。409・400 のエラーが出る。単体テストが通る
  - _Depends: 11.1_
  - _Boundary: FileHistoryComponent, AdminAgentsComponent, AdminSkillsComponent, AdminService_
  - _Requirements: 10.2, 10.3, 10.4, 10.5_
- [x] 11.3 E2E を追加する
  - ハーネス設計タブで AGENTS.md を保存すると編集欄の横の履歴に版が出て、差分を確かめ、前の版に戻すと編集欄に前の内容が出ることを確認できる。既存の E2E がすべて通る
  - _Depends: 11.2_
  - _Requirements: 10.1, 10.2, 10.3, 10.4_

- [x] 12. AGENT 設定の画面(ツリー・履歴・編集エリア)
  > 前提: `knowledge-qa-system` のタスク 28。タスク 10・11 の画面(AGENTS.md・SKILL・変更履歴のサブタブ)を置き換える。
- [x] 12.1 構成の選択と、AGENT 設定の画面の配置・ファイルツリー・編集エリアを作る
  - 設定タブで構成を選べる。ハーネス設計タブが「AGENT 設定」「フィードバック・改善案」になり、AGENT 設定に左上のツリー・左下の履歴の場所・右の編集エリアが出る。ツリーのファイルを左クリックすると編集エリアで開き、保存・自動生成・プレースホルダの欄・警告が今までどおり動く。保存していない変更の確認がある。単体テストが通る
  - _Boundary: AdminSettingsComponent, AdminHarnessComponent, AgentConfigComponent, ConfigTreeComponent, ConfigEditorComponent, styles.css_
  - _Requirements: 2.17, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1, 4.3, 4.8, 4.9, 4.10, 4.11, 9.1, 9.2, 9.3, 10.1, 10.2_
- [x] 12.2 右クリックのメニューで SKILL・ファイルの追加・削除・名前の変更をできるようにする
  - 右クリック(メニューキー・Shift+F10)で場所に応じたメニューが出て、新しい SKILL・新しいファイル・名前の変更・削除ができ、ツリーと履歴が読み直される。SKILL.md・指示ファイルにはその操作が出ない。単体テストが通る
  - _Depends: 12.1_
  - _Boundary: ConfigTreeComponent, AgentConfigComponent_
  - _Requirements: 4.2, 4.4, 4.5, 4.6, 4.7, 4.12, 9.4, 9.10_
- [x] 12.3 履歴に版と変わったファイルを出し、編集エリアに差分を出して戻せるようにする
  - 履歴の版を押すと変わったファイルが出て、ファイルを押すと編集エリアに差分が出る(編集欄の内容は保たれる)。ファイル・削除前・全体・SKILL を戻せ、ツリー・編集エリア・履歴が読み直される。409・400 のエラーが出る。改善案のパスが構成のパスで出る。単体テストが通る
  - _Depends: 12.1_
  - _Boundary: ConfigHistoryComponent, ConfigEditorComponent, AgentConfigComponent, AdminFeedbackComponent_
  - _Requirements: 9.5, 9.6, 9.7, 9.8, 9.9, 10.3_
- [x] 12.4 前の画面を除き、E2E とドキュメントを追随させる
  - AGENTS.md・SKILL・変更履歴のコンポーネントが除かれ、E2E で AGENT 設定の画面の操作(開く・保存・右クリックの操作・版の差分・戻す・構成の切り替え)が確かめられ、既存の E2E がすべて通る。管理者ガイド・README・CHANGELOG・DESIGN.md・テスト仕様書が追随する
  - _Depends: 12.2, 12.3_
  - _Boundary: e2e, docs_
  - _Requirements: 9.1, 10.1_

- [x] 13. 試し実行の欄
  > 前提: `knowledge-qa-system` のタスク 29。
- [x] 13.1 AGENT 設定の編集エリアに試し実行の欄を加える
  - 「試し実行」のボタンで欄が開閉し、質問・モデル・システム・「編集中の内容で試す」を選んで実行すると、進捗・経路・思考の過程・回答・使った内容が出る。止める・エラーの表示・別のファイルを開いても結果が残ることが動く。単体テストが通る
  - _Boundary: AgentConfigComponent, ConfigTrialComponent, core/admin.service, styles.css_
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_
- [x] 13.2 E2E とドキュメントを追随させる
  - E2E で編集中の AGENTS.md で試し実行し、保存済みの設定・版・セッションが変わらないことを確かめられ、既存の E2E がすべて通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 13.1_
  - _Boundary: e2e, docs_
  - _Requirements: 11.3, 11.4, 11.5_

- [x] 14. AI に渡る内容のプレビュー
  > 前提: `knowledge-qa-system` のタスク 30。
- [x] 14.1 編集エリアに「編集」/「AI に渡る内容」の切り替えとプレビューを加える
  - 切り替えでプレースホルダを置き換えた姿が読み取り専用で出て、指示ファイルでは渡す / 渡さない SKILL、未設定の番号の警告が出る。編集に戻すと内容が残り、ファイルを開く・差分で編集に戻る。単体テストが通る
  - _Boundary: AgentConfigComponent, ConfigEditorComponent, core/admin.service, styles.css_
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_
- [x] 14.2 E2E とドキュメントを追随させる
  - E2E で保存していない AGENTS.md のプレビューが確かめられ、既存の E2E がすべて通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 14.1_
  - _Boundary: e2e, docs_
  - _Requirements: 12.2, 12.3, 12.4_

- [x] 15. AGENT 設定の点検
  > 前提: `knowledge-qa-system` のタスク 31。
- [x] 15.1 編集エリアの下に点検の欄を加える
  - 開いているファイルの編集中の内容が 400ms 後に点検され、件数・重さの印・行・説明が出る。指摘を押すとその行が選ばれ、プレビューからは編集に戻る。別のファイルで前の指摘が消え、失敗しても保存できる。単体テストが通る
  - _Boundary: AgentConfigComponent, ConfigEditorComponent, core/admin.service, styles.css_
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_
- [x] 15.2 E2E とドキュメントを追随させる
  - E2E で保存していない SKILL.md の点検と行への移動が確かめられ、既存の E2E がすべて通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 15.1_
  - _Boundary: e2e, docs_
  - _Requirements: 13.1, 13.2, 13.3_

- [x] 16. AGENT 設定の版ごとの評価
  > 前提: `knowledge-qa-system` のタスク 32。
- [x] 16.1 統計タブに版ごとの表を加える
  - 版ごとの回答・確認・エラー・時間・評価・役に立った率と前の版との差、削除済み・記録なしの行、注記、空の表示が出る。単体テストが通る
  - _Boundary: AdminStatsComponent, styles.css_
  - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_
- [x] 16.2 E2E とドキュメントを追随させる
  - E2E で質問・評価・保存による版ごとの表の変化が確かめられ、既存の E2E がすべて通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 16.1_
  - _Boundary: e2e, docs_
  - _Requirements: 14.1, 14.2_

- [x] 17. 確認用の質問集
  > 前提: `knowledge-qa-system` のタスク 33。
- [x] 17.1 ハーネス設計タブに確認用の質問集の切り替えと、質問の一覧・入力欄を加える
  - 3 つ目の切り替えで質問の一覧が出て、追加・編集・削除ができる(SKILL の選択・語句の行分け・400 の表示・空の案内)。単体テストが通る
  - _Boundary: AdminHarnessComponent, AdminEvalComponent, core/admin.service, styles.css_
  - _Requirements: 15.1, 15.2, 15.6_
- [x] 17.2 まとめて実行し、経過・結果・過去の実行を表示する
  - 「すべて実行」で経過が更新され、止められ、合否・足りない SKILL・語句・経路・時間・エラー・回答が出る。過去の実行を選べる。単体テストが通る
  - _Depends: 17.1_
  - _Boundary: AdminEvalComponent, styles.css_
  - _Requirements: 15.3, 15.4, 15.5, 15.6_
- [x] 17.3 E2E とドキュメントを追随させる
  - E2E で登録・実行・合否・編集・削除が確かめられ、既存の E2E がすべて通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 17.2_
  - _Boundary: e2e, docs_
  - _Requirements: 15.2, 15.3, 15.4_

- [x] 18. 任意の 2 つの版の比較
  > 前提: `knowledge-qa-system` のタスク 34。
- [x] 18.1 履歴で開いた版と別の版を比べ、変わったファイルと差分を表示する
  - 開いた版の「比べる版」で別の版を選ぶと、変わったファイルの一覧と見出しが切り替わり、ファイルを押すと比べた差分が出て、条件を満たせば開いた版に戻せる。「直前の版」に戻せる。単体テストが通る
  - _Boundary: ConfigHistoryComponent, AgentConfigComponent, ConfigEditorComponent, styles.css_
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_
- [x] 18.2 E2E とドキュメントを追随させる
  - E2E で 2 回保存した AGENTS.md を最初の版と「現在」で比べ、戻せることが確かめられ、既存の E2E がすべて通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 18.1_
  - _Boundary: e2e, docs_
  - _Requirements: 16.1, 16.2, 16.3, 16.4_

- [x] 19. 変更のまとめての保存と版へのメモ
  > 前提: `knowledge-qa-system` のタスク 35。
- [x] 19.1 編集・作成・名前の変更・削除を未保存の変更として溜め、帯からメモを添えてまとめて保存する
  - 編集・新しいファイル・新しい SKILL・名前の変更・削除(SKILL ごとを含む)が API を呼ばずに溜まり、ツリーの印と帯の一覧に出て、差分・元に戻す・削除の取り消し・すべて破棄ができ、「変更を保存」でメモとともに 1 つの版になる。失敗・競合で変更が保たれ、戻すと破棄される。試し実行が未保存の変更を重ねる。単体テストが通る
  - _Boundary: AgentConfigDraftService, ConfigDraftBarComponent, ConfigTreeComponent, AgentConfigComponent, ConfigEditorComponent, ConfigTrialComponent, styles.css_
  - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6_
- [x] 19.2 履歴で版のメモを表示・編集し、統計の版ごとの表に出す
  - 版の項目にメモと `files_changed` の文言が出て、「メモを書く」/「メモを直す」で保存・取り消し・空で消す・失敗の表示ができ、統計の版ごとの表の操作の列にメモが出る。単体テストが通る
  - _Boundary: ConfigHistoryComponent, AgentConfigComponent, AdminStatsComponent, agent-labels, styles.css_
  - _Requirements: 17.7, 17.8, 17.9_
- [x] 19.3 E2E とドキュメントを追随させる
  - 既存の AGENT 設定の E2E が「変更を保存」で通り、新しい E2E で編集・作成・名前の変更・削除がメモ付きの 1 つの版になること・SKILL の名前の変更だけなら「名前を変更」の版になること・メモを直せること・統計にメモが出ることが確かめられる。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 19.1, 19.2_
  - _Boundary: e2e, docs_
  - _Requirements: 17.1, 17.3, 17.4, 17.5, 17.7, 17.8, 17.9_

- [x] 20. 改善案の仮適用
- [x] 20.1 改善案を AGENT 設定の未保存の変更として仮適用し、保存したらフィードバックを対応済みにする
  - 改善案の結果に「修整を仮適用」と「修整を取り入れず対応完了」が並び、カードには差分だけが出る。仮適用すると変更が未保存の変更に加わり、AGENT 設定に切り替わって最初のファイルと一覧が開き、メモが空なら「改善案: <要約>」が入る。保存が成功するとフィードバックが対応済みになり、破棄したらならない。改善案の後に保存済みの内容が変わっていれば仮適用せず、未保存の変更と重なれば確かめる。単体テストが通る
  - _Boundary: AdminFeedbackComponent, AdminHarnessComponent, AgentConfigDraftService, AgentConfigComponent, ConfigDraftBarComponent, styles.css_
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6_
- [x] 20.2 E2E とドキュメントを追随させる
  - E2E で改善案を仮適用して手直しし、メモ付きの 1 つの版として保存するとフィードバックが対応済みになることと、取り入れずに対応完了できることが確かめられ、既存の E2E(改善案の適用を含む)が新しい流れで通る。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 20.1_
  - _Boundary: e2e, docs_
  - _Requirements: 18.1, 18.2, 18.3, 18.4_

- [x] 21. SKILL の zip での取り込みと書き出し
  > 前提: `knowledge-qa-system` のタスク 36。
- [x] 21.1 ファイルツリーのメニューから SKILL を zip で書き出し、zip の SKILL を確かめて未保存の変更に加える
  - 置き場所のメニューに「zip から取り込む」「すべての SKILL を zip で書き出す」、保存済みの SKILL のメニューに「zip で書き出す」が出て、書き出しは未保存の変更を確かめてからダウンロードする。取り込みは SKILL ごとの新規 / 置き換え・ファイル数・取り込まないファイルを確かめてから未保存の変更に加わり(置き換えは編集・削除・追加)、最初の SKILL.md と一覧が開き、メモが空なら「取り込み: …」が入る。失敗はエラーを出し何も加えない。単体テストが通る
  - _Boundary: ConfigTreeComponent, ConfigImportComponent, AgentConfigComponent, AdminService, styles.css_
  - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_
- [x] 21.2 E2E とドキュメントを追随させる
  - E2E で SKILL を書き出した zip を別の名前で取り込んで保存すると 1 つの版になり、既にある SKILL の取り込みが置き換えになり、SKILL.md のない zip がエラーになることが確かめられる。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 21.1_
  - _Boundary: e2e, docs_
  - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5_

- [x] 22. 同時編集の警告
- [x] 22.1 ほかの画面の保存を確かめ、重ならなければ取り込み、重なれば警告する
  - 作業の元の版を保ち、保存はその版を base に送る。30 秒ごとと画面に戻ったときに最新の版を確かめ、未保存の変更がなければ読み直し、重ならなければ取り込み(ほかの画面で追加・削除されたファイルを含む)、重なれば帯に版・人・日時・重なるファイルと「上書きを承知で続ける」を出して保存を止める。ファイルを押すと差分が出る。保存の 409 も同じに確かめる。単体テストが通る
  - _Boundary: AgentConfigDraftService, AgentConfigComponent, ConfigDraftBarComponent, styles.css_
  - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7_
- [x] 22.2 E2E とドキュメントを追随させる
  - E2E で、編集中に同じファイルが API で保存されると警告が出て、承知すると保存でき、別のファイルなら取り込まれて未保存の変更が残ることが確かめられる。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 22.1_
  - _Boundary: e2e, docs_
  - _Requirements: 20.2, 20.3, 20.4, 20.5_

- [ ] 23. 改善案の自動作成
  > 前提: `knowledge-qa-system` のタスク 38。
- [x] 23.1 設定タブの欄と、自動で作った改善案の表・開く・サブタブの数を加える
  - 設定タブに「改善案の自動作成」の欄(チェック・時刻・モデル)が出てほかの設定と一緒に保存される。フィードバック・改善案に自動で作った改善案の表が新しい順に出て(失敗は理由、空なら出さない)、「開く」で手で作ったときと同じ表示(見出しに日時と件数)になり、仮適用・対応完了が使ったフィードバックを対象にする。サブタブに未確認の数が出て、対応完了・保存の後に読み直される。単体テストが通る
  - _Boundary: AdminSettingsComponent, AdminFeedbackComponent, AdminHarnessComponent, AgentConfigComponent, styles.css_
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6_
- [x] 23.2 E2E とドキュメントを追随させる
  - E2E で、設定を保存でき、今すぐの作成の API で作った改善案が表とサブタブの数に出て、開いて対応完了にすると対応済みになることが確かめられる。管理者ガイド・CHANGELOG・テスト仕様書が追随する
  - _Depends: 23.1_
  - _Boundary: e2e, docs_
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5_

- [x] 24. エージェント方式と接続先の組み合わせ
  > 前提: `knowledge-qa-system` のタスク 42.1・42.2・43.7(`runners`・`configHome`・接続先種別の新しい値)。
- [x] 24.1 画面の型と API の応答を新しい形にそろえる
  - `core/models.ts` の `LlmProvider`(`ollama | litellm | openai-compatible | openai`)・`AppSettings`(実行方式 6 つ・`opencodePath`・`claudePath`・`geminiPath`・`wireApi` 4 つ)・`RunnerInfo`・`SystemInfo.configHome` が API と合い、`AdminService.settings()` が `runners` を返す。`PROVIDER_DEFAULTS` が `openai`(`https://api.openai.com/v1`)と `openai-compatible`(`http://127.0.0.1:8000/v1`)になる。単体テストが通る
  - _Boundary: core/models.ts, AdminService, PROVIDER_DEFAULTS_
  - _Requirements: 22.1, 22.4_
- [x] 24.2 設定タブの「エージェント」と「AI 接続先」を作り直す
  - 「エージェント」が「AI 接続先(エージェントが使用)」より上に並び、実行方式の選択肢が `runners` から作られる(モックは許可時だけ)。選んだ方式の実行ファイルの欄と指示ファイル・SKILL の説明が出て、サンドボックスと追加 config.toml は Codex CLI のときだけ出る。OS のサンドボックスを使わない方式(OpenCode・Claude Code・Gemini CLI)に注意が出る。
    「API 形式」に方式と接続先種別から決まる形式が出る。使えない組み合わせと、`openai` で API キーが空のときは、欄にエラーが出て保存ボタンが無効になり、使えない選択肢に「(<方式> では使えません)」が付く。単体テストが通る
  - _Depends: 24.1_
  - _Boundary: AdminSettingsComponent, admin-settings.component.html, styles.css_
  - _Requirements: 2.1, 2.4, 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8_
- [x] 24.3 システム情報に方式ごとの設定の場所を出す
  - システム情報が、選んだ方式の設定の場所の名前と値(例 `CLAUDE_CONFIG_DIR`)を出し、`configHome` が null(direct・mock)なら行を出さない。単体テストが通る
  - _Depends: 24.1_
  - _Boundary: AdminAuditComponent_
  - _Requirements: 5.1, 22.9_
- [x] 24.4 E2E とドキュメントを追随させる
  - E2E(`agent-runner.spec.ts`)で、エージェントの区分が AI 接続先より上にあり、Claude Code + OpenAI 互換はエラーで保存できず、LiteLLM にすると API 形式が `Anthropic Messages API` になって保存でき、Gemini CLI + Ollama はエラー、OpenCode で注意が出て、OpenAI は API キー必須であることが確かめられる(終わりに実行方式をモックへ戻す)。
    管理者ガイド・CHANGELOG・テスト仕様書が追随している
  - _Depends: 24.2, 24.3_
  - _Boundary: e2e, docs_
  - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.9_

- [x] 25. アカウントの検索
- [x] 25.1 アカウントタブに検索欄を加える
  - 検索欄に入力するたびに、ユーザ名・表示名に語をすべて含む(大文字・小文字を区別せず、空白で区切った複数の語は AND、前後・全角の空白は無視)アカウントだけが一覧に残る。件数は検索語がなければ「M 件」、あれば「該当 N 件 / 全 M 件」で、クリアのボタン・Esc で全件に戻る。一致がなければ一覧に「該当するアカウントがありません」と出る。絞り込んだ行でもロール・有効状態の変更・パスワード再設定・削除ができ、操作の後も検索語が残る。サーバには送らず、HTML として解釈しない。単体テストが通り、管理画面のカバレッジが維持される
  - _Boundary: AdminUsersComponent, styles.css_
  - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6_
- [x] 25.2 E2E を追加する
  - 複数のアカウントを作って検索すると該当だけが残り、絞った行でロールを変更でき、クリアで全件に戻り、一致しない語で 0 件の案内が出ることを確認できる。既存の E2E がすべて通る
  - _Depends: 25.1_
  - _Requirements: 24.2, 24.3, 24.4, 24.5_

- [x] 26. 監査ログの検索
- [x] 26.1 監査ログの検索 API を加える
  - `GET /api/admin/audit-logs` が `q`(ユーザ名・操作・詳細に、空白で区切った語をすべて含む。特殊文字は文字として扱う)・`action`・`from`/`to`(`from` 以上 `to` 未満)で絞り込み、`{ logs, total, actions }` を返す。条件がなければ従来と同じ。不正な日時は 400、一般ユーザは 403。値は SQL に埋め込まない。バックエンドの単体テストが通り、カバレッジが 100% のまま
  - _Boundary: admin.routes.ts, AuditRepository_
  - _Requirements: 25.2, 25.3, 25.4, 25.5, 25.9_
- [x] 26.2 監査ログに検索欄を加える
  - 「監査ログ」の見出しの下に、キーワード・操作・開始日・終了日・「条件をクリア」と件数が出る(高さ 36px にそろう)。入力が止まってから(選択・日付・Enter はすぐ)サーバで検索し、古い応答は捨てる。上限を超えるときの案内・0 件の案内・開始日が後のときのメッセージが出る。「更新」は条件を保って読み直し、失敗では表を残してエラーを出す。単体テストが通り、管理画面のカバレッジが維持される
  - _Depends: 26.1_
  - _Boundary: AdminAuditComponent, AdminService, models, styles.css_
  - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9_
- [x] 26.3 E2E を追加する
  - 操作(アカウントの追加など)のあと、監査ログをキーワード・操作・期間で検索して該当だけが残り、一致しない語で 0 件の案内が出て、クリアで戻ることを確認できる。既存の E2E がすべて通る
  - _Depends: 26.2_
  - _Requirements: 25.2, 25.3, 25.4, 25.6_

- [x] 27. システムとスキルの紐付け
- [x] 27.1 設定と AI への反映を加える
  - `app.systemHarness`(システムごとの `skills`)を保存でき(システム 20 件・スキル 100 件・名前の長さを検証)、対象システムを選んだ質問と試し実行の指示に、チェックのあるスキルから選ぶ一文を加える。指定なし・紐付けなし・存在しないものだけのときは足さない。AGENTS.md の自動生成は、紐付けがあるときだけ各スキルの「(使うシステム: …)」と選び方の一文を加える。バックエンドの単体テストが通り、カバレッジが 100% のまま
  - _Boundary: SettingsService, system-harness.ts, context-builder, ChatService, AgentTrialService, agents-md-template, AgentWorkspace_
  - _Requirements: 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9_
- [x] 27.2 「システムとスキル」タブを加える
  - ハーネス設計の AGENT 設定の次に、スキルを行・システムを列にした表が出て、チェックを入れて「保存」できる(未保存の表示・システム 0 件の案内・失敗のエラー)。単体テストが通る
  - _Depends: 27.1_
  - _Boundary: SystemSkillsComponent, AdminHarnessComponent, AdminService_
  - _Requirements: 26.1, 26.2, 26.3_
- [x] 27.3 E2E を加える
  - システムを足してチェックを入れて保存すると、設定と AGENTS.md の自動生成に反映され、再読み込みしてもチェックが残る。既存の E2E がすべて通る
  - _Depends: 27.2_
  - _Requirements: 26.1, 26.2, 26.3_

- [x] 28. サブエージェントとフック
- [x] 28.1 バックエンドを加える
  - サブエージェント(`agents/<名前>.<md|toml>`)・フック(`hooks/<名前>.json`)を AGENT 設定として保存・履歴・点検でき、実行時に選んだ構成の場所へ置く(フックは実行時にまとめる)。`app.systemHarness` に `subagents`・`hooks` を加え、指示・AGENTS.md の自動生成・Claude Code の許可ツールに反映する。バックエンドの単体テストが通り、カバレッジが 100% のまま
  - _Boundary: agent-layout, agent-extras, agent-workspace, system-harness, SettingsService, context-builder, agents-md-template, adapters/claude-code, agent-config.routes, agent-history_
  - _Requirements: 27.1〜27.12_
- [x] 28.2 画面を加える
  - ツリーにサブエージェント・フックのフォルダと、右クリックの新規作成・名前の変更・削除、フックの注意書き、「システムごとの構成」タブ。単体テストが通る
  - _Depends: 28.1_
  - _Boundary: ConfigTree, AgentConfig, ConfigEditor, SystemHarnessComponent, config-extras, config-draft-rules_
  - _Requirements: 27.1〜27.12_
- [x] 28.3 E2E・ドキュメントを加える
  - ツリーで作成して保存し、システムごとに選ぶと設定と AGENTS.md に反映される。管理者ガイド・変更履歴を更新する。既存の E2E がすべて通る
  - _Depends: 28.2_
  - _Requirements: 27.1〜27.12_

- [x] 29. サブエージェントの呼び出し回数と、CLI への読み込み
- [x] 29.1 バックエンドを直す・加える
  - Codex・Copilot CLI がサブエージェント・フックを読み込む起動の指定、呼び出しの読み取り(3 つの CLI)、記録(DB v18)、集計。単体テストが通り、カバレッジが 100% のまま。実物の CLI と模擬の接続先で、呼び出し 1 回とフックの発火を確かめる
  - _Boundary: adapters, cli-runner, codex-subagent-log, agent-workspace, chat.service, stats.service, answer-stats / feedback repository_
  - _Requirements: 27.13, 28.1_
- [x] 29.2 統計タブに「サブエージェントごと」の表を加え、E2E・ドキュメントを直す
  - _Depends: 29.1_
  - _Boundary: AdminStatsComponent_
  - _Requirements: 28.2, 28.3, 28.4_


- [x] 30. エージェント設定の説明(要件 29): 選択肢の文言、4 種類の表と注意、編集画面の説明の文、E2E・テスト仕様書

- [x] 31. 改善案を採用しない理由を残す(要件 30): 理由の欄、「採用しなかった改善案」の表と削除、自動の改善案の「不採用」、E2E・ドキュメント

## 使い方の説明(要件 32)

- [x] ガイドを返す API と、文書の画面を作る(単体テスト)
- [x] ガイドへのリンクと「i」ボタンを置く(単体テスト・E2E・ドキュメント)

## システムごとの構成を調べるナレッジだけにする(要件 33)

- [x] 33.1 設定を `app.systemKnowledge` にして、候補の中から調べるナレッジを選ぶ(単体テスト)
- [x] 33.2 SKILL・サブエージェント・フックの対応づけをなくす(実行配置・指示・AGENTS.md の自動生成)
- [x] 33.3 「システムごとの構成」を候補の表にする(単体テスト・E2E・ドキュメント)
