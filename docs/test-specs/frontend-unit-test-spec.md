# フロントエンド単体テスト仕様書

## 1. 目的と対象

| 項目 | 内容 |
|---|---|
| 目的 | Angular の各サービス・ガード・画面コンポーネントが要件どおりに動作することを、バックエンドなしで検証する |
| 対象 | `frontend/src/app/**/*.ts`(5 章の対象外ファイルを除く) |
| ツール | Angular 標準のテストランナー(`ng test`、`@angular/build:unit-test` + Vitest + jsdom)、`@vitest/coverage-v8` |
| テストダブル | HTTP は `HttpTestingController`、SSE 送信は `fetchFn` 差し替え、画面のサービスは `vi.fn()` のスタブ、mermaid はローダ差し替え |

## 2. 実行方法

```bash
cd frontend
npm test           # 全テスト
npm run test:cov   # カバレッジ付き(coverage/frontend に出力)
```

## 3. 合否基準

- 全テストケースが合格すること
- カバレッジ 100% を目標とし、未達箇所は 5 章に理由を記載すること

## 4. テスト観点

| テストファイル | 対象 | 主な観点 | 対応要件 | 件数 |
|---|---|---|---|---|
| `testing-templates.spec.ts` | テンプレート操作 | 入力・送信・ボタンのイベントがメソッドに結び付くこと、zoneless で非同期読込後に再描画されること(回帰テスト。AGENT 設定の編集欄) | 2, 13 | 4 |
| `pages/chat/chat.page.spec.ts` | チャット画面 | セッション一覧・選択・改名・削除、送信と SSE 反映、生成中の重複送信禁止(入力はでき、送信待ちに積んで回答の後に順に送る。エラー・別のセッションで止める・再開・取り消し)・進捗、遮断/エラー表示、添付、根拠・原本リンク(対応シート)、期限切れ表示、モデル選択と回答モデル表示(既定のモデルが未設定なら「未設定」)、回答のコピーと結果表示、経路イベントと読み上げ、確認の選択肢の送信、ウェルカムの案内できるシステム、質問履歴の検索中の一覧の切替・質問を開いてスクロールと強調、サイドバーの開閉(閉じても検索の入力が残る・フォーカスの移動・保存した状態)、回答の生成の中止 | 3.1〜3.5, 2.7, 7, 8, 4.2〜4.4, 6.2, 8.6, 9, 10.3, 11, 16, chat-view 13, 14, 15, chat-view 19 | 62 |
| `pages/chat/chat-parts.spec.ts` | 経路・確認の部品 | 経路の行と区切り・選んだ理由・見極め中の表示、確認カードの選択肢(無効化・回答済み・選択通知)、質問履歴の検索(待ち・Enter・古い応答の破棄・強調・ほか N 件・0 件・打ち切り・クリアと Esc・失敗・生成中・HTML として解釈しない) | chat-view 7, 8, 13 | 17 |
| `pages/admin/admin.spec.ts` | 管理画面 | タブ、アカウント管理(自分は操作不可・ユーザ名/表示名の検索)、設定の保存・検証エラー・接続テスト(保存前の編集中の値を送る・要約モデルが空ならボタンを無効)・軽量モデルの接続先種別・選択可能モデル・実行方式ごとの欄・注意・使えない組み合わせのエラー・OpenAI の API キー必須・接続先種別によるベース URL の自動入力、表示形式の規則(追加・削除・並べ替え・100 件の上限・行ごとのエラー)、AGENT 設定のディレクトリ構成の選択、ハーネス設計のサブタブ(AGENT 設定・フィードバック・改善案)、監査ログの検索(キーワード・操作・期間・件数・0 件・クリア・古い応答の破棄)・クリーンアップ、システム情報のナレッジごとの番号と環境変数の名前・値(単一構成では名前の列なし)・方式ごとの設定の場所 | 2, 10.4, 13, admin-view 1.1,24,25, admin-view 2.11, 2.17, 5.1, 10.1, 22 | 52 |
| `shared/shared.spec.ts` | 共通部品 | Markdown 描画とサニタイズ、言語名付きコードブロックの色分け(言語名なし・対応外・mermaid は対象外)、HighlightService(別名の解決、対応 10 言語の実際の色分け、対応外・512KB 超・読み込み失敗)、knowledge:// リンク・相対画像の変換、mermaid の描画・失敗時表示、見出しの章の目印と章付きリンク・同じファイル内の章の通知・描画完了の通知、Excel 表示(初期シートの番号/名前指定、列幅・行の高さ・結合・書式・画像の重ね表示・表示できない画像・省略表示)、mermaid の遅延ロードと配色、線のアイコン(DESIGN.md)、相対リンク・相対画像の `..` を `rootDir` の中に止める | 8.1〜8.5, 9.6, 9.8, 9.9, 11.1, 11.3, 12.2, 12.5, knowledge-view 3, knowledge-view 9.7 | 28 |
| `shared/excel-grid.spec.ts` | Excel の格子 | 列名、非表示の行・列の除外と寸法の合計、結合(非表示をまたぐ・起点が非表示・すべて非表示)、書式の CSS 変換と不正な色の無視 | knowledge-view 3.2〜3.5 | 9 |
| `shared/excel-selection.spec.ts` | Excel のセルの選択・コピー・検索と図形 | 結合を考慮した選択と移動、タブ区切りと HTML のコピー、シート内の検索、マウスとキーボードの操作、条件付き書式の印と一部の文字の書式の描画、図形の形ごとの描画 | knowledge-view 13 | 13 |
| `shared/excel-chart.spec.ts` | Excel のグラフの描画 | 軸の位置と積み上げ、グラフの種類ごとの配置、近似曲線・誤差範囲・凡例・ラベル、SVG の部品と値の説明 | knowledge-view 13.11 | 17 |
| `pages/help/help.page.spec.ts` | ガイドの画面と「i」ボタン | 目次、リンクの行き先の書き換え、章への移動、読み込みの失敗、説明の開閉 | admin-view 32.1〜32.5 | 3 |
| `pages/knowledge/knowledge.page.spec.ts` | ナレッジ画面 | ツリーの遅延展開・URL 指定時の展開、種別ごとの表示(表示形式ごとのテキスト・CSV / TSV 表示、HTML・Word・PowerPoint、表示形式名・種類名)、原本リンク(種類の名前とアイコン)・ダウンロード、エラー表示、「ファイルが見つかりません」、章の指定でのスクロール(章だけの変化では開き直さない・章が無いときは先頭)、同じファイル内の章リンク、検索結果の表示中にツリーを隠す・URL の行への移動・同じ行の選び直しで移動し直す(URL に残る章より行を優先)、続けて開いたときの古い読み込みの破棄、中身が読めない Excel の案内、複数構成の選択欄(単一構成では出さない)・選択中のナレッジの決め方(path の先頭・kb・最初の名前)・切替の移動先・名前とナレッジ内の相対パスの表示・未登録のナレッジ・後から届いた設定でのツリーの読み直し・切替前のツリーの結果の破棄・`rootDir`、ツリーの読み直し(開いていたディレクトリを保つ・増えた項目と消えた項目・読み直し中は押せない・失敗でツリーを残す・切替で結果を捨てる・読み上げ・ファイルと URL を変えない)、サイドバーの開閉(検索のタブの行のボタン・未登録のナレッジ・ツリーと検索の保持・保存した状態) | 11.2, 11.3, 12.1〜12.6, knowledge-view 5.6, 7.6, 8.6, 8.7, knowledge-view 9.1〜9.9, knowledge-view 11.1〜11.6, knowledge-view 12.1・12.2・12.4〜12.7 | 55 |
| `pages/knowledge/text-view.spec.ts` | テキスト表示 | CSV / TSV の解析(引用符内の区切り文字・改行・`""`、CRLF・CR・BOM、列数の不ぞろい、未終了の引用符)、行番号付きの表示と色分け・失敗時と古い結果の破棄・512KB 超の案内、表とテキストの切替・ファイルが変わったら切替を選び直す・2,000 行の上限 | knowledge-view 5.1〜5.5, 5.7 | 14 |
| `pages/knowledge/office-view.spec.ts` | HTML・Word・PowerPoint の表示 | HTML の URL の解析、リンクの判定と書き換え、sandbox の枠・表示とソースの切替(ファイルが変わったら選び直す)・配信口以外の URL の拒否・高さの追従・リンクの処理(章・ナレッジ内・外部・危険・不正)、Word の描画引数と幅合わせ、PowerPoint の描画引数とスライド番号、事前確認の失敗・描画失敗(描画済みの部分を残す)・古い描画の破棄、既定のローダ | knowledge-qa-system 20.4, 20.6、knowledge-view 6.1〜6.4, 7.1〜7.5, 8.7 | 10 |
| `pages/knowledge/pdf-view.spec.ts` | PDF の表示 | 事前確認の失敗・読み込み中、ページの枠と「n / 総数」・ライブラリの設定(配信先・スクリプトの停止)、見えた枠から描く・同時 2 ページまで・見えなくなった待ちを捨てる、幅に合わせた縮小(実寸止まり・描いたときの実際の大きさ)・画素数の上限、リンク(https は新しいタブ・危険なもの/相対 URL/注釈の種類違い/宛先なしは置かない・文書内の宛先・名前付き・壊れた宛先・古い移動の破棄)、パスワード付き・開けない・取得失敗、一部のページの失敗、古い描画の破棄(各段階)、幅の変化での合わせ直し、描いたページの上限と遠いページの消去、片付け、既定のローダ | knowledge-view 10.1〜10.8、knowledge-qa-system 42.3, 42.4 | 34 |
| `pages/knowledge/knowledge-search.spec.ts` | ナレッジの検索 | 一致部分の分割(並べ替え・重なり・隣接・範囲外)、見出しの順番(描画と同じ字句解析。ATX・セットテキスト・HTML・引用やリストの中、フロントマター・フェンス内・HTML ブロックの続き・コメント・コード・サニタイズで消える要素の中の除外、表のセルの見出し、CRLF・単独の CR を検索と同じ行に直す、同じ内容の計算の使い回し)、送信する指定と空の検索語、全文・ファイル名の結果と強調(HTML として解釈しない)・開いているファイルの強調・残りの行数、打ち切り(階層の上限を含む)・サイズ超過・0 件、欄ごとのエラー・429 などのエラー・ほかの画面の検索による中止(409)、行を押したときの通知、検索中・古い応答の破棄・クリア、選択中のナレッジ(`kb`)での検索と切替で結果を閉じる(未定から決まったときは閉じない)、設定を読み込むまで検索しない | knowledge-view 8.1〜8.11, knowledge-view 9.3, 9.4, 9.9 | 17 |
| `pages/login/login.page.spec.ts` | ログイン / アカウント | タイトルと役割の説明の表示、ログイン成功・失敗、安全な returnUrl のみ許可、パスワード変更(不一致・失敗) | 1.1, 1.2, 1.6 | 5 |
| `app.spec.ts` | ルート・シェル | タイトル反映、ロール別ナビゲーション、ログアウト、チャット URL マッチャ、各ページの遅延ロード | 1.4, 3.4 | 4 |
| `core/chat.service.spec.ts` | チャットサービス | セッション API(モデル指定の作成・変更、モデル一覧)、CSRF ヘッダ付き SSE 送信、HTTP エラー・ストリーム異常、添付アップロード、回答の中止 | 3, 4, 9.1, 14.3, chat-view 19 | 8 |
| `core/guards-interceptor.spec.ts` | ガード・インターセプタ | 未ログイン時のログイン画面誘導(returnUrl)、一般ユーザの管理画面拒否、API の 401 で状態をクリア | 1.3, 2.7 | 4 |
| `core/sse.spec.ts` | SSE 読取 | チャンク境界をまたぐイベントの復元、末尾の空白 | 4.2, 4.3 | 2 |
| `core/auth.service.spec.ts` | 認証サービス | 公開設定の読込(失敗時は既定値)、ログイン状態の読込(401 は未ログイン)、ログイン/ログアウト(失敗してもクリア)、ログイン後の画面設定の再読込とログアウト時の案内できるシステムの消去、パスワード変更、ログアウト時のナレッジの一覧の破棄 | 1.1, 1.3, 1.4, 1.6, 22.5 | 3 |
| `core/knowledge-admin.service.spec.ts` | ナレッジ / 管理サービス | 各 API の URL・パラメータ・応答の取り出し、パスの `+` などをすべてエンコードする送信(`STRICT_CODEC`)、バイト列での取得、検索の `kb`、スキルの参照するナレッジの設定、AGENT 設定のファイルの一覧・読み書き・作成・削除・名前の変更、版の一覧(ファイルで絞る)・差分・戻す(ファイル・SKILL)、試し実行の送信と SSE の読み取り・実行前のエラー、AI に渡る内容のプレビュー・点検の送信 | 12, 13, 2, 22.5, 22.8, 30.4〜30.10, 31.3, 32.3, 33.1, 34.1 | 17 |
| `core/util.spec.ts` | 共通関数 | エラーメッセージ整形(検証エラー詳細を含む)、Cookie 読取、バイト表記、ナレッジ遷移パラメータ、クリップボードへのコピー(Clipboard API / HTTP 環境の代替 / 失敗)、ナレッジパスの分割(`splitKnowledgePath`)、原本の種類の名前とアイコン(`originalKind`) | 8, 8.6, 12, 22.5, knowledge-view 2.7 | 22 |
| `core/sidebar-state.spec.ts` | サイドバーの開閉の状態 | 保存・復元(画面ごとに別のキー・不正な値は開く・保存先が使えないとき)、開閉後のフォーカスの移動 | chat-view 15.3〜15.5, knowledge-view 12.5, 12.6 | 4 |
| `pages/admin/admin-feedback.spec.ts` | フィードバック・改善案 | 一覧と絞り込み・さらに読み込む・詳細・状態・削除、選択の上限・作成中・結果の表示・差分・仮適用(未保存の変更に加える・作られた後の変更・読めない・未保存と重なるときの確認・AGENT 設定へ切り替え)・取り入れず対応済み、改善案のパスを選んだ構成のパスで出す、差分の行と畳み込み | admin-view 6.1〜6.5, 7.1〜7.7, 10.3, 18.1〜18.6 | 15 |
| `pages/admin/admin-stats.spec.ts` | 統計タブ | 既定の期間と時差での読み込み、期間の選び直しと古い応答・古い失敗の破棄、主な数値(時間・率・「—」)、SKILL の表(並び・比例の棒・削除済み・0 回・経路なし)、システム・モデルの表と記録なし、空の期間、失敗と回復(前の表示を残す)、グラフへの日ごとの値の受け渡し、版ごとの表(並び・操作の文言・次に古い評価のある版との差・削除済み・記録なし・注記・空) | admin-view 8.1, 8.2, 8.5〜8.8, 14.1〜14.5 | 14 |
| `pages/admin/stats-chart.spec.ts` | 統計のグラフ | 目盛り(切りのよい間隔・件数は整数)・日付の間引き・縦棒の形、縦棒・折れ線(記録のない日で切る・点)・上下の縦棒(0 を中心・凡例)、表で見る、ポインタでの補助線と吹き出し(右端で左に出す)・読み上げ、←/→・Home/End・フォーカスが外れたら消す | admin-view 8.3, 8.4 | 9 |
| `pages/admin/agent-config.spec.ts` | AGENT 設定の画面 | zip の取り込みと書き出し(メニュー・確かめ・未保存の変更への加え方・失敗)、構成のパスへの変換・操作の文言、ツリーの組み立て(フォルダが先・名前の順)と開閉・キーボード(↑↓→←・Enter)、SKILL の説明、左クリックで開く(保存していない変更の確認・遅れた応答の破棄)、編集エリアの保存・自動生成・ナレッジの場所の表と説明・参照するナレッジ、右クリックのメニューの出し分け(指示ファイル・SKILL.md には出さない)・メニューキー/Shift+F10・Esc・外のクリック、入力のポップアップ、新しい SKILL・新しいファイル・名前の変更(開いたまま)・削除(フォルダは中のファイルを順に)、版の項目と変わったファイル・戻すボタンの出し分け、差分の表示と閉じる(編集欄の内容が保たれる)、ファイル・削除前・全体・SKILL を戻す(確認・送る base・読み直し・開いていたファイルがなくなる・409・400)、試し実行の欄(履歴の下)の開閉と開いているファイル・編集中の内容の受け渡し(別のファイルを開いても結果を保つ)、「編集」/「AI に渡る内容」の切り替え(編集中の内容のプレビュー・エラー・ファイルを開き直すと編集に戻る・遅れた応答の破棄)、点検の欄(開いた直後と編集が止まってからの点検・件数・重さの印・行・指摘を押すとその行を選ぶ・失敗しても保存できる・別のファイルで前の指摘が消える)、同時編集の警告(最新の版の確かめ・取り込み・重なりの警告と差分・上書きを承知で続ける・409・30 秒ごと / 画面に戻ったとき)、任意の 2 つの版の比較(比べる版の選択肢・変わったファイルの一覧・読み込み中と違いなし・2 つの版の差分と開いた版へのファイルの復元・戻せない場合の出し分け・閉じる・開き直しで解く・失敗と遅れた応答の破棄) | admin-view 2.17, 3.x, 4.x, 9.1〜9.10, 11.1, 11.7, 12.1〜12.5, 13.1〜13.5, 16.1〜16.5, 19.1〜19.6, 20.1〜20.7 | 76 |
| `core/agent-config-draft.service.spec.ts` | 未保存の変更の作業ツリー | 変更なしの始まり・start/clear、編集の元に戻し、追加・削除・名前の変更と toChanges(名前の変更は元の削除を伴う)、元に戻す、名前の入力の規則(新しい SKILL・ファイル・名前の変更の移し先)、仮適用の目印(clear で対応するフィードバックを空にする)、保存済みの一覧の変化の取り込み・作業の元の版 | admin-view 17.1〜17.6, 18.2〜18.3, 20.3 | 10 |
| `pages/admin/config-trial.spec.ts` | 試し実行の欄 | モデル・対象システムの選択肢、モデルを読めないとき、「編集中の内容で試す」の有効・既定・送る内容、Ctrl+Enter・⌘+Enter、経過(進捗・経路・思考の過程)と結果(経路・確認・回答・出力・時間とモデル)、error イベント・実行前の拒否、止める・破棄での中止 | admin-view 11.1〜11.7 | 9 |
| `pages/admin/admin-eval.spec.ts` | 確認用の質問集 | 状態の表示名・見出し・語句の行分け、空の案内、質問の一覧(システム・SKILL・語句・メモ・最新の結果)、追加・編集(SKILL の選択と削除済みの印、システム、語句の行分け、400 の表示、取り消し)・削除(確認)、すべて実行・2 秒ごとの読み直し・経過・止める・破棄で読み直しをやめる、結果(合否の印・足りない SKILL・語句・エラー・経路・回答と確認)、過去の実行の選択と遅れた応答の破棄、失敗の表示 | admin-view 15.1〜15.6 | 11 |
| `pages/admin/system-harness.spec.ts` | システムごとの構成 | ナレッジが 1 つ以下の案内、指定なしと各システムの行の候補・調べ方の表示・保存の送信、保存・読み込みの失敗 | admin-view 33.1〜33.5 | 4 |
| `pages/admin/config-extras.spec.ts` | サブエージェント・フックの補助 | パスの種類、雛形(toml・md・フック)、名前の検査・名前の変更の検査 | admin-view 27.2, 27.3 | 7 |

