# Design Document

## Overview
**Purpose**: 管理画面(`/admin`)で、管理者がアカウント・設定・AGENTS.md・SKILL を管理し、監査ログとシステム情報を確認できるようにする。
**Users**: 管理者。
**Impact**: 既存実装(`AdminPage` と各タブのコンポーネント)を本 spec の設計として記録する。設定タブの「画面」に「案内できるシステム」(2.10)と「表示形式の規則」(2.11)を加える。見た目の DESIGN.md への変更(カード・2 列の並び・下端の保存の帯)は実装済み。複数のナレッジ(`knowledge-qa-system` 22)に合わせ、SKILL タブにスキルごとの参照するナレッジ(4.8〜4.10)を、システム情報にナレッジごとのディレクトリ(5.1)を加える。AI 接続先の既定のモデルと選択可能モデルの入力を、接続先から取得した一覧と手で追加した行からなる 1 つのモデルの表(2.12〜2.16)にする。AGENTS.md タブに設定からの自動生成(3.6〜3.8)を加える。

### Goals
- タブごとの表示と操作を要件 1〜5 に対応付け、`knowledge-qa-system` の管理 API との境界を明確にする

### Non-Goals
- 管理 API の検証規則・反映処理(`knowledge-qa-system` 2、11、14)
- ナレッジ・原本ディレクトリの変更

## Boundary Commitments

### This Spec Owns
- `AdminPage`(タブ)と `AdminUsersComponent` / `AdminSettingsComponent` / `AdminAgentsComponent` / `AdminSkillsComponent` / `AdminAuditComponent`
- 設定フォームの表示用変換(1 行 1 件の一覧 ↔ 配列、接続先種別の既定値 `PROVIDER_DEFAULTS`)

### Out of Boundary
- 設定値の検証(画面は API のエラーを表示する)、秘密値のマスク(`knowledge-qa-system` 14.6)
- 管理画面を一般ユーザに開かせない処理(`knowledge-qa-system` 8.4 の `adminGuard`)

### Allowed Dependencies
- `core/admin.service.ts`、`core/auth.service.ts`(自分の ID)、`core/models.ts`(`AppSettings` ほか)、`core/util.ts`

### Revalidation Triggers
- `AppSettings` の形・検証エラーの `details` 形式の変更
- `SkillSummary`(`knowledge` / `missingVars`)・`SystemInfo`(`knowledgeBases`)・`AgentsMd`(`missingVars`)の形の変更
- 管理 API の URL・応答の変更

## Architecture
- `AdminPage` が `tab` signal でタブを切り替え、各タブはスタンドアロンコンポーネントとして自分のデータを読み込む
- `prompt` / `confirm` を使う操作: アカウント削除、SKILL のファイル追加・ファイル削除・スキル削除
- パスワード再設定は `prompt` を使わず、表の上に伏せ字の入力欄と確認入力のフォーム(`resetTarget`)を出す。確認が一致しなければ送らない
- AGENTS.md タブは読み込みに成功するまで(`loaded`)編集欄と「保存」を無効にし、失敗時は「再読み込み」を出す(空の内容で AGENTS.md を上書きしない)
- SKILL の「+ ファイル」は作成 API(`POST /api/admin/skills/<name>/files`、既にあれば 409)を使い、既存のファイル(SKILL.md など)を空で上書きしない。
  ファイルを開く要求は連番(`openSeq`)で管理し、遅れて返った前のファイルの内容を後で選んだファイルとして表示・保存しない
- 監査ログ / システムタブは、読み込み・クリーンアップに成功したら前のエラー表示を消す
- **ナレッジのプレースホルダの表**(3.4、4.10): 共通の部品 `KnowledgeVarsComponent`(`app-knowledge-vars`、testid `knowledge-vars`)が、`AdminService.system()` の `knowledgeBases` から
  「プレースホルダ(`{{KNOWLEDGE_DIR1}}`)・環境変数(`KNOWLEDGE_DIR1`)・ナレッジの名前(単一構成では列を出さない)・置き換え後の値(`knowledge/system1/`)」の表を出す。
  番号 1 の行には「`{{KNOWLEDGE_DIR}}` も同じ」を添え、最後に `{{KNOWLEDGE_ROOT}}`(すべてのナレッジ、`knowledge/`)の行を加える。AGENTS.md タブと SKILL タブの説明の下に置く
