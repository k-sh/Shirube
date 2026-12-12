# Design Document

## Overview
**Purpose**: ナレッジ画面(`/knowledge`)で、ナレッジのツリー、ファイルの種類ごとの表示、原本 Excel の表示を提供する。
今回、Excel を元のレイアウトに近い形で表示し(画像・列幅・行の高さ・非表示・結合・基本書式)、Markdown 内のリンクで章へ移動できるようにする。
**Users**: 回答の根拠や手順書を確認する利用者。
**Impact**: 既存の `KnowledgePage` と `ExcelViewComponent` を拡張し、テキストファイルを表示形式ごとに表示する `TextViewComponent` / `CsvViewComponent` を加える(要件 5)。データは `knowledge-qa-system` の API と `MarkdownComponent` に依存する。

### Goals
- 原本 Excel の画像・寸法・結合・基本書式を表示に反映する(3.1〜3.7)
- ファイル内・ファイル間の章へのリンクで移動でき、URL で章を共有できる(4.1〜4.8)
- 既存のツリー・種類別表示・原本への移動を維持する(1.1〜2.9)

### Non-Goals
- Excel のグラフ・図形・SmartArt・コメント・条件付き書式、編集・再計算
- Excel のセルからはみ出す文字の隣接セルへの表示(Excel 固有の描画)

## Boundary Commitments

### This Spec Owns
- `KnowledgePage`(ツリー、ビューア、URL の `path` / `root` / `sheet` / フラグメントの解釈、章へのスクロール、エラー表示)
- `ExcelViewComponent` と、`SheetView` を描画用の格子に変換する `buildGrid`
- `TextViewComponent`(行番号付きのコード・プレーンテキスト)、`CsvViewComponent`(表とテキストの切替)と区切り文字形式の解析 `parseDelimited`
- ナレッジ画面のスタイル(`styles.css` のナレッジ・Excel 表示部分)

### Out of Boundary
- Excel の解析と表示用データ・画像 API(`knowledge-qa-system` の `ExcelService`、`/api/knowledge/excel-image`)
- Markdown のレンダリング、見出しの章の名前の付与、章付きリンクの変換(`knowledge-qa-system` の `MarkdownComponent`)
- ナレッジ API のパス検証(`knowledge-qa-system` 15.1)

### Allowed Dependencies
- `core/knowledge.service.ts`、`core/models.ts`(`SheetView` ほか)、`core/util.ts`
- `shared/markdown.component.ts` の契約(`content` / `baseDir` / `renderComplete` / `anchorClick` / `findAnchor`)
- Angular Router(`ActivatedRoute.queryParamMap` / `fragment`)

### Revalidation Triggers
- `SheetView` の形(寸法の単位、座標の基準、`images[].url`)の変更
- `MarkdownComponent` の章の名前の規則・出力の変更
- ナレッジ画面の URL 形式(`path` / `root` / `sheet` / フラグメント)の変更 → `chat-view`(根拠リンク)を再確認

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
- `e2e/tests/knowledge.spec.ts`、`backend/scripts/generate-samples.ts` — 画像・書式・章リンクを含むサンプルとシナリオ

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
- 見出し情報に表示形式名(`FORMAT_LABELS`: プレーンテキスト / C / Makefile / TypeScript / YAML / JSON / SQL / XML / CSV / TSV)を出す(5.6)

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
- リンクの処理: knowledge-qa-system 20.4(描画後の `a[href]` の書き換えとクリックの捕捉)
- 失敗(7.5): 取得・描画の例外は「表示できませんでした。ダウンロードしてご確認ください」を表示し、描画済みの部分は消さない
- 種類名(7.6): 見出し情報に `KIND_LABELS`(HTML / Word / PowerPoint)を表示形式名と同じ位置に出す。`.doc` / `.ppt` は 2.6 の「プレビューできない」表示

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1〜1.4 | ツリー | KnowledgePage(nodes, toggle, revealInTree, treeError) |
| 2.1 | ファイルの見出し情報・ダウンロード | KnowledgePage(viewer-header) |
| 2.2 | Markdown と相対画像 | KnowledgePage + MarkdownComponent(baseDir) |
| 2.3〜2.6 | 画像・テキスト・Excel・非対応 | KnowledgePage(kind 別表示), ExcelViewComponent |
| 2.7, 2.8 | 原本 Excel への移動とシート指定 | KnowledgePage(viewer-original, sheet), sheetIndex |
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
- `open()` のエラー: `HttpErrorResponse` の 404 と 400 は「ファイルが見つかりません」、その他は `errorMessage`(2.10)
- テンプレート: `<app-markdown [content] [baseDir] (renderComplete)="onRendered()" (anchorClick)="onAnchorClick($event)" />`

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
  - 既存の 11.x / 12.x シナリオ(ツリー・種類別表示・原本・シート指定)は維持