## 5. 実施結果

| 項目 | 結果 |
|---|---|
| テストケース | X |
| Statements | 99.53%(7477 / 7512) |
| Branches | 98.72%(2935 / 2973) |
| Functions | 98.11%(1147 / 1169) |
| Lines | 99.93%(4908 / 4911) |

### 5.1 カバレッジ未達箇所と理由

未達はすべて Angular コンパイラがテンプレート・クエリから生成したコードで、ソースコード上の分岐ではありません。

| 箇所 | 種別 | 理由 |
|---|---|---|
| `pages/admin/admin-agents.component.ts:18` `[(ngModel)]="content"` | Branch 1 件 | signal への双方向バインディングは `ɵɵtwoBindingSet(ctx.content, $event) \|\| (ctx.content = $event)` にコンパイルされる。対象が `WritableSignal` の場合は左辺が常に真になり、右辺(通常プロパティへの代入)は実行されない |
| `pages/admin/admin-skills.component.ts:67` `[(ngModel)]="content"` | Branch 1 件 | 同上 |
| `pages/chat/chat.page.ts:23` `viewChild('scroller')` | Statement 1 件 / Function 1 件 | signal クエリ用にコンパイラが生成する関数。テンプレートのクエリ解決時にフレームワーク内部からのみ呼ばれ、テストから直接実行する手段がない(`scroller()` 自体の利用箇所はテスト済み) |
| `pages/knowledge/knowledge.page.ts:44` `viewChild(MarkdownComponent)` | Statement 1 件 / Function 1 件 | 同上(`markdown()` 自体の利用箇所はテスト済み) |
| `pages/knowledge/html-view.component.ts:77` `viewChild.required('frame')` | Statement 1 件 / Function 1 件 | 同上(`frame()` 自体の利用箇所はテスト済み) |
| `pages/knowledge/office-view.component.ts:103` `viewChild.required('container')` | Statement 1 件 / Function 1 件 | 同上(`container()` 自体の利用箇所はテスト済み) |
| `pages/knowledge/pdf-view.component.ts:108` `viewChild.required('container')` | Statement 1 件 / Function 1 件 | 同上(`container()` 自体の利用箇所はテスト済み) |
| `pages/knowledge/text-view.component.ts:65` `viewChild('hit')` | Statement 1 件 / Function 1 件 | 同上(`hit()` 自体の利用箇所はテスト済み) |

### 5.2 カバレッジ対象外ファイル(`angular.json` の `coverageExclude`)

| ファイル | 理由 |
|---|---|
| `*.spec.ts`、`src/app/testing/**` | テストコード・テスト補助関数 |
| `core/models.ts` | 型定義のみ(実行コードなし) |
| `app.config.ts` | プロバイダ登録だけの設定。全テストと E2E で使われる |
| `app.routes.ts` | ルート定義データ。`app.spec.ts` のルーティングテストと E2E で検証 |
| `src/main.ts` | ブートストラップのみ。E2E で検証 |

### 5.3 単体テストで見つけた/防いでいる不具合

- E2E で、AGENTS.md / SKILL エディタの内容が表示されない不具合が見つかった(zoneless 構成で、非同期読込後に通常プロパティへ代入しても再描画されない)。signal に変更して修正し、`testing-templates.spec.ts` に回帰テストを追加した。このテストは応答を初回描画より後に返し、`whenStable()` を使わずに zoneless スケジューラだけで再描画されることを確認する。

## 6. テストケース一覧

### testing-templates.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | テンプレート操作 > LoginPage / AccountPage | 合格 |
| 2 | テンプレート操作 > AdminUsersComponent: 入力・送信ボタンの活性条件・行操作 | 合格 |
| 3 | テンプレート操作 > zoneless: 非同期読込した内容がエディタに表示され、入力が signal に反映される | 合格 |
| 4 | テンプレート操作 > AdminAuditComponent | 合格 |