- **スキルの参照するナレッジ**(4.8、4.9): スキル一覧の各スキルに「参照するナレッジ: system1(KNOWLEDGE_DIR1)、…」を読み取り専用で出す(testid `skill-knowledge`。なければ「なし」、単一構成では名前を出さず変数名だけ)。
  `missingVars` があるスキルには「環境変数 KNOWLEDGE_DIR3 が設定されていないため、このスキルは AI に渡されません」を警告の色で出す(testid `skill-knowledge-missing`)。
  タブの説明は「SKILL のファイルの `{{KNOWLEDGE_DIR<番号>}}` は、その番号のナレッジの場所に置き換わります。設定されていない番号は保存できません」とする(4.10)。
  以前の参照するナレッジの選択欄と `AdminService.setSkillKnowledge` は除く
- **保存の拒否**(3.3、4.11): AGENTS.md・スキルのファイルの保存が 400 のとき、サーバのメッセージ(設定されていない変数名を含む)をエラーとして出し、編集欄の内容は残す(既存の失敗時の動きと同じ)
- **AGENTS.md タブ**(3.1、3.4、3.5): プレースホルダの説明に `{{KNOWLEDGE_DIR<番号>}}`・`{{KNOWLEDGE_LIST}}`(ナレッジの一覧と、それぞれを参照するスキル)・`{{SYSTEMS}}` を書く。
  `GET /api/admin/agents-md` の `missingVars` があれば「環境変数 KNOWLEDGE_DIR3 が設定されていないため、このままでは質問に回答できません」を警告の色で出す(testid `agents-md-missing`)。保存に成功したら読み直す
- **自動生成**(3.6〜3.8): AGENTS.md タブの保存ボタンの隣に「設定から自動生成」(testid `agents-md-generate`)を置く。押したら、編集欄が空白だけでなければ
  `confirm('編集欄の内容を、設定から自動生成した内容に置き換えますか?保存するまで反映されません。')` で確かめ、取り消されたら何もしない。
  `AdminService.generatedAgentsMd()`(`GET /api/admin/agents-md/generated`)の `content` を編集欄に入れ、「自動生成した内容を編集欄に入れました。確認して保存してください」を出す。保存はしない。
  失敗したらエラーを出し、編集欄は変えない。取得中はボタン・編集欄・保存を無効にする(取得中の手の書き換えが、生成した内容で失われないようにする)
- **システム情報**(5.1): `knowledgeBases` を表(番号・名前・ナレッジディレクトリ・原本ディレクトリ)で出す。各セルに環境変数の名前(`KNOWLEDGE_NAME1` など)と値を並べ、原本がなければ「なし(ORIGINALS_DIR1 未設定)」。
  単一構成では名前の列を出さず、変数名は `KNOWLEDGE_DIR` / `ORIGINALS_DIR`
- 設定タブは取得した `AppSettings` を編集用の signal に複製し、一覧項目(`models` / `blockedPatterns` / `blockedExamples` / `allowedExtensions`)は
  改行区切りの文字列で編集する。接続先種別の変更時に Wire API とベース URL を自動入力する

