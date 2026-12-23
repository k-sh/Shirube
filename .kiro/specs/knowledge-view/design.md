# Design Document

## Overview
**Purpose**: ナレッジ画面(`/knowledge`)で、ナレッジのツリー、ファイルの種類ごとの表示、原本の表示を提供する。
今回、Excel を元のレイアウトに近い形で表示し(画像・列幅・行の高さ・非表示・結合・基本書式)、Markdown 内のリンクで章へ移動できるようにする。
**Users**: 回答の根拠や手順書を確認する利用者。
**Impact**: 既存の `KnowledgePage` と `ExcelViewComponent` を拡張し、テキストファイルを表示形式ごとに表示する `TextViewComponent` / `CsvViewComponent` を加える(要件 5)。ナレッジの検索(要件 8)として、サイドバーに検索欄と結果を表示する `KnowledgeSearchComponent` を加え、結果から該当行へ移動する URL の `line` を導入する。データは `knowledge-qa-system` の API と `MarkdownComponent` に依存する。複数のナレッジが登録されているときは、サイドバーで表示するナレッジを切り替える(要件 9)。

### Goals
- 原本 Excel の画像・寸法・結合・基本書式を表示に反映する(3.1〜3.7)
- ファイル内・ファイル間の章へのリンクで移動でき、URL で章を共有できる(4.1〜4.8)
- 既存のツリー・種類別表示・原本への移動を維持する(1.1〜2.9)
- サイドバーからファイル名・全文で検索し、結果から該当行・章へ移動できる(8.1〜8.11)
- 複数のナレッジを切り替えて表示・検索でき、ナレッジが 1 つだけのときは選択欄を出さない(9.1〜9.9)
- PDF をページの体裁で表示し、文字を選択でき、リンクで移動できる(10.1〜10.8)

### Non-Goals
- Excel のコメント、編集・再計算(図形・条件付き書式・グラフ・SmartArt は要件 13)
- Excel のセルからはみ出す文字の隣接セルへの表示(Excel 固有の描画)
- PDF の拡大・縮小の操作、ページ内の検索、しおり(目次)の一覧、印刷、ページを指定した URL

## Boundary Commitments

### This Spec Owns
- `KnowledgePage`(ツリー、ビューア、URL の `kb` / `path` / `root` / `sheet` / フラグメントの解釈、章へのスクロール、エラー表示、表示するナレッジの選択欄)
- `ExcelViewComponent` と、`SheetView` を描画用の格子に変換する `buildGrid`
- `TextViewComponent`(行番号付きのコード・プレーンテキスト)、`CsvViewComponent`(表とテキストの切替)と区切り文字形式の解析 `parseDelimited`
- `KnowledgeSearchComponent`(検索欄・結果・一致部分の強調)と、一致部分の分割 `splitRanges`、Markdown の見出しの順番 `headingIndexAt`
- URL の `line`(該当行への移動)と、`TextViewComponent` / `CsvViewComponent` / `HtmlViewComponent` の `line` 入力
- ナレッジ画面のスタイル(`styles.css` のナレッジ・Excel 表示部分)

### Out of Boundary
- Excel の解析と表示用データ・画像 API(`knowledge-qa-system` の `ExcelService`、`/api/knowledge/excel-image`)
- Markdown のレンダリング、見出しの章の名前の付与、章付きリンクの変換(`knowledge-qa-system` の `MarkdownComponent`)
- ナレッジ API のパス検証(`knowledge-qa-system` 15.1)
- 検索の照合・上限・停止(`knowledge-qa-system` 21 の `SearchService`)

### Allowed Dependencies
- `core/knowledge.service.ts`、`core/models.ts`(`SheetView` ほか)、`core/util.ts`
- `shared/markdown.component.ts` の契約(`content` / `baseDir` / `renderComplete` / `anchorClick` / `findAnchor` / `headingAt`)
- `GET /api/knowledge/search`(`SearchResult`、エラーの `details[path=q|dir]`)
- `AuthService.config().knowledge`(`{ names }`)と `splitKnowledgePath`(`core/util.ts`)
- Angular Router(`ActivatedRoute.queryParamMap` / `fragment`)

### Revalidation Triggers
- `SheetView` の形(寸法の単位、座標の基準、`images[].url`)の変更
- `MarkdownComponent` の章の名前の規則・出力の変更
- `SearchResult` の形(`ranges` の基準、`truncated` の値)の変更
- ナレッジ画面の URL 形式(`kb` / `path` / `root` / `sheet` / `line` / フラグメント)の変更 → `chat-view`(根拠リンク)を再確認
- ナレッジパスの形式(`knowledge-qa-system` 22)の変更

## Architecture

### Existing Architecture Analysis
- `KnowledgePage` は `queryParamMap` の `path` / `root` / `sheet` でファイルを開き、`MarkdownComponent` / `ExcelViewComponent` で表示している
- `ExcelViewComponent` は `rows` を素の表として描画しており、`merges` は未使用
- 同一ファイル内の `#章` リンクは `<base href="/">` によりトップへ移動してしまう(要件 4.2 で解消)

```mermaid
flowchart TB
  URL[URL: path / root / sheet / #章] --> KP[KnowledgePage]
  KP -->|file()| API[(knowledge API)]
  KP --> MD[MarkdownComponent<br/>knowledge-qa-system]
  KP --> EV[ExcelViewComponent]
  EV --> BG[buildGrid]
  EV -->|img src| IMG[(excel-image API)]
  MD -- renderComplete --> KP
  MD -- anchorClick --> KP
  KP -->|findAnchor + scrollIntoView| MD
```

### Technology Stack
| Layer | Choice | Role |
|---|---|---|
| Frontend | Angular 22(signals, zoneless) | 画面と状態 |
| 表示 | HTML table(`table-layout: fixed`)+ 絶対配置の `<img>` | Excel の格子と画像の重ね合わせ |
| 表示 | `iframe sandbox="allow-same-origin"` | HTML の隔離表示 |
| 表示 | docx-preview / @aiden0z/pptx-renderer(遅延ロード) | Word・PowerPoint の描画 |

## File Structure Plan

### Directory Structure
```
frontend/src/app/
├── pages/knowledge/
│   ├── text-view.component.ts  # 新規: 行番号付きのコード・プレーンテキスト
│   ├── csv-view.component.ts   # 新規: 表とテキストの切替(CsvViewComponent)と parseDelimited
│   ├── text-view.spec.ts       # 新規
│   ├── html-view.component.ts  # 新規: HTML の枠表示とソースの切替(要件 6)
│   ├── office-view.component.ts # 新規: Word・PowerPoint の描画(要件 7)
│   ├── office-view.spec.ts     # 新規(HTML 表示も含む)
│   ├── pdf-view.component.ts   # 新規: PDF の描画(要件 10)
│   ├── pdf-view.spec.ts        # 新規
│   ├── knowledge-search.component.ts # 新規: 検索欄と結果(要件 8)、splitRanges、headingIndexAt
│   ├── knowledge-search.spec.ts      # 新規
│   ├── kind-icon.ts            # 新規: 種類ごとのアイコン(ツリー・検索結果で共通)
│   ├── knowledge.page.ts       # ツリー・ビューア・URL の解釈・章へのスクロール・エラー表示
│   ├── knowledge.page.html
│   └── knowledge.page.spec.ts
└── shared/
    ├── excel-view.component.ts # シートタブ・格子・画像の描画(参照専用)
    ├── excel-grid.ts           # 新規: SheetView → 描画用の格子(可視セル・結合・CSS)への純粋関数
    └── excel-grid.spec.ts      # 新規
```