### pages/chat/chat.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | ChatPage > セッション一覧とウェルカムを表示、選択でメッセージを読み込む | 合格 |
| 2 | ChatPage > 一覧・メッセージ取得の失敗を表示、古い応答は無視 | 合格 |
| 3 | ChatPage > 別の画面で生成中なら、終わるまで取り直して表示を更新し、別のセッションへは持ち越さない | 合格 |
| 4 | ChatPage > 生成中に別のセッションへ移っても、その回答・進捗は今の画面に入れない(戻れば入る) | 合格 |
| 5 | ChatPage > 生成中に移った先では、送信の終わりで進捗を消さない | 合格 |
| 6 | ChatPage > 質問が受け付けられる前に失敗したら、入力と添付を戻す(受け付け後の失敗では戻さない) | 合格 |
| 7 | ChatPage > 送信待ち > 中止: 受け付けた後、入力が空なら「中止」、入力があれば「+」。クリックと Esc で止め、送信待ちは止めて残す | 合格 |
| 8 | ChatPage > 送信待ち > 送信ボタンを押すと送る(クリックの処理が送信を打ち消さない) | 合格 |
| 9 | ChatPage > 送信待ち > 中止: 別の画面で生成中の会話も止められる | 合格 |
| 10 | ChatPage > 送信待ち > 生成中も入力でき、送信ボタンは「送信待ちに追加」になる。入力を加えると入力欄が空になる(空・6 件目は加えない) | 合格 |
| 11 | ChatPage > 送信待ち > 回答が終わると、先頭から順に同じセッションへ送り、なくなると止まる | 合格 |
| 12 | ChatPage > 送信待ち > エラーの回答・送れなかったときは送信を止め、残りを残して、「続きを送る」で再開する | 合格 |
| 13 | ChatPage > 送信待ち > 取り消すと外れ、入力欄が空なら本文が戻る(範囲外は何もしない) | 合格 |
| 14 | ChatPage > 送信待ち > 別のセッションを表示している間は送らずに隠し、戻ると出る。HTML として解釈しない | 合格 |
| 15 | ChatPage > 新規・選択(送信中は無効) | 合格 |
| 16 | ChatPage > 名前変更(変更なし・空・成功・失敗) | 合格 |
| 17 | ChatPage > 削除(キャンセル・成功・現在のセッション・失敗) | 合格 |
| 18 | ChatPage > 添付: セッションを作成してアップロード、取り消し、失敗 | 合格 |
| 19 | ChatPage > アップロード中の表示 | 合格 |
| 20 | ChatPage > Enter で送信、Shift+Enter・IME 変換中は送信しない | 合格 |
| 21 | ChatPage > 入力欄が空のとき ↑ で前の質問、↓ で次の質問を出す(書き換えたら止める。修飾キー・IME 変換中は扱わない) | 合格 |
| 22 | ChatPage > 送信: イベントを反映し、タイトル・一覧を更新 | 合格 |
| 23 | ChatPage > 送信: 新規セッション作成・ブロック/エラー表示・例外 | 合格 |
| 24 | ChatPage > 送信しない条件(空・送信中・アップロード中) | 合格 |
| 25 | ChatPage > 進捗表示とスクロール(描画後にも再スクロール) | 合格 |
| 26 | ChatPage > モデル選択: 新規チャットでは作成時に渡し、既存セッションでは保存する | 合格 |
| 27 | ChatPage > 既定のモデルが未設定なら「未設定(既定)」と出す | 合格 |
| 28 | ChatPage > モデル一覧の取得失敗・回答に使ったモデルの表示 | 合格 |
| 29 | ChatPage > 質問の日時と回答時間を表示し、時間のない回答・読めない日時には出さない | 合格 |
| 30 | ChatPage > 回答のコピー: Markdown 本文をコピーし、結果を 2 秒表示する(失敗時も表示) | 合格 |
| 31 | ChatPage > 思考の過程: 生成中は順に出し、回答で消して折りたたみで残す。別のセッションの分は出さず、コピーに含めない | 合格 |
| 32 | ChatPage > 思考の過程: 生成中のセッションを離れている間も集め、戻ると続きから出す。回答は離れていても一覧を空にする | 合格 |
| 33 | ChatPage > 経路: route イベントで途中の経路を出し、確定した経路で置き換えて読み上げる | 合格 |
| 34 | ChatPage > 確認: 本文の代わりにカードを出し、選択肢を質問として送り、直後の質問が一致すれば回答済み | 合格 |
| 35 | ChatPage > フィードバック: 保存済みの評価とメモを出し、保存・取り消しを一覧に反映する | 合格 |
| 36 | ChatPage > ウェルカムに案内できるシステムを表示する | 合格 |
| 37 | ChatPage > routeLabel は環境がなければ省く | 合格 |
| 38 | ChatPage > スクロール対象が無くてもエラーにならない | 合格 |
| 39 | ChatPage > 対象システムの指定 > 案内できるシステムがなければ選択欄を出さない | 合格 |
| 40 | ChatPage > 対象システムの指定 > 選択欄は自動と案内できるシステム。新規チャットでは作成時に指定する | 合格 |
| 41 | ChatPage > 対象システムの指定 > 既存のセッションでは保存し、失敗したらエラーを出して元に戻す。外されたシステムは自動 | 合格 |
| 42 | ChatPage > 対象システムの指定 > 生成中は選べない | 合格 |
| 43 | ChatPage > 対象システムの指定 > 指定した質問に対象システムを出す | 合格 |
| 44 | ChatPage > 対象システムの指定 > ウェルカムのシステムを押すと対象システムに選ぶ | 合格 |
| 45 | ChatPage > 対象システムの指定 > 新規チャットで選んだ後に外されたシステムは、作成時に送らない | 合格 |
| 46 | ChatPage > 対象システムの指定 > 送信は保存中の対象システム・モデルの変更が終わるのを待つ | 合格 |
| 47 | ChatPage > セッションのピン留め > ピン留めがなければ欄を分けず、見出しも出さない | 合格 |
| 48 | ChatPage > セッションのピン留め > ピン留めはピン留めした日時の新しい順に「ピン留め」の欄、残りは「最近」の欄に出し、印を付ける | 合格 |
| 49 | ChatPage > セッションのピン留め > すべてピン留めなら「最近」の欄を出さない | 合格 |
| 50 | ChatPage > セッションのピン留め > 押すとピン留め・解除して一覧を読み直す。失敗したらエラーで一覧は変えない。生成中も押せる | 合格 |
| 51 | ChatPage > セッションのピン留め > 二度押しは保存の完了まで受け付けない | 合格 |
| 52 | ChatPage > セッションのピン留め > 一覧にまだないセッションで質問しても、ピン留めとして扱わない | 合格 |
| 53 | ChatPage > セッションのピン留め > ピン留めしたセッションで質問しても「ピン留め」の欄の位置は変わらない | 合格 |
| 54 | ChatPage > サイドバーの開閉(chat-view 15) > 開いた状態では閉じるボタンを出し、押すと帯に畳んで開くボタンだけを出す。もう一方のボタンにフォーカスが移る | 合格 |
| 55 | ChatPage > サイドバーの開閉(chat-view 15) > 閉じても質問履歴の検索の入力は残る(中身を DOM から外さない) | 合格 |
| 56 | ChatPage > サイドバーの開閉(chat-view 15) > 保存した閉じた状態で始まる | 合格 |
| 57 | ChatPage > 質問履歴の検索 > 検索語がある間はセッション一覧の代わりに結果を出し、空にすると一覧に戻す | 合格 |
| 58 | ChatPage > 質問履歴の検索 > 質問を選ぶとセッションを開き、その質問へスクロールして一時的に強調する。名前を選ぶと通常どおり開く | 合格 |
| 59 | ChatPage > 質問履歴の検索 > 生成中は結果から開かない。新しいチャット・送信で強調を外す | 合格 |
| 60 | ChatPage > 質問履歴の検索 > 強調する質問がまだ描画されていなければ何もしない。読み込みが遅くても、描画されてからその質問へ移る | 合格 |
| 61 | ChatPage > / でプロンプトの一覧を出し、キーで選んで入力欄に入れる | 合格 |
| 62 | ChatPage > ナレッジごとの調査の状態と、思考の過程の組、追加・失敗の印を出す | 合格 |

### pages/admin/admin.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | 管理画面 > AdminPage: タブ切替 | 合格 |
| 2 | 管理画面 > AdminHarnessComponent: サブタブで AGENT 設定・フィードバック・確認用の質問集を切り替える | 合格 |
| 3 | 管理画面 > AdminUsersComponent > 一覧(自分は操作不可)・追加・更新・失敗 | 合格 |
| 4 | 管理画面 > AdminUsersComponent > パスワード再設定・削除(キャンセル含む) | 合格 |
| 5 | 管理画面 > AdminUsersComponent > アカウントの検索(admin-view 24) > 検索語がなければ全件と件数を出し、ユーザ名・表示名の部分一致(大文字・小文字を区別しない)で絞り、「該当 N 件 / 全 M 件」を出す | 合格 |
| 6 | 管理画面 > AdminUsersComponent > アカウントの検索(admin-view 24) > 空白(全角を含む)で区切った複数の語はすべてを含むものに絞り、前後の空白は無視する | 合格 |
| 7 | 管理画面 > AdminUsersComponent > アカウントの検索(admin-view 24) > 一致がなければ案内を出し、クリアのボタン・Esc で全件に戻る | 合格 |
| 8 | 管理画面 > AdminUsersComponent > アカウントの検索(admin-view 24) > 絞り込んだ行でも操作でき、操作・追加の後も検索語が残って結果が反映される。HTML として解釈しない | 合格 |
| 9 | 管理画面 > AdminUsersComponent > 一覧取得失敗 | 合格 |
| 10 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 入力欄はなく、保存済みの既定・選択可能モデルの行を未確認で出す(取得は押したときだけ) | 合格 |
| 11 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 取得した行を加え、接続先にある行に印を付ける | 合格 |
| 12 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 表で選ぶと設定に反映し、保存で設定に入る(既定は選択可能に重ねない) | 合格 |
| 13 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 押したあとはチェックの表示を一覧の状態にそろえる | 合格 |
| 14 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 取得した一覧にない既定・選択可能モデルを見つからない印と警告で示す | 合格 |
| 15 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > モデル名を入力して行を追加でき、選択可能になる。削除するまで行は残る | 合格 |
| 16 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 追加した行も、取得すると接続先での状態が付く。接続先にある行は削除の操作が効かない | 合格 |
| 17 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 選択可能モデルは上限まで。件数と上限を示し、上限ではそれ以上選べない | 合格 |
| 18 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 追加すると絞り込みを消して追加した行を見せる。IME の確定の Enter では追加しない | 合格 |
| 19 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 既定のモデルの前後の空白は無視して比べる | 合格 |
| 20 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 絞り込み欄の Enter で設定を保存しない | 合格 |
| 21 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 一覧が一部だけ(上限・長すぎる名前)なら知らせ、一覧にない行は未確認にする | 合格 |
| 22 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 名前の部分一致(大文字・小文字を区別しない)で絞り込む | 合格 |
| 23 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 取得に失敗したら理由を出し、行は未確認に戻る。行の追加で設定を続けられる | 合格 |
| 24 | 管理画面 > ProviderModelsComponent(設定タブの AI 接続先のモデルの表) > 取得中はボタンを無効にする | 合格 |
| 25 | 管理画面 > AdminSettingsComponent > toLines / fromLines | 合格 |
| 26 | 管理画面 > AdminSettingsComponent > 読込・保存(リストは行単位)・mock 選択肢 | 合格 |
| 27 | 管理画面 > AdminSettingsComponent > AGENT 設定のディレクトリ構成を、指示ファイルと SKILL のディレクトリの場所とともに選べる | 合格 |
| 28 | 管理画面 > AdminSettingsComponent > 保存失敗・読込失敗・mock 非許可 | 合格 |
| 29 | 管理画面 > AdminSettingsComponent > 表示形式の規則: 追加・削除・並べ替え・保存・行ごとのエラー | 合格 |
| 30 | 管理画面 > AdminSettingsComponent > 表示形式の規則は 100 件まで追加でき、ruleErrors は最初のメッセージを使う | 合格 |
| 31 | 管理画面 > AdminSettingsComponent > 接続先種別の変更で API 形式とベース URL(空・既定値のとき)を自動入力する | 合格 |
| 32 | 管理画面 > AdminSettingsComponent > エージェントが AI 接続先より上に並び、実行方式の選択肢は対応表から作る(モックは許可時だけ) | 合格 |
| 33 | 管理画面 > AdminSettingsComponent > 実行方式ごとに、実行ファイルの欄・指示ファイルと SKILL の説明・サンドボックスの注意が変わる | 合格 |
| 34 | 管理画面 > AdminSettingsComponent > API 形式は実行方式と接続先種別から決まり、使えない組み合わせは欄のエラーと保存の無効化・選択肢の注記になる | 合格 |
| 35 | 管理画面 > AdminSettingsComponent > OpenAI は API キーが必須: 空ならエラーで保存できず、入れると保存できる | 合格 |
| 36 | 管理画面 > AdminSettingsComponent > 対応表を受け取る前は検証しない | 合格 |
| 37 | 管理画面 > AdminSettingsComponent > 接続テスト(成功・失敗応答・例外) | 合格 |
| 38 | 管理画面 > AdminSettingsComponent > 接続テストは保存前の編集中の値(接続先・モデル・API キー)を送る | 合格 |
| 39 | 管理画面 > AdminSettingsComponent > 要約モデルが空なら要約モデルテストは押せない | 合格 |
| 40 | 管理画面 > AdminSettingsComponent > 軽量モデルも接続先種別を選べ、ベース URL(空・既定値のとき)を自動入力し、OpenAI は API キー必須 | 合格 |
| 41 | 管理画面 > AdminAuditComponent > システム情報に、選んだ方式の設定の場所を出す(direct・mock は行を出さない) | 合格 |
| 42 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 条件がなければ最新の記録と「該当 N 件」を出し、操作の選択肢に記録にある操作を並べる | 合格 |
| 43 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > キーワードは入力が止まって 300ms 後に検索し(前後の空白は除く)、Enter では直ちに検索する | 合格 |
| 44 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 操作・開始日・終了日を選ぶと、ブラウザの時刻での日の始まり〜終了日の翌日の始まりで検索する | 合格 |
| 45 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 開始日が終了日より後なら検索せずメッセージを出し、直せば消える | 合格 |
| 46 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 該当が表示件数を超えるときは、件数とともに「条件を絞ってください」を出す | 合格 |
| 47 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 該当がなければ「該当する記録がありません」を出し、「条件をクリア」で全条件を戻して検索し直す | 合格 |
| 48 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > キーワード欄のクリアボタンと Esc で検索語を消す | 合格 |
| 49 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 「更新」は、いまの条件のまま読み直す | 合格 |
| 50 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 失敗したらエラーを出して、それまでの表を残す。古い応答は捨てる | 合格 |
| 51 | 管理画面 > AdminAuditComponent > 監査ログの検索(admin-view 25) > 記録は文字として表示する(HTML として解釈しない) | 合格 |
| 52 | 管理画面 > AdminAuditComponent > 監査ログ・システム情報・クリーンアップ | 合格 |