## File Structure Plan
```
frontend/src/app/pages/admin/
├── admin.page.ts                  # タブ(AdminPage)
├── admin-users.component.ts       # アカウントタブ
├── admin-settings.component.ts    # 設定タブ(PROVIDER_DEFAULTS、一覧の変換、接続テスト)
├── admin-settings.component.html
├── format-rules.component.ts      # 表示形式の規則の編集(2.11)
├── provider-models.component.ts   # 新規: モデルの表(2.12〜2.16)
├── admin-agents.component.ts      # AGENTS.md タブ
├── admin-skills.component.ts      # SKILL タブ
├── admin-audit.component.ts       # 監査ログ・システム情報タブ
├── admin-feedback.component.ts    # 新規: フィードバックタブと改善案(6.x、7.x)
├── admin-stats.component.ts       # 新規: 統計タブ(8.x)
├── stats-chart.component.ts       # 新規: 日ごとの推移のグラフ(SVG。縦棒・折れ線・上下の縦棒)
├── admin-history.component.ts     # 新規: 版の表示の共通部分(操作の文言・ファイルの表示)。変更履歴タブは 12.x で除く
├── admin-harness.component.ts     # 新規: ハーネス設計タブ(サブタブ。10.1)
├── file-history.component.ts      # 新規: 左の列のファイルの履歴(10.3)
├── version-diff.component.ts      # 新規: 右のエリアの版の差分と戻す操作(9.2、9.3、10.4、10.5)
├── deleted-skills.component.ts    # 新規: 削除した SKILL(9.4、9.5)
├── diff-view.component.ts         # 新規: 改善案の差分(行単位。追加・削除・同じ行を色と記号で示す)
└── admin.spec.ts
```
- 共通: `frontend/src/app/testing-templates.spec.ts`(テンプレートのイベント結合・zoneless の再描画)

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1〜1.8 | アカウントタブ | AdminUsersComponent(create, update, resetPassword, remove, me) |
| 2.1〜2.3 | 設定の表示・保存・エラー | AdminSettingsComponent(save, error, message) |
| 2.4 | 接続先種別の自動入力 | AdminSettingsComponent.onProviderChange, PROVIDER_DEFAULTS |
| 2.5, 2.6 | モデル・同時接続数・タイムアウト、1 行 1 件 | AdminSettingsComponent(lists, fromLines) |
| 2.7 | API キーの伏せ字 | AdminSettingsComponent(password 入力、マスク値をそのまま送信) |
| 2.8 | 接続テスト | AdminSettingsComponent.test |
| 2.9 | モック方式の選択肢 | AdminSettingsComponent(allowMock) |
| 2.11 | 表示形式の規則 | FormatRulesComponent(行の追加・削除・上下移動、条件の種類・値・表示形式の選択。表示形式の選択肢は knowledge-qa-system 19 の一覧(XML・HTML を含む))⇔ `app.formatRules` |
| 2.12〜2.16 | モデルの表 | ProviderModelsComponent(保存済みの行・取得した行・手で追加した行、既定の選択・選択可能の切り替え・行の追加と削除・接続先での状態のアイコン・絞り込み)⇔ AdminSettingsComponent(`f.llm.model`、`f.llm.models`)。取得は `AdminService.providerModels()`(`GET /api/admin/llm/models`)。既定のモデルの入力欄と選択可能モデルの 1 行 1 件の欄は置かない |
| 2.10 | 案内できるシステム | AdminSettingsComponent(「画面」の `lists.systems` ⇔ `app.systems`、fromLines) |
| 3.1〜3.5 | AGENTS.md タブ | AdminAgentsComponent |
| 4.1〜4.7 | SKILL タブ | AdminSkillsComponent(create, open, save, newFile, removeFile, removeSkill) |
| 5.1〜5.3 | 監査ログ・システム情報 | AdminAuditComponent(system, cleanup, load。5.1 は knowledgeBases の表) |
| 4.8〜4.11 | スキルの参照するナレッジ・未設定の番号 | AdminSkillsComponent、KnowledgeVarsComponent |
| 3.1、3.4、3.5 | プレースホルダの説明と表・未設定の警告 | AdminAgentsComponent、KnowledgeVarsComponent |
| 6.1〜6.6 | フィードバックタブ | AdminFeedbackComponent(load, open, setStatus, remove)、AdminService(`feedback*`) |
| 8.1〜8.8 | 統計タブ | AdminStatsComponent(期間・主な数値・表・注記)、StatsChartComponent(グラフ・吹き出し・表で見る)、AdminService.stats() |
| 7.1〜7.8 | フィードバックからの改善案 | AdminFeedbackComponent(propose, apply, markDone)、DiffViewComponent |
| 10.1〜10.6 | ハーネス設計タブ・2 列・ファイルの履歴 | AdminPage(タブ)、AdminHarnessComponent(サブタブ)、FileHistoryComponent(左の列)、VersionDiffComponent(右のエリア)、AdminAgentsComponent・AdminSkillsComponent、AdminService.agentHistory(path) |
| 9.1〜9.6 | AGENT 設定の版を戻す | VersionDiffComponent(全体を戻す)、DeletedSkillsComponent(削除した SKILL)、AdminService(`restoreAgentVersion`・`deletedSkills`) |
| 3.6〜3.8 | AGENTS.md の自動生成 | AdminAgentsComponent(generate)、AdminService.generatedAgentsMd() |

