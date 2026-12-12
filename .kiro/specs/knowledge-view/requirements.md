# Requirements Document

## Introduction
QA システムのナレッジ画面(`/knowledge`)の表示と操作を定める。ナレッジブラウザ、根拠ファイルの表示、原本 Excel の表示はすべてこの画面で行う。
ファイルの提供・パス検証・原本の対応付けの規則は `knowledge-qa-system` に従う。

## Boundary Context
- **In scope**: ナレッジのツリー、ファイルの種類ごとの表示、テキストファイルの表示形式ごとの表示(色分け・表と元テキストの切替)、HTML・Word・PowerPoint の表示、原本 Excel への移動、Excel 表示の再現性、Markdown 内リンクのジャンプ
- **Out of scope**: ナレッジ・原本ファイルの編集、Excel の編集・再計算、Markdown 表示の共通部分(`knowledge-qa-system` 9)
- **Adjacent expectations**: `knowledge-qa-system` 9(Markdown の表示)、12(原本 Excel の対応付け)、13(ナレッジ・原本の提供)、15(セキュリティ)、19(テキストファイルの表示形式)、20(HTML・Word・PowerPoint の提供)

## Requirements

### Requirement 1: ナレッジのツリー
**Objective:** As a 利用者, I want ナレッジディレクトリの中身を一覧したい, so that AI を介さずに資料を探せる

#### Acceptance Criteria
1. The ナレッジ画面 shall サイドバーにナレッジディレクトリ配下のディレクトリとファイルをツリーで表示する(隠しファイルは除く)
2. When 利用者がディレクトリを開いた, the ナレッジ画面 shall その中身を読み込んで表示する
3. When ファイルを指定した URL で開いた, the ナレッジ画面 shall そのファイルまでツリーを開き、選択中として強調する
4. If ツリーの取得に失敗した, then the ナレッジ画面 shall エラーメッセージを表示する

### Requirement 2: ファイルの表示
**Objective:** As a 利用者, I want ファイルの中身を種類に合った形で見たい, so that 資料をそのまま確認できる

#### Acceptance Criteria
1. When ファイルを開いた, the ナレッジ画面 shall ファイル名、ナレッジか原本かの区別、パス、サイズ、ダウンロードボタンを表示する
2. When Markdown ファイルを開いた, the ナレッジ画面 shall レンダリングして表示し、ファイルからの相対パスで書かれた画像も表示する
3. When 画像ファイルを開いた, the ナレッジ画面 shall 画像を表示する
4. When テキストファイルを開いた, the ナレッジ画面 shall 表示形式(要件 5)に応じて表示する
5. When Excel ファイル(.xlsx / .xlsm)を開いた, the ナレッジ画面 shall シートをタブで切り替えられる表として参照専用で表示する
6. If 旧形式の Excel(.xls)・Word(.doc)・PowerPoint(.ppt)または対応外の形式, then the ナレッジ画面 shall プレビューできない旨を表示し、ダウンロードを案内する
7. Where 開いたファイルに対応する原本 Excel がある, the ナレッジ画面 shall 「原本 Excel を表示」ボタンを表示し、対応シートが指定されていればそのシートを開く
8. When シートを指定した URL で Excel を開いた, the ナレッジ画面 shall 指定されたシート(1 始まりの番号またはシート名。同名のシートを優先し、該当しなければ先頭)を選択した状態で表示する
9. While ファイルを読み込み中, the ナレッジ画面 shall 「読み込み中…」と表示する
10. If 指定されたファイルが存在しない、またはナレッジ・原本ディレクトリ外を指す, then the ナレッジ画面 shall 内容を表示せず「ファイルが見つかりません」と表示する

### Requirement 3: Excel 表示の再現性
**Objective:** As a 利用者, I want 原本 Excel を元のレイアウトに近い形で確認したい, so that 画像入りの手順書や表の体裁を Excel を開かずに検証できる

**対象外:** グラフ、図形・テキストボックス、SmartArt、セルのコメント、条件付き書式。

#### Acceptance Criteria
1. When Excel のシートを表示する, the ナレッジ画面 shall シートに埋め込まれた画像を、ファイルで配置されたセル位置と大きさに合わせて表に重ねて表示する
2. When Excel のシートを表示する, the ナレッジ画面 shall ファイルに設定された列幅と行の高さを表示に反映する
3. When Excel のシートを表示する, the ナレッジ画面 shall 非表示に設定された行・列を表示しない
4. When Excel のシートに結合セルがある, the ナレッジ画面 shall 結合範囲を 1 つのセルとして表示する
5. When Excel のシートを表示する, the ナレッジ画面 shall セルの基本書式(太字・斜体・下線・取り消し線、文字色、背景色、罫線、横位置・縦位置、折り返し)を表示に反映する
6. If 埋め込み画像がブラウザで表示できない形式(EMF・WMF など)である, then the ナレッジ画面 shall 画像の位置に「表示できない画像」と分かる表示を出し、表の表示は継続する
7. If シートが表示上限(行数・列数)を超える, then the ナレッジ画面 shall 上限内の範囲だけを表示し、省略した旨を表示する(上限外に配置された画像は表示しない)

### Requirement 4: Markdown 内リンクのジャンプ
**Objective:** As a 利用者, I want Markdown 内のリンクから同じファイルや別ファイルの章へ移動したい, so that 関連する手順を辿りながら確認できる

**前提(リンクの書き方):** 章の指定は GitHub と同じ規則で見出しから作る名前(英字は小文字、空白は `-`、記号は除去、日本語はそのまま、
同名見出しの 2 つ目以降は `-1`, `-2` …)と、Markdown 中に明示した `<a id="…">` / `<a name="…">` のどちらでも指定できる。