### shared/shared.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | MarkdownComponent > Markdown(表・コード)をレンダリングし、スクリプトを除去する | 合格 |
| 2 | MarkdownComponent > フロントマターは表示しない | 合格 |
| 3 | MarkdownComponent > mermaid ブロックを SVG に変換(サニタイズ済み) | 合格 |
| 4 | MarkdownComponent > mermaid の構文エラーはコードを残しエラー表示 | 合格 |
| 5 | MarkdownComponent > knowledge:// リンクと画像を変換し、クリックでナレッジへ遷移 | 合格 |
| 6 | MarkdownComponent > baseDir 指定時は相対リンク・相対画像をナレッジ内に解決 | 合格 |
| 7 | MarkdownComponent > rootDir 指定時は相対リンク・相対画像の .. を rootDir の中に止める | 合格 |
| 8 | MarkdownComponent > 見出しに章の名前(GitHub の規則)の目印を付け、<a id> / <a name> の値も目印にする。id 属性は付けない | 合格 |
| 9 | MarkdownComponent > 章付きリンク: knowledge:// と相対リンクは章を付けて移動し、同じファイル内の章は移動せず通知する | 合格 |
| 10 | MarkdownComponent > チャットの回答(baseDir なし)では #章 リンクを通知の対象にしない | 合格 |
| 11 | MarkdownComponent > 描画が完了するたびに renderComplete を発行し、途中で内容が変わった古い描画は発行しない | 合格 |
| 12 | MarkdownComponent > baseDir 未指定の相対画像はそのまま | 合格 |
| 13 | MarkdownComponent > 言語名付きのコードブロックを色分けし、言語名なし・対応外・mermaid は色分けしない | 合格 |
| 14 | MarkdownComponent > joinPath | 合格 |
| 15 | HighlightService > 別名を解決する | 合格 |
| 16 | HighlightService > 実際の highlight.js で対応言語をすべて色分けし、エスケープを保つ | 合格 |
| 17 | HighlightService > 対応外・大きすぎる入力・失敗は null、失敗後は読み込み直す | 合格 |
| 18 | MermaidService > 遅延ロードし初期化は 1 回、連番 ID で描画 | 合格 |
| 19 | MermaidService > 既定ローダは mermaid モジュールを読み込む | 合格 |
| 20 | MermaidService > DI(ルートインジェクタ)から単一インスタンスとして取得できる | 合格 |
| 21 | ExcelViewComponent > シートを切り替えて表示、空・切り詰めの表示 | 合格 |
| 22 | ExcelViewComponent > initialSheet(番号・シート名)で最初のシートを選び、変更時も追従する | 合格 |
| 23 | ExcelViewComponent > sheetIndex: 番号(1 始まり)・名前・範囲外・未指定 | 合格 |
| 24 | ExcelViewComponent > 列幅・行の高さ・結合・書式を反映し、非表示の行・列は描画しない | 合格 |
| 25 | ExcelViewComponent > 画像を見出しの分だけずらした位置に重ね、表示できない・読み込みに失敗した画像は枠を出す。範囲外の省略を表示する | 合格 |
| 26 | ExcelViewComponent > シートが無い場合 | 合格 |
| 27 | IconComponent > Lucide のアイコンを装飾用の SVG として描き、名前と大きさの変更に追従する | 合格 |
| 28 | IconComponent > 子要素の属性をそのまま写す | 合格 |

### pages/knowledge/knowledge.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | KnowledgePage > ルート一覧を表示し、ディレクトリを展開・折りたたみ | 合格 |
| 2 | KnowledgePage > 展開の読み込み中に続けて押す・自動展開と重なっても、子を二重に入れない | 合格 |
| 3 | KnowledgePage > 子の読み込み中に親が畳まれたら、子は入れない | 合格 |
| 4 | KnowledgePage > サイドバーの開閉(knowledge-view 12) > 検索のタブの行に閉じるボタンを出し、押すと帯に畳んで開くボタンだけを出す。ツリーの展開・検索の入力・ファイルの表示は残り、フォーカスが移る | 合格 |
| 5 | KnowledgePage > サイドバーの開閉(knowledge-view 12) > 未登録のナレッジ(検索欄なし)でも、先頭の右端に閉じるボタンを出す。チャット画面とは別のキーに保存する | 合格 |
| 6 | KnowledgePage > サイドバーの開閉(knowledge-view 12) > 保存した閉じた状態で始まる | 合格 |
| 7 | KnowledgePage > ツリーの読み直し(knowledge-view 11) > 開いていたディレクトリを開いたまま読み直し、増えた項目を入れて消えた項目を外す。ファイルの表示と URL は変えない | 合格 |
| 8 | KnowledgePage > ツリーの読み直し(knowledge-view 11) > 失敗したらそれまでのツリーを残してエラーを出し、次に読み直せたらエラーを消す | 合格 |
| 9 | KnowledgePage > ツリーの読み直し(knowledge-view 11) > 読み直しの間に開き直したディレクトリの子を二重に入れない | 合格 |
| 10 | KnowledgePage > 一覧取得の失敗を表示 | 合格 |
| 11 | KnowledgePage > 空のナレッジ | 合格 |
| 12 | KnowledgePage > クエリでファイルを開き、祖先ディレクトリを展開・選択表示 | 合格 |
| 13 | KnowledgePage > 原本 Excel を root=originals で開く(ツリーは展開しない) | 合格 |
| 14 | KnowledgePage > 種別ごとの表示 { kind: 'markdown', …(3) } | 合格 |
| 15 | KnowledgePage > 種別ごとの表示 { kind: 'markdown', content: undefined } | 合格 |
| 16 | KnowledgePage > 種別ごとの表示 { kind: 'text', content: 'TEXT' } | 合格 |
| 17 | KnowledgePage > 種別ごとの表示 { kind: 'text', format: 'c', …(1) } | 合格 |
| 18 | KnowledgePage > 種別ごとの表示 { kind: 'text', format: 'csv', …(1) } | 合格 |
| 19 | KnowledgePage > 種別ごとの表示 { kind: 'text', format: 'tsv', …(1) } | 合格 |
| 20 | KnowledgePage > 種別ごとの表示 { kind: 'image' } | 合格 |
| 21 | KnowledgePage > 種別ごとの表示 { kind: 'html', …(2) } | 合格 |
| 22 | KnowledgePage > 種別ごとの表示 { kind: 'word', preview: [Object] } | 合格 |
| 23 | KnowledgePage > 種別ごとの表示 { kind: 'powerpoint', …(1) } | 合格 |
| 24 | KnowledgePage > 種別ごとの表示 { kind: 'pdf', preview: [Object] } | 合格 |
| 25 | KnowledgePage > 種別ごとの表示 { kind: 'excel', sheets: undefined } | 合格 |
| 26 | KnowledgePage > 種別ごとの表示 { kind: 'excel', …(2) } | 合格 |
| 27 | KnowledgePage > 種別ごとの表示 { kind: 'other' } | 合格 |
| 28 | KnowledgePage > 原本の種類をボタンに出す o/b.xlsx | 合格 |
| 29 | KnowledgePage > 原本の種類をボタンに出す o/手順.pdf | 合格 |
| 30 | KnowledgePage > 原本の種類をボタンに出す o/図.png | 合格 |
| 31 | KnowledgePage > 表示形式名を見出し情報に出し、TSV はタブで区切る | 合格 |
| 32 | KnowledgePage > 種類名・表示形式名 { kind: 'html', …(1) } | 合格 |
| 33 | KnowledgePage > 種類名・表示形式名 { kind: 'word', preview: [Object] } | 合格 |
| 34 | KnowledgePage > 種類名・表示形式名 { kind: 'powerpoint', …(1) } | 合格 |
| 35 | KnowledgePage > 種類名・表示形式名 { kind: 'pdf', preview: { ok: false } } | 合格 |
| 36 | KnowledgePage > 種類名・表示形式名 { kind: 'text', format: 'xml', …(1) } | 合格 |
| 37 | KnowledgePage > 読み込み失敗・古い応答は無視 | 合格 |
| 38 | KnowledgePage > URL からファイルの指定が無くなったら、読み込み中のファイルの結果は使わない | 合格 |
| 39 | KnowledgePage > 404 / 400 は「ファイルが見つかりません」、その他の HTTP エラーは API のメッセージを表示する | 合格 |
| 40 | KnowledgePage > 検索結果の表示中はツリーを隠し(展開状態は保つ)、クリアで戻す(knowledge-view 8.2、8.3) | 合格 |
| 41 | KnowledgePage > URL の line をテキストの表示に渡し、不正な値は無視する(knowledge-view 8.7) | 合格 |
| 42 | KnowledgePage > 章へのスクロール > 章付き URL で開くと描画完了後にその章へ、章が無い・見つからないときは先頭を表示する | 合格 |
| 43 | KnowledgePage > 章へのスクロール > 章の指定だけが変わったときは開き直さずにスクロールし、ファイルが変わったときだけ開き直す | 合格 |
| 44 | KnowledgePage > 章へのスクロール > line を指定すると直前の見出しへ、行だけの変化でも開き直さずに移動し、章の指定を優先する(knowledge-view 8.7) | 合格 |
| 45 | KnowledgePage > 章へのスクロール > 検索結果で表示中の行を選び直すと、Markdown はもう一度直前の見出しへ移動する | 合格 |
| 46 | KnowledgePage > 章へのスクロール > Markdown 以外・読み込み中・行が変わらないときはスクロールしない | 合格 |
| 47 | KnowledgePage > 章へのスクロール > 同じファイル内の章リンクは URL に章を残してスクロールする | 合格 |
| 48 | KnowledgePage > ナレッジの切替 > ナレッジが 1 つなら選択欄を出さず、そのナレッジのツリーを読む | 合格 |
| 49 | KnowledgePage > ナレッジの切替 > URL にナレッジがなければ最初のナレッジを表示し、選択欄で選ぶと ?kb=<名前> に移る | 合格 |
| 50 | KnowledgePage > ナレッジの切替 > ファイルの URL ではそのファイルのナレッジを選び、名前とナレッジ内の相対パスを出す | 合格 |
| 51 | KnowledgePage > ナレッジの切替 > 未登録のナレッジは「ナレッジが見つかりません」と選択欄を出し、ツリー・ファイルを読まない | 合格 |
| 52 | KnowledgePage > ナレッジの切替 > ログイン後に設定が届いたら、選択中のナレッジのツリーに読み直し、開いているファイルを示す | 合格 |
| 53 | KnowledgePage > ナレッジの切替 > 切り替える前のナレッジのツリーの結果(成功・失敗)は使わない | 合格 |
| 54 | KnowledgePage > ナレッジの切替 > 読み直しの間にナレッジを切り替えたら、読み直しの結果(成功・失敗)は使わない。未登録のナレッジでは読み直さない | 合格 |
| 55 | KnowledgePage > ナレッジの切替 > ツリーの読み込みに失敗したらエラーを出す | 合格 |

### pages/login/login.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | LoginPage > タイトルと役割の説明「ナレッジの 案内人」を表示する | 合格 |
| 2 | LoginPage > 成功時はチャットへ、returnUrl があればそこへ(外部 URL は無視) | 合格 |
| 3 | LoginPage > 失敗時はエラーを表示 | 合格 |
| 4 | AccountPage > 確認不一致・成功・失敗 | 合格 |
| 5 | AccountPage > 送信中は続けて押しても 2 回目を送らない | 合格 |