## Components and Interfaces
```typescript
type AdminTab = 'users' | 'settings' | 'agents' | 'skills' | 'feedback' | 'audit';
/** フィードバックタブ(6.x)と改善案(7.x) */
class AdminFeedbackComponent {
  filter: { rating: 'all' | 'good' | 'bad'; status: 'open' | 'done' | 'all'; hasMemo: boolean };
  items: Signal<FeedbackSummary[]>; total: Signal<number>; selected: Signal<Set<number>>; detail: Signal<FeedbackDetail | null>;
  load(reset: boolean): Promise<void>; open(id: number): Promise<void>; setStatus(ids: number[], status): Promise<void>; remove(id: number): Promise<void>;
  propose(): Promise<void>; apply(change: ProposalChange): Promise<void>; markDone(): Promise<void>;
  proposal: Signal<ProposalResult | null>; proposing: Signal<boolean>; model: WritableSignal<string>;
}
export const PROVIDER_DEFAULTS: Record<LlmProvider, { baseUrl: string; wireApi: 'responses' }>;
/** 表示形式の規則の編集。行は上から評価される。値の検証はサーバ(knowledge-qa-system 19.5)が行い、エラーの項目(app.formatRules.N.value など)を表示する */
class FormatRulesComponent { rules: ModelSignal<FormatRule[]>; add(): void; remove(i: number): void; move(i: number, delta: -1 | 1): void }
/** ナレッジのプレースホルダと環境変数の表(AGENTS.md・SKILL タブ) */
class KnowledgeVarsComponent { bases: InputSignal<KnowledgeBaseInfo[]> }
/**
 * モデルの表。既定のモデルと選択可能モデルの入れ口はこの表だけ。取得は押したときだけ行う(画面を開くたびに接続先へ問い合わせない)。
 * 行 = 接続先にない(または未確認の)行(既定・選択可能・手で追加した行・前の既定。追加した順)+ 取得した一覧の行(名前順)。
 * 既定を変えても、接続先にない(未確認の)前の既定の行は残し(選択可能にはしない)、行が黙って消えないようにする。
 * 各行の状態: 'found'(取得した一覧にある)/ 'missing'(取得した完全な一覧にない)/ 'unknown'(未取得、または一覧が一部だけ)
 */
class ProviderModelsComponent {
  defaultModel: ModelSignal<string>;   // ⇔ f.llm.model
  selected: ModelSignal<string[]>;     // ⇔ f.llm.models(既定のモデルは入れない)
  available: Signal<string[] | null>;  // 取得した一覧(未取得は null)
  truncated: Signal<boolean>;          // 一覧が一部だけ(上限・長すぎる名前)なら true
  extra: Signal<string[]>;             // 手で追加した行と前の既定(選択可能を外しても、削除するまで残す)
  rows: Signal<Array<{ name: string; status: 'found' | 'missing' | 'unknown' }>>;
  filter: WritableSignal<string>;      // 部分一致(大文字・小文字を区別しない)
  missing: Signal<string[]>;           // 既定・選択可能のうち、状態が 'missing' のもの
  fetch(): Promise<void>; setDefault(m: string): void; toggle(m: string, on: boolean): void;
  add(name: string): void;             // 前後の空白を除き、空・200 文字超・選択可能が上限(50)なら追加しない。既にある行なら選択可能にするだけ。追加したら絞り込みを消す(IME の確定の Enter では追加しない)
  remove(m: string): void;             // 'found' 以外で既定でない行だけ。選択可能と手で追加した行から除く
}
class AdminSettingsComponent { onProviderChange(f: AppSettings, provider: LlmProvider): void; save(): Promise<void>; test(kind: 'llm' | 'embedding' | 'summary'): Promise<void> }
```