#### Acceptance Criteria
1. When Markdown を表示する, the ナレッジ画面 shall 各見出しに、前提の規則で作った章の名前で移動できる目印を付ける
2. When 利用者が同じファイル内の章へのリンク(`#章`)を押した, the ナレッジ画面 shall 画面を移動せずにその章までスクロールする
3. When 利用者が別ファイルへの相対リンク(`./a.md`、`../b/c.md` など)を押した, the ナレッジ画面 shall そのファイルを先頭から表示する
4. When 利用者が別ファイルの章への相対リンク(`./a.md#章`)を押した, the ナレッジ画面 shall そのファイルを表示し、指定された章までスクロールする
5. When 章を指定した URL で開いた(チャットの回答中の章付きの根拠リンク、例 `[手順](knowledge/a.md#章)` から開いた場合を含む), the ナレッジ画面 shall そのファイルを表示し、指定された章までスクロールする
6. When 章を指定した表示を行った, the ナレッジ画面 shall ブラウザの URL に章の指定を残し、その URL を再読込・共有した場合も同じ章を表示する
7. If 指定された章がファイル内に存在しない, then the ナレッジ画面 shall エラーにせずファイルを先頭から表示する
8. The ナレッジ画面 shall パーセントエンコードされた章の指定(`#%E6%A6%82%E8%A6%81` など)を、エンコードしない指定と同じ章として扱う

### Requirement 5: テキストファイルの表示
**Objective:** As a 利用者, I want ソースコードや設定ファイル・CSV を読みやすく表示したい, so that 内容を素早く正確に確認できる

#### Acceptance Criteria
1. When コード形式(C・Makefile・TypeScript・YAML・JSON・SQL・XML)のファイルを開いた, the ナレッジ画面 shall 行番号を付け、言語に応じて色分けして表示する
2. When プレーンテキストのファイルを開いた, the ナレッジ画面 shall 色分けせず、行番号を付けてそのまま表示する
3. When CSV / TSV のファイルを開いた, the ナレッジ画面 shall 先頭行を見出しとした表で表示し、「表」と「テキスト」の切替で元のテキストも表示できるようにする
4. The ナレッジ画面 shall CSV / TSV の引用符で囲まれた値(区切り文字・改行・二重引用符を含むもの)を 1 つのセルとして表に表示する
5. If CSV / TSV の行数が表の表示上限を超える, then the ナレッジ画面 shall 上限内の行だけを表に表示し、省略した旨と「テキスト」で全体を確認できることを表示する
6. The ナレッジ画面 shall 開いたテキストファイルの表示形式名(例「SQL」「CSV」)をファイルの見出し情報に表示する
7. If 色分けまたは表への変換に失敗した, then the ナレッジ画面 shall 色分けしないテキストで内容を表示し、画面を壊さない

### Requirement 6: HTML の表示
**Objective:** As a 利用者, I want HTML の資料をブラウザで見たときと同じように確認したい, so that 書き出された手順書や仕様書をそのまま読める

#### Acceptance Criteria
1. When HTML ファイルを開いた, the ナレッジ画面 shall 画面内の枠に HTML をレンダリングして表示し、相対パスで参照された画像・スタイルを反映する
2. The ナレッジ画面 shall HTML のスクリプトを実行せず、フォームの送信・外部サイトの読み込み・アプリ画面の移動を HTML から行わせない
3. The ナレッジ画面 shall 「表示」と「ソース」を切り替えられるようにし、「ソース」では行番号付きで色分けした HTML を表示する(初期は「表示」)
4. The ナレッジ画面 shall HTML の枠の高さを内容に合わせ、ナレッジ画面と同じ操作でスクロールして読めるようにする

### Requirement 7: Word・PowerPoint の表示
**Objective:** As a 利用者, I want Word・PowerPoint の資料を元の体裁に近い形で確認したい, so that Office を開かずに内容と見た目を確かめられる

#### Acceptance Criteria
1. When Word(`.docx`)を開いた, the ナレッジ画面 shall ページの体裁(用紙の大きさ・余白)で、見出し・段落の書式・箇条書き・表・画像・ヘッダー / フッターを反映して表示する
2. When PowerPoint(`.pptx`)を開いた, the ナレッジ画面 shall スライドを順に縦に並べ、テキスト・図形・画像・表・グラフを元の配置で表示し、各スライドに番号を付ける
3. The ナレッジ画面 shall Word のページ・PowerPoint のスライドを表示領域の幅に合わせて縮小し、横にはみ出さないようにする
4. While Word・PowerPoint の表示を準備中, the ナレッジ画面 shall 「読み込み中…」と表示する
5. If Word・PowerPoint を表示できない(上限超過・破損・対応外の内容), then the ナレッジ画面 shall 表示できない旨とダウンロードの案内を表示し、表示できた部分があれば残す
6. The ナレッジ画面 shall ファイルの種類名(「Word」「PowerPoint」「HTML」)をファイルの見出し情報に表示する

## 旧番号との対応
| 旧(knowledge-qa-system) | 新 |
|---|---|
| 11.2 | 2.2〜2.6 |
| 11.3(原本リンク・シート) | 2.7、2.8 |
| 12.1 | 1.1〜1.3 |
| 12.2〜12.6 | 2.2〜2.6 |
| 17(案)1〜7 | 3.1〜3.7 |
| 18(案)1〜4、6〜9 | 4.1〜4.4、4.6〜4.8、2.10 |
| 18(案)5 | 4.5(リンク化は knowledge-qa-system 9.6) |