### app.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | App > 設定を読み込みタイトルに反映、未ログインではナビを出さない | 合格 |
| 2 | App > ログイン済みでナビを表示、管理者のみ管理リンク、ログアウト | 合格 |
| 3 | routes > chatMatcher は /chat と /chat/:id のみ一致 | 合格 |
| 4 | routes > 各ページを遅延ロードできる | 合格 |

### core/chat.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | ChatService > 回答の中止 | 合格 |
| 2 | ChatService > セッション CRUD とメッセージ取得 | 合格 |
| 3 | ChatService > upload は multipart で送る | 合格 |
| 4 | ChatService > ask: CSRF ヘッダ付きで送信し SSE を受け取る | 合格 |
| 5 | ChatService > ask: CSRF Cookie が無い場合は空ヘッダ | 合格 |
| 6 | ChatService > ask: エラー応答はメッセージ付きで例外 | 合格 |
| 7 | ChatService > ask: ログイン切れ(401)はログイン状態を消してログイン画面へ戻す | 合格 |
| 8 | ChatService > 既定の fetchFn はグローバル fetch を呼ぶ | 合格 |

### core/guards-interceptor.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | guards > authGuard: ログイン済みは通過、未ログインは returnUrl 付きでログインへ | 合格 |
| 2 | guards > adminGuard: 管理者のみ通過 | 合格 |
| 3 | authInterceptor > API の 401 で状態をクリアしてログインへ | 合格 |
| 4 | authInterceptor > 認証 API の 401 や他のエラーはそのまま | 合格 |

### core/sse.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | readSse > チャンク境界をまたぐイベントを復元する | 合格 |
| 2 | readSse > 末尾が空白のみなら何もしない | 合格 |

### core/auth.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | AuthService > loadConfig: 成功時は反映、失敗時は既定値 | 合格 |
| 2 | AuthService > ensureLoaded: 初回のみ問い合わせ、401 なら null | 合格 |
| 3 | AuthService > login / logout(失敗してもクリア)/ changePassword / clear | 合格 |

### core/knowledge-admin.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | KnowledgeService > tree / file / rawUrl | 合格 |
| 2 | KnowledgeService > rawBuffer: バイト列で取得する | 合格 |
| 3 | KnowledgeService > search: 指定を 0 / 1 で送り、ディレクトリは指定時だけ送る | 合格 |
| 4 | KnowledgeService > STRICT_CODEC: 予約文字をすべてエンコードし、デコードできる | 合格 |
| 5 | AdminService > ユーザ管理 | 合格 |
| 6 | AdminService > 設定・接続テスト・AGENTS.md | 合格 |
| 7 | AdminService > SKILL | 合格 |
| 8 | AdminService > フィードバック | 合格 |
| 9 | AdminService > SKILL の zip: ダウンロードのリンクと、zip の読み込み(multipart で file を送る) | 合格 |
| 10 | AdminService > 溜めた変更をまとめて保存する(メモは空なら送らない)・版のメモを保存する | 合格 |
| 11 | AdminService > AGENT 設定の版の一覧・ファイル・戻す | 合格 |
| 12 | AdminService > 確認用の質問の一覧・登録・変更・削除と、実行 | 合格 |
| 13 | AdminService > AGENT 設定のファイルの一覧・読み書き・名前の変更 | 合格 |
| 14 | AdminService > 統計は期間と時差を送る | 合格 |
| 15 | AdminService > 監査ログ・システム・クリーンアップ | 合格 |
| 16 | AdminService.agentTrial > CSRF ヘッダ付きで送り、done 以外のイベントを渡す | 合格 |
| 17 | AdminService.agentTrial > 実行前の拒否はサーバの文言で例外にする | 合格 |

### core/util.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | util > errorMessage: API エラー本文・詳細・接続不可・その他 | 合格 |
| 2 | util > readCookie | 合格 |
| 3 | util > formatBytes | 合格 |
| 4 | util > formatDateTime: 端末の時刻でゼロ埋めし、読めない日時は空文字 | 合格 |
| 5 | util > formatDuration: 1 分未満は小数 1 桁の秒、1 分以上は分と 2 桁の秒 | 合格 |
| 6 | util > splitKnowledgePath: 先頭をナレッジの名前にし、空のパスでは名前なし | 合格 |
| 7 | util > originalKind(a/表.xlsx) | 合格 |
| 8 | util > originalKind(a/表.XLSM) | 合格 |
| 9 | util > originalKind(表.xls) | 合格 |
| 10 | util > originalKind(a/手順.pdf) | 合格 |
| 11 | util > originalKind(a/構成.docx) | 合格 |
| 12 | util > originalKind(a/構成.doc) | 合格 |
| 13 | util > originalKind(a/資料.pptx) | 合格 |
| 14 | util > originalKind(a/資料.ppt) | 合格 |
| 15 | util > originalKind(a/図.png) | 合格 |
| 16 | util > originalKind(a.pdf/README) | 合格 |
| 17 | util > originalKind(a/.pdf) | 合格 |
| 18 | util > knowledgeQuery | 合格 |
| 19 | util > copyText > 安全なコンテキストでは Clipboard API で書き込む | 合格 |
| 20 | util > copyText > HTTP(安全でないコンテキスト)では execCommand で代替し、一時要素を残さない | 合格 |
| 21 | util > copyText > Clipboard API が拒否されたら代替し、代替も失敗・例外なら false | 合格 |
| 22 | util > copyText > defaultView が無くても代替手段を使う(既定は document) | 合格 |

### pages/chat/chat-parts.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | RouteTrailComponent > 経路を段ごとに並べ、環境がない段を省き、エージェントだけを強調する | 合格 |
| 2 | RouteTrailComponent > 確定前は「見極め中」と受け取ったエージェントを表示し、指定がなければ何も出さない | 合格 |
| 3 | ClarifyCardComponent > 問い・理由・同じ重さの選択肢を出し、押した選択肢を通知する | 合格 |
| 4 | ClarifyCardComponent > 回答済みは読み取り専用で印を付け、無効のときは押せない。理由がなければ出さない | 合格 |
| 5 | ThoughtListComponent > 考えとコマンドに印を付け、コマンドは等幅で、HTML として解釈しない | 合格 |
| 6 | ThoughtListComponent > 生成中の表示は追加のたびに末尾までスクロールする | 合格 |
| 7 | FeedbackBarComponent > 正常・確認の回答にだけ評価のボタンを出す(遮断・エラーには出さない) | 合格 |
| 8 | FeedbackBarComponent > 押すとすぐ保存して選択状態にし、メモ欄を開く。メモを保存すると下に出て、編集できる | 合格 |
| 9 | FeedbackBarComponent > 選択中をもう一度押すと取り消す | 合格 |
| 10 | FeedbackBarComponent > 保存中は選択状態を先に出してボタンを無効にし、失敗したら元に戻してエラーを出す | 合格 |
| 11 | HistorySearchComponent > 検索欄を出し、入力が止まってから検索して、名前と一致した質問を強調して出す | 合格 |
| 12 | HistorySearchComponent > Enter ですぐ検索し、前の検索の遅れた結果・失敗で上書きしない | 合格 |
| 13 | HistorySearchComponent > 前後の空白は除き、空白だけなら検索しない | 合格 |
| 14 | HistorySearchComponent > 打ち切りを示し、30 件を超えた旨を出す | 合格 |
| 15 | HistorySearchComponent > クリア・Esc・空にすると一覧に戻し、結果を消す | 合格 |
| 16 | HistorySearchComponent > 失敗したらエラーを出して検索語を残し、次の成功で消す | 合格 |
| 17 | HistorySearchComponent > 生成中は結果から開けない(検索はできる) | 合格 |

### shared/excel-grid.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | excel-grid > colLetter: A〜Z、AA 以降 | 合格 |
| 2 | excel-grid > 非表示(寸法 0)の行・列を除き、格子の大きさを列幅・行の高さの合計にする | 合格 |
| 3 | excel-grid > 結合: 可視の行・列だけで数え、起点が非表示なら最初の可視セルを起点にし、覆われたセルは含めない | 合格 |
| 4 | excel-grid > 結合範囲がすべて非表示なら描画しない | 合格 |
| 5 | excel-grid > 収まらない文字は、右の次の値・結合のあるセルの手前まではみ出す。数値・折り返し・右寄せ・中央・結合は対象外 | 合格 |
| 6 | excel-grid > 右端より右に列がない長い文字には、空の列を足す(上限あり) | 合格 |
| 7 | excel-grid > 非表示の列は飛ばしてはみ出し、別の行の結合が覆う列では止める。罫線があるときは塗りを重ねない | 合格 |
| 8 | excel-grid > 値だけあるセルの手前で止める。自分の上下の罫線の分だけ、文字を入れる高さを減らす。塞がれた行は列を足さない | 合格 |
| 9 | excel-grid > cellCss: 全項目の対応づけ、不正な色の無視、罫線の色の既定 | 合格 |

### pages/knowledge/text-view.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | parseDelimited > 引用符内の区切り文字・改行・"" を 1 つのセルとして扱う | 合格 |
| 2 | parseDelimited > CRLF・CR・BOM・末尾の改行なし・空のセル | 合格 |
| 3 | parseDelimited > タブ区切りと、列数の不ぞろいを最大の列数にそろえる | 合格 |
| 4 | parseDelimited > 空の入力・途中の引用符 | 合格 |
| 5 | TextViewComponent > lineCount と FORMAT_LABELS | 合格 |
| 6 | TextViewComponent > プレーンテキストは行番号付きで色分けしない | 合格 |
| 7 | TextViewComponent > コード形式は色分けし、内容・形式の変更に追従する | 合格 |
| 8 | TextViewComponent > 色分けできない場合は色分けせずに表示し、古い結果は捨てる | 合格 |
| 9 | TextViewComponent > line の行に帯を重ねて移動し、行数を超える指定は最終行、0 以下・null は帯なし(knowledge-view 8.7) | 合格 |
| 10 | TextViewComponent > 大きいファイルは理由を添える | 合格 |
| 11 | CsvViewComponent > 先頭行を見出しにした表で表示し、テキストに切り替えられる | 合格 |
| 12 | CsvViewComponent > line を指定すると「テキスト」に切り替えて該当行を強調する(knowledge-view 8.7) | 合格 |
| 13 | CsvViewComponent > 別のファイルに移ると表示を選び直す(行の指定が無ければ表に戻る) | 合格 |
| 14 | CsvViewComponent > 上限を超える行は省略して案内し、空のファイルはテキストで表示する | 合格 |

### pages/knowledge/office-view.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | parseHtmlUrl / isWebLink / sanitizeLinks > parseHtmlUrl | 合格 |
| 2 | parseHtmlUrl / isWebLink / sanitizeLinks > isWebLink と sanitizeLinks | 合格 |
| 3 | HtmlViewComponent > line を指定するとソースに切り替えて該当行を強調し、ソースが無ければ表示のまま(knowledge-view 8.7) | 合格 |
| 4 | HtmlViewComponent > sandbox の枠に表示し、表示とソースを切り替える。サーバの配信口以外の URL は使わない | 合格 |
| 5 | HtmlViewComponent > 読み込み後に高さを文書に合わせ、リンクを処理する | 合格 |
| 6 | OfficeViewComponent > Word を描画し、リンクを制限し、表示幅に合わせて縮小する | 合格 |
| 7 | OfficeViewComponent > PowerPoint を外部メディアを読まない設定で描画し、スライドに番号を付ける。切り替え・破棄で後片付けする | 合格 |
| 8 | OfficeViewComponent > 事前確認の失敗・取得や描画の失敗では案内を出し、描画済みの部分は残す | 合格 |
| 9 | OfficeViewComponent > 古い描画の結果は捨てる | 合格 |
| 10 | OfficeViewComponent > 既定のローダはライブラリを動的に読み込む | 合格 |