### フィードバックタブと改善案(要件 6、7)
- タブ: ハーネス設計タブのサブタブ「フィードバック・改善案」(6.1。要件 10)。2 列(6.6): 左の列(幅 360px)に、絞り込み・改善案の操作(モデル・「選んだ <N> 件から改善案を作る」・改善案があれば「改善案を見る」)・一覧。一覧は 1 件ずつの項目(選択欄・評価のアイコンと文言・日時・質問の冒頭 2 行・メモの冒頭 2 行・利用者・状態のチップ)。項目を押すと右のエリアに詳細(6.4。状態の切り替えと削除のボタンを含む。思考の過程は chat-view の `ThoughtListComponent`、回答は `MarkdownComponent`、メモ・質問は補間)
- 絞り込み(6.2): 評価・状態の `<select>` と「メモありのみ」のチェック。変えたら 1 ページ目から読み直す。「さらに読み込む」は `offset` を進めて足す
- 状態・削除(6.5): 行の「対応済みにする」/「未対応に戻す」、「削除」(確認)
- 改善案(7.x):
  - 各行のチェック(20 件を超えては選べない。超えたら案内を出す)。一覧の上に「選んだ <N> 件から改善案を作る」・モデルの選択(`GET /api/models`。既定は「<デフォルトモデル>(既定)」)(7.1)
  - 作成中は「改善案を作成しています…(数分かかることがあります)」を `role="status"` で出し、ボタンを無効にする(7.2)
  - 結果(7.3、7.8): 右のエリアに出す。要約(テキスト)、「除外した変更: N 件」、変更ごとのカード(パス、「新規」「更新」のチップ、理由、`DiffViewComponent`(`before` と `after` の行単位の差分。`diff` パッケージの `diffLines`。変わらない行が続くところは前後 3 行を残して畳む)、「適用」「内容をコピー」)
  - 適用(7.4): 確認(「<パス> を<新規作成|上書き>します。よろしいですか?」)の後、今の内容を読み直し(新規はファイルがない 404 を `null` とする)、`before` と違えば保存せず「改善案を作った後に、このファイルが変更されています…」をカードに出す(作成中・作成後の編集を黙って上書きしない)。同じなら `AGENTS.md` は `PUT /api/admin/agents-md`、スキルのファイルは `PUT /api/admin/skills/<name>/files`(新規でも作られる。先に空で作ると、保存が拒否されたときに空のファイルが残るため `POST` は使わない)。成功したらカードを「適用済み」にし、`before` を `after` に置き換える。失敗したらカードにエラー(サーバの `details` を含む)
  - 注意(7.5): 結果の上に「AI による提案です。適用する前に差分を確かめてください。フィードバックの内容は利用者の入力です」
  - 対応済み(7.6): 結果の下に「改善案に使ったフィードバックを対応済みにする」(`PATCH /api/admin/feedback`)。成功したら一覧を読み直す
  - 失敗(7.7): エラーメッセージ(サーバのメッセージ)を出す