### Modified Files
- `frontend/src/app/pages/knowledge/knowledge.page.ts` / `.html` — フラグメントの購読、`renderComplete` / `anchorClick` の処理、「ファイルが見つかりません」
- `frontend/src/app/shared/excel-view.component.ts` — `buildGrid` による描画、列見出し、画像の重ね合わせ
- `frontend/src/styles.css` — Excel 表示のスタイル(格子線、固定レイアウト、画像レイヤ)
- `frontend/src/app/shared/shared.spec.ts`、`pages/knowledge/knowledge.page.spec.ts` — 追加分のテスト
- `knowledge.page.ts` / `.html` — サイドバーに検索を置き、結果の表示中はツリーを隠す(状態は保持)、URL の `line` の解釈と該当行・章への移動(要件 8)
- `text-view.component.ts` / `csv-view.component.ts` / `html-view.component.ts` — 入力 `line`(該当行の強調とスクロール、テキスト・ソースへの切替)
- `e2e/tests/knowledge-view.spec.ts` — 検索のシナリオ
- `e2e/tests/knowledge.spec.ts`、`backend/scripts/generate-samples.ts` — 画像・書式・章リンクを含むサンプルとシナリオ
- 表示するナレッジの切替(要件 9):
  - `knowledge.page.ts` / `.html` — 選択欄、URL の `kb`、ナレッジパスの分割、ナレッジの名前の表示、Markdown の相対リンクの範囲
  - `knowledge-search.component.ts` — 入力 `kb`(検索の対象、切替で結果を閉じる)
  - `shared/markdown.component.ts` — 入力 `rootDir`(相対リンクをその中に収める)※`knowledge-qa-system` の部品
  - `e2e/tests/knowledge-multi.spec.ts`(新規)、`e2e/scripts/start-server.sh`、`playwright.config.ts` — 複数構成のシナリオ
- PDF の表示(要件 10):
  - `knowledge.page.html` — `@case ('pdf')` で `PdfViewComponent`。`KIND_LABELS` に PDF
  - `kind-icon.ts` — `pdf: 'book-open-text'`(`shared/icon.component.ts` に lucide の `BookOpenText` を加える)
  - `styles.css` — `.pdf-view`・`.pdf-page`・テキストの層・リンクの層・ページ番号
  - `backend/scripts/generate-samples.ts` — サンプル PDF(下記)、`e2e/tests/knowledge.spec.ts` — PDF のシナリオ

## System Flows

### 章へのスクロール
```mermaid
sequenceDiagram
  participant U as 利用者
  participant KP as KnowledgePage
  participant R as Router
  participant MD as MarkdownComponent
  U->>MD: 同一ファイルの #章 をクリック
  MD-->>KP: anchorClick(章)
  KP->>R: navigate([], { queryParamsHandling: 'preserve', fragment: 章 })
  R-->>KP: fragment 変更(path は同じ)
  KP->>MD: findAnchor(章) → scrollIntoView
  U->>MD: ./a.md#章 / 回答の根拠リンク(knowledge/a.md#章 を内部形式にしたもの)をクリック
  MD->>R: navigate(['/knowledge'], { queryParams: { path }, fragment: 章 })
  R-->>KP: path 変更 → ファイルを開く
  MD-->>KP: renderComplete
  KP->>MD: findAnchor(現在の fragment) → scrollIntoView(なければ先頭)
```
- `queryParamMap` が変わったときだけファイルを開き直す。`fragment` だけの変化はスクロールのみ
- スクロールは描画完了(`renderComplete`、mermaid を含む)後に行い、図の描画で位置がずれないようにする
- 章が見つからないときはビューアを先頭へ戻すだけでエラーにしない(4.7)

### Excel の描画
- `buildGrid(sheet)` が `rowHeights` / `colWidths` が 0 の行・列を除いた可視セルの格子を作る。結合は可視の行・列だけで `rowspan` / `colspan` を数え、
  結合の起点が非表示の場合は最初の可視セルを起点にする。被覆セルは描画しない
- `<colgroup>` に列幅(px)を、各行に高さ(px)を指定し、`table-layout: fixed`・`border-collapse: separate; border-spacing: 0`・
  セル内 `box-sizing: border-box` とする。格子線とセルの罫線はセル幅の内側に描くため、列幅の合計と画像の座標系が一致する
- 画像は格子と同じ大きさのレイヤに `position: absolute` で置く(`left = 行見出し幅 + image.left`、`top = 列見出し高さ + image.top`)。
  `supported: false` は同じ位置・大きさに「表示できない画像」と表示する枠を置く
- セルの文字は行の高さに収まるよう `overflow: hidden`。`wrap` 指定のセルだけ折り返す

### テキストファイルの表示(要件 5)
- `KnowledgePage` は `kind === 'text'` のとき `format` で分岐する: `csv` / `tsv` → `CsvViewComponent`、それ以外 → `TextViewComponent`
- `TextViewComponent`(入力 `content`、`format`): 行番号の列(`aria-hidden`)とコードの列を横に並べた 2 列の `pre`。`plain` は色分けしない。
  コード形式は `HighlightService.highlight`(knowledge-qa-system)で色分けし、`null`(失敗・512KB 超)なら色分けしないテキストを表示する。
  512KB 超のときは「大きいファイルのため色分けしていません」と添える
- `CsvViewComponent`(入力 `content`、`delimiter`): 「表」「テキスト」の下線タブ(初期は表)。表は `parseDelimited` の結果の先頭行を `thead`、
  残りを `tbody` にし、`MAX_TABLE_ROWS`(2,000 行)を超える分は省略して「先頭 2,000 行を表示しています。全体は「テキスト」で確認できます」と表示する。
  「テキスト」は `TextViewComponent`(plain)
- `parseDelimited(text, delimiter)`: RFC 4180 に沿う状態機械。引用符内の区切り文字・改行(CRLF / LF)・`""`、先頭の BOM、末尾の空行を扱う。
  行ごとの列数がそろわない場合は最大の列数に空セルで合わせる。例外は投げず、解析できない場合はテキスト表示に切り替える(5.7)
- 見出し情報に表示形式名(`FORMAT_LABELS`: プレーンテキスト / C / Makefile / TypeScript / YAML / JSON / SQL / XML / シェル / PowerShell / Windows バッチ / CSV / TSV)を出す(5.6)

### HTML の表示(要件 6)
- `HtmlViewComponent`(入力 `file`): 「表示」「ソース」の下線タブ(初期は表示)。
  表示は `<iframe sandbox="allow-same-origin" [src]="htmlUrl" referrerpolicy="no-referrer" title="<ファイル名>">`(`src` は `DomSanitizer.bypassSecurityTrustResourceUrl` で、
  `/api/knowledge/html/` で始まる値だけを許す)。ソースは `TextViewComponent`(format `xml`)。`content` が省略された(2MB 超)ときは「ソース」を無効にする
- 高さ(6.4): `load` で `contentDocument.documentElement.scrollHeight` を枠の高さにし、`ResizeObserver` で文書の大きさの変化に追従する。枠自体はスクロールさせない
- リンク(6.2): `load` で `contentDocument` に `click` のリスナーを付け(画面側のスクリプトとして動く)、`a[href]` の押下を既定動作の代わりに処理する
  - `#章` → 枠の中の目印(`id` / `name`)の位置へ、ナレッジ画面のビューアをスクロールする
  - 解決後の URL が `/api/knowledge/html/<root>/` で始まる → そのパスをナレッジ画面で開く(`knowledgeQuery`、章付き)
  - http / https → 新しいタブ(`noopener,noreferrer`)。それ以外は何もしない