### pages/knowledge/knowledge-search.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | splitRanges > 一致位置で分け、並べ替え・重なりの統合・範囲外の切り詰めを行う | 合格 |
| 2 | headingIndexAt > フロントマター・フェンス内・HTML ブロックの続きを除き、ATX・セットテキスト・HTML の見出しを数える | 合格 |
| 3 | headingIndexAt > 見出しがない・CRLF・フロントマターなし | 合格 |
| 4 | headingIndexAt > 描画と同じ字句解析で、引用・リストの中の見出し・HTML の見出しも数える(コメント・コードの中は数えない) | 合格 |
| 5 | headingIndexAt > サニタイズで消える・描画されない HTML の中の見出しは数えず、表のセルの見出しはブロックの先頭の行とする | 合格 |
| 6 | KnowledgeSearchComponent > 用語辞書で広げた言葉を示し、入力した言葉だけで検索し直せる | 合格 |
| 7 | KnowledgeSearchComponent > 検索欄の指定を送り、空の検索語では検索しない | 合格 |
| 8 | KnowledgeSearchComponent > 全文検索の結果: ファイルごとの件数、行番号、強調、切り詰め、残りの行数、開いているファイルの強調 | 合格 |
| 9 | KnowledgeSearchComponent > ファイル名検索の結果: 名前の強調とディレクトリ、アイコン | 合格 |
| 10 | KnowledgeSearchComponent > 打ち切り・サイズ超過・0 件の表示 | 合格 |
| 11 | KnowledgeSearchComponent > 正規表現の誤りは欄ごとに表示し、その他のエラーは結果の場所に表示する | 合格 |
| 12 | KnowledgeSearchComponent > 検索中の表示、古い応答の破棄、クリアで閉じる | 合格 |
| 13 | KnowledgeSearchComponent > 画面を離れると、実行中の検索の要求を切断する | 合格 |
| 14 | KnowledgeSearchComponent > 選択中のナレッジ(kb)で検索し、ナレッジが変わったら結果を閉じる | 合格 |
| 15 | KnowledgeSearchComponent > ナレッジが未定から決まったときは結果を閉じない | 合格 |
| 16 | KnowledgeSearchComponent > 未定(null)を挟んで別のナレッジになったら結果を閉じ、同じナレッジに戻ったら閉じない | 合格 |
| 17 | KnowledgeSearchComponent > 画面の設定を読み込むまでは検索を始めない(ボタンも無効) | 合格 |

### pages/admin/admin-feedback.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | AdminFeedbackComponent > 一覧: 既定は未対応・50 件。評価・利用者・状態を出し、絞り込みで読み直し、さらに読み込む | 合格 |
| 2 | AdminFeedbackComponent > 一覧: 失敗はエラー。遅れて返った前の応答は捨てる。空なら案内 | 合格 |
| 3 | AdminFeedbackComponent > 詳細: 質問・対象システム・経路・思考の過程・回答(Markdown)・メモ・モデルを出し、もう一度押すと閉じる | 合格 |
| 4 | AdminFeedbackComponent > 状態の切り替え・削除(確認)・失敗 | 合格 |
| 5 | AdminFeedbackComponent > 改善案: 選んで作る。上限を超えては選べない。モデルを選べ、作成中はボタンを無効にする | 合格 |
| 6 | AdminFeedbackComponent > 改善案: モデルの一覧が取れなくても既定のモデルで作れる | 合格 |
| 7 | AdminFeedbackComponent > 改善案のパスを、選んだ構成のパスで見せる(構成を読めなければ Codex) | 合格 |
| 8 | AdminFeedbackComponent > 改善案: 差分と理由を出し、「修整を仮適用」で未保存の変更に加える。使ったものは「修整を取り入れず対応完了」で対応済みにする | 合格 |
| 9 | AdminFeedbackComponent の自動の改善案 > 一覧は失敗した行に理由を出して開けず、開くと見出しに日時と件数を出し、閉じられる | 合格 |
| 10 | AdminFeedbackComponent の自動の改善案 > 開けない・読めないときはエラーを出す。改善案が無ければ開かない | 合格 |
| 11 | AdminFeedbackComponent の自動の改善案 > 手で改善案を作ると自動の表示を外し、対応完了で一覧を読み直す | 合格 |
| 12 | AdminFeedbackComponent の自動の改善案 > 理由を付けて採用しない: 記録してから対応済みにする。記録に失敗したら理由を残し、対応済みにしない | 合格 |
| 13 | AdminFeedbackComponent の自動の改善案 > 不採用の改善案は理由を出して「採用しない」を出さない。記録の一覧から確認して削除できる | 合格 |
| 14 | DiffViewComponent > diffRows は追加・削除・同じ行を並べ、変わらない行が続くところを前後 3 行を残して畳む | 合格 |
| 15 | DiffViewComponent > 畳んだ行を押すと開き、内容が変わったら閉じる | 合格 |

### pages/admin/admin-stats.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | AdminStatsComponent > 既定の 30 日と時差で読み込み、注記・主な数値を出す | 合格 |
| 2 | AdminStatsComponent > サブエージェントの表: 呼び出し回数の棒・登録なし・0 回。なければ出さない | 合格 |
| 3 | AdminStatsComponent > SKILL の表: 並び・棒・削除済み・0 回・経路なし、システム・モデルの表 | 合格 |
| 4 | AdminStatsComponent > 版ごとの表: 新しい版から。版・操作・件数・時間・評価・率と、次に古い評価のある版との差。削除済み・記録なし・注記 | 合格 |
| 5 | AdminStatsComponent > 版ごとの差の計算: 下がる・同じ・評価のない版を飛ばす・比べる版がない | 合格 |
| 6 | AdminStatsComponent > 版ごとの記録がなければ表の代わりに「この期間の記録はありません」を出す | 合格 |
| 7 | AdminStatsComponent > システム・モデル・SKILL の記録がなければその旨を出す | 合格 |
| 8 | AdminStatsComponent > 期間を選び直すと読み直し、遅れて返った古い応答は捨てる | 合格 |
| 9 | AdminStatsComponent > 遅れて失敗した古い要求のエラーは出さない | 合格 |
| 10 | AdminStatsComponent > 空の期間は「この期間の記録はありません」で、グラフと表は出さない | 合格 |
| 11 | AdminStatsComponent > 失敗はエラーを出し、成功したら消す。前の表示は残す | 合格 |
| 12 | AdminStatsComponent > 時間・率の表示 | 合格 |
| 13 | AdminStatsComponent のグラフ > 日ごとの値を 3 つのグラフに渡す | 合格 |
| 14 | AdminStatsComponent の読み込み前 > 統計がなければグラフの値は空、棒は 0。SKILL がすべて 0 回なら棒は 0 | 合格 |

### pages/admin/stats-chart.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | StatsChartComponent > 目盛りの計算 | 合格 |
| 2 | StatsChartComponent > 縦棒: 値のある日だけ棒、目盛り、7 日は日付をすべて出す。表で見る | 合格 |
| 3 | StatsChartComponent > 30 日・90 日は最新の日から 5 日・15 日ごとに日付を出す | 合格 |
| 4 | StatsChartComponent > 折れ線: 記録のない日で線を切り、点は記録のある日だけ。表は「—」 | 合格 |
| 5 | StatsChartComponent > 折れ線: 最後まで記録が続けば最後の線も描く。すべて記録なしなら線なし | 合格 |
| 6 | StatsChartComponent > 上下の縦棒: 0 を中心に上下の大きい方で目盛り、凡例、上・下の棒、表は 2 列 | 合格 |
| 7 | StatsChartComponent > ポインタを重ねると補助線と吹き出し、外れると消す | 合格 |
| 8 | StatsChartComponent > キーボード: ←/→・Home/End で日を移り、ほかのキーとフォーカスが外れたら | 合格 |
| 9 | StatsChartComponent > 日がなければキーは何もしない | 合格 |