### 統計タブ(要件 8)
- タブ: 「ハーネス設計」の後に「統計」(8.1)。期間は `<select>`(直近 7 日 / 30 日 / 90 日)。`GET /api/admin/stats?days=<n>&tz=<new Date().getTimezoneOffset()>`。読み込み中は前の表示を残し、連番で古い応答を捨てる
- 主な数値(8.2): 5 つの数値の枠を 1 行に並べる(狭いときは折り返す)。数値は `--text-2xl`、説明は `--text-xs`・`--muted`。時間は `formatDuration`、率は整数の %。値のないものは「—」
- グラフ(8.3、8.4): `StatsChartComponent`(入力 `kind: 'bar' | 'line' | 'diverging'`、`points: { date, value, value2? }[]`、`label`、`format`)。外部のライブラリは使わず SVG で描く
  - 縦軸は 0 から(上下の縦棒は 0 を中心)、目盛りは切りのよい値で 3〜5 本、薄い格子線。横軸は日付(`M/D`)を間引いて出す(7 日はすべて、30 日は 5 日ごと、90 日は 15 日ごと)
  - 縦棒は幅を日の間隔の 6 割程度、上端の角を 2px 丸める。折れ線は 2px、点は記録のある日だけ。記録のない日は線を切る
  - 色(1 系列): 質問の数・応答時間は 1 色(DESIGN.md に加える `--chart-1`)。上下の縦棒は「役に立った」(`--chart-good`)と「役に立たなかった」(`--chart-bad`)の 2 色で、凡例を付ける。色だけに頼らないよう、吹き出しと表には「役に立った」「役に立たなかった」の文言を出す。色は dataviz の検証スクリプトで生成り色の地に対して確かめる
  - 吹き出し(8.4): 日ごとに透明の当たり判定の帯を置き、ポインタを重ねると縦の補助線と吹き出し(日付と値)。グラフにフォーカスして ←/→ で日を移る(`role="img"` ではなく、`aria-label` 付きの `role="group"` と、選んだ日を読み上げる `aria-live`)
  - 表で見る(8.4): 各グラフの下に `<details>`「表で見る」(日付と値の表)
- SKILL の表(8.5): 列は SKILL・利用回数・役に立った・役に立たなかった・役に立った率・平均応答時間。利用回数の列には最大値に対する割合の横棒(`--chart-1`、数値を右に)。削除済みは名前の後に「削除済み」のチップ。最後に「(経路なし)」の行(棒なし)。回数 0 の行は `--muted`
- システム・モデルの表(8.6): 2 つの小さな表を横に並べる(狭いときは縦)
- 注記(8.7): タブの説明に「統計は回答ごとの記録から数えます。記録は会話やアカウントを削除しても残ります(この機能を入れる前に削除された会話は含まれません)。評価はフィードバックを付けた日で数えます」
- 空・失敗(8.8): 質問の数が 0 なら、主な数値の下に「この期間の記録はありません」(グラフと表は出さない)。失敗はエラーを出す

### ハーネス設計タブ(要件 10)と版を戻す操作(要件 9)
- タブ(10.1): `AdminTab` は `users | settings | harness | stats | audit`。`harness` の中に `AdminHarnessComponent`(サブタブ `agents | skills | feedback`。既定は `agents`)。サブタブは下線タブより小さい切り替え(`role="tablist"` のボタン。`data-testid` は `tab-agents` / `tab-skills` / `tab-feedback`。上のタブは `tab-harness`)。サブタブを開くたびにコンポーネントを作り直すため、内容と履歴はそのときに読み込まれる(10.6)
- 2 列(10.2): 共通のクラス `.harness-layout`(`grid-template-columns: 320px minmax(0, 1fr)`。フィードバックは 360px。幅 900px 未満は 1 列で、左の列が上)。左の列は `.harness-side`(カードを縦に並べる)、右は `.harness-main`
  - AGENTS.md: 左に `FileHistoryComponent`。右に説明・プレースホルダの表・警告・編集欄・保存・自動生成。説明と表は右のエリアの上
  - SKILL: 左に追加のフォーム・スキルの一覧のカード、`DeletedSkillsComponent`、ファイルを開いているときだけ `FileHistoryComponent`。右に説明・表・開いたファイルの編集欄