- スクリプト・フォーム・外部読み込みはサーバのヘッダと iframe の sandbox で止まる(knowledge-qa-system 20.1、20.2)

### Word・PowerPoint の表示(要件 7)
- `OfficeViewComponent`(入力 `file`): `preview.ok === false` なら理由とダウンロードの案内を表示(7.5)。
  それ以外は `rawUrl` を `ArrayBuffer` で取得し、種類に応じて描画する。準備中は「読み込み中…」(7.4)
  - Word: `renderAsync(buf, container, undefined, { inWrapper: true, ignoreWidth: false, ignoreHeight: false, breakPages: true, renderHeaders: true, renderFooters: true, experimental: false, useBase64URL: false })`
  - PowerPoint: `PptxViewer.open(buf, container, { zipLimits: RECOMMENDED_ZIP_LIMITS, externalMedia: 'block' })`。描画後に各スライドの左上へ番号(1 始まり)を重ねる(7.2)
  - ローダ `loaders = { word: () => import('docx-preview'), powerpoint: () => import('@aiden0z/pptx-renderer') }` はテストで差し替える
- 幅合わせ(7.3): 描画後にページ・スライドの最大幅を測り、コンテナ幅より大きければコンテナに CSS `zoom` を設定する。ビューアの大きさの変化に `ResizeObserver` で追従する
- リンクの処理: knowledge-qa-system 20.4(描画後の `a[href]` の書き換えとクリックの捕捉)。章の名前のデコードは `safeDecode`(不正な `%` はそのまま使い、例外にしない)
- 失敗(7.5): 取得・描画の例外は「表示できませんでした。ダウンロードしてご確認ください」を表示し、描画済みの部分は消さない
- 種類名(7.6): 見出し情報に `KIND_LABELS`(HTML / Word / PowerPoint)を表示形式名と同じ位置に出す。`.doc` / `.ppt` は 2.6 の「プレビューできない」表示

### PDF の表示(要件 10)
画面イメージ案: [mockups/pdf-view.html](mockups/pdf-view.html)

- `PdfViewComponent`(入力 `file`): `preview.ok === false` なら理由とダウンロードの案内(10.7)。
  それ以外は「読み込み中…」(10.6)を出して `rawBuffer(rawUrl)` で取得し、ローダ `PDF_LOADER`(`() => import('pdfjs-dist')`。テストで差し替える)で読み込んだ PDF.js で開く(設定は knowledge-qa-system 42)
- **ページの枠**(10.1、10.4): 開いたら最初のページの大きさ(`getPage(1).getViewport({ scale: 1 })`)をすべてのページの仮の大きさにして、ページごとに `.pdf-page` の枠を縦に並べる(まだ描かない。何百ページもの PDF でも、全ページを読まずに開ける)。ページを描くときに、そのページの実際の大きさへ枠を合わせる。
  各枠の左上に「n / 総数」(PowerPoint のスライド番号と同じ見た目)を重ねる
- **描く時機**(10.4): `IntersectionObserver`(`rootMargin: '100% 0px'`。表示領域と上下 1 画面分)で、入った枠から描く。同時に描くのは 2 ページまで。
  描いたページが 30 を超えたら、表示領域から遠いページの描画を消して枠だけに戻す(メモリを抑える。また入ったら描き直す)
- **大きさ**(10.2): 倍率 = min(実寸, 表示領域の幅 ÷ ページの幅)。実寸は PDF.js の `PixelsPerInch.PDF_TO_CSS_UNITS`(96 / 72)。
  `canvas` は `devicePixelRatio` 倍で描き(1 枚 1,600 万画素まで)、CSS で枠の大きさに合わせる。ホストの幅の変化を `ResizeObserver` で受け、150ms 落ち着いたら枠を合わせ直し、描いたページを描き直す
- **文字の選択**(10.3): ページごとに PDF.js の `TextLayer`(`getTextContent()`)で透明な文字の層を `canvas` に重ねる。選択とコピーはブラウザの機能で行う
- **リンク**(10.5): `getAnnotations({ intent: 'display' })` の `subtype === 'Link'` を、ページ上の位置(`viewport.convertToViewportPoint` で矩形の 2 点を画面の座標にする)に透明な `<a class="pdf-link">` として重ねる。
  `url` が `http://` / `https://` で始まるなら `target="_blank" rel="noopener noreferrer"`。`dest`(名前付きなら `getDestination`)は `getPageIndex` でページを求め、押すとそのページの枠へスクロール。それ以外は重ねない
- **失敗**(10.7): 開くときの `PasswordException` は「パスワード付きの PDF は表示できません。ダウンロードしてご確認ください」、それ以外の例外は「表示できませんでした。ダウンロードしてご確認ください」。
  ページごとの描画の失敗は、その枠に「このページを表示できませんでした」を出し、ほかのページは続ける
- **後始末**: ファイルが変わったら連番で古い読み込みを捨て、`loadingTask.destroy()`・Observer の解除・枠の削除をする。画面を離れたときも同じ
- 種類名(10.8): `KIND_LABELS` に `pdf: 'PDF'`。アイコンは `KIND_ICON.pdf`(ツリーと検索結果で共通)

### 原本の種類の表示(要件 2.7)
- 原本は Excel に限らない(`knowledge-qa-system` 12.3)。画面は原本のパスの拡張子から種類を決める(API の形は変えない。保存済みの回答の根拠もそのまま種類が出る)
- 共通の関数 `originalKind(path: string): { label: string; action: string; icon: IconName }`(`action` はボタンの文言)(`core/util.ts`。チャット画面と共用)

  | 拡張子(大文字小文字を問わない) | label | icon |
  |---|---|---|
  | `.xlsx` `.xlsm` `.xls` | `原本 Excel` | `KIND_ICON.excel` |
  | `.pdf` | `原本 PDF` | `KIND_ICON.pdf` |
  | `.docx` `.doc` | `原本 Word` | `KIND_ICON.word` |
  | `.pptx` `.ppt` | `原本 PowerPoint` | `KIND_ICON.powerpoint` |
  | それ以外 | `原本` | `KIND_ICON.other` |

- ナレッジ画面のボタンは `{label} を表示`(例「原本 PDF を表示」、それ以外は「原本を表示」)。`sheet` クエリは `originalSheet` があるときだけ付く(バックエンドが Excel のときだけ返す)
- `KIND_ICON` は `pages/knowledge/kind-icon.ts` から `core` から参照できる場所(`shared/kind-icon.ts`)へ移す

### ナレッジの検索(要件 8)
```mermaid
sequenceDiagram
  participant U as 利用者
  participant S as KnowledgeSearchComponent
  participant P as KnowledgePage
  participant API as /api/knowledge/search
  U->>S: 検索語・切替・指定を入力して Enter
  S-->>P: active() = true(テンプレート参照でツリーを hidden に)
  S->>API: search(params)(seq を付けて古い応答は捨てる)
  API-->>S: SearchResult / 400 details / 429
  U->>S: 一致した行を押す
  S->>P: routerLink /knowledge?path=…&line=N
  P->>P: ファイルが同じなら開き直さず line だけ反映
  P-->>U: 該当行(テキスト系)/ 直前の見出し(Markdown)までスクロール
```
- **検索欄**(8.1): 検索語の入力と検索ボタン、「全文」「ファイル名」の下線タブ(初期は全文)、チェック「正規表現」「大文字・小文字を区別」、
  ディレクトリの絞り込み欄(プレースホルダ「例: system1、本番$」)とチェック「正規表現」。入力欄は `<form (submit)>` で Enter に対応する。検索語が空なら実行しない
