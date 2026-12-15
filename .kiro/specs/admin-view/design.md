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
├── admin-history.component.ts     # 新規: AGENT 設定の変更履歴タブ(9.x)
├── admin-harness.component.ts     # 新規: ハーネス設計タブ(サブタブ。10.1)
├── file-history.component.ts      # 新規: 編集欄の横のファイルの履歴(10.2〜10.5)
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
| 6.1〜6.5 | フィードバックタブ | AdminFeedbackComponent(load, open, setStatus, remove)、AdminService(`feedback*`) |
| 8.1〜8.8 | 統計タブ | AdminStatsComponent(期間・主な数値・表・注記)、StatsChartComponent(グラフ・吹き出し・表で見る)、AdminService.stats() |
| 7.1〜7.7 | フィードバックからの改善案 | AdminFeedbackComponent(propose, apply, markDone)、DiffViewComponent |
| 10.1〜10.5 | ハーネス設計タブとファイルの履歴 | AdminPage(タブ)、AdminHarnessComponent(サブタブ)、FileHistoryComponent(AdminAgentsComponent・AdminSkillsComponent に置く)、AdminService.agentHistory(path) |
| 9.1〜9.6 | AGENT 設定の変更履歴 | AdminHistoryComponent(load, more, select, openFile, restore, restoreFile)、DiffViewComponent、AdminService(`agentHistory*`) |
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
- タブ: ハーネス設計タブのサブタブ「フィードバック・改善案」(6.1。要件 10)。一覧は表(日時・評価・質問・メモ・利用者・状態)。評価はアイコンと文言(「役に立った」「役に立たなかった」)。行を押すと、その下に詳細を開く(6.4。思考の過程は chat-view の `ThoughtListComponent`、回答は `MarkdownComponent`、メモ・質問は補間)
- 絞り込み(6.2): 評価・状態の `<select>` と「メモありのみ」のチェック。変えたら 1 ページ目から読み直す。「さらに読み込む」は `offset` を進めて足す
- 状態・削除(6.5): 行の「対応済みにする」/「未対応に戻す」、「削除」(確認)
- 改善案(7.x):
  - 各行のチェック(20 件を超えては選べない。超えたら案内を出す)。一覧の上に「選んだ <N> 件から改善案を作る」・モデルの選択(`GET /api/models`。既定は「<デフォルトモデル>(既定)」)(7.1)
  - 作成中は「改善案を作成しています…(数分かかることがあります)」を `role="status"` で出し、ボタンを無効にする(7.2)
  - 結果(7.3): 要約(テキスト)、「除外した変更: N 件」、変更ごとのカード(パス、「新規」「更新」のチップ、理由、`DiffViewComponent`(`before` と `after` の行単位の差分。`diff` パッケージの `diffLines`。変わらない行が続くところは前後 3 行を残して畳む)、「適用」「内容をコピー」)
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

### AGENT 設定の変更履歴タブ(要件 9)
- タブ: ハーネス設計タブのサブタブ「変更履歴」(9.1。要件 10)。説明に「AGENTS.md と SKILL を保存・作成・削除するたびに、全体を版として残します(最新の 100 個まで)。改善案の適用も残ります。版を選ぶと変わったファイルと差分を確かめられ、その版の状態に戻せます」
- 一覧(9.1): 上に版の表(幅いっぱい。選んだ版の詳細はその下のカード。日時 `yyyy-MM-dd HH:mm`・管理者(削除済みは「削除されたアカウント」、起動時の版は「—」)・操作・ファイル数)。最新の行に「現在」のチップ。下に「さらに読み込む」(`total` に達したら出さない)
  - 操作の文言: `initial` 最初の版 / `external` 画面の外での変更 / `agents_md_saved` AGENTS.md を保存 / `skill_created` SKILL「<名前>」を作成 / `skill_deleted` SKILL「<名前>」を削除 / `skill_file_saved` SKILL「<名前>」の <パス> を保存 / `skill_file_deleted` SKILL「<名前>」の <パス> を削除 / `restored` 版 <n> に戻す / `file_restored` 版 <n> の <ファイル> に戻す
- 詳細(9.2): 選んだ版の変わったファイルを並べ、印は「追加」「変更」「削除」のチップ(色だけに頼らない)。ファイルを押すと `GET …/:id/file` で取得し、`DiffViewComponent` で直前の版 → この版の差分。取得は連番で、遅れて返った前のファイルを表示しない
- 戻す(9.3、9.4): 最新でない版に「この版の状態に戻す」(`danger` ではなく通常のボタン)。`confirm`「版 <n> の状態に戻します。この版より後の変更(<m> 個の版)は取り消されますが、今の内容は履歴に残ります。」。ファイルは差分の上に「このファイルをこの版に戻す」(その版で削除されたファイル・最新の版では出さない)。送る `base` は一覧の最新の版の ID。成功したら「版 <n> の状態に戻しました」を出し、一覧を読み直して新しい版を選ぶ
- エラー(9.5): 409 は「ほかの変更が先に保存されました。一覧を読み直してから、もう一度戻してください」(一覧を読み直す)。400 は `errorMessage` で、未設定の番号のファイルを示す
- AGENTS.md・SKILL タブは表示のたびに読み込むため、戻した内容はタブを開き直すと反映される