### pages/admin/agent-config.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | agent-labels > 保存の場所のパスを構成のパスにする | 合格 |
| 2 | agent-labels > 操作の文言 | 合格 |
| 3 | buildTree > 根は指示ファイルと SKILL のディレクトリ。フォルダが先、名前の順 | 合格 |
| 4 | AGENT 設定の画面 > ツリーと履歴を読み込み、何も開いていなければ案内を出す。SKILL のフォルダには説明 | 合格 |
| 5 | AGENT 設定の画面 > 点検: 開いた直後に点検し、編集が止まってから送り直す。件数・重さの印・行、指摘を押すとその行を選ぶ(プレビューからは編集に戻る) | 合格 |
| 6 | AGENT 設定の画面 > 点検: 失敗しても保存でき、別のファイルを開くと前の指摘を消して新しいファイルを点検する(遅れた応答は捨てる) | 合格 |
| 7 | AGENT 設定の画面 > AI に渡る内容: 編集中の内容のプレビューを出し、編集に戻すと内容が残る。渡す / 渡さない SKILL と未設定の警告 | 合格 |
| 8 | AGENT 設定の画面 > AI に渡る内容: SKILL のファイル・渡す SKILL なし・読み込み中・失敗・古い応答の破棄、ファイルを開く・差分で編集に戻る | 合格 |
| 9 | AGENT 設定の画面 > 試し実行の欄を履歴の下で開閉し、開いているファイルと編集中の内容を渡し、別のファイルを開いても結果を保つ | 合格 |
| 10 | AGENT 設定の画面 > 履歴の読み込みの失敗を出す | 合格 |
| 11 | AGENT 設定の画面 > ツリーを読めなければエラーを出し、システム情報が読めなくても表なしで編集できる | 合格 |
| 12 | AGENT 設定の画面 > フォルダを開閉し、ファイルを左クリックで開く。指示ファイルは自動生成・説明・表が出る | 合格 |
| 13 | AGENT 設定の画面 > SKILL のファイルは参照するナレッジ・説明を出し、開くと上のフォルダが開く | 合格 |
| 14 | AGENT 設定の画面 > 編集は未保存の変更として溜まり、別のファイルを開いても確認なしで残る。元の内容に戻せば変更なしに戻る | 合格 |
| 15 | AGENT 設定の画面 > 続けて開いたとき、遅れて返った前のファイルの内容は使わない。読めなければエラー | 合格 |
| 16 | AGENT 設定の画面 > 未保存の変更をメモとまとめて保存し、変更とメモを空にして、ツリー・開いているファイル・履歴を読み直す。変更がなければ何もしない | 合格 |
| 17 | AGENT 設定の画面 > 改善案の仮適用: 開く場所を受けて一覧を開き、保存できたらフィードバックを対応済みにする(失敗は知らせ、破棄では対応済みにしない) | 合格 |
| 18 | AGENT 設定の画面 > メモの欄の Enter で保存する(日本語入力の変換中は除く)。何も変わらなければその旨を出す。履歴がまだなければ読んで base にする | 合格 |
| 19 | AGENT 設定の画面 > 保存に失敗したら、変更とメモを保ってエラーを帯の下に出す。競合(409)は履歴を読み直して促す | 合格 |
| 20 | AGENT 設定の画面 > 設定から自動生成: 確認して編集欄に入れ(未保存の変更になる)、保存はしない。取り消し・失敗・指示ファイル以外では変えない | 合格 |
| 21 | AGENT 設定の画面 > SKILL の zip の取り込みと書き出し > 書き出し: 保存済みの SKILL だけに出し、ダウンロードのリンクを押す。未保存の変更があれば確かめる | 合格 |
| 22 | AGENT 設定の画面 > SKILL の zip の取り込みと書き出し > 取り込み: zip を選ぶと SKILL ごとの新規・置き換えと取り込まないファイルを出し、取り消せる | 合格 |
| 23 | AGENT 設定の画面 > SKILL の zip の取り込みと書き出し > 取り込み: 失敗はエラーに出して何も加えない | 合格 |
| 24 | AGENT 設定の画面 > SKILL の zip の取り込みと書き出し > 取り込み: 「未保存の変更に加える」で置き換えは編集・削除・追加、新規は追加にし、メモと開くファイルを設定する | 合格 |
| 25 | AGENT 設定の画面 > SKILL の zip の取り込みと書き出し > 取り込み: 保存済みと同じ内容なら変更なし。メモが入っていれば残す。未保存の変更がある SKILL は確かめ、取り消したら何も加えない | 合格 |
| 26 | AGENT 設定の画面 > SKILL の zip の取り込みと書き出し > 取り込み: 保存済みの内容を読めなければ、何も加えずエラー。削除した SKILL は、同じパスの置き換えとして戻る | 合格 |
| 27 | AGENT 設定の画面 > 右クリックのメニュー > 場所に応じた項目を出す。指示ファイル・SKILL.md には出さない | 合格 |
| 28 | AGENT 設定の画面 > 右クリックのメニュー > キーボード: メニューキー・Shift+F10 で出し、↑↓ で選び、Esc で閉じて項目に戻る。外を押すと閉じる | 合格 |
| 29 | AGENT 設定の画面 > 右クリックのメニュー > ツリーのキーボード: ↑↓ で移動、→← で開閉・親へ、Enter で開く | 合格 |
| 30 | AGENT 設定の画面 > 右クリックのメニュー > 新しい SKILL: 名前と説明を入れると、雛形の SKILL.md が未保存の変更(追加)になって開く。API は呼ばない | 合格 |
| 31 | AGENT 設定の画面 > 右クリックのメニュー > 新しいサブエージェント・フック: 雛形が未保存の変更(追加)になって開く。重複はその場で誤りを出す | 合格 |
| 32 | AGENT 設定の画面 > 右クリックのメニュー > 新しいファイル: フォルダからの相対パスで作り、空で開く | 合格 |
| 33 | AGENT 設定の画面 > 右クリックのメニュー > 名前の入力の誤りはその場で出し、未保存の変更に加えない(既にある・名前の規則・フォルダと同名・SKILL をまたぐ) | 合格 |
| 34 | AGENT 設定の画面 > 右クリックのメニュー > 名前の変更: 今の名前を入れて出し、変えたら未保存の変更になる(フォルダは中のファイルすべて)。開いていたファイルは新しいパスで開いたまま | 合格 |
| 35 | AGENT 設定の画面 > 右クリックのメニュー > 名前の変更の誤り: 同じパスがある・SKILL をまたぐ・SKILL.md・自分の中・SKILL の名前の規則 | 合格 |
| 36 | AGENT 設定の画面 > 右クリックのメニュー > 入力: 空・同じ名前は何もしない。Esc・取り消し・外のクリックで閉じる | 合格 |
| 37 | AGENT 設定の画面 > 右クリックのメニュー > 削除: ファイル・フォルダ・SKILL は確認なしで未保存の変更(削除)になり、取り消し線で残る。開いていたファイルがなくなれば閉じる | 合格 |
| 38 | AGENT 設定の画面 > 右クリックのメニュー > 削除を取り消せないとき(同じパスに新しいファイルを作っていた)は説明を出す | 合格 |
| 39 | AGENT 設定の画面 > 未保存の変更の帯 > 件数を押すと一覧を開き、種類・パス(名前の変更は元 → 新)・差分・元に戻すを出す。パスを押すとそのファイルを開く。削除は開かない | 合格 |
| 40 | AGENT 設定の画面 > 未保存の変更の帯 > 差分: 保存済み → 作業中を編集エリアに出し、閉じると編集欄に戻る(追加は前なし、削除は後なし、名前の変更だけなら同じ内容) | 合格 |
| 41 | AGENT 設定の画面 > 未保存の変更の帯 > 元に戻す: 変更・追加・名前の変更・削除をそれぞれ保存済みの状態に戻し、開いていたファイルは読み直す(なくなれば閉じる)。差分も閉じる | 合格 |
| 42 | AGENT 設定の画面 > 未保存の変更の帯 > すべて破棄: 確認して未保存の変更とメモを捨て、開いていたファイルは保存済みの内容で読み直す(新しいファイルは閉じる)。取り消せる | 合格 |
| 43 | AGENT 設定の画面 > 未保存の変更の帯 > 未保存の変更を残したままブラウザを閉じようとすると警告する。変更がなければしない | 合格 |
| 44 | AGENT 設定の画面 > 未保存の変更の帯 > ツリー・開いているファイルの外でも、変更は別の画面を開き直しても残る(ルートのサービスが保つ) | 合格 |
| 45 | AGENT 設定の画面 > 版のメモ > メモを一覧に出す(長いときは title に全文)。メモのない版には出さない | 合格 |
| 46 | AGENT 設定の画面 > 版のメモ > メモを書く: 詳細から入力し、Enter・ボタンで保存。一覧のメモを差し替え、履歴は読み直さない。空で保存すると消える | 合格 |
| 47 | AGENT 設定の画面 > 版のメモ > Esc・取り消し・版を閉じると入力をやめる。保存の失敗は欄の下に出し、入力を保つ | 合格 |
| 48 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 比べる版の選択肢は「直前の版」と、開いた版以外の版(最新は「現在」) | 合格 |
| 49 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 版を選ぶと 2 つの版の間で変わったファイルを出し、直前の版に戻すと元の一覧に戻る | 合格 |
| 50 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 読み込み中は案内を出し、違いがなければ「違いはありません」 | 合格 |
| 51 | AGENT 設定の画面 > 任意の 2 つの版の比較 > ファイルを押すと 2 つの版の差分を出し、開いた版に戻せる(確認つき) | 合格 |
| 52 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 削除されたファイルでも、開いた版に中身があれば戻せる。なければ戻すボタンを出さない。最新の版を開いているときも出さない | 合格 |
| 53 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 削除の差分を比べたファイルの確認文は「削除する前」ではなく版の内容に戻す | 合格 |
| 54 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 版を閉じる・開き直すと比べていた状態を解き、開いていた差分も閉じる | 合格 |
| 55 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 選び直すと古い差分を閉じる。通常の差分は閉じない | 合格 |
| 56 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 読み込みに失敗したらエラーを出して比べる前に戻す。遅れて返った前の結果は捨てる | 合格 |
| 57 | AGENT 設定の画面 > 任意の 2 つの版の比較 > 差分の読み込みの失敗はエラーに出し、遅れて返った前のファイルの結果は捨てる | 合格 |
| 58 | AGENT 設定の画面 > 履歴・差分・戻す > 版を押すと変わったファイルと戻すボタンが出て、もう一度押すと閉じる。続きを読み込める | 合格 |
| 59 | AGENT 設定の画面 > 履歴・差分・戻す > ファイルを押すと編集エリアに差分を出し、編集欄の内容を保つ。差分を閉じると戻る | 合格 |
| 60 | AGENT 設定の画面 > 履歴・差分・戻す > 差分: 最新の版は戻すボタンを出さず、削除のファイルは削除前に戻す。読み込み中・古い応答・失敗 | 合格 |
| 61 | AGENT 設定の画面 > 履歴・差分・戻す > ファイルを戻す: 確認(保存していない内容の注意)・最新の版を base に送り、開いているファイルを読み直す | 合格 |
| 62 | AGENT 設定の画面 > 履歴・差分・戻す > 削除前に戻す: previous の版を送る。開いていないファイルなら注意を出さない | 合格 |
| 63 | AGENT 設定の画面 > 履歴・差分・戻す > 全体を戻す: 開いていたファイルがなくなったら閉じる。変わらなければその旨を出す | 合格 |
| 64 | AGENT 設定の画面 > 履歴・差分・戻す > SKILL を削除前に戻す: previous の版を skill で送る | 合格 |
| 65 | AGENT 設定の画面 > 履歴・差分・戻す > 戻す前にほかの変更があれば(409)履歴を読み直して促し、400 はそのエラーを出す | 合格 |
| 66 | AGENT 設定の画面 > 同時編集の警告 > 最新の版を作業の元にし、保存はその版を基準に送る。履歴を読み直しても元は変わらない | 合格 |
| 67 | AGENT 設定の画面 > 同時編集の警告 > 新しい版がなければ何もしない。確かめに失敗しても何も言わない | 合格 |
| 68 | AGENT 設定の画面 > 同時編集の警告 > 未保存の変更がなければ読み直して知らせる | 合格 |
| 69 | AGENT 設定の画面 > 同時編集の警告 > 重ならなければ取り込み、未保存の変更を保つ(開いているファイルは読み直す) | 合格 |
| 70 | AGENT 設定の画面 > 同時編集の警告 > 取り込んで、開いていたファイルがなくなっていたら閉じる。差分を出している間は開き直さない | 合格 |
| 71 | AGENT 設定の画面 > 同時編集の警告 > 重なるときは警告を出して保存を止める。ファイルを押すと差分、承知すれば保存できる | 合格 |
| 72 | AGENT 設定の画面 > 同時編集の警告 > 名前を変えたファイルの元のパスとも重なりを調べ、Enter でも保存しない。差分を読めなければエラー | 合格 |
| 73 | AGENT 設定の画面 > 同時編集の警告 > 作業の元の版が履歴から消えているときは、すべて重なるとする | 合格 |
| 74 | AGENT 設定の画面 > 同時編集の警告 > 未保存の変更がなくなったら(破棄・元に戻す)警告を消して、相手の版を作業の元にする | 合格 |
| 75 | AGENT 設定の画面 > 同時編集の警告 > 保存が 409 なら確かめ直す: 重ならなければ取り込んで促し、重なれば警告、変わっていなければ従来の案内 | 合格 |
| 76 | AGENT 設定の画面 > 同時編集の警告 > 30 秒ごとと画面に戻ったときに確かめ、破棄で止める。保存中・確かめ中は重ねない | 合格 |

### pages/admin/config-trial.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | 試し実行の欄 > モデル・対象システムの選択肢と説明を出す。システムがなければ選択欄を出さない | 合格 |
| 2 | 試し実行の欄 > モデルを読めなければエラーを出す | 合格 |
| 3 | 試し実行の欄 > 「編集中の内容で試す」は保存していない変更があるときだけ選べ、既定で選ぶ。選べば編集中の内容を送る | 合格 |
| 4 | 試し実行の欄 > ファイルを開いていなければ保存済みの設定で実行し、システムの指定なしは null | 合格 |
| 5 | 試し実行の欄 > 空の質問では実行できず、Ctrl+Enter・⌘+Enter で実行する | 合格 |
| 6 | 試し実行の欄 > 経過を逐次出し、結果に経路・確認・回答・出力・時間とモデルを出す。実行中は実行できない | 合格 |
| 7 | 試し実行の欄 > 回答の本文・経路・出力のない結果 | 合格 |
| 8 | 試し実行の欄 > error イベントと、実行前の拒否をエラーとして出し、経過は残す | 合格 |
| 9 | 試し実行の欄 > 止めると中止し、エラーを出さずに「止めました」を出す。破棄でも止める | 合格 |

### pages/admin/admin-eval.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | 確認用の質問集 > 補助の関数: 状態の表示名・見出し・語句の行分け | 合格 |
| 2 | 確認用の質問集 > 空なら案内を出し、実行できない | 合格 |
| 3 | 確認用の質問集 > 質問の一覧に、システム・SKILL・語句・メモと、最新の実行の結果を出す | 合格 |
| 4 | 確認用の質問集 > 質問を追加する。語句は行ごとに分け、SKILL とシステムを選べる | 合格 |
| 5 | 確認用の質問集 > 質問を編集する。削除済みの SKILL は印を付けて残す。400 は入力欄に出し、取り消せる | 合格 |
| 6 | 確認用の質問集 > 質問を削除する(確認で取り消せる)。失敗はエラーを出す | 合格 |
| 7 | 確認用の質問集 > すべて実行すると経過を 2 秒ごとに読み直し、終わったら結果と合否を出す | 合格 |
| 8 | 確認用の質問集 > 開いたときに実行中なら経過から出し、止められる。破棄で読み直しをやめる | 合格 |
| 9 | 確認用の質問集 > 過去の実行を選ぶと、その結果を出す(最新の結果は変えない)。遅れた応答は捨てる | 合格 |
| 10 | 確認用の質問集 > 読み込み・開始・読み直し・選択・停止の失敗はエラーを出す | 合格 |
| 11 | 確認用の質問集 > 入力欄がないときの操作は何もしない。SKILL がなければその旨を出す | 合格 |

### core/agent-config-draft.service.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | AgentConfigDraftService > 始めは変更なし。変更があるうちは start で作業中のファイルを作り直さない。clear でメモごと戻す | 合格 |
| 2 | AgentConfigDraftService > 編集は元の内容に戻せば変更なし。存在しないパスは無視 | 合格 |
| 3 | AgentConfigDraftService > 追加・削除・名前の変更を変更として数え、toChanges に出す。削除したパスに作り直すと置き換えになる | 合格 |
| 4 | AgentConfigDraftService > 仮適用の目印: focus と feedbackIds は clear で feedbackIds だけ空にする | 合格 |
| 5 | AgentConfigDraftService > 元に戻す: 追加・変更・名前の変更・削除。元のパスが塞がっていれば戻せない | 合格 |
| 6 | AgentConfigDraftService > 未保存の変更があっても、保存済みの一覧の変化を取り込む(増えたファイルは変更なし・減ったファイルは除く。内容を変えたものは新しいファイルにする) | 合格 |
| 7 | AgentConfigDraftService > 作業の元の版は最初は null | 合格 |
| 8 | config-draft-rules > 新しい SKILL | 合格 |
| 9 | config-draft-rules > 新しいファイル | 合格 |
| 10 | config-draft-rules > 名前の変更の移し先 | 合格 |