- 履歴(10.3、9.1): `FileHistoryComponent`(入力 `path`、出力 `selected`(選んだ版。選び直し・選択を外すと null))。一覧は版・日時・管理者・操作と「現在」(そのファイルを変えた最新の版)・「削除」の印。説明に「保存・作成・削除するたびに全体を版として残します(改善案の適用を含む。最新の 100 個まで)」。親は `selected` で右のエリアを替え、`reload()` を呼べる(`viewChild`)
- 差分(10.4、9.2): `VersionDiffComponent`(入力 `path`・`version`・`current`(そのファイルの今の内容の版か)・`dirty`、出力 `restored`(戻した範囲 `'file' | 'all'`)・`close`)。上に「版 <n> の直前 → 版 <n>」・操作の文言・日時・管理者、ボタン「このファイルをこの版に戻す」(`current` でなく、削除した版でないとき)・「全体をこの版の状態に戻す」(全体の最新の版でないとき)・「編集に戻る」。その下に `DiffViewComponent`(`GET …/:id/file`。連番で古い応答を捨てる)。親は差分を出している間、編集欄を `@if` で消さずに `hidden` で隠し、内容(signal)を保つ
- 戻す(10.5、9.3): ファイルは `restoreAgentVersion(id, base, path)`、全体は `restoreAgentVersion(id, base)`。`base` は `agentHistory(1, 0)` で取り直した全体の最新の版の ID。確認文:
  - ファイル「<ファイル> を版 <n> の内容に戻します。[保存していない編集欄の内容は失われます。]今の内容は履歴に残ります。」
  - 全体「AGENTS.md とすべての SKILL を版 <n> の状態に戻します。この版より後のすべてのファイルの変更が取り消されます。[保存していない編集欄の内容は失われます。]今の内容は履歴に残ります。」
  - 成功したら `restored` を出し、親が編集欄(SKILL は一覧・削除した SKILL も)と履歴を読み直して、編集欄の表示に戻る。全体を戻して開いていた SKILL のファイルがなくなったら、ファイルの選択を外す。「今の内容と同じため、変更はありません」は版が作られなかったとき
  - エラー(9.6): 409 は「ほかの変更が先に保存されました。読み直したので、もう一度戻してください」(履歴を読み直す)。400 は `errorMessage`(未設定の番号のファイルを示す)
- 削除した SKILL(9.4、9.5): `DeletedSkillsComponent`(出力 `restored`)。`GET /api/admin/agent-history/deleted-skills`。カードの見出し「削除した SKILL」、項目は名前・削除した日時・「戻す」。0 件ならカードを出さない。「戻す」は確認「SKILL「<名前>」を、削除する直前の版 <n> の内容に戻します。」の後で `restoreAgentVersion(version, base, undefined, name)`。成功したら `restored` を出し、親がスキルの一覧と自身を読み直す
- 操作の文言(`actionLabel`)に `skill_restored`「版 <n> の SKILL「<名前>」に戻す」を加える。変更履歴タブ(`AdminHistoryComponent`)は除き、`actionLabel`・`fileLabel` などの共通部分だけを残す