- **結果とツリー**(8.2、8.3、8.6): 結果を表示している間、ツリーの `<ul>` を `hidden` にする(破棄しないため展開状態が残る)。「クリア」で結果・エラーを消してツリーを表示する。
  ファイルを開いても `KnowledgePage` は同じインスタンスのため、結果は残る。結果の中の開いているファイルは強調する
- **結果の表示**(8.4、8.5): ファイル名検索はアイコン・名前(一致部分を `<mark>`)・ディレクトリ。全文検索はファイルごとの見出し(アイコン・パス・件数)と、
  一致した行(行番号・内容。一致部分を `<mark>`、切り詰めた側に「…」)。文字列は `splitRanges(text, ranges)` で `{ text, hit }[]` に分け、補間で描画する(HTML として解釈しない)
- **件数の表示**(8.8): 「N ファイル・M 件」。`truncated` があれば「上限に達したため一部のみ表示しています。検索語やディレクトリで絞り込んでください」
  (`time` のときは「時間がかかりすぎたため途中までの結果です」、`depth` のときは「階層が深すぎる(20 階層を超える)ディレクトリは検索していません」)、`skippedLarge > 0` なら「サイズの上限(2MB)を超える K ファイルは検索していません」
- **エラー**(8.10): 400 の `details` の `path` が `q` なら検索語の欄、`dir` ならディレクトリ欄の下に `message` を表示する(`aria-describedby` で関連付け)。
  その他(429・通信失敗など)は結果の場所に `errorMessage` を表示する。0 件は「見つかりませんでした」(8.9)。
  409(同じ利用者のほかの画面・タブの検索で中止された。この画面の古い検索の応答は `seq` で捨てる)はエラーにせず、「ほかの画面で新しい検索を始めたため、この検索は中止しました」と控えめに表示する
- **検索中**(8.11): 「検索中…」。実行ごとに `seq` を増やし、応答時に最新でなければ捨てる
- **要求の切断**: 実行ごとに `AbortController` を作り、`KnowledgeService.search(params, signal)` に渡す。新しい検索の実行・クリア・画面を離れたとき(`DestroyRef.onDestroy`)は
  実行中の要求を中止して HTTP 接続を切り、サーバの検索(ワーカー)が同時実行の枠を持ち続けないようにする(中止した応答は `AbortError` で捨てる)
- **送信する指定**: 検索語は空白だけなら送らない(送るときはそのまま)。ディレクトリは前後の空白を除いて送り、空白だけなら絞り込まない
- **続けて開いたとき**: 検索結果から別のファイルへ続けて移動すると、`KnowledgePage.open` は読み込みごとに連番を増やし、
  最新でない読み込みの結果(内容・エラー・読み込み中の解除)は使わない。URL からファイルの指定が無くなったときも、読み込み中の結果を捨てる
