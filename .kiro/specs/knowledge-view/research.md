# Research & Design Decisions

## Summary
- **Feature**: knowledge-view
- **Discovery Scope**: Extension(既存のナレッジ画面の拡張)。light discovery

## Research Log

### exceljs 4.4.0 で取得できる情報(手元で生成・読込して確認)
- 画像: `ws.getImages()` → `{ imageId, range: { tl: { nativeCol, nativeColOff, nativeRow, nativeRowOff }, br? , ext?: { width, height }, editAs } }`。
  オフセットは EMU(1px = 9525)、`ext` は px。`wb.getImage(id)` → `{ extension, buffer }`
- 寸法: `ws.getColumn(c).width`(文字数、未設定は undefined)、`ws.getRow(r).height`(pt)、`hidden`。`ws.properties.defaultRowHeight` は 15
- 書式: `cell.style` の font / fill / border / alignment。色は `argb` か `theme`(+ `tint`)。テーマ色はパレット解決が必要
- 結合: `ws.model.merges`(`A5:B6`)、`cell.isMerged` / `cell.master`
- 注意: 値のない行に設定した `hidden` は書き出されない場合がある(実ファイルでは問題になりにくいが、テストのフィクスチャでは値を入れる)
- **Implication**: 位置計算に必要な情報はすべて取得できる。座標はサーバで px に変換し、画面は配置するだけにする

### 見出しの章の名前
- GitHub と同じ規則は github-slugger 2.0.0(ISC、依存なし、ESM)が実装している(Unicode の記号除去、重複時の `-1` 付与)
- **Implication**: 自作せず採用する(`knowledge-qa-system` の依存として追加。ライセンス確認スクリプトの許可リストに ISC は含まれる)

### `#章` リンクとベース URL
- `<base href="/">` のため `href="#x"` はトップ(`/#x`)へ解決され、チャット画面へ移動してしまう
- **Implication**: 章リンクはクリックを捕捉して Router の fragment で扱う。スクロール対象はビューアのスクロール領域

## Design Decisions
### Decision: 画像 URL はサーバが組み立てる
- **Alternatives**: 画面側で `core/knowledge.service` に URL 生成関数を追加 / サーバが `SheetImage.url` を返す
- **Selected**: サーバが返す
- **Rationale**: 画面 spec が core の変更を必要とせず、シート番号・画像番号の採番をサーバ側に閉じ込められる

### Decision: 格子線をセル幅の内側に描く
- **Rationale**: `border-collapse: collapse` では罫線の半分が列幅の外に出て、列が多いほど画像の位置がずれる。separate + border-box で座標系を一致させる

### Decision: `id` ではなく `data-anchor`
- **Rationale**: 見出しや `<a id>` の値をそのまま `id` にすると DOM clobbering の余地がある。`data-anchor` で検索してスクロールする