### ハーネス設計タブ(要件 10)
- タブ(10.1): `AdminTab` は `users | settings | harness | stats | audit`。`harness` の中に `AdminHarnessComponent`(サブタブ `agents | skills | history | feedback`。既定は `agents`)。サブタブは下線タブより小さい切り替え(`role="tablist"` のボタン。`data-testid` は今までのタブと同じ `tab-agents` / `tab-skills` / `tab-history` / `tab-feedback`。上のタブは `tab-harness`)。各サブタブは既存のコンポーネントをそのまま置く
- 履歴(10.2〜10.5): `FileHistoryComponent`(入力 `path`(`AGENTS.md` か `skills/<名前>/<相対パス>`)、`dirty`(保存していない変更があるか)、出力 `restored`)。`GET /api/admin/agent-history?path=&limit=50`。版を選ぶと `GET …/:id/file` で差分(`DiffViewComponent`)。「このファイルをこの版に戻す」(そのファイルを変えた最新の版=今の内容の版には出さず、その版に「現在」の印)は `restoreAgentVersion(id, <全体の最新の版の ID>, path)`(全体の最新の版の ID は `agentHistory(1, 0)` で取り直す)。確認文に、`dirty` なら「保存していない編集欄の内容は失われます。」を加える。成功したら `restored` を出し、親が編集欄を読み直す。409・400 は変更履歴タブと同じ文言
  - AGENTS.md: 編集欄の右に幅 320px 程度の欄(幅 1100px 未満は下)。SKILL: ファイルを開いているときだけ、編集欄の右(同じ)
  - 読み直し(10.5): 親が保存したら `reload` を呼ぶ(`viewChild`)。改善案の適用は別のサブタブのため、サブタブを開き直したときに読み込む
- 変更履歴タブ(要件 9)の表示は、サブタブの「変更履歴」に移す(内容は同じ)

## Testing Strategy
- Unit(`admin-stats.spec.ts`): 期間の選択と読み直し・古い応答の破棄、主な数値(時間・率・「—」)、SKILL の表の並び・棒・削除済み・経路なし・0 回、システム・モデルの表、注記、空と失敗(8.1、8.2、8.5〜8.8)。StatsChartComponent の目盛り・縦棒・折れ線の切れ目・上下の縦棒・凡例・吹き出し(ポインタとキーボード)・表で見る(8.3、8.4)
- Unit(`admin-history.spec.ts`): 一覧の文言・現在の印・続きの読み込み、版の選択と変わったファイルの印、差分の取得と古い応答の破棄、全体・ファイルを戻す(確認・取り消し・送る `base`・成功後の読み直し)、最新の版・削除されたファイルでの戻すボタンの非表示、409・400・失敗の表示(9.1〜9.6)
- Unit(`file-history.spec.ts`・`admin.spec.ts`): タブとサブタブ、ファイルの版の一覧・差分・戻す(確認・保存していない変更・送る base・読み直し・409・400)、保存後の読み直し(10.1〜10.5)
- E2E: `admin-history.spec.ts`(ハーネス設計タブのサブタブ、AGENTS.md の編集欄の横の履歴から戻すこと、AGENTS.md を 2 回保存し SKILL を削除すると版が並び、差分を確かめて、ファイルを戻すと AGENTS.md タブに前の内容が出て、全体を戻すと削除した SKILL が戻ること)
- E2E: `admin-stats.spec.ts`(チャットで質問しフィードバックを付けると、統計タブの質問の数・SKILL の利用回数・評価に反映され、会話を削除しても数が変わらないこと)
- Unit(`admin.spec.ts`、`testing-templates.spec.ts`): タブ、アカウント操作と自分の行の無効化、設定の保存・検証エラー・一覧の変換・自動入力・接続テスト、
  AGENTS.md、SKILL の操作、監査ログ・クリーンアップ、案内できるシステムの 1 行 1 件の変換(1.1〜5.3、2.10)、
  表示形式の規則の追加・削除・並べ替え(端での移動の無効化)・保存内容・検証エラーの表示(2.11)、
  プレースホルダの表(単一・複数)、スキルの参照するナレッジの表示・未設定の警告、AGENTS.md の未設定の警告、保存の拒否のエラー(3.4、3.5、4.8〜4.11)、ナレッジごとの環境変数の表(5.1)、
  モデルの表の保存済みの行・取得・絞り込み・既定の選択・選択可能の切り替え(既定のモデルは選択可能の一覧に入れない)・行の追加と削除・状態のアイコン・取得失敗の表示(2.12〜2.16)、AGENTS.md の自動生成の反映・確認の取り消し・失敗の表示(3.6〜3.8)
- Unit(`admin-feedback.spec.ts`): 一覧と絞り込み・さらに読み込む・詳細・状態・削除(6.1〜6.5)、選択の上限・作成中・結果の表示・差分・適用(新規・更新・失敗)・対応済み・失敗の表示(7.1〜7.7)。DiffViewComponent の追加・削除・畳み込み
- E2E: `feedback.spec.ts`(chat-view 12 で付けたフィードバックが一覧に出て、詳細に質問・思考の過程・回答・メモが出る。モックの改善案を作って AGENTS.md と references を適用し、AGENTS.md タブ・SKILL タブに反映される。対応済みにすると未対応の一覧から消える)
- E2E: `admin-users.spec.ts`(1.x)、`admin-settings.spec.ts`(2.x〜5.x。2.10 は保存後に `/api/config` の `systems` を確認。2.11 は規則を保存し、ナレッジ画面の表示形式が変わることを確認)、`models.spec.ts`(2.4、2.5、2.12〜2.16。テスト用の OpenAI 互換のモデル一覧を返す口に向け、表で選んで保存した結果が利用者のモデルの選択肢に反映されること、取得できないときに行を追加して保存できることを確認)、`admin-settings.spec.ts` の AGENTS.md の自動生成(3.6、3.7。生成した内容が編集欄に入り、保存するまで `GET /api/admin/agents-md` が変わらず、保存後に反映されること)。4.8〜4.11・3.4 は複数構成のプロジェクト `multi` で、`{{KNOWLEDGE_DIR2}}` を書いたスキルの参照するナレッジの表示、未設定の番号の保存のエラー、プレースホルダの表を確認する