### core/base-path.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | サブパスでの公開(frontend) > basePath / appUrl: ルートなら何も変えず、サブパスなら /api/ の URL にだけ前置する | 合格 |
| 2 | サブパスでの公開(frontend) > pipe と interceptor: HttpClient の /api/ の要求にサブパスを前置し、それ以外はそのまま | 合格 |
| 3 | サブパスでの公開(frontend) > fetch: 質問の送信と試し実行の URL がサブパスの下を向く。書き出しの URL も同じ | 合格 |
| 4 | サブパスでの公開(frontend) > HTML の表示: 枠の URL にサブパスを前置し、枠の中のリンクからサブパスを除いてナレッジを読み取る | 合格 |
| 5 | サブパスでの公開(frontend) > Markdown の表示: 保存済みの本文の /api/ のリンクと画像、knowledge:// の画像、ナレッジへのリンクがサブパスの下を向く | 合格 |

### core/sidebar-state.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | createSidebarState > 保存がなければ開いていて、開閉を反転して保存する | 合格 |
| 2 | createSidebarState > 保存した状態を復元し、画面ごとに別々に保つ。不正な値は開く | 合格 |
| 3 | createSidebarState > 保存先が使えなくても開いた状態で始まり、この画面の中では開閉できる | 合格 |
| 4 | toggleSidebarWithFocus > 開閉して、描画が終わってからもう一方のボタンにフォーカスを移す。ボタンがなくても失敗しない | 合格 |

### pages/knowledge/pdf-view.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | PdfViewComponent > 事前確認に失敗した PDF は理由を出し、読み込まない | 合格 |
| 2 | PdfViewComponent > 事前確認の結果も理由もなければ既定の案内を出す | 合格 |
| 3 | PdfViewComponent > 取得中は「読み込み中…」を出す | 合格 |
| 4 | PdfViewComponent > ページの枠を並べ、「n / 総数」を付ける。ライブラリの設定はアプリの配信先を向く | 合格 |
| 5 | PdfViewComponent > 見えた枠から描く: canvas・文字の層・リンクの層を重ねる。同時に描くのは 2 ページまで | 合格 |
| 6 | PdfViewComponent > 見えなくなった枠の待ちは捨てる | 合格 |
| 7 | PdfViewComponent > 表示領域の幅に合わせて縮小し、実寸より大きくはしない。ページの大きさは描いたときに合わせる | 合格 |
| 8 | PdfViewComponent > canvas の画素数が上限を超えるときは解像度を下げる | 合格 |
| 9 | PdfViewComponent > リンク > http / https は新しいタブで開き、危険なもの・種類の違う注釈・宛先のないものは置かない | 合格 |
| 10 | PdfViewComponent > リンク > 文書内の宛先: ページの参照からそのページへスクロールする | 合格 |
| 11 | PdfViewComponent > リンク > 名前付きの宛先は名前を解決する。ページ番号が直接入っていれば参照を引かない | 合格 |
| 12 | PdfViewComponent > リンク > 宛先が見つからない・壊れている・範囲外のときは何もしない | 合格 |
| 13 | PdfViewComponent > リンク > 宛先を引いている間に別のファイルへ変わったら、移動しない | 合格 |
| 14 | PdfViewComponent > パスワード付きの PDF は専用の案内を出す | 合格 |
| 15 | PdfViewComponent > 開けなかった PDF は理由を添えた案内を出す | 合格 |
| 16 | PdfViewComponent > 取得に失敗したときも案内を出す | 合格 |
| 17 | PdfViewComponent > 一部のページが描けないときは、そのページの枠に案内を出し、ほかのページは表示する | 合格 |
| 18 | PdfViewComponent > 止めた描画は失敗として扱わない(別のファイルへ変わった) | 合格 |
| 19 | PdfViewComponent > ページの内容を取っている間に別のファイルへ変わったら、古い結果を捨てる | 合格 |
| 20 | PdfViewComponent > 描いている途中(page の待ち)で別のファイルへ変わったら、古い結果を捨てる | 合格 |
| 21 | PdfViewComponent > 描いている途中(text の待ち)で別のファイルへ変わったら、古い結果を捨てる | 合格 |
| 22 | PdfViewComponent > 描いている途中(annotations の待ち)で別のファイルへ変わったら、古い結果を捨てる | 合格 |
| 23 | PdfViewComponent > devicePixelRatio が取れないときは等倍で描く | 合格 |
| 24 | PdfViewComponent > 描き終わる前に表示から外れて消された枠の古い結果は捨てる | 合格 |
| 25 | PdfViewComponent > 幅が変わったら、落ち着いてから合わせ直す。幅が同じなら何もしない | 合格 |
| 26 | PdfViewComponent > 一度読んだページは、見えていなくても幅の変化で枠の大きさを合わせ直す | 合格 |
| 27 | PdfViewComponent > 描いたページが多すぎるときは、見えているページから遠いものの描画を消す | 合格 |
| 28 | PdfViewComponent > 見えているページがないときも、描いたページが上限を超えたら消す | 合格 |
| 29 | PdfViewComponent > ファイルが変わったら、前の描画・観測・文書を片付ける | 合格 |
| 30 | PdfViewComponent > 画面を離れたら片付ける | 合格 |
| 31 | PdfViewComponent > 読み込み中に別のファイルへ変わったら、古い読み込みの結果を捨てる | 合格 |
| 32 | PdfViewComponent > ライブラリの読み込み中・文書を開いている間・最初のページを読んでいる間に変わっても、古い結果を捨てる | 合格 |
| 33 | PdfViewComponent > PDF.js の例外が古い読み込みのものなら、案内を出さない | 合格 |
| 34 | PdfViewComponent > 既定のローダはライブラリを動的に読み込む | 合格 |

### pages/admin/config-extras.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | サブエージェント・フックの補助 > パスの種類を、ディレクトリで見分ける | 合格 |
| 2 | サブエージェント・フックの補助 > サブエージェントの雛形: toml は引用符を逃がし、md は front matter。説明が空なら既定の説明 | 合格 |
| 3 | サブエージェント・フックの補助 > フックの雛形: Copilot だけ形式が違う | 合格 |
| 4 | サブエージェント・フックの補助 > 新しい名前の検査: 規則・重複 | 合格 |
| 5 | サブエージェント・フックの補助 > 名前の変更の検査: 場所・拡張子・規則・重複 | 合格 |
| 6 | サブエージェント・フックの補助 > ナレッジの指示の雛形: Claude Code は paths、ほかは applyTo に適用条件を書く | 合格 |
| 7 | サブエージェント・フックの補助 > プロンプトの雛形: 説明(なければ名前)と引数の置き場所を書く | 合格 |

### pages/admin/system-harness.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | SystemHarnessComponent(admin-view 要件 33) > ナレッジが 1 つ以下なら、表の代わりに選ぶ必要がないことを示す | 合格 |
| 2 | SystemHarnessComponent(admin-view 要件 33) > 指定なしと各システムの行で候補を選び、調べ方を示して保存する | 合格 |
| 3 | SystemHarnessComponent(admin-view 要件 33) > 読み込みに失敗したら、エラーだけを出す | 合格 |
| 4 | SystemHarnessComponent(admin-view 要件 33) > 読み込みと保存の失敗は画面に出す | 合格 |

### shared/excel-selection.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | excel-selection > 結合に掛かる選択は結合全体まで広げ、移動は結合を 1 つのセルとして越える | 合格 |
| 2 | excel-selection > コピー: タブ区切りと HTML(結合・改行・引用符・記号) | 合格 |
| 3 | excel-selection > 検索: 開始シートから順に、非表示と結合で隠れたセルを除く | 合格 |
| 4 | ExcelViewComponent の操作(要件 13) > 開くと A1 を選び、キーで移動・範囲の拡張・全選択をする | 合格 |
| 5 | ExcelViewComponent の操作(要件 13) > クリック・Shift+クリック・ドラッグ・見出しで選ぶ | 合格 |
| 6 | ExcelViewComponent の操作(要件 13) > コピーでクリップボードに入れる | 合格 |
| 7 | ExcelViewComponent の操作(要件 13) > メニューは開くと「コピー」に移り、Escape で表へ戻る。シートがないブックのコピーは何もしない | 合格 |
| 8 | ExcelViewComponent の操作(要件 13) > コピーのボタンと、右クリックのメニュー | 合格 |
| 9 | ExcelViewComponent の操作(要件 13) > 検索: 一致を選び、前後へ移り、別のシートも開く | 合格 |
| 10 | ExcelViewComponent の操作(要件 13) > 変換の確定の Enter は扱わず、離した後はドラッグを続けない。別のシートの一致は描き直してからスクロールする | 合格 |
| 11 | ExcelViewComponent の操作(要件 13) > 空のシートでは、選択とコピーをしない | 合格 |
| 12 | ExcelViewComponent の操作(要件 13) > 一部の書式、条件付き書式の印、選択範囲内で中央、図形、印刷範囲の番地 | 合格 |
| 13 | ExcelShapeComponent > 形ごとに描き、色は #rrggbb だけを使う | 合格 |

### shared/excel-chart.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | グラフの配置(要件 13.11) > 軸の上の位置: 逆順・対数・範囲の外・幅のない軸 | 合格 |
| 2 | グラフの配置(要件 13.11) > 積み上げは正と負を別に積み、100% は割合にする | 合格 |
| 3 | グラフの配置(要件 13.11) > 縦棒・折れ線・面・第 2 軸・凡例・題・ラベル | 合格 |
| 4 | グラフの配置(要件 13.11) > 横棒の積み上げは、最初の項目を下に置く。逆順の指定と、隠した軸 | 合格 |
| 5 | グラフの配置(要件 13.11) > 散布図・バブル、近似曲線と誤差範囲 | 合格 |
| 6 | グラフの配置(要件 13.11) > 棒の誤差範囲と、縦・横の向き。空の点と軸の外は描かない | 合格 |
| 7 | グラフの配置(要件 13.11) > 予測の分の枠を足し、逆順は近似曲線も反転する。塗りなし、色分け、100% の誤差範囲 | 合格 |
| 8 | グラフの配置(要件 13.11) > 円・ドーナツ・レーダー | 合格 |
| 9 | グラフの配置(要件 13.11) > 項目が多いと名前を間引き、凡例は折り返す。省略を知らせる | 合格 |
| 10 | グラフの配置(要件 13.11) > 部品は SVG を描き、値の説明を付ける。文字はそのまま文字になる | 合格 |
| 11 | 図形の道筋(要件 13.3) > 星は角の数の頂点で、枠いっぱいに描く | 合格 |
| 12 | 図形の道筋(要件 13.3) > フローチャートは種類ごとに違う形になる | 合格 |
| 13 | 図形の道筋(要件 13.3) > 直線とコネクタは、調整値と反転を反映し、端の向きに矢じりを付ける | 合格 |
| 14 | 図形の道筋(要件 13.3) > フリーフォームは比率の座標を大きさに合わせ、開いた道筋に矢じりを付ける | 合格 |
| 15 | 図形の道筋(要件 13.3) > 部品は道筋を描き、反転した図形は裏返す | 合格 |
| 16 | 太矢印の形(knowledge-view 要件 13.3) > 幅が広く背の低い矢印でも、矢じりは図形の高さを超えない | 合格 |
| 17 | 太矢印の形(knowledge-view 要件 13.3) > 向きごとの形と、調整値(軸の太さ・矢じりの長さ) | 合格 |

### pages/help/help.page.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | ガイドの画面(admin-view 要件 32.1・32.2) > 目次を作り、リンクを画面の行き先にする。ほかのファイルへのリンクは文字にする | 合格 |
| 2 | ガイドの画面(admin-view 要件 32.1・32.2) > 読めないときは案内を出す | 合格 |
| 3 | 「i」ボタン(admin-view 要件 32.4・32.5) > 押すと説明とリンクを開き、もう一度押す・Escape・外を押す・画面の大きさの変化で閉じる | 合格 |

### pages/admin/glossary.spec.ts

| No | テストケース | 結果 |
|---|---|---|
| 1 | 用語辞書の検査 > 同じ意味の言葉は読点とカンマで分け、空と重複を除く | 合格 |
| 2 | 用語辞書の検査 > 保存できない行を、行番号と理由で示す | 合格 |
| 3 | GlossaryComponent > 行を加える・直す・削除して、空の行を除いて保存する | 合格 |
| 4 | GlossaryComponent > 問題のある行があれば保存しない。絞り込みは行番号を変えない | 合格 |
| 5 | GlossaryComponent > 保存と読み込みの失敗を示す | 合格 |