## Testing Strategy
- Unit(`admin-stats.spec.ts`): 期間の選択と読み直し・古い応答の破棄、主な数値(時間・率・「—」)、SKILL の表の並び・棒・削除済み・経路なし・0 回、システム・モデルの表、注記、空と失敗(8.1、8.2、8.5〜8.8)。StatsChartComponent の目盛り・縦棒・折れ線の切れ目・上下の縦棒・凡例・吹き出し(ポインタとキーボード)・表で見る(8.3、8.4)
- Unit(`admin-history.spec.ts`): 操作の文言とファイルの表示
- Unit(`file-history.spec.ts`・`version-diff.spec.ts`・`deleted-skills.spec.ts`・`admin.spec.ts`): タブとサブタブ、2 列の配置、ファイルの版の一覧(現在・削除の印・続き)、版を選ぶと右のエリアが差分に替わり編集欄の内容が保たれること、ファイル・全体を戻す(ボタンの出し分け・確認・保存していない変更・送る base・読み直し・編集に戻る・409・400)、削除した SKILL の一覧と戻す、保存後の読み直し(9.1〜9.6、10.1〜10.6)
- E2E: `admin-history.spec.ts`(AGENTS.md を 2 回保存すると左の履歴に版が並び、版を選ぶと右に差分が出て、保存していない変更の注意の後でファイルを戻すと編集欄に前の内容が出ること。SKILL を削除すると「削除した SKILL」に出て、戻すと一覧に戻ること。全体をある版の状態に戻すと、その後で作った SKILL が消えること)
- E2E: `admin-stats.spec.ts`(チャットで質問しフィードバックを付けると、統計タブの質問の数・SKILL の利用回数・評価に反映され、会話を削除しても数が変わらないこと)
- Unit(`admin.spec.ts`、`testing-templates.spec.ts`): タブ、アカウント操作と自分の行の無効化、設定の保存・検証エラー・一覧の変換・自動入力・接続テスト、
  AGENTS.md、SKILL の操作、監査ログ・クリーンアップ、案内できるシステムの 1 行 1 件の変換(1.1〜5.3、2.10)、
  表示形式の規則の追加・削除・並べ替え(端での移動の無効化)・保存内容・検証エラーの表示(2.11)、
  プレースホルダの表(単一・複数)、スキルの参照するナレッジの表示・未設定の警告、AGENTS.md の未設定の警告、保存の拒否のエラー(3.4、3.5、4.8〜4.11)、ナレッジごとの環境変数の表(5.1)、
  モデルの表の保存済みの行・取得・絞り込み・既定の選択・選択可能の切り替え(既定のモデルは選択可能の一覧に入れない)・行の追加と削除・状態のアイコン・取得失敗の表示(2.12〜2.16)、AGENTS.md の自動生成の反映・確認の取り消し・失敗の表示(3.6〜3.8)
- Unit(`admin-feedback.spec.ts`): 一覧と絞り込み・さらに読み込む・詳細・状態・削除・2 列で選ぶ前の案内(6.1〜6.6)、改善案と詳細の切り替え(7.8)、選択の上限・作成中・結果の表示・差分・適用(新規・更新・失敗)・対応済み・失敗の表示(7.1〜7.7)。DiffViewComponent の追加・削除・畳み込み
- E2E: `feedback.spec.ts`(chat-view 12 で付けたフィードバックが一覧に出て、詳細に質問・思考の過程・回答・メモが出る。モックの改善案を作って AGENTS.md と references を適用し、AGENTS.md タブ・SKILL タブに反映される。対応済みにすると未対応の一覧から消える)
- E2E: `admin-users.spec.ts`(1.x)、`admin-settings.spec.ts`(2.x〜5.x。2.10 は保存後に `/api/config` の `systems` を確認。2.11 は規則を保存し、ナレッジ画面の表示形式が変わることを確認)、`models.spec.ts`(2.4、2.5、2.12〜2.16。テスト用の OpenAI 互換のモデル一覧を返す口に向け、表で選んで保存した結果が利用者のモデルの選択肢に反映されること、取得できないときに行を追加して保存できることを確認)、`admin-settings.spec.ts` の AGENTS.md の自動生成(3.6、3.7。生成した内容が編集欄に入り、保存するまで `GET /api/admin/agents-md` が変わらず、保存後に反映されること)。4.8〜4.11・3.4 は複数構成のプロジェクト `multi` で、`{{KNOWLEDGE_DIR2}}` を書いたスキルの参照するナレッジの表示、未設定の番号の保存のエラー、プレースホルダの表を確認する