- **該当行への移動**(8.7): 一致した行は `routerLink="/knowledge" [queryParams]="{ path, line }"`、ファイルの見出しは `{ path }` のみ。
  `KnowledgePage` は開き直しの判定キーに `line` を含めず(フラグメントと同じ扱い)、`line` の変化だけならスクロールのみ行う
  - コード・プレーンテキスト: `TextViewComponent` の `line` で該当行に帯(`.line-hit`、`top: calc(var(--space-4) + (line - 1) * 1lh)`)を重ね、帯を `scrollIntoView({ block: 'center' })`。
    行は折り返さない(`white-space: pre`)ため行の位置は行番号から決まる。帯は本文の `pre.code-lines`(最も長い行の幅まで広がる)の中に置き、横にスクロールしても行に付いて動く
  - 同じ行の選び直し: URL が変わらず開き直さないため、`KnowledgeSearchComponent` は行を押すと `jump` を通知し、`KnowledgePage.rejump` は
    開いているファイル・行と同じなら(読み込み中を除く)Markdown は見出しへスクロールし、それ以外は `jumpSeq` を増やす。
    `jumpSeq` は `[jump]` で `CsvViewComponent` / `HtmlViewComponent` / `TextViewComponent` に渡し、CSV を「表」・HTML を「表示」に切り替えた後でも
    テキスト / ソースに戻してから、描画後に帯へもう一度 `scrollIntoView` する。
    選んだのは行なので、URL に残っている章(章リンクで付いたもの。この後の遷移で消える)より行の見出しを優先する
  - CSV / TSV: `line` があれば「テキスト」に切り替えて `TextViewComponent` に渡す。HTML: 「ソース」に切り替えて渡す(`content` が無いときは表示のまま)。
    表示の切替はファイル(内容)・`line` が変わるたびに選び直す(`line` が無ければ表 / 表示に戻る。前のファイルで選んだ切替を持ち越さない)
  - Markdown: `headingIndexAt(content, line)` で、その行以前に始まる最後の見出しの順番を求め、
    見出しの位置は `markdownHeadingLines`(`MarkdownComponent` と同じフロントマターの除去(先頭の BOM ごと除く)・`marked.lexer` の設定で字句解析し、引用・リストの中の `heading` と、
    HTML のトークン内の `<h1>`〜`<h6>` の開始行を文書の順に集める)で求める。見出しの数は、最上位のブロックごとに描画と同じ `marked.parser` → DOMPurify で
    `template` 要素の中に組み立てて数える(`<script>`・`<template>` の中や属性値の `<h2>` など、描画で見出しにならないものは数えない)。
    位置の候補からはコメント・中身を描画しない要素・タグの中の属性値(本文の「'」「"」は対象外)を除き、位置が見つからない見出し(表のセルの中など)はブロックの先頭の行とする。
    行は検索(サーバ)と同じく `\n` で数える(marked は単独の CR も改行として解析するため、marked の行を検索の行に直す)。
    同じ内容の計算は最後の結果を使い回す(続けて移動するたびに全体を描画し直さない)。
    描画完了後に `MarkdownComponent.headingAt(index)` を `scrollIntoView({ block: 'start' })`。見出しがない・見つからないときは先頭。章(フラグメント)の指定があればそちらを優先する
  - その他の種類(全文検索の対象外)は `line` を無視する

### 表示するナレッジの切替(要件 9)
- **ナレッジパスと URL**: API と根拠リンクが使うパスはナレッジパス(`<名前>/<ナレッジ内の相対パス>`)。URL の `path` もナレッジパスのままとし、
  ファイルを開いていないときだけ `kb=<名前>` を付ける(`/knowledge?kb=system2`)。このため、チャットの根拠リンク(`/knowledge?path=system2/a.md`)と既存の URL はそのまま使え、
  ファイルのナレッジは `path` の先頭から分かる(9.5)。ナレッジが 1 つだけでも、パスは名前から始まる
- **選択中のナレッジ** `kb: Signal<string | null>` は、`path` があれば `splitKnowledgePath(path, config.knowledge).kb`、なければ `kb` クエリ、どちらもなければ最初の名前(9.9)。
  未登録の名前なら、ツリーとビューアの代わりに「ナレッジが見つかりません」を表示し、選択欄は残す(9.8)
- **選択欄**(9.1): ナレッジが 2 つ以上のときだけ(`config.knowledge.names.length > 1`)、検索欄の上に `<select>`(ラベル「ナレッジ」、選択肢は登録順の名前)を出す。
  選ぶと `router.navigate(['/knowledge'], { queryParams: { kb } })` で移動し、開いていたファイル・章・行・シートを URL から外す(9.3)
- **ツリー**: ルートの読み込みを `tree(kb)`(ナレッジパスの `<名前>`)にし、子の `path` はナレッジパスのまま扱う(展開・選択・URL はそのまま)。表示する名前は API の `name`。
  `kb` が変わったらツリーを読み直す
- **検索**(9.4): `KnowledgeSearchComponent` の入力 `kb` を API の `kb` に渡す。入力 `ready`(画面の設定を読み込んだか)が false の間は検索を始めない(ボタンも無効)。
  `kb` がナレッジから別のナレッジに変わったときだけ `clear()` で結果を閉じる(9.3。未定 → 最初のナレッジは閉じない)。結果の `path` はナレッジパスなので、結果からのリンクは変えない
- **ファイルの情報**(9.6): 複数構成では「ナレッジ: system1 ・ 手順.md ・ 12KB」のように、名前と、ナレッジ内の相対パスを表示する
- **Markdown の相対リンク**(9.7): `MarkdownComponent` に `rootDir`(ナレッジの名前)を渡し、`joinPath` の `..` が `rootDir` より上に出ないようにする。
  画像・`knowledge://` 以外のリンクの解決も同じ
- 原本(`root=originals`)のパスもナレッジパスで、`path` の先頭がナレッジの名前になる。選択中のナレッジは同じ規則で決まる

### ツリーの読み直し(要件 11)
- 画面イメージ案: `mockups/tree-reload.html`
- **ボタン**(11.1): `.tree-title` を flex にし、見出し「ナレッジ」の右に `<button class="icon tree-reload">`(アイコン `refresh`、`title`・`aria-label`「一覧を読み直す」、testid `tree-reload`)を置く
- **読み直し**(11.2): `reloadTree()` は、いま開いているディレクトリのパス(`nodes` の `expanded`)を浅い順に覚え、ルートの一覧を `tree(root)` で取り直す。
  覚えたディレクトリのうち、取り直した一覧にあるものだけを親から順に `tree(path)` で展開して、新しい `nodes` を組み立ててから一度に置き換える(途中の状態を見せない)。
  選択中のファイルの強調は `isSelected`(URL の `path` と比べる)のため、そのまま保たれる。消えた項目は新しい一覧に入らない
- **重なり**(11.3): 読み直し中は `reloading` を true にし、ボタンを `disabled`・`aria-busy` にして、アイコンを回す(`prefers-reduced-motion` では回さない)。
  読み直しの間に選択中のナレッジが変わった(`treeSeq` が進んだ)ら、結果を捨てる。展開の読み込み(`expanding`)とは独立で、読み直しの結果で置き換える
- **変えないもの**(11.4): ファイルの表示・検索・URL には触れない(`treeLoadedRoot` も変えない)
- **失敗**(11.5): ルート・展開のどれかの取得に失敗したら `nodes` を置き換えず、`treeError` にメッセージを出す。成功したら `treeError` を消す
- **読み上げ**(11.6): サイドバーに `aria-live="polite"` の `.sr-only` の領域を置き、終わったら「一覧を読み直しました」(失敗はエラーの `role="alert"`)

### サイドバーの開閉(要件 12)
- 画面イメージ案: `mockups/sidebar-toggle.html`(chat-view の `mockups/` に置く。チャット・ナレッジの両方を 1 つにまとめた画面)
- **共通の部品**: `core/sidebar-state.ts` に `createSidebarState(key)` を置く。`localStorage` の `knowledge-compass.sidebar.<key>`(`open` / `closed`)を読んで `open = signal(true)` を作り、`toggle()` で反転して保存する。`localStorage` が使えない(例外)・値が不正なときは開いた状態にし、保存の失敗は無視する(開閉はその画面の中では動く)。チャット画面は `chat`、ナレッジ画面は `knowledge` のキーで、状態は別々に保つ(12.6)
- **開閉のボタン**(12.1・12.2): 検索の種類のタブの行は `KnowledgeSearchComponent` の中にあるため、モックと同じ位置に置くには、タブの行を `.search-head`(flex)で包み、その右に `<ng-content />` を置いて、親(`KnowledgePage`)が閉じるボタンを差し込めるようにする。未登録のナレッジ(検索欄なし)のときは、サイドバーの先頭に右寄せの `.sidebar-head` を置いて同じボタンを出す
- **状態を保つ**(12.4): `aside` の中身を `<div class="sidebar-body" [hidden]="!open()">` に入れ、閉じても DOM から外さず `hidden` にする。検索の条件・結果・ツリーの展開・選択中の強調は残る。`aside` に `.collapsed` を付け、幅 48px・`overflow: hidden` にする
- **幅の変化**(12.3): PDF・Word・PowerPoint の表示は、既に自分の枠の幅の変化を `ResizeObserver` で見て描き直している(`PdfViewComponent`・`OfficeViewComponent`)。HTML は iframe を枠の幅(100%)にして高さを合わせている。このためサイドバーの開閉に特別な通知は要らず、E2E で広がった幅への追従を確かめる
- **変えないもの**(12.7): 開閉はファイルの表示・URL に触れない。アニメーションは付けない
- **フォーカス**(12.5): チャット画面と同じ(`afterNextRender` でもう一方のボタンへ)

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1〜1.4 | ツリー | KnowledgePage(nodes, toggle, revealInTree, treeError)。展開の読み込み中のディレクトリは `expanding` で管理し、続けて押したとき・自動展開と重なったときは同じ読み込みを待つ(子を二重に入れない)。読み込み中に親が畳まれたら子は入れない。展開に成功したらツリーのエラー表示を消す |
| 2.1 | ファイルの見出し情報・ダウンロード | KnowledgePage(viewer-header) |
| 2.2 | Markdown と相対画像 | KnowledgePage + MarkdownComponent(baseDir) |
| 2.3〜2.6 | 画像・テキスト・Excel・非対応 | KnowledgePage(kind 別表示), ExcelViewComponent |
| 2.7, 2.8 | 原本への移動(種類の表示)とシート指定 | KnowledgePage(viewer-original, sheet), originalKind, sheetIndex |
| 2.9 | 読み込み中 | KnowledgePage(loading) |
| 2.10 | ファイルが見つかりません | KnowledgePage.open(404 / 400 を固定文言に変換) |
| 3.1 | 画像の重ね表示 | ExcelViewComponent(画像レイヤ), SheetImage(knowledge-qa-system) |
| 3.2, 3.3 | 寸法・非表示 | buildGrid, ExcelViewComponent(colgroup, 行の高さ) |
| 3.4 | 結合セル | buildGrid(rowspan / colspan) |
| 3.5 | 基本書式 | buildGrid(CellStyle → CSS) |
| 3.6 | 表示できない画像 | ExcelViewComponent(supported: false の枠) |
| 3.7 | 表示上限 | ExcelViewComponent(truncated 表示), ExcelService(範囲外の画像を除外) |
| 4.1 | 見出しの目印 | MarkdownComponent(data-anchor)※依存 |
| 4.2 | 同一ファイル内の章 | KnowledgePage(anchorClick → fragment), MarkdownComponent |
| 4.3, 4.4 | 別ファイル / 別ファイルの章 | MarkdownComponent(相対リンクの変換)※依存, KnowledgePage(renderComplete 後のスクロール) |
| 4.5 | 章付き URL で開く | KnowledgePage(fragment + renderComplete) |
| 4.6 | URL に章を残す | Router fragment |
| 4.7 | 章がない | KnowledgePage(先頭へ) |
| 5.1, 5.2 | コード形式・プレーンテキストの行番号付き表示 | TextViewComponent, HighlightService(knowledge-qa-system) |
| 5.3〜5.5 | CSV / TSV の表とテキストの切替、引用符、表示上限 | CsvViewComponent, parseDelimited |
| 5.6 | 表示形式名 | KnowledgePage(viewer-meta, FORMAT_LABELS) |
| 5.7 | 色分け・表への変換の失敗 | TextViewComponent, CsvViewComponent |
| 6.1, 6.4 | HTML の枠表示と高さ | HtmlViewComponent |
| 6.2 | スクリプト・フォーム・外部・画面移動の停止 | HtmlViewComponent(sandbox・リンクの処理)、knowledge-qa-system 20.1 / 20.2 |
| 6.3 | 表示とソースの切替 | HtmlViewComponent, TextViewComponent |
| 7.1〜7.3 | Word・PowerPoint の描画、スライド番号、幅合わせ | OfficeViewComponent |
| 7.4, 7.5 | 読み込み中・表示できない場合 | OfficeViewComponent |
| 7.6 | 種類名 | KnowledgePage(KIND_LABELS) |
| 2.6 | 旧形式(.xls / .doc / .ppt)の案内 | KnowledgePage |
| 8.1 | 検索欄と指定 | KnowledgeSearchComponent |
| 8.2, 8.3, 8.6 | 結果の表示・クリア・結果の保持 | KnowledgeSearchComponent(active), KnowledgePage(ツリーの hidden) |
| 8.4, 8.5 | ファイル名・全文の結果と一致部分の強調 | KnowledgeSearchComponent, splitRanges |
| 8.7 | 該当行・章への移動 | KnowledgePage(line), TextViewComponent / CsvViewComponent / HtmlViewComponent(line), headingIndexAt, MarkdownComponent.headingAt ※依存 |
| 8.8, 8.9 | 件数・打ち切り・対象外・0 件 | KnowledgeSearchComponent |
| 8.10 | 欄ごとのエラー | KnowledgeSearchComponent(details の path) |
| 8.11 | 検索中・古い結果の破棄 | KnowledgeSearchComponent(seq) |
| 9.1, 9.2 | 選択欄の表示 | KnowledgePage(config.knowledge.names) |
| 9.3 | 切替でツリーを替え、ファイル・検索を閉じる | KnowledgePage(navigate), KnowledgeSearchComponent(kb の変化で clear) |
| 9.4 | 選択中のナレッジで検索 | KnowledgeSearchComponent(kb), KnowledgeService.search |
| 9.5, 9.9 | URL と既定のナレッジ | KnowledgePage(kb), splitKnowledgePath |
| 9.6 | ナレッジの名前の表示 | KnowledgePage |
| 9.7 | 相対リンクを同じナレッジに収める | MarkdownComponent(rootDir)※依存 |
| 9.8 | 未登録のナレッジ | KnowledgePage |
| 10.1, 10.4 | ページの枠・番号・見えるところから描く | PdfViewComponent(IntersectionObserver) |
| 10.2 | 幅合わせ | PdfViewComponent(ResizeObserver) |
| 10.3 | 文字の選択 | PdfViewComponent(TextLayer) |
| 10.5 | リンク | PdfViewComponent(getAnnotations, isWebLink) |
| 10.6, 10.7 | 読み込み中・表示できない場合 | PdfViewComponent |
| 10.8 | 種類名・アイコン | KnowledgePage(KIND_LABELS), KIND_ICON |
| 11.1〜11.6 | ツリーの読み直し | KnowledgePage(`reloadTree`・`reloading`・`treeAnnounce`)、knowledge.page.html(`tree-reload`)、styles.css(`.tree-reload`) |
| 12.1〜12.7 | サイドバーの開閉 | KnowledgePage(`sidebarOpen`・`toggleSidebar`)、KnowledgeSearchComponent(`<ng-content />`)、`core/sidebar-state.ts`、knowledge.page.html(`sidebar-close`・`sidebar-open`・`.sidebar-body`)、styles.css(`.search-head`・`.sidebar.collapsed`) |
| 4.8 | パーセントエンコード | MarkdownComponent.findAnchor(デコード後に比較)※依存, KnowledgePage(fragment をデコード) |

## Components and Interfaces

### KnowledgePage(変更)
```typescript
class KnowledgePage {
  // 既存: nodes, file, loading, error, treeError, selected, sheet, baseDir
  readonly fragment: Signal<string | null>;   // ActivatedRoute.fragment(デコード済み)
  onAnchorClick(name: string): void;          // router.navigate([], { queryParamsHandling: 'preserve', fragment: name })
  onRendered(): void;                         // 現在の fragment へスクロール(なければ viewer を先頭へ)
}
```
- 追加(要件 9): `kb: Signal<string | null>`、`kbMissing: Signal<boolean>`、`selectKb(name: string): void`、`rootDir: Signal<string>`(複数構成ではナレッジの名前)
- `open()` のエラー: `HttpErrorResponse` の 404 と 400 は「ファイルが見つかりません」、その他は `errorMessage`(2.10)
- テンプレート: `<app-markdown [content] [baseDir] (renderComplete)="onRendered()" (anchorClick)="onAnchorClick($event)" />`

### KnowledgeSearchComponent(新規)
```typescript
@Component({ selector: 'app-knowledge-search' })
class KnowledgeSearchComponent {
  selected: InputSignal<{ root: KnowledgeRoot; path: string } | null>; // 開いているファイル(結果の強調)
  active: Signal<boolean>;                                             // 結果・検索中・エラーを表示しているか(ページはテンプレート参照 #search で読む)
  q, dir: WritableSignal<string>; mode: WritableSignal<SearchMode>; regex, caseSensitive, dirRegex: WritableSignal<boolean>;
  result: Signal<SearchResult | null>; searching: Signal<boolean>; error: Signal<string>; fieldErrors: Signal<{ q?: string; dir?: string }>;
  run(): Promise<void>; clear(): void;
}
function splitRanges(text: string, ranges: [number, number][]): { text: string; hit: boolean }[]; // 範囲の重なり・範囲外は補正
function headingIndexAt(markdown: string, line: number): number;                                  // 見出しがなければ -1
function markdownHeadingLines(markdown: string): number[];                                        // shared/markdown.component.ts。描画する見出しの開始行(1 始まり)
```
- `KnowledgeService.search(p)`(core)は `HttpParams` に `q`・`mode`・`regex`・`case`・`dir`・`dirRegex` を付けて `GET /api/knowledge/search`。
  パス・正規表現など任意の文字列を送るクエリ(`search`・`tree`・`file`・SKILL のファイル)は、`+` が空白として解釈されないよう、すべての予約文字をエンコードする `STRICT_CODEC` を使う
- `TextViewComponent` / `CsvViewComponent` / `HtmlViewComponent` に `line = input<number | null>(null)` を加える

### ExcelViewComponent(変更)と buildGrid(新規)
```typescript
interface GridCell { row: number; col: number; text: string; rowSpan: number; colSpan: number; width: number; height: number; style: Record<string, string> }
interface Grid {
  cols: { index: number; letter: string; width: number }[];   // 可視列のみ
  rows: { index: number; height: number; cells: GridCell[] }[]; // 可視行のみ(被覆セルは含めない)
  width: number; height: number;                              // 格子の大きさ(見出しを除く)
}
function buildGrid(sheet: SheetView): Grid;
function cellCss(style: CellStyle | undefined): Record<string, string>;
```
- 行見出し幅 40px、列見出し高さ 22px(定数)。列見出しは A, B, … を表示する
- 罫線の対応: thin = 1px solid、medium = 2px solid、thick = 3px solid、dashed = 1px dashed、dotted = 1px dotted、double = 3px double

## Error Handling
| 状況 | 表示 |
|---|---|
| ツリー取得失敗 | `treeError`(1.4) |
| ファイルが存在しない・ルート外(404 / 400) | 「ファイルが見つかりません」(2.10) |
| その他の取得失敗 | API のエラーメッセージ |
| 章が存在しない | 表示はそのまま、先頭へ(4.7) |
| Word・PowerPoint の上限超過・破損 | サーバの事前確認(`preview.ok: false`)の理由、または描画失敗の案内とダウンロード(7.5) |
| HTML が 2MB を超える | 表示のみ。「ソース」は無効(ダウンロードで確認) |
| 検索語・ディレクトリの正規表現の誤り | 該当する欄の下に理由(8.10) |
| 検索の混雑(429)・通信失敗 | 結果の場所にエラーメッセージ |
| 検索で一致なし | 「見つかりませんでした」(8.9) |
| URL のナレッジが未登録 | 「ナレッジが見つかりません」と選択欄(9.8) |
| `line` がファイルの行数を超える・見出しがない | エラーにせず先頭(Markdown)/ 最終行付近(テキスト)を表示 |
| PDF の上限超過・破損・パスワード付き | 事前確認の理由、または開けなかった理由とダウンロードの案内(10.7) |
| PDF の一部のページが描けない | そのページの枠に「このページを表示できませんでした」(10.7) |
| 画像が表示できない形式 | 「表示できない画像」の枠(3.6)。`<img>` の読み込み失敗時も同じ枠に切り替える |

## Testing Strategy
- Unit(`ng test`)
  - `buildGrid`: 非表示の行・列の除外、結合(非表示をまたぐ・起点が非表示)、寸法の合計、CellStyle → CSS(全項目)(3.2〜3.5)
  - ExcelViewComponent: 画像の位置(見出し分のずれを含む)、`supported: false` と読み込み失敗の枠、`truncated` 表示、シート指定(2.5、2.8、3.1、3.6、3.7)
  - KnowledgePage: fragment のみの変化で再読込しない、`renderComplete` 後のスクロール、章がないとき先頭、`anchorClick` で fragment を更新、
    404 / 400 で「ファイルが見つかりません」(2.10、4.2、4.5〜4.7)
- Unit(テキスト): `parseDelimited`(引用符内の区切り文字・改行・`""`、CRLF、BOM、列数の不ぞろい、空入力)、`CsvViewComponent`(切替・見出し・上限の省略表示)、
  `TextViewComponent`(行番号、色分け、失敗・512KB 超で色分けなし)、`KnowledgePage`(format ごとの部品、表示形式名)(5.1〜5.7)
- Unit(HTML・Office): `HtmlViewComponent`(切替、高さ、リンクの処理 4 種、2MB 超でソース無効)、`OfficeViewComponent`(ローダの差し替えで Word / PowerPoint の呼び出し引数、
  リンクの書き換え、スライド番号、幅合わせ、事前確認の失敗・描画失敗の表示)、`KnowledgePage`(種類ごとの部品、種類名)(6.x、7.x)
- Unit(検索): `splitRanges`(複数・隣接・重なり・範囲外)、`headingIndexAt` / `markdownHeadingLines`(ATX・セットテキスト・HTML・引用やリストの中の見出し、フロントマター・フェンス内・HTML ブロックの続き・コメント・コード・サニタイズで消える `<script>` などの中を除く・表のセルの見出し・見出しなし)、`STRICT_CODEC` での `tree`・`file` の `+` を含むパス、BOM 付きのフロントマター、ディレクトリの前後の空白、続けて開いたときの古い読み込みの破棄、HTML の不正な `%` の章リンク、
  `KnowledgeSearchComponent`(送信パラメータ、空の検索語、ファイル名・全文の結果、強調、件数・打ち切り・対象外・0 件、details の欄ごとのエラー、429、ほかの画面の検索による中止(409)、古い応答の破棄、行を押したときの `jump`、クリア)、
  `KnowledgePage`(結果の表示中にツリーを隠し状態を保つ、`line` だけの変化で開き直さない、Markdown の見出しへのスクロール、同じ行の選び直しで移動し直す)、
  `TextViewComponent` / `CsvViewComponent` / `HtmlViewComponent`(`line` の帯・テキスト / ソースへの切替・ファイルが変わったら切替を選び直す)(8.1〜8.11)
- E2E(Playwright、サンプルの原本 Excel に画像・列幅・非表示行・結合・書式、Markdown に章リンクを追加)
  - 3.1〜3.6: 画像が配置セルの矩形と 2px 以内で重なる、列幅の比、非表示行が無い、結合セルの rowspan / colspan、太字・背景色、EMF の枠
  - 4.2〜4.8: 同一ファイル内の章へスクロールし URL は `/knowledge?...#章`、別ファイル先頭・別ファイルの章、再読込で同じ章、存在しない章で先頭、エンコード済み指定
  - 2.10: 存在しない path で「ファイルが見つかりません」
  - 5.1〜5.6: C・ヘッダ・Makefile・TypeScript・YAML・JSON・SQL のサンプルで行番号と色分け(`.hljs-keyword` など)、拡張子なし・独自拡張子のプレーンテキスト、
    管理設定の規則(独自拡張子 → SQL、ディレクトリ → JSON)の反映、CSV の引用符入りの値・表とテキストの切替、TSV の表、表示形式名
  - 6.x: サンプル HTML(相対パスの画像・CSS、スクリプト、外部画像、フォーム、内部・外部リンク)で、画像と CSS の反映、スクリプトが動かない、外部画像が読まれない、
    内部リンクでナレッジ画面の別ファイル、高さが内容に合う、ソースの色分け
  - 7.x: `docx`・`pptxgenjs` で生成したサンプルで、Word の見出し・表・画像、PowerPoint のスライド枚数・番号・図形・表の表示、横にはみ出さない、種類名
  - XML(5.1): サンプル XML の色分け
  - 8.x: 全文検索(部分一致・正規表現・大文字小文字)の結果と強調、ディレクトリの絞り込み(部分一致・正規表現)、バイナリ(Excel・画像・Word)が結果に出ない、
    ファイル名検索、一致した行からコードの該当行・Markdown の章へ移動、クリアでツリーに戻る、正規表現の誤りの表示、0 件
  - 既存の 11.x / 12.x シナリオ(ツリー・種類別表示・原本・シート指定)は維持。ナレッジが 1 つだけなら選択欄が出ない(9.2)
- Unit(切替): `splitKnowledgePath`(単一・複数・名前だけ・空)、KnowledgePage(選択欄の有無、`kb` の決め方、切替の移動先、名前の表示、未登録の名前、`rootDir`)、
  KnowledgeSearchComponent(`kb` の送信と変化での clear)、MarkdownComponent(`rootDir` で `..` を止める)(9.1〜9.9)
- Unit(PDF): `PdfViewComponent`(ローダの差し替えで、事前確認の失敗、読み込み中、枠の数と番号、倍率(縮小・実寸止まり・幅の変化)、見えた枠だけ描く・遠いページの描画を消す、
  文字の層、リンク(http / https・文書内・それ以外)、パスワード・破損・ページごとの失敗、ファイルを変えたときの古い読み込みの破棄)、KnowledgePage(部品・種類名)、KIND_ICON(10.x)
- E2E(PDF): サンプル PDF(手で組み立てる 3 ページ。標準フォントの英字、埋め込みなしの日本語(文字の対応表を使う)、画像、1 ページ目に 3 ページ目への文書内リンクと https のリンク)と、
  壊れた PDF・`%PDF-` のないファイル。3 ページの枠と番号、描かれた canvas、文字の層に英字と日本語、文書内リンクで 3 ページ目へスクロール、外部リンクの `target`、
  横にはみ出さない、種類名、壊れた PDF の案内、ファイル名の検索に出る(10.1〜10.8、knowledge-qa-system 42)
- E2E(複数構成、プロジェクト `multi`): 選択欄で切り替えるとツリーが変わる、検索が選択中のナレッジに限られる、根拠リンク(チャット)から別のナレッジのファイルを開くと選択欄もそのナレッジになる、
  URL の再読込、ナレッジの名前の表示、原本 Excel への移動、相対リンクが別のナレッジへ出ない、未登録の名前(9.1、9.3〜9.9)
- Unit(`knowledge.page.spec.ts`): 閉じる・開く(ボタンの位置・`aria-expanded`・フォーカス)、閉じても検索の条件・ツリーの展開が残る、未登録のナレッジでもボタンが出る、保存した状態の復元、チャット画面とは別のキー(12.1〜12.7)
- E2E(`knowledge-view.spec.ts`): 閉じるとファイルの表示が広がり、PDF が広がった幅に合わせて描き直される、開くと検索とツリーが閉じる前のまま、URL が変わらない、再読み込みしても閉じたまま(12.2〜12.4、12.6、12.7)

## Excel のセルに収まらない文字(要件 3.8)
- モック: `mockups/excel-text-overflow.html`
- サーバ: `SheetView.noSpill`(数値・日付・真偽値・エラーと、横位置が「繰り返し」のセルの "行:列"。数式は結果で判定)と `blankValues`(文字は空だが値や数式のあるセル。はみ出しを止める)を加える
- 画面(`excel-grid.ts`): はみ出すセルに、使える幅(`spill`)を持たせる。非表示の列は飛ばし、値のあるセル・結合・別の行の結合が覆う列で止める
- 右の空のセルの背景が同じで罫線がないときは、文字の下の枠線を隠す
- 右の端からはみ出す分は、文字の幅を見積もって空の列(64px、最大 30 列)を足す。列が表示上限(50 列)まであるシートには足さない
- 対象外: 右寄せ・中央寄せのはみ出し(Excel は左や両側へ出す)

## Excel 表示の改善(要件 13)
- モック: `mockups/excel-viewer.html`
- サーバ(`excel.service.ts`)
  - 範囲: `ws.pageSetup.printArea` があれば、その外接する長方形を表示範囲にする(上限 2000 行・200 列)。`SheetView` に開始位置 `firstRow`・`firstCol` を加え、座標は表示範囲内の 0 始まりのままにする
  - 図形: exceljs は図形を読まないため、`jszip` で drawing の XML を読む(`xdr:sp`・`xdr:cxnSp`・`xdr:grpSp`・`xdr:graphicFrame`)。`SheetView.shapes`(位置・大きさ・形・塗り・線・文字の並び)を加える。展開する大きさに上限を置き、読めないときは図形なしで表を表示する
  - 書式: `CellStyle.size`(pt)、セルの一部の書式は `SheetView.runs`("行:列" → 文字と書式の並び)、横位置「選択範囲内で中央」は `centerAcross` のセルとして返す。テーマの色はファイルの `theme1.xml` を読む
  - 行の高さ: 高さの指定がない行は、その行の最大の文字の大きさに合わせる
- 条件付き書式: `excel-conditional.ts` が exceljs の `conditionalFormattings` を評価する。数式は `excel-formula.ts`(比較・四則・文字の連結、AND/OR/NOT/IF、ISBLANK/ISNUMBER/ISERROR、SEARCH/LEN/TRIM/LEFT/RIGHT、MOD/ROW/COLUMN、TODAY/DATE/YEAR/MONTH/DAY/WEEKDAY/EDATE/ROUNDDOWN/FLOOR、COUNTIF/SUM/AVERAGE/MAX/MIN)。相対参照は範囲の左上からのずれで解決する
- 画面
  - 検索欄はシートの上に置き、番地の表示と並べる
  - 図形は、画像と同じ重ねるレイヤに SVG で描く。文字は Angular の補間で入れ、色は `#rrggbb` だけを使う(`innerHTML` は使わない)
  - 選択は `excel-selection.ts`(範囲の計算と、TSV・HTML の組み立て)に分ける。結合セルに掛かる範囲は、結合全体まで広げる。コピーは `copy` イベントで `clipboardData` に入れる(HTTP でも動く)

### 実装で決めたこと

- 印刷範囲は `xl/workbook.xml` の `_xlnm.Print_Area` から直接読む(exceljs は複数指定の先頭しか返さないため)
- 条件付き書式の「今日」はサーバの時刻帯の日付。解析結果のキャッシュは日付が変わると読み直す
- 条件付き書式のしきい値がセル参照・数式の規則は適用しない(exceljs が値を読めないため)。データバーの「値を表示しない」は読み取れないため、値も表示する
- ワイルドカード(`SEARCH`・`COUNTIF`)は正規表現を使わずに照合し、手間を参照セル数の上限に含める。上限を超えた規則は、途中まで適用しない

### グラフと SmartArt(要件 13.11〜13.13)

モック: `mockups/excel-charts.html`

- **SmartArt**: Excel が保存する描画の部品(`xl/diagrams/drawing*.xml`)の図形と位置・文字を読み、図形(13.3)と同じ形で返して描く。配置の計算はしない。部品がないファイルは 13.13
- **グラフ**: `xl/charts/chart*.xml` を読み、サーバで表示用のデータ(種類、系列の名前・項目・値・色、軸の範囲と表示形式、凡例、ラベル)にする。値はファイルに保存された値(`numCache`・`strCache`)を使い、ないときは参照先のセルから読む
- **描画**: 画面の `ExcelChartComponent` が SVG で描く(外部のライブラリは使わない。文字は補間だけで入れる)。重ね合わせの説明は SVG の `title`
- **近似曲線と誤差範囲**: サーバで計算し、曲線は点の並び、誤差範囲は点ごとの下端と上端にして返す。標準偏差の誤差範囲は、Excel と同じく系列の平均を中心にする
- **上限**: 1 シート 50 グラフ、1 グラフ 50 系列、1 系列 2000 点。超えた分は省き、グラフに「一部を省略」と出す

### 星・フローチャート・コネクタ・フリーフォーム(要件 13.3)

- サーバは、図形の名前と調整値(`preset`・`adj`)、フリーフォームは枠に対する比率の命令の並び(`paths`)を返す。形の組み立ては画面の `excel-geometry.ts` で行う
- 90 度前後に回転した図形は、固定位置の枠の縦横が入れ替わって保存されるため、サーバで中心を変えずに戻す

