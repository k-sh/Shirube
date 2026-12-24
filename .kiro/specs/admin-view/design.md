# Design Document

## Overview
**Purpose**: 管理画面(`/admin`)で、管理者がアカウント・設定・AGENTS.md・SKILL を管理し、監査ログとシステム情報を確認できるようにする。
**Users**: 管理者。
**Impact**: 既存実装(`AdminPage` と各タブのコンポーネント)を本 spec の設計として記録する。設定タブの「画面」に「案内できるシステム」(2.10)と「表示形式の規則」(2.11)を加える。見た目の DESIGN.md への変更(カード・2 列の並び・下端の保存の帯)は実装済み。複数のナレッジ(`knowledge-qa-system` 22)に合わせ、SKILL タブにスキルごとの参照するナレッジ(4.8〜4.10)を、システム情報にナレッジごとのディレクトリ(5.1)を加える。AI 接続先の既定のモデルと選択可能モデルの入力を、接続先から取得した一覧と手で追加した行からなる 1 つのモデルの表(2.12〜2.16)にする。設定タブの「エージェント」を「AI 接続先」より上に出し、実行方式(Codex CLI・OpenCode・Claude Code・Gemini CLI・直接呼び出し)と接続先種別(Ollama・LiteLLM・OpenAI 互換・OpenAI)の組み合わせの確かめと、方式ごとの表示を加える(要件 22、2.1)。AGENTS.md タブに設定からの自動生成(3.6〜3.8)を加える。AGENTS.md タブ・SKILL タブは、ハーネス設計タブの「AGENT 設定」の画面(要件 9。ファイルツリー・履歴・編集エリア)にまとめる。以下で「AGENTS.md タブ」「SKILL タブ」と書いた振る舞い(読み込みに成功するまで保存できない、プレースホルダの表など)は、その画面の編集エリアに引き継ぐ。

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
- `SkillSummary`(`knowledge`)・`SystemInfo`(`knowledgeBases`)・`AgentsMd`(`content` のみ)の形の変更
- 管理 API の URL・応答の変更
- `GET /api/admin/settings` の `runners`(`RunnerInfo`)と `GET /api/admin/system` の `configHome` の形、`llm.provider`(`openai-compatible`・`openai`)・`llm.wireApi` の値の変更(`knowledge-qa-system` 43・44)

## Architecture
- `AdminPage` が `tab` signal でタブを切り替え、各タブはスタンドアロンコンポーネントとして自分のデータを読み込む
- `prompt` / `confirm` を使う操作: アカウント削除、SKILL のファイル追加・ファイル削除・スキル削除
- パスワード再設定は `prompt` を使わず、表の上に伏せ字の入力欄と確認入力のフォーム(`resetTarget`)を出す。確認が一致しなければ送らない
- AGENTS.md タブは読み込みに成功するまで(`loaded`)編集欄と「保存」を無効にし、失敗時は「再読み込み」を出す(空の内容で AGENTS.md を上書きしない)
- SKILL の「+ ファイル」は作成 API(`POST /api/admin/skills/<name>/files`、既にあれば 409)を使い、既存のファイル(SKILL.md など)を空で上書きしない。
  ファイルを開く要求は連番(`openSeq`)で管理し、遅れて返った前のファイルの内容を後で選んだファイルとして表示・保存しない
- 監査ログ / システムタブは、読み込み・クリーンアップに成功したら前のエラー表示を消す
- **ナレッジの場所の表**(3.4、4.10): 共通の部品 `KnowledgeVarsComponent`(`app-knowledge-vars`、testid `knowledge-vars`)が、`AdminService.system()` の `knowledgeBases` から
  「環境変数(`KNOWLEDGE_DIR1`)・ナレッジの名前・実際のディレクトリ(AI には見えない)・AI から見える場所(`knowledge/system1/`)」の表を出す。表の上に「ナレッジはすべて実行ディレクトリの `knowledge/<名前>/` にリンクされます。AGENTS.md・SKILL には『AI から見える場所』を直接書いてください。環境変数の値は AI には見えません」(testid `knowledge-vars-note`)を置く。
  AGENTS.md タブと SKILL タブの説明の下に置く
- **スキルの参照するナレッジ**(4.8、4.9): スキル一覧の各スキルに「参照するナレッジ: system1(KNOWLEDGE_DIR1)、…」を読み取り専用で出す(testid `skill-knowledge`。なければ「なし」)。ナレッジはスキルのファイルに書かれた `knowledge/<名前>/` から決まる。
  設定されていない番号の警告・ツリーの警告の印は、プレースホルダの廃止により出さない。
  タブの説明は「ナレッジの場所は、`knowledge/<名前>/`(下の表)を直接書きます。ファイルに書いた場所のナレッジが、そのスキルの参照するナレッジになります」とする(4.10)。
  以前の参照するナレッジの選択欄と `AdminService.setSkillKnowledge` は除く
- **保存の拒否**(3.3、4.11): AGENTS.md・スキルのファイルの保存が 400 のとき、サーバのメッセージ(設定されていない変数名を含む)をエラーとして出し、編集欄の内容は残す(既存の失敗時の動きと同じ)
- **AGENTS.md タブ**(3.1、3.4、3.5): プレースホルダの説明に `{{KNOWLEDGE_LIST}}`(ナレッジの一覧と、それぞれを参照するスキル)・`{{SYSTEMS}}`・`{{OUTPUT_DIR}}` を書き、ナレッジの場所は `knowledge/<名前>/` を直接書くと説明する。
  `GET /api/admin/agents-md` は `content` だけを返す。保存に成功したら読み直す
- **自動生成**(3.6〜3.8): AGENTS.md タブの保存ボタンの隣に「設定から自動生成」(testid `agents-md-generate`)を置く。押したら、編集欄が空白だけでなければ
  `confirm('編集欄の内容を、設定から自動生成した内容に置き換えますか?保存するまで反映されません。')` で確かめ、取り消されたら何もしない。
  `AdminService.generatedAgentsMd()`(`GET /api/admin/agents-md/generated`)の `content` を編集欄に入れ、「自動生成した内容を編集欄に入れました。確認して保存してください」を出す。保存はしない。
  失敗したらエラーを出し、編集欄は変えない。取得中はボタン・編集欄・保存を無効にする(取得中の手の書き換えが、生成した内容で失われないようにする)
- **システム情報**(5.1): `knowledgeBases` を表(番号・名前・ナレッジディレクトリ・原本ディレクトリ)で出す。各セルに環境変数の名前(`KNOWLEDGE_NAME1` など)と値を並べ、原本がなければ「なし(ORIGINALS_DIR1 未設定)」。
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
├── admin-audit.component.ts       # 監査ログ・システム情報タブ
├── admin-feedback.component.ts    # 新規: フィードバックタブと改善案(6.x、7.x)
├── admin-stats.component.ts       # 新規: 統計タブ(8.x)
├── stats-chart.component.ts       # 新規: 日ごとの推移のグラフ(SVG。縦棒・折れ線・上下の縦棒)
├── admin-harness.component.ts     # 新規: ハーネス設計タブ(サブタブ。10.1)
├── agent-config.component.ts      # 新規: AGENT 設定の画面(ツリー・履歴・編集エリアの配置と連携。9.x)
├── config-tree.component.ts       # 新規: ファイルツリーと右クリックメニュー(9.2〜9.4、4.x)
├── config-history.component.ts    # 新規: 版の履歴と版の中のファイル(9.5、9.6)
├── config-editor.component.ts     # 新規: 編集エリア(指示ファイル・SKILL のファイルの編集と差分。3.x、4.x、9.7)
├── agent-labels.ts                # 新規: 操作の文言・構成のパスの変換
├── diff-view.component.ts         # 新規: 改善案の差分(行単位。追加・削除・同じ行を色と記号で示す)
└── admin.spec.ts
```
- 共通: `frontend/src/app/testing-templates.spec.ts`(テンプレートのイベント結合・zoneless の再描画)

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1〜1.8 | アカウントタブ | AdminUsersComponent(create, update, resetPassword, remove, me) |
| 2.1〜2.3 | 設定の表示・保存・エラー | AdminSettingsComponent(save, error, message) |
| 2.1 | 設定の区分の並び(エージェント → AI 接続先 → …) | admin-settings.component.html(fieldset の順) |
| 2.4 | 接続先種別の自動入力 | AdminSettingsComponent.onProviderChange, PROVIDER_DEFAULTS(`openai` を OpenAI の API、`openai-compatible` を OpenAI 互換にする) |
| 22.1〜22.3 | 実行方式の選択肢・方式ごとの欄と説明・注意 | AdminSettingsComponent(`runners`・`runnerInfo`)、admin-settings.component.html |
| 22.4、22.5 | 接続先の見出し・OpenAI の選択肢・API 形式の表示 | AdminSettingsComponent(`apiFormatLabel`)、PROVIDER_DEFAULTS |
| 22.6、22.7 | 使えない組み合わせ・OpenAI の API キー必須のエラーと保存の無効化 | AdminSettingsComponent(`formErrors`・`canSave`) |
| 22.8 | 方式ごとの設定の場所の表示順の説明(エージェントを上に) | admin-settings.component.html |
| 22.9 | システム情報の設定の場所 | AdminAuditComponent(`configHome`) |
| 22.10 | 接続先種別に vLLM・llama.cpp | AdminSettingsComponent(`PROVIDER_LABELS`・`PROVIDER_DEFAULTS` の 2 件、既存の自動入力・API 形式の表示・エラー) |
| 23.1〜23.4 | original-agentの設定 | AdminSettingsComponent(`runnerOptionLabel`・`agent.fileOutput`・`agent.scripts` のチェックボックスと注意。モック `mockups/builtin-agent.html`) |
| 24.1〜24.6 | アカウントの検索 | AdminUsersComponent(`query`・`filtered`・`user-search`・`user-count`)、styles.css(`.user-search`・`.user-count`。検索欄は `.history-search` を使い回す)。モック `mockups/user-search.html` |
| 25.1〜25.9 | 監査ログの検索 | admin.routes.ts(`auditQuery`・`/audit-logs`)、AuditRepository(`search`・`actions`)、AdminService(`auditLogs`)、AdminAuditComponent(`filter`・`audit-filter`・`audit-count`)、styles.css(`.audit-filter`)。モック `mockups/audit-search.html` |
| 2.5, 2.6 | モデル・同時接続数・タイムアウト、1 行 1 件 | AdminSettingsComponent(lists, fromLines) |
| 2.7 | API キーの伏せ字 | AdminSettingsComponent(password 入力、マスク値をそのまま送信) |
| 2.8 | 接続テスト | AdminSettingsComponent.test |
| 2.9 | モック方式の選択肢 | AdminSettingsComponent(allowMock) |
| 2.11 | 表示形式の規則 | FormatRulesComponent(行の追加・削除・上下移動、条件の種類・値・表示形式の選択。表示形式の選択肢は knowledge-qa-system 19 の一覧(XML・HTML を含む))⇔ `app.formatRules` |
| 2.12〜2.16 | モデルの表 | ProviderModelsComponent(保存済みの行・取得した行・手で追加した行、既定の選択・選択可能の切り替え・行の追加と削除・接続先での状態のアイコン・絞り込み)⇔ AdminSettingsComponent(`f.llm.model`、`f.llm.models`)。取得は `AdminService.providerModels()`(`GET /api/admin/llm/models`)。既定のモデルの入力欄と選択可能モデルの 1 行 1 件の欄は置かない |
| 2.10 | 案内できるシステム | AdminSettingsComponent(「画面」の `lists.systems` ⇔ `app.systems`、fromLines) |
| 3.1〜3.5 | 指示ファイルの編集 | ConfigEditorComponent |
| 4.1〜4.7、4.12 | SKILL の管理 | ConfigTreeComponent(メニュー)、AgentConfigComponent(createSkill, createFile, rename, remove)、ConfigEditorComponent |
| 5.1〜5.3 | 監査ログ・システム情報 | AdminAuditComponent(system, cleanup, load。5.1 は knowledgeBases の表と、選んだ方式の設定の場所 `configHome`) |
| 4.8〜4.11 | スキルの参照するナレッジ・未設定の番号 | ConfigTreeComponent(警告の印)、ConfigEditorComponent、KnowledgeVarsComponent |
| 3.1、3.4、3.5 | プレースホルダの説明と表・未設定の警告 | ConfigEditorComponent、KnowledgeVarsComponent |
| 6.1〜6.5 | フィードバックタブ | AdminFeedbackComponent(load, open, setStatus, remove)、AdminService(`feedback*`) |
| 8.1〜8.8 | 統計タブ | AdminStatsComponent(期間・主な数値・表・注記)、StatsChartComponent(グラフ・吹き出し・表で見る)、AdminService.stats() |
| 7.1〜7.7 | フィードバックからの改善案 | AdminFeedbackComponent(propose, apply, markDone)、DiffViewComponent |
| 9.1〜9.10 | AGENT 設定の画面 | AgentConfigComponent、ConfigTreeComponent、ConfigHistoryComponent、ConfigEditorComponent、DiffViewComponent、AdminService(`agentConfig*`・`agentHistory*`) |
| 10.1〜10.3 | ハーネス設計タブ | AdminPage(タブ)、AdminHarnessComponent(サブタブ)、AdminFeedbackComponent(構成のパスの表示) |
| 12.1〜12.5 | AI に渡る内容のプレビュー | ConfigEditorComponent(切り替え・プレビューの表示)、AgentConfigComponent(`view`・preview の読み込み)、AdminService.agentPreview |
| 13.1〜13.5 | AGENT 設定の点検 | ConfigEditorComponent(点検の欄・行へ移る)、AgentConfigComponent(`lint`・点検の読み込み)、AdminService.agentLint |
| 14.1〜14.5 | AGENT 設定の版ごとの評価 | AdminStatsComponent(版ごとの表・差・注記)、actionLabel |
| 15.1〜15.6 | 確認用の質問集 | AdminHarnessComponent(`eval`)、AdminEvalComponent(一覧・入力欄・実行・結果・過去の実行)、AdminService(`eval*`) |
| 16.1〜16.5 | 任意の 2 つの版の比較 | ConfigHistoryComponent(比べる版・一覧)、AgentConfigComponent(比べる一覧と差分の読み込み・戻す)、ConfigEditorComponent(比べた差分の見出し・戻す)、AdminService(`agentHistoryCompare*`) |
| 17.1〜17.9 | 変更のまとめての保存と版へのメモ | AgentConfigDraftService(作業中のファイル群と変更)、ConfigDraftBarComponent(帯・一覧・メモ・保存)、ConfigTreeComponent(印・削除の取り消し)、AgentConfigComponent(操作を溜める・保存・戻すとの関係)、ConfigTrialComponent(未保存の変更を重ねる)、ConfigHistoryComponent(メモの表示・入力欄)、AdminStatsComponent(版ごとの表のメモ)、AdminService(`commitAgentConfig`・`setAgentVersionNote`) |
| 18.1〜18.6 | 改善案の仮適用 | AdminFeedbackComponent(ボタン・仮適用)、AdminHarnessComponent(切り替え)、AgentConfigDraftService(`focus`・`feedbackIds`)、AgentConfigComponent(開くファイル・保存後の対応済み)、ConfigDraftBarComponent(一覧を開く) |
| 19.1〜19.6 | SKILL の zip での取り込みと書き出し | ConfigTreeComponent(メニュー)、ConfigImportComponent(確かめ)、AgentConfigComponent(書き出しの確認・取り込み・未保存の変更に加える)、AdminService(`agentConfigExportUrl`・`importSkills`) |
| 21.1〜21.6 | 改善案の自動作成 | AdminSettingsComponent(「改善案の自動作成」の欄)、AdminFeedbackComponent(自動で作った改善案の表・開く)、AdminHarnessComponent(未確認の数)、AdminService(`autoProposals`・`autoProposal`) |
| 20.1〜20.7 | 同時編集の警告 | AgentConfigDraftService(`base`・保存済みの一覧の取り込み)、AgentConfigComponent(確かめる時機・重なり・取り込み・差分・保存)、ConfigDraftBarComponent(警告) |
| 11.1〜11.7 | 試し実行 | AgentConfigComponent(`trialOpen`)、ConfigTrialComponent、AdminService.agentTrial、RouteTrailComponent、ThoughtListComponent、MarkdownComponent |
| 2.17 | AGENT 設定のディレクトリ構成 | AdminSettingsComponent(`agent.configLayout`) |
| 3.6〜3.8 | 指示ファイルの自動生成 | ConfigEditorComponent(generate)、AdminService.generatedAgentsMd() |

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
export const PROVIDER_DEFAULTS: Record<LlmProvider, { baseUrl: string }>;   // ollama・litellm・openai-compatible(OpenAI 互換。vLLM などの例 `http://127.0.0.1:8000/v1`)・openai(OpenAI の API。`https://api.openai.com/v1`)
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
// エージェント方式と接続先の組み合わせ(要件 22)。型は core/models.ts(`RunnerInfo` は GET /api/admin/settings の `runners`)
type ApiFormat = 'responses' | 'chat-completions' | 'anthropic-messages' | 'gemini';
interface RunnerInfo { id: AppSettings['agent']['runner']; label: string; instructions: string | null; skillsDir: string | null; osSandbox: boolean | null;
                     pathKey: 'codexPath' | 'opencodePath' | 'claudePath' | 'geminiPath' | null; configEnv: string | null; providers: Partial<Record<LlmProvider, ApiFormat>> }
// AdminSettingsComponent に加える
readonly runners: WritableSignal<RunnerInfo[]>;                     // GET /api/admin/settings の応答(モックの方式は allowMockAgent のときだけ選択肢に出す)
readonly runnerInfo: Signal<RunnerInfo | undefined>;                // 選んだ実行方式
readonly formErrors: Signal<{ provider?: string; apiKey?: string }>; // 22.6、22.7
readonly canSave: Signal<boolean>;                                  // formErrors が空で、保存中でない
apiFormatLabel(f: AppSettings): string;                             // 22.5。組み合わせが使えなければ '—'
providerLabel(f: AppSettings, p: LlmProvider): string;              // 選択肢の文言。使えなければ「(<方式> では使えません)」を付ける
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

### ハーネス設計タブ(要件 10)
- タブ(10.1): `AdminTab` は `users | settings | harness | stats | audit`。`harness` の中に `AdminHarnessComponent`(サブタブ `config | feedback`、ラベル「AGENT 設定」「フィードバック・改善案」。既定は `config`)。サブタブは下線タブより小さい切り替え(`role="tablist"`。`data-testid` は `tab-config` / `tab-feedback`。上のタブは `tab-harness`)。開くたびにコンポーネントを作り直すため、ツリーと履歴はそのときに読み込む(10.2)
- 改善案のパス(10.3): `AdminFeedbackComponent` は `AuthService` ではなく `agentConfigTree()` の `layout` を読み、`toLayoutPath` で表示する(適用は内部のパスのまま)

### AGENT 設定の画面(要件 9、3、4)
- 配置(9.1): `.config-layout` の grid(`grid-template-columns: 300px minmax(0, 1fr)`、`grid-template-rows: auto 1fr`。左上 `.config-tree`、左下 `.config-history`、右は 2 行にまたがる `.config-editor`)。高さは画面に合わせ(`calc(100vh - <上の部分>)`、最小 560px)、ツリー・履歴・編集エリアはそれぞれ中でスクロールする。幅 900px 未満は 1 列(ツリー・編集エリア・履歴の順)
- 状態(`AgentConfigComponent`): `tree`(`GET /api/admin/agent-config/tree`)、`open`(開いているファイルのパス)、`content`・`saved`(編集欄と最後に読んだ内容。`dirty` は違うとき)、`diff`(`{ version, path, kind }` か null)。子は入力と出力だけを持ち、API の呼び出しと読み直しは親が行う
- ツリー(9.2〜9.4、`ConfigTreeComponent`): `files` のパスを `/` で分けて木にする(フォルダが先、名前の順)。根は指示ファイルと構成の SKILL のディレクトリ(`.agents/skills` などは 1 つの節として表示)。`role="tree"`・`treeitem`・`aria-expanded`、↑↓で移動・→←で開閉・Enter で開く。SKILL のフォルダには `title` で説明、未設定の番号は警告のアイコン(色だけに頼らず `aria-label` に「警告」)
  - 右クリック(`contextmenu`、キーボードはメニューキー・Shift+F10)で、項目の位置に `role="menu"` のメニュー。項目: SKILL のディレクトリ「新しい SKILL」/ SKILL のフォルダ「新しいファイル」「名前の変更」「削除」/ SKILL の中のフォルダ「新しいファイル」「名前の変更」「削除」/ ファイル「名前の変更」「削除」(SKILL.md・指示ファイルは出さない。指示ファイルではメニューを出さない)。Esc・外のクリック・選んだ後で閉じ、フォーカスを項目に戻す
  - 名前の入力は `prompt` ではなく、メニューの位置に出す小さな入力のポップアップ(新しい SKILL は名前と説明。新しいファイルはフォルダからの相対パス)。Enter で確定、Esc で取り消し。削除は `confirm`(「SKILL「<名前>」と、そのすべてのファイルを削除します。」・「<パス> を削除します。」。フォルダは中のファイルの数を示す)
  - SKILL の中のフォルダの削除は、中のファイルを順に削除する(1 つずつ版が残る)
- 編集エリア(3.x、4.x、9.7、`ConfigEditorComponent`): 上にパスと状態(「未保存」)、ボタン(保存。指示ファイルでは「設定から自動生成」)。下に編集欄。プレースホルダの説明と表は、編集欄の上の折りたためる欄(`<details>`「プレースホルダの説明」。既定は閉じる)に出す。SKILL の参照するナレッジ(4.8)と警告(3.5、4.9)は、いつも見えるよう編集欄の上に出す
  - 差分(9.7): `diff` があるとき、編集欄を `hidden` で隠して(内容は保つ)差分の表示を出す。上に「版 <n> の <パス>(版 <n> の直前 → 版 <n>)」・操作の文言、ボタン「このファイルをこの版に戻す」/「このファイルを削除前に戻す」(`previous` の版を指定)・「差分を閉じる」。下に `DiffViewComponent`(`GET …/:id/file`。連番で古い応答を捨てる)
  - 何も開いていないときは「左のファイルを選んでください」
- 履歴(9.5、9.6、`ConfigHistoryComponent`): 版の項目(版・`MM-dd HH:mm`・管理者・操作・ファイル数・「現在」)。押すと項目の下に変わったファイル(「追加」「変更」「削除」のチップと構成のパス)と、「全体をこの版の状態に戻す」(最新以外)・「この SKILL を削除前に戻す」(`skill_deleted`。`previous` の版を `skill` で戻す)。もう一度押すと閉じる。50 件ずつ「さらに読み込む」
- 戻す(9.8、9.9): `base` は `agentHistory(1, 0)` で取り直した全体の最新の版の ID。確認文:
  - ファイル「<パス> を版 <n> の内容に戻します。[保存していない編集欄の内容は失われます。]今の内容は履歴に残ります。」
  - 削除前「<パス> を、削除する前(版 <m>)の内容に戻します。…」
  - 全体「指示ファイルとすべての SKILL を版 <n> の状態に戻します。この版より後のすべてのファイルの変更が取り消されます。…」
  - SKILL「SKILL「<名前>」を、削除する前(版 <m>)の内容に戻します。…」
  - 成功で完了を表示し、ツリー・履歴を読み直し、開いているファイルを読み直す(なくなったら閉じる)。差分を閉じる。409 は「ほかの変更が先に保存されました。履歴を読み直したので、もう一度戻してください」、400 は `errorMessage`
- 読み直し(9.10): 保存・作成・削除・名前の変更・戻すの後でツリーと履歴。名前の変更で開いているファイルのパスが変わったら、新しいパスで開いたままにする(同じフォルダの下なら前置きを置き換える)
- 操作の文言(`agent-labels.ts`): `initial` 最初の版 / `external` 画面の外での変更 / `agents_md_saved` <指示ファイル> を保存 / `skill_created` SKILL「<名前>」を作成 / `skill_deleted` SKILL「<名前>」を削除 / `skill_file_saved` <パス> を保存 / `skill_file_deleted` <パス> を削除 / `renamed` <前> を <後> に名前を変更 / `restored` 版 <n> に戻す / `file_restored` 版 <n> の <パス> に戻す / `skill_restored` 版 <n> の SKILL「<名前>」に戻す。パスは構成のパス
- これまでの AGENTS.md・SKILL・変更履歴のコンポーネント(`AdminAgentsComponent`・`AdminSkillsComponent`・`AdminHistoryComponent`・`FileHistoryComponent`)は除く

### 任意の 2 つの版の比較(要件 16)
- 画面イメージ案: [`mockups/version-compare.html`](mockups/version-compare.html)(画面 1〜4: 直前の版・別の版を選んだ一覧・比べた差分・違いなし)
- 選択欄(16.1): `ConfigHistoryComponent` の開いた版の詳細の先頭に、ラベル「比べる版」の `<select>`(`data-testid="history-compare"`)。選択肢は「直前の版」(値 `null`。既定)と、読み込んである版のうち開いた版以外(「版 <n>(MM-dd HH:mm)」、最新は「版 <n>(現在)」)。版を開き直す・閉じると「直前の版」に戻す
- 一覧(16.2): 比べる版を選ぶと、出力 `compare`(`{ version, other }`)で親が `AdminService.agentHistoryCompare(a, b)`(`GET /api/admin/agent-history/compare`)を呼び、結果を入力 `comparison`(`{ version, other, from, to, changes } | null`、読み込み中は `changes: null`)で渡す。開いた版の詳細は、比べている間は「版 <from> → 版 <to> で変わったファイル」(`history-compare-title`)と `changes` の一覧(既存と同じチップとボタン)にし、空なら「違いはありません」(`history-compare-empty`)。読み込み中は「読み込み中…」。連番で古い応答を捨てる
- 差分(16.3): 比べている一覧のファイルを押すと、親は `ConfigDiff` に `compare: { from, to }` を加えて `AdminService.agentHistoryCompareFile(a, b, path)`(`GET …/compare/file`)を出す。編集エリアの見出しは「版 <from> → 版 <to> の <パス>」と、補足に「版 <開いた版> を開いて比べています」
- 戻す(16.4): 比べた差分では、開いた版が最新でなく、開いた版にそのファイルがある(開いた版が `to` なら `after`、`from` なら `before` がある)ときだけ「このファイルを版 <開いた版> に戻す」(`diff-restore`)。押したときの確認と処理は既存のファイルを戻す操作(版 = 開いた版)と同じ。「削除前に戻す」は出さない
- 戻る(16.5): 「直前の版」を選び直すと、これまでの直前の版との違いの表示に戻す(比べた差分を出していれば閉じる)。失敗は親の `error` に `errorMessage` を出し、選択を「直前の版」に戻す
- `AdminService`: `agentHistoryCompare(a, b)` / `agentHistoryCompareFile(a, b, path)`(`path` は `STRICT_CODEC` で送る)

### 変更のまとめての保存と版へのメモ(要件 17)
- 画面イメージ案: [`mockups/version-note.html`](mockups/version-note.html)(画面 1〜7: 未保存の変更の帯とツリーの印・名前の変更と SKILL の削除・変更の一覧と差分・保存の後の履歴・メモを直す・競合・統計の版ごとの表)
```typescript
// core: ルートに置き、AGENT 設定の画面を離れても保つ。エディタの作業中のファイル群(VSCode の作業ツリーのように)を表す
interface DraftFile { from: string | null; content: string | null }   // from: 中身の元の保存済みのパス(新しいファイルは null)。content: 編集した内容(null は from の保存済みの内容のまま)
interface DraftChange {                                              // 一覧に出す変更(保存済みとの違いから求める)
  kind: 'added' | 'modified' | 'renamed' | 'deleted';
  path: string; from: string | null;                                 // renamed は元のパス
  edited: boolean;                                                   // renamed のうち、内容も変えたもの
}
@Injectable({ providedIn: 'root' })
class AgentConfigDraftService {
  readonly changes: Signal<DraftChange[]>;                           // パスの順
  readonly note: WritableSignal<string>;
  start(saved: string[], base: number): void;                        // 保存済みのファイルの一覧で作業中のファイル群を作り直す(未保存の変更がなければ)
  files(): string[];                                                 // 作業中のパス(ツリーに出す)
  edit(path: string, content: string, saved: string | null): void;   // 元と同じ内容に戻れば content を null に
  add(path: string, content: string): void;
  rename(from: string, to: string): void;                            // ファイル・フォルダ・SKILL(前方一致で移す)
  remove(path: string): void;                                        // ファイル・フォルダ・SKILL
  revert(change: DraftChange): void;                                 // そのパスを保存済みの状態に戻す
  toChanges(): ConfigChange[];                                       // まとめての保存・試し実行に送る形
  clear(): void;
}
```
- 作業中のファイル群(17.1): `AgentConfigDraftService` は、保存済みのパスの一覧(ツリーの API)を初めの状態とし、操作をすべてこの中で行う(API は呼ばない)。編集欄の内容の変更は `edit`、新しいファイル(右クリック)は空の内容で `add`、新しい SKILL は SKILL.md(既存の `createSkill` と同じ雛形 `---\nname: <名前>\ndescription: <説明>\n---\n\n# <名前>\n\n手順を記述してください。\n`)で `add`、名前の変更(ファイル・フォルダ・SKILL)は `rename`、削除(ファイル・フォルダ・SKILL)は `remove`。ファイルを開くと、編集した内容があればそれを、なければ `from` の保存済みの内容をサーバから読む(`GET /agent-config/file?path=<from>`)。別のファイルを開くときの破棄の確認(9.3)はなくす。「未保存」の印は開いているファイルの変更の有無で出す
- 変更の求め方(17.3): 作業中のファイルごとに、`from === null` は追加、`from !== path` は名前の変更(`content !== null` なら内容も変更)、`content !== null` は変更。どの作業中のファイルの `from` にもならない保存済みのパスは削除。`toChanges()` は、追加・変更は `{ path, content }`、内容を変えない名前の変更は `{ path, from }`、削除と名前の変更の元は `{ path, deleted: true }`
- 名前と場所の検証(17.5): 名前の変更・作成の先は、作業中のファイル群に対して既存の規則(SKILL の名前・ファイル名・既にある・SKILL.md と指示ファイルの名前は変えない)で確かめ、違反はポップアップの中にエラーを出して加えない。保存時の最終的な検証はサーバ(knowledge-qa-system 38.3)
- ツリー(17.2): `AgentConfigComponent` は、作業中のパス(`draft.files()`)と削除したパスでツリーを組み立てる(SKILL の説明・警告・参照するナレッジは、保存済みの同じ名前の SKILL の情報。新しい SKILL・名前を変えた SKILL はなし)。`ConfigTreeComponent` の入力 `draft`(パス → `DraftChange`)で、ファイルの行に印(`tree-change`。「変更」M・「追加」A・「名前の変更」R・「削除」D の文字。`title` と読み上げは「変更」・「<元のパス> から名前を変更」など)。削除の行は取り消し線(`.config-tree-item.deleted`)で、左クリックしても開かず、右クリックのメニューは「削除を取り消す」だけ。フォルダは中に変更があれば印の色の点
- 帯(17.3): 新しい `ConfigDraftBarComponent` を `config-layout` の上に置く(`config-draft`)。「▸ 未保存の変更 <N> 件」のボタン(一覧の開閉。0 件は「未保存の変更はありません」)、メモの `<input maxlength="200">`(`draft-note`、`aria-label`「変更のメモ」、placeholder「変更のメモ(任意)」)、「変更を保存」(`draft-save`、primary)、「すべて破棄」(`draft-discard`、確認「未保存の変更 <N> 件と、メモを破棄します。」)。一覧(`draft-row`)は種類のチップ・パス(名前の変更は「元 → 新」。押すと開く。削除は開かない)・「差分」(`draft-diff`)・「元に戻す」(`draft-revert`)。0 件・保存中は保存と破棄を無効にする。「差分」は編集エリアに `ConfigDiff`(`draft: true`、見出し「<パス> の未保存の変更」、`before` = 元の保存済みの内容、`after` = 作業中の内容。追加は `before: null`、削除は `after: null`)を出す
- 保存(17.4): `AdminService.commitAgentConfig(base, draft.toChanges(), note)`(`POST /api/admin/agent-config/commit`)。`base` は読み込んだ履歴の最新の版の ID。成功したら `draft.clear()`、完了のメッセージ(「<N> 件の変更を保存しました」、版ができなければ「今の内容と同じため、変更はありません」)、ツリー・開いているファイル(なくなったら閉じる。名前を変えたファイルは新しいパスで開いたまま)・履歴を読み直す。失敗したら帯の下に `errorMessage`(`draft-error`。`details` のパスがあれば添える)を出し、変更とメモを保つ。409 は履歴を読み直し、「ほかの管理者の変更が先に保存されています。履歴で確かめてから、もう一度保存してください」と出す(次の保存は新しい最新の版を `base` にする)。メモの入力欄の Enter で保存(IME の変換中を除く)
- 戻す・離れる(17.5): 戻す操作の確認文に「未保存の変更 <N> 件は破棄されます。」を加え、戻したら `draft.clear()`。`window:beforeunload` で未保存の変更があれば `preventDefault()`。ほかの管理者・改善案の適用で保存済みの状態が変わっても、作業中のファイル群はそのまま(保存時に 409 で気付く)
- 試し実行(17.6): `ConfigTrialComponent` の入力を `changes`(件数と `toChanges()`)に替え、「編集中の内容で試す」は未保存の変更があるときに選べて既定で選ぶ。結果は「未保存の変更(<N> 件)で実行」/「保存済みの設定で実行」。プレビュー・点検は開いているファイルの編集欄の内容のまま(他の未保存の変更は含めない)
- 履歴のメモ(17.7): `ConfigHistoryComponent` の版の項目(`history-open` のボタンの中)で、操作の下にメモ(`history-note-text`、`.config-version-note`。2 行で切り詰め)。ボタンの `title` にメモの全文。版の項目のボタンは `white-space: normal` にして中で折り返す(長い操作名が枠からはみ出ていたのも併せて直す)。`files_changed` の操作は「<N> 個のファイルを変更」
- メモを書く・直す(17.8): 開いた版の詳細の「比べる版」の下に「メモを書く」/「メモを直す」(`history-note-edit`)。押すと `<input maxlength="200">`(`history-note-input`、ラベル「版 <n> のメモ」、今のメモを入れて選択した状態)と「保存」(`history-note-save`)「取り消し」(`history-note-cancel`)。Enter で保存、Esc で取り消し(IME の変換中を除く)。出力 `saveNote`(`{ version, note }`)で親が `AdminService.setAgentVersionNote(id, note)` を呼び、返った `note` で `history` の該当の版を置き換える(読み直さない)。成功したら閉じ、失敗したら入力欄の下に `errorMessage`(`history-note-error`)を出して入力を保つ。保存中は「保存」を無効にする。版を閉じる・別の版を開くと入力欄も閉じる
- 統計(17.9): `AdminStatsComponent` の版ごとの表の「操作」のセルで、操作の文言の下にメモ(`stats-version-note`、`muted small`)
- `AdminService`: `commitAgentConfig(base, changes, note)`、`setAgentVersionNote(id, note)`、`agentTrial` の本文を `changes` に。`AgentVersionSummary` と `VersionStat` に `note: string | null`、`AgentChangeAction` に `'files_changed'`
- 既存の E2E は、ファイルの保存・作成・削除・名前の変更の後に「変更を保存」を押すように直す(ヘルパーに `saveDraft(page, note?)` を加える)

### 改善案の仮適用(要件 18)
- 画面イメージ案: [`mockups/proposal-edit.html`](mockups/proposal-edit.html)(画面 1〜3: 改善案の結果・仮適用した後の AGENT 設定・保存した後)
- フロントエンドだけの変更(API は既存の `GET /agent-config/file`・`POST /agent-config/commit`・`PATCH /feedback` を使う)
```typescript
// AgentConfigDraftService に加える
interface DraftFocus { path: string; message: string }
focus: WritableSignal<DraftFocus | null>;   // AGENT 設定の画面が次に開くファイルとメッセージ(開いたら null に戻す)
feedbackIds: WritableSignal<number[]>;      // 仮適用した改善案に使ったフィードバック。保存が成功したら対応済みにする。clear() で空に戻す
// AdminHarnessComponent: AdminFeedbackComponent の出力 openInConfig で tab を 'config' にする
```
- 改善案の結果(18.1): 結果の上の注意を「AI による提案です。仮適用して確かめてから保存してください。フィードバックの内容は利用者の入力です」に変える。要約の下の行に「修整を仮適用」(`proposal-stage`、primary)と「修整を取り入れず対応完了」(`mark-done`)。変更がなければ「修整を仮適用」は無効。カードから「適用」「内容をコピー」を除き、`applyState` と `apply`・`copy` はなくす
- 仮適用(18.2・18.5・18.6): 変更ごとに、パスを構成のパスにし(`shown`)、保存済みの内容を `GET /agent-config/file?path=` で読む(404 は `null`)。1 つでも `before` と違えば何も加えず、結果の上に「改善案を作った後に、次のファイルが変更されています: <パス>。改善案を作り直してください」(`proposal-error`)。`draft.marks()` にあるパスがあれば、並べて `confirm`(「次のファイルには未保存の変更があります。改善案の内容で置き換えますか?」)。加えるときは、作業中にそのパスがあれば `draft.edit(path, after, before)`、なければ `draft.add(path, after)`。メモが空なら `改善案: <要約>`(改行は空白、200 文字で切る)。`draft.feedbackIds` に改善案のフィードバックを足し、`draft.focus` に最初のパスと「改善案の <N> 件を仮適用しました。確かめて「変更を保存」を押すと、フィードバックも対応済みになります」を置いて、`openInConfig` を出す
- AGENT 設定の画面: `loadTree` の後に `draft.focus` があれば、そのファイルを開き、帯の一覧を開き(`ConfigDraftBarComponent` の `listOpen` を開く入力を加える)、メッセージを出して `focus` を null に戻す
- 保存の後(18.3): `commit()` が成功したら、`draft.feedbackIds` が空でなければ `PATCH /api/admin/feedback`(`status: 'done'`)を呼び、完了のメッセージに「フィードバック <N> 件を対応済みにしました」を足す。失敗したら(版は保存済み)エラーを出す。`clear()`(保存の成功・すべて破棄・版を戻す)で `feedbackIds` を空にする
- 対応完了(18.4): 既存の `markDone()`(名前だけ変える)

### SKILL の zip での取り込みと書き出し(要件 19)
- 画面イメージ案: [`mockups/skill-archive.html`](mockups/skill-archive.html)(画面 1〜5: 置き場所のメニュー・SKILL のメニュー・取り込む SKILL の確かめ・未保存の変更に加えた後・エラー)
- API は `knowledge-qa-system` 39(`GET /api/admin/agent-config/export`・`POST /api/admin/agent-config/import`)
```typescript
// AdminService に加える
agentConfigExportUrl(skill?: string): string;                         // ダウンロードのリンク(GET。Cookie で認証)
importSkills(file: File): Promise<{ skills: ArchiveSkill[]; skipped: ArchiveSkipped[] }>;
// ConfigTreeComponent の MenuItem に 'import' | 'export-all'(置き場所)・'export'(SKILL)を加え、出力 archive: { type: 'import' | 'export'; skill?: string } で知らせる
// ConfigImportComponent(新規): 取り込む SKILL の確かめ(入力 preview・出力 confirm / cancel)
```
- メニュー(19.1): 置き場所(`root`)は「新しい SKILL」「zip から取り込む」「すべての SKILL を zip で書き出す」。SKILL のフォルダは既存の 3 つの後に「zip で書き出す」(作業中にあって保存済みにない SKILL、削除した SKILL には出さない)
- 書き出し(19.2): `AgentConfigComponent` が受け、書き出す SKILL(すべてなら全体)の下に `draft.marks()` があれば `confirm`(「未保存の変更は書き出しに含まれません。保存済みの内容を書き出しますか?」)。`agentConfigExportUrl` の `<a href download>` を作って押し、ダウンロードはブラウザに任せる(メニューは保存済みの SKILL にだけ出すため、ない SKILL の 404 にはならない)
- 取り込み(19.3): `AgentConfigComponent` の隠した `<input type="file" accept=".zip,application/zip">` を開き、選んだら `importSkills`。成功したら、SKILL ごとに `${skillsDir}/<名前>` が作業中にあれば「置き換え」、なければ「新規」とし、`ConfigImportComponent` をファイルツリーの上(`context-popup`。メニューを開いた場所)に出す: 見出し「<ファイル名> から取り込む SKILL」、SKILL ごとに名前・chip(「新規」/「置き換え」は `warn`)・「<N> ファイル」、`skipped` があれば `<details>`「取り込まないファイル <N> 件」(パスと理由)、「未保存の変更に加える」(primary)・「取り消し」。Esc・外のクリックで閉じる
- 加える(19.4・19.6): 「置き換え」の SKILL の下に `draft.marks()` があれば、名前を並べて `confirm`(「次の SKILL には未保存の変更があります。取り込む内容で置き換えますか?」)。取り消したら何もしない。SKILL ごとに、作業中のその SKILL の下のパスのうち zip にないものは `draft.remove`、あるものは保存済みの内容を `GET /agent-config/file` で読んで `draft.edit(path, content, saved)`(作業中で追加したファイルは `saved` を null)、ないパスは `draft.add`。メモが空なら「取り込み: <名前>, …」(200 文字で切る)。`draft.focus` に最初の SKILL の SKILL.md と「<N> 個の SKILL を取り込みました。確かめて「変更を保存」を押してください」を置き、改善案の仮適用と同じ `applyFocus` で開く。読み込みに失敗したら(途中まで加えない。先にすべて読んでから加える)エラー
- エラー(19.5): `importSkills` の失敗は「<ファイル名> を取り込めません: <API のメッセージ>」を画面の上のエラーに出す
- スタイル: `.archive-popup`(幅 380px)・`.archive-skills`・`.archive-skill`・`.archive-skipped` を `styles.css` に加える(モックの「提案するスタイル」)

### 同時編集の警告(要件 20)
- 画面イメージ案: [`mockups/edit-conflict.html`](mockups/edit-conflict.html)(画面 1・2: 重なるときの警告・重ならないときの取り込み)
- API の変更はない。最新の版は `GET /api/admin/agent-history?limit=1`、ほかの画面の変更は `GET /api/admin/agent-history/compare?a&b`、差分は `/compare/file`
```typescript
// AgentConfigDraftService に加える
readonly base = signal<number | null>(null);   // 作業の元にした版(保存の base に送る)
// start(saved) は、未保存の変更があっても保存済みの一覧の変化を取り込む:
//   新しく保存済みになったパスで作業中にないもの(ほかの画面で追加)は、変更なしのファイルとして加える
//   保存済みでなくなったパス(ほかの画面で削除)を元にする作業中のファイルは、内容を変えていなければ除き、変えていれば新しいファイル(from: null)にする
// ConfigDraftBarComponent に加える
readonly conflict = input<{ version: number; userName: string | null; createdAt: string; paths: string[] } | null>(null);
readonly conflictFile = output<string>(); readonly conflictContinue = output<void>();
```
- 作業の元(20.1): `reload()` で最新の版を読み、未保存の変更がないか `draft.base()` が null なら `draft.base` をその版にする。保存(`commit`)は `draft.base()` を送る(履歴を読み直しても黙って変わらない)。保存・戻すが成功したら新しい版にする
- 確かめる時機(20.1): `AgentConfigComponent` が 30 秒ごとの `setInterval` と `window` の `focus`・`document` の `visibilitychange`(表示に戻ったとき)で `checkLatest()` を呼ぶ。保存中・確かめ中は重ねない。破棄で止める
- `checkLatest()`: 最新の版が `base` 以下なら何もしない。未保存の変更がなければ読み直し(ツリー・履歴・開いているファイル)、`base` を最新にして「ほかの画面で保存された版 <N> を読み込みました」(20.2)。あれば `agentHistoryCompare(base, 最新)` の `changes` のパスと、未保存の変更のパスと元のパス(`DraftChange.path`・`from`)の重なりを求める。比べられない(404)ならすべて重なるとする(20.7)
  - 重ならない(20.3): ツリーと履歴を読み直し(`draft.start` で取り込む)、開いているファイルが作業中で変更なしなら読み直す。`base` を最新にして「ほかの画面で保存された版 <N> を取り込みました」
  - 重なる(20.4): ツリーと履歴を読み直し、`conflict` に版・保存した人・日時・重なるパスを置く。帯に警告(`draft-conflict`、`role="alert"`)を出し、「変更を保存」を無効にする。パス(`conflict-file`)を押すと、比べた差分(`ConfigDiff` の `compare: { from: base, to: 最新 }`)を編集エリアに出す。「上書きを承知で続ける」(`conflict-continue`)で `base` を最新にして `conflict` を消す(20.5)
  - 確かめた後にさらに新しい版ができたら、もう一度確かめ直す(警告は最新の版で置き換える)
- 保存の 409(20.6): 汎用の文言の代わりに `checkLatest()` を行う。重ならなければ取り込んだうえで「ほかの画面で保存された版 <N> を取り込みました。もう一度「変更を保存」を押してください」
- 未保存の変更をすべて破棄したら `conflict` を消し、読み直して `base` を最新にする
- スタイル: `.draft-conflict` を `styles.css` に加える(モックの「提案するスタイル」。`--warning` の色)

### 改善案の自動作成(要件 21)
- 画面イメージ案: [`mockups/auto-proposal.html`](mockups/auto-proposal.html)(画面 1〜3: 設定タブの欄・自動で作った改善案の表・開いたとき)
- API は `knowledge-qa-system` 40 の `GET /api/admin/feedback/auto-proposals`・`/:id` を使う(今すぐの作成の API は画面に出さない)
```typescript
// AdminService に加える
autoProposals(): Promise<AutoProposalSummary[]>;
autoProposal(id: number): Promise<AutoProposal>;
// AdminFeedbackComponent に加える
readonly autoItems: WritableSignal<AutoProposalSummary[]>;
readonly autoOpen: WritableSignal<AutoProposalSummary | null>;   // 開いている自動の改善案(手で作ったときは null)
readonly autoChanged = output<void>();                          // 表を読み直した(サブタブの数を読み直す)
// AdminHarnessComponent に加える
readonly autoOpenCount: WritableSignal<number>;                 // 未確認の自動の改善案の数
```
- 設定タブ(21.1): 「エージェント」の次に `<fieldset>`「改善案の自動作成」。チェック(`auto-enabled`)「毎日、未対応のフィードバックから改善案を作る」、時刻(`auto-time`、`<input type="time">`)「時刻(サーバの時刻)」、モデル(`auto-model`、`<select>`。空の値は「<既定のモデル>(既定)」、ほかは `llm.models` の既定以外)。保存は既存の「保存」で `improvement` を送る
- 表(21.2): `AdminFeedbackComponent` の説明文の下、改善案を作る帯の上に `<section class="card auto-proposals">`(`data-testid="auto-proposals"`)。見出し「自動で作った改善案」、表の列は日時(`yyyy-MM-dd HH:mm`)・フィードバック(「<N> 件」)・要約(失敗は `error` を `.error` で)・状態(`open` 未確認 / `done` 対応済み / `failed` 失敗)・操作(失敗以外に「開く」`auto-open`)。行は `auto-row`。一覧が空なら節ごと出さない。初めの表示と、対応完了・仮適用の保存の後(21.5)に `autoProposals()` で読み直し、`autoChanged` を出す
- 開く(21.4): `autoProposal(id)` を読み、`proposal`・`proposalIds`(改善案の `feedbackIds`)・`autoOpen` を置く(手で作った改善案の結果は置き換わる)。見出しは `autoOpen` があれば「改善案(<日時> に自動で作成・フィードバック <N> 件)」、なければ今の「改善案」。開いている行のボタンは「閉じる」(`aria-expanded="true"`)で、押すと `proposal` と `autoOpen` を空にする。手で改善案を作ったら `autoOpen` を空にする。仮適用・対応完了は今の処理(要件 18)をそのまま使う
- 数(21.3): `AdminHarnessComponent` は初めの表示と `autoChanged` を受けたとき、および AGENT 設定の保存の後(`draft.feedbackIds` を対応済みにした後。`AgentConfigComponent` の出力 `feedbackDone` を受けて)に `autoProposals()` を読み、`status === 'open'` の数をサブタブの名前の横に `<span class="chip brand subtab-count">`(`data-testid="auto-count"`、title「確かめていない自動の改善案」)で出す。0 なら出さない。読めなければ出さない
- エラー(21.6): 表・改善案を読めなければ `proposal-error` にエラーを出す

### エージェント方式と接続先の組み合わせ(要件 22)
- 画面イメージ案: [`mockups/agent-clis.html`](mockups/agent-clis.html)(画面 1〜5: Codex CLI + OpenAI・Claude Code + LiteLLM・OpenCode の注意・使えない組み合わせと API キー必須・システム情報)
- 正本はバックエンドの対応表(`knowledge-qa-system` の `RunnerInfo`)で、`GET /api/admin/settings` の `runners` として受け取る。画面に対応表を複製しない(方式や接続先を増やしても画面の表は API から変わる)。`AdminService.settings()` の戻り値に `runners` を加える
- 並び(2.1、22.8): `admin-settings.component.html` の `<fieldset>` を「エージェント」「AI 接続先(エージェントが使用)」「軽量モデル」「会話履歴の圧縮」「ガードレール」「改善案の自動作成」「一時ファイル」「画面」の順にする(今は「AI 接続先」「軽量モデル」「エージェント」…)。接続先種別の選択肢の可否が実行方式で決まるため、方式を先に選ぶ
- 実行方式(22.1): `<select name="runner" data-testid="agent-runner">` の選択肢は `runners()` から作る。文言は `<label>(SKILL 使用)`(`skillsDir` があるもの)・直接呼び出しは「直接呼び出し(SKILL なし)」・モックは「モック(テスト用)」(`allowMockAgent` のときだけ)
- 方式ごとの欄と説明(22.2、22.3): 選んだ方式の `pathKey` の欄だけを `<label>{{label}} 実行ファイル <input [(ngModel)]="f.agent[pathKey]">` で出す(direct・mock は出さない)。「サンドボックス」と「追加 config.toml」は Codex CLI(`runner === 'codex'`)のときだけ出す。`AGENT 設定のディレクトリ構成` は全方式で出す
  - 説明 1 行(`data-testid="agent-runner-info"`、`.muted.small.runner-info`): `指示ファイル <code>{{instructions}}</code>・SKILL <code>{{skillsDir}}/</code>`。`osSandbox === true`(Codex CLI だけ)なら `。コマンドは <label> のサンドボックスで制限します` を続ける(判断は `osSandbox` だけで、方式の名前では分けない)
  - 注意(`data-testid="agent-runner-warning"`、`.warning.banner`): `osSandbox === false` のとき「<label> はコマンドを OS のサンドボックスで制限しません。ナレッジとデータ以外を読めない専用の OS ユーザー(またはコンテナ)で動かしてください」(22.3)。direct・mock(`osSandbox === null`)は説明も注意も出さない
- 接続先(22.4、22.5): 見出しを「AI 接続先(エージェントが使用)」にする。選択肢は「Ollama」「LiteLLM」「OpenAI 互換」「OpenAI」。`PROVIDER_DEFAULTS` は `openai`(OpenAI の API。`https://api.openai.com/v1`)と `openai-compatible`(OpenAI 互換。`http://127.0.0.1:8000/v1`)にする(保存済みの値は、`knowledge-qa-system` の DB マイグレーション v16 で `openai` → `openai-compatible` に移る。`onProviderChange` の「空欄か他の接続先種別の既定値なら置き換える」の規則はそのまま)。「API 形式」の欄は `apiFormatLabel(f)`(`runnerInfo().providers[f.llm.provider]` を `Responses API(/v1/responses)`・`Chat Completions API(/v1/chat/completions)`・`Anthropic Messages API(/v1/messages)`・`Gemini API(/v1beta/models/…)` に変えた文言)を読み取り専用で出す
- 検証(22.6、22.7): `formErrors` は、`runnerInfo()` があり `providers[provider]` がなければ `provider` に「<label> で使える接続先種別は <一覧> です」(一覧は `providers` のキーを `providerLabel` の名前にしたもの)、`provider === 'openai'` で `llm.apiKey` が空なら `apiKey` に「OpenAI では API キーが必要です」を返す(保存済みのキーは伏せ字のまま入っているため、空でなければ通る)。エラーは該当欄の下に `<p class="field-error" role="alert" data-testid="llm-provider-error">` / `data-testid="llm-apikey-error"` で出し、欄に `aria-invalid="true"` を付ける。使えない接続先種別の選択肢は選べるままにして文言に「(<label> では使えません)」を付ける。保存ボタンは `canSave()` が偽なら無効にする。サーバも同じ検証をする(`knowledge-qa-system` 43.3、44.6)ため、画面の検証をすり抜けた誤りは `details` の `llm.provider`・`llm.apiKey` として既存のエラー表示に出る
- 実行方式を変えたとき: 接続先種別・ベース URL は自動では変えない(使えなければエラーが出る。管理者が選び直す)。API 形式の表示とエラーは `form()` の変更に追従する(signal の `computed`)
- システム情報(22.9、5.1): `AdminAuditComponent` は `GET /api/admin/system` の `configHome`(`{ name, path } | null`)があれば `<name>`(例 `CLAUDE_CONFIG_DIR`)と値の行を出し、null なら行を出さない(今の `CODEX_HOME` の行を置き換える)
- スタイル: `.runner-info`(説明の余白)、`select[aria-invalid='true']` の枠(提案するスタイルを `styles.css` に加える)

### 確認用の質問集(要件 15)
- 切り替え(15.1): `AdminHarnessComponent` の `HarnessTab` に `'eval'`(「確認用の質問集」、`data-testid="tab-eval"`)。中身は新しい `AdminEvalComponent`
- 質問の一覧(15.2、15.6): 表(`eval-cases`、行 `eval-case-row`)。列は 質問(2 行で切り詰め、`title` に全文)・システム(なしは「—」)・SKILL(`<code>`)・語句(「」で囲んで並べる)・メモ・最新の結果(合格 / 不合格 / 未実行。最新の実行にその質問の結果があれば)・操作(編集・削除)。空なら「確認用の質問はまだありません。「質問を追加」から、AGENT 設定を変えても答えられるべき質問を登録してください。」
- 入力欄(15.2): 「質問を追加」・「編集」で一覧の上にフォーム(`eval-form`)。質問(`<textarea>`)、対象システム(`<select>`。案内できるシステムがなければ出さない)、選ばれるはずの SKILL(登録済みの SKILL のチェックボックス。登録されていない名前が既にあれば「(削除済み)」を付けて残す)、含まれるはずの語句(`<textarea>`。1 行に 1 つ)、メモ。保存・取り消し。400 は `errorMessage` をフォームに
- 実行(15.3): モデルの `<select>`(`ChatService.models()`)と「すべて実行」(`eval-run`)。開始したら `GET /api/admin/eval/runs/:id` を 2 秒ごとに読み直し、`status !== 'running'` になったら止める(コンポーネントの破棄でも止める)。経過「n / m 件目: <質問>」(`eval-progress`)と「止める」(`eval-stop`)。開いたときに実行中の実行があれば、その経過から表示する
- 結果(15.4): 見出しに「<日時>・版 <n>・<モデル>・<状態>」と「合格 n / m」(`eval-summary`)。状態は 実行中 / 完了 / 中止 / 中断。質問ごとの行(`eval-result-row`)に 合否の印(✓ / ✗ のアイコンと文言。色だけに頼らない)・質問・足りない SKILL・含まれない語句・経路(`RouteTrailComponent` 相当の名前の並び)・時間・エラー。`<details>`「回答を見る」で本文を `MarkdownComponent`、確認なら問いと選択肢
- 過去の実行(15.5): 結果の上に `<select>`(`eval-runs`)で「<日時>・版 <n>・合格 n / m(<状態>)」を新しい順に。選ぶと `GET /api/admin/eval/runs/:id`。開いたときは最新の実行
- `AdminService`: `evalCases()` / `createEvalCase` / `updateEvalCase` / `deleteEvalCase` / `evalRuns()` / `evalRun(id)` / `startEvalRun(model)` / `stopEvalRun(id)`

### AGENT 設定の版ごとの評価(要件 14)
- 置き場所(14.1): `AdminStatsComponent` の「SKILL ごと」の表の後に、見出し「AGENT 設定の版ごと」と表(`data-testid="stats-versions"`、行は `stats-version-row`)。列は 版・日時・操作・回答・確認・エラー・平均応答時間・役に立った・役に立たなかった・役に立った率。日時は `MM-dd HH:mm`(履歴と同じ書式)、操作は `agent-labels.ts` の `actionLabel`、時間は `formatDuration`、率は整数の %(評価がなければ「—」)
- 差(14.2): 行の役に立った率の後に、表の下の方(古い方)へ見て最初の、評価のある行(記録なしの行も含む)との差を「+5 pt」「−3 pt」「±0 pt」で小さく添える(`stats-version-diff`)。上がったら `--chart-good`、下がったら `--chart-bad` の色に加えて符号で示す
- 削除済み・記録なし(14.3): `deleted` は「版 <番号>(削除済み)」で日時・操作は「—」。`id: null` は「記録なし(この機能より前)」で日時・操作は「—」
- 注記(14.4): タブの説明の末尾に「AGENT 設定の版ごとの表は、回答は質問の処理を始めたときの版で、評価はその回答の版で数えます(遮断した回答は数えません)。」
- 空(14.5): `versions` が空なら表の代わりに「この期間の記録はありません」(`stats-versions-empty`)

### AI に渡る内容のプレビュー(要件 12)
- 切り替え(12.1、12.5): `ConfigEditorComponent` の見出しの行(パスと「未保存」の右、保存ボタンの左)に、`role="radiogroup"` の小さな切り替え「編集」/「AI に渡る内容」(`data-testid="view-edit"` / `"view-preview"`)。状態は親の `AgentConfigComponent.view`(`'edit' | 'preview'`)。ファイルを開く・差分を出す・ファイルを閉じるときに `'edit'` に戻す
- 表示(12.2〜12.4): `'preview'` を選ぶたびに `AdminService.agentPreview(path, content)`(`POST /api/admin/agent-config/preview`)を呼ぶ(連番で古い応答を捨てる)。編集欄を `hidden` で隠し(内容は保つ)、`<pre class="config-preview">`(`data-testid="config-preview"`。テキストとして表示し、Markdown として解釈しない)を出す。上に「編集中の内容のプレースホルダを置き換えた姿です(保存していない変更を含みます)」。
  - 読み込み中は「読み込み中…」、失敗は `errorMessage` を欄の中に
- 保存・自動生成のボタンはプレビュー中も使える(保存するのは編集欄の内容)

### AGENT 設定の点検(要件 13)
- 置き場所(13.2): `ConfigEditorComponent` の編集欄(またはプレビュー)の下に `.config-lint`(`data-testid="config-lint"`)。見出し「点検」と件数「エラー n・警告 n・情報 n」(0 の重さは出さない。`lint-counts`)。一覧は `<ul>` で、各行に重さの印(`app-icon`。エラーは `circle-x`、警告は `warning`、情報は `info`。`circle-x`・`info` は lucide の `CircleX`・`Info` を `IconComponent` に加える。色だけに頼らず `aria-label` で「エラー」などを読む)、「<行> 行」(行がなければ出さない)、説明。指摘がなければ「指摘はありません」。高さは最大で 6 行ほどにしてスクロールする
- 実行(13.1、13.5): 状態は親の `AgentConfigComponent.lint`(`{ data: AgentLint | null; error: string }`)。開いているファイルの `content` が変わってから 400ms 後に `AdminService.agentLint(path, content)`(`POST /api/admin/agent-config/lint`)を呼ぶ(連番で古い応答を捨てる)。ファイルを開いた直後はすぐ呼ぶ。ファイルを開く・閉じるときに前の結果を消す。読み込み中は前の結果を出したままにする(初回だけ「点検中…」)
- 行へ移る(13.3): 行のある指摘はボタン(`lint-item`)。押すと `view` を `'edit'` にし、編集欄の `selectionStart` / `selectionEnd` をその行の先頭と末尾にして `focus()` し、その行が見えるようにスクロールする(行の高さ × (行 − 1))。出力 `goToLine` ではなく `ConfigEditorComponent` の中で完結させる
- 失敗(13.4): `errorMessage` を欄の中に(`role="alert"`、`lint-error`)。保存ボタンの有効・無効は点検と関係しない

### 試し実行(要件 11)
- 置き場所(11.1、11.7): `AgentConfigComponent` に `trialOpen` の状態と、左の列の履歴の下のカード `.config-trial-card`(grid の領域 `trial`。`grid-template-areas` は `tree editor` / `history editor` / `trial editor`)を置く。見出し「試し実行」と開閉のボタン(「開く」/「閉じる」、`aria-expanded`・`aria-controls`、`data-testid="trial-toggle"`)。閉じている間は見出しだけ(行の高さは `auto`)。開いている間は `.config-layout.trial-open` で左の列を 380px に広げ、行の高さを 1fr・1fr・2fr にして、それぞれの中でスクロールする。幅 900px 未満では tree・editor・history・trial の順に縦に並べる。`ConfigTrialComponent` は開いている間だけ作り、閉じると実行中なら止める。別のファイルを開く・差分を出すときもコンポーネントは作り直さない(11.7)
- 入力(`ConfigTrialComponent`。入力: `file`(開いているファイルの構成のパスか null)・`content`・`dirty`。出力: なし。API は `AdminService.agentTrial` を自分で呼ぶ):
  - 質問の `<textarea>`(`trial-question`)、モデルの `<select>`(`trial-model`。`ChatService.models()` の `models`、既定は `default`)、対象システムの `<select>`(`trial-system`。「指定なし」と `AuthService.config().systems`。空なら出さない)、チェック「編集中の内容で試す」(`trial-use-draft`。`file && dirty` のときだけ有効。`dirty` が false から true になったら選ぶ)、「実行」(`trial-run`)・「止める」(`trial-stop`)
  - 説明: 「保存済みの AGENT 設定に、編集中のファイルを重ねて 1 回だけ質問します。会話の履歴・添付は使わず、結果は会話・統計・フィードバックに残りません。」
- 実行(11.4): `AdminService.agentTrial(req, onEvent, signal)` は `fetch`(`credentials: 'same-origin'`、`X-XSRF-TOKEN`、`Content-Type: application/json`)で `POST /api/admin/agent-config/trial` を送り、`core/sse.ts` の `readSse` でイベントを渡す。SSE の前の 400・409 は本文の `error` を `AppHttpError` 相当で投げる。`req.file` は「編集中の内容で試す」が選ばれていて有効なときだけ `{ path: file, content }`。実行の開始時の `file`・`content` を写して送るため、実行中に編集欄を変えても送った内容は変わらない
- 表示(11.4〜11.6): 実行中は `progress` の最新の文言、`RouteTrailComponent`(`routes`)、`ThoughtListComponent`(`steps`、`follow`)。`trial_result` で `MarkdownComponent` の回答、経路、確認(問いと選択肢を一覧で。選んでも送らない)、「<秒> 秒・<モデル>」、出力ファイルの名前の一覧(ダウンロードはしない)、「<パス> の編集中の内容で実行」/「保存済みの設定で実行」(`trial-used`)。`error` イベントと例外は `errorMessage` で欄の中に(`role="alert"`)。止めたら「止めました」
- 「止める」は `AbortController.abort()`。コンポーネントの破棄でも止める

### アカウントの検索(要件 24)
- 画面イメージ案: `mockups/user-search.html`
- **検索欄**(24.1): `AdminUsersComponent` の、追加フォームと一覧の間に `.user-search`(flex)を置く。検索欄は質問履歴の検索と同じ `.history-search`(アイコン・入力・クリアのボタン)を使い回し、プレースホルダ・`aria-label`「ユーザ名・表示名で検索」「アカウントを検索」、testid `user-search`。右に件数 `.user-count`(`role="status"`、testid `user-count`)
- **絞り込み**(24.2): `query = signal('')` と、`filtered = computed(...)` を置く。検索語は前後の空白を除き、空白(全角を含む。`/\s+/`)で区切った語のすべてが、ユーザ名または表示名(小文字にそろえて比べる)に含まれるアカウントを残す。語がなければ全件。サーバには送らず、`users` をそのまま絞る
- **件数・クリア**(24.3): 検索語(空白を除いたもの)があるときは「該当 N 件 / 全 M 件」と、クリアのボタン(testid `user-search-clear`)を出し、なければ「M 件」。クリアのボタンと Esc で `query` を空にする
- **0 件**(24.4): `@for` の `@empty` で `<tr><td colspan="5" class="muted">該当するアカウントがありません</td></tr>`。全アカウントが 0 件のとき(通常は管理者自身がいる)は同じ文言にならないよう、`users()` が空のときは何も出さない
- **操作・更新**(24.5): 行の操作は `filtered()` の行にも従来どおり付く。操作や追加の後の `load()` で `users` が差し替わっても `query` は変えず、`filtered` が再計算されて反映する
- **安全**(24.6): すべて補間(`{{ }}`)で出し、HTML として解釈しない。検索のためのサーバ API・保存はない

### 監査ログの検索(要件 25)
- 画面イメージ案: `mockups/audit-search.html`
- **API**(25.2〜25.5、25.9): `GET /api/admin/audit-logs` に、省略できる条件 `q`(キーワード、200 文字まで)・`action`(操作名、100 文字まで)・`from`・`to`(ISO 8601 の日時。`from` 以上 `to` 未満)を加える。`limit` は従来どおり(省略・不正は 200、1〜1000)。zod(`auditQuery`)で検証し、不正な日時は 400。レスポンスは `{ logs, total, actions }`(`total` は条件に一致する全件数、`actions` は記録にある操作名の一覧(重複なし・名前順)。従来の `logs` はそのまま)
- **リポジトリ**(25.2、25.9): `AuditRepository.search({ q, action, from, to, limit })` が `{ rows, total }` を、`actions()` が操作名の一覧を返す。キーワードは空白(全角を含む)で語に分け、各語を `LIKE ? ESCAPE '\'`(`%`・`_`・`\` をエスケープしたパラメータ)で、ユーザ名・操作・詳細のいずれかに一致させ、語どうしは AND。条件はプレースホルダだけで組み立て、値を SQL に埋め込まない。条件がなければ従来の `list` と同じ結果(`list` は `search` を使う形に置き換える)
- **画面**(25.1〜25.8): `AdminAuditComponent` に `filter`(`q`・`action`・`from`・`to`)と、検索欄 `.audit-filter`(`app-admin-audit` の「監査ログ」の見出しの下。キーワードは `.history-search` を使い回し、日付は `<input type="date">`)を置く。入力・選択のたびに `load()` を呼び、キーワードは 300ms 待つ(Enter・選択・日付はすぐ)。`seq` で古い応答を捨てる。日付はブラウザの時刻の日の始まり(`from`)と、終了日の翌日の始まり(`to`)を ISO にして送る。開始日が終了日より後のときは送らずメッセージを出す(`role="alert"`)
- **表示**(25.1、25.5、25.6): 表の上に件数 `.audit-count`(`role="status"`、testid `audit-count`)を「該当 N 件」と出し、`total` が `logs` より多いときは「該当 N 件(新しい順に 200 件を表示。条件を絞ってください)」。0 件は表の中に「該当する記録がありません」(testid `audit-empty`)。「条件をクリア」で `filter` を空にして読み直す
- **更新・失敗**(25.7、25.8): 「更新」は現在の `filter` で読み直す。失敗は `error` に出し、`logs` はそのまま残す
- **操作の選択肢**: `actions` を `<select>`(「すべて」+操作名)にする。選んでいる操作が一覧から消えても選択は変えない
- **スタイル**: `.audit-filter`(flex・折り返し・`align-items: flex-end`)、`.audit-field`、入力・選択・日付・ボタンは高さ 36px にそろえ、余白は 0(`label` の既定の下余白と、日付欄・検索欄の既定の高さの違いを打ち消す)
- **安全**(25.9): すべて補間で出し、HTML として解釈しない

## Testing Strategy
- Unit(`admin-stats.spec.ts`): 期間の選択と読み直し・古い応答の破棄、主な数値(時間・率・「—」)、SKILL の表の並び・棒・削除済み・経路なし・0 回、システム・モデルの表、注記、空と失敗(8.1、8.2、8.5〜8.8)。StatsChartComponent の目盛り・縦棒・折れ線の切れ目・上下の縦棒・凡例・吹き出し(ポインタとキーボード)・表で見る(8.3、8.4)
- Unit(`agent-config.spec.ts`・`config-tree.spec.ts`・`config-history.spec.ts`・`config-editor.spec.ts`): ツリーの組み立てと開閉・キーボード、左クリックで開く(保存していない変更の確認)、右クリックのメニューの項目の出し分け・Esc・外のクリック・入力のポップアップ・削除の確認、名前の変更後に開いたままにすること、編集エリアの保存・自動生成・警告・プレースホルダの欄、版の項目と変わったファイル・戻すボタンの出し分け、差分の表示と閉じる(編集欄の内容が保たれる)、戻す(確認・送る base・読み直し・開いていたファイルがなくなる・409・400)(3.x、4.x、9.x)
- E2E: `agent-config.spec.ts`(ツリーのファイルを開いて保存すると履歴に版が出る、右クリックで SKILL・ファイルを作り、名前を変え、削除する、版を開いて変わったファイルの差分を確かめ、ファイル・全体を戻す、SKILL を削除前に戻す、構成を Claude Code に変えるとツリーのパスが `.claude/skills` と `CLAUDE.md` になる)
- Unit(`agent-config.spec.ts`): プレビューの切り替え(ファイルを開いているときだけ)、送る内容(保存していない変更)、表示(テキスト・渡す / 渡さない SKILL・未設定の警告・読み込み中・失敗)、編集に戻すと内容が保たれる、ファイルを開く・差分で編集に戻る、古い応答の破棄(12.1〜12.5)
- E2E: `agent-config.spec.ts` のプレビュー(AGENTS.md に `{{SYSTEMS}}` と `{{KNOWLEDGE_LIST}}` を保存せずに書いて「AI に渡る内容」を選ぶと置き換えた姿と渡す SKILL が出て、編集に戻ると書いた内容が残る。`{{KNOWLEDGE_DIR9}}` で警告が出る)
- Unit(`config-trial.spec.ts`): 欄の開閉と閉じたときの中止、モデル・システムの選択肢、「編集中の内容で試す」の有効・既定・送る `file`、実行中のボタンと Ctrl+Enter、イベントの表示(進捗・経路・思考・結果・確認・出力・使った内容)、止める、400・409・`error` イベントの表示、別のファイルを開いても結果が残ること(11.1〜11.7)。`AdminService.agentTrial` の送る内容・SSE の読み取り・SSE の前のエラー
- E2E: `agent-config.spec.ts` の試し実行(AGENTS.md の先頭を保存せずに変えて試すと、モックの進捗に変えた先頭が出て、回答と「AGENTS.md の編集中の内容で実行」が出る。`GET /api/admin/agent-config/file` の内容と履歴の版は変わらず、セッションの一覧も増えない。チェックを外すと保存済みの先頭が出る)
- E2E: `admin-stats.spec.ts`(チャットで質問しフィードバックを付けると、統計タブの質問の数・SKILL の利用回数・評価に反映され、会話を削除しても数が変わらないこと)
- Unit(`admin.spec.ts`、`testing-templates.spec.ts`): 実行方式と接続先(要件 22): 区分の並び(エージェントが接続先より上)、選択肢が `runners` から作られモックは許可時だけ、方式ごとの欄(実行ファイル・Codex のときだけサンドボックスと追加 config.toml)と説明・注意(サンドボックスの有無・direct の非表示)、API 形式の表示、使えない組み合わせのエラーと保存ボタンの無効化と選択肢の文言、`openai` の API キー必須(伏せ字の保存済みのキーは通る)、`openai` の既定 URL の自動入力、システム情報の `configHome`(あり・null)(22.1〜22.9)。
- Unit(`admin.spec.ts`、`testing-templates.spec.ts`): タブ、アカウント操作と自分の行の無効化、設定の保存・検証エラー・一覧の変換・自動入力・接続テスト、
  AGENTS.md、SKILL の操作、監査ログ・クリーンアップ、案内できるシステムの 1 行 1 件の変換(1.1〜5.3、2.10)、
  表示形式の規則の追加・削除・並べ替え(端での移動の無効化)・保存内容・検証エラーの表示(2.11)、
  プレースホルダの表(単一・複数)、スキルの参照するナレッジの表示・未設定の警告、AGENTS.md の未設定の警告、保存の拒否のエラー(3.4、3.5、4.8〜4.11)、ナレッジごとの環境変数の表(5.1)、
  モデルの表の保存済みの行・取得・絞り込み・既定の選択・選択可能の切り替え(既定のモデルは選択可能の一覧に入れない)・行の追加と削除・状態のアイコン・取得失敗の表示(2.12〜2.16)、AGENTS.md の自動生成の反映・確認の取り消し・失敗の表示(3.6〜3.8)
- Unit(`admin-feedback.spec.ts`): 一覧と絞り込み・さらに読み込む・詳細・状態・削除(6.1〜6.5)、選択の上限・作成中・結果の表示・差分・適用(新規・更新・失敗)・対応済み・失敗の表示(7.1〜7.7)。DiffViewComponent の追加・削除・畳み込み
- E2E: `feedback.spec.ts`(chat-view 12 で付けたフィードバックが一覧に出て、詳細に質問・思考の過程・回答・メモが出る。モックの改善案を作って AGENTS.md と references を適用し、AGENT 設定の画面で開くと反映されている。対応済みにすると未対応の一覧から消える)
- E2E: `admin-users.spec.ts`(1.x)、`admin-settings.spec.ts`(2.x〜5.x。2.10 は保存後に `/api/config` の `systems` を確認。2.11 は規則を保存し、ナレッジ画面の表示形式が変わることを確認)、`models.spec.ts`(2.4、2.5、2.12〜2.16。テスト用の OpenAI 互換のモデル一覧を返す口に向け、表で選んで保存した結果が利用者のモデルの選択肢に反映されること、取得できないときに行を追加して保存できることを確認)、`admin-settings.spec.ts` の AGENTS.md の自動生成(3.6、3.7。生成した内容が編集欄に入り、保存するまで `GET /api/admin/agents-md` が変わらず、保存後に反映されること)。4.8〜4.11・3.4 は複数構成のプロジェクト `multi` で、`{{KNOWLEDGE_DIR2}}` を書いたスキルの参照するナレッジの表示、未設定の番号の保存のエラー、プレースホルダの表を確認する
- Unit(`agent-config.spec.ts`): 点検の呼び出し(開いた直後・編集から 400ms 後・古い応答の破棄・送る内容)、欄の表示(件数・重さの印と読み上げ・行・指摘なし・失敗)、行へ移る(選択範囲・プレビューから編集に戻る)、別のファイルを開くと前の指摘が消える、保存が止まらない(13.1〜13.5)。`AdminService.agentLint` の送る内容
- E2E: `agent-config.spec.ts` の点検(SKILL.md の `name` を書き換えると保存せずにエラーが出て、指摘を押すとその行が選ばれる。`{{SYSTEM}}` で警告、直すと指摘が消える)
- Unit(`admin-stats.spec.ts`): 版ごとの表の列と並び・操作の文言・時間・率と「—」、次に古い評価のある版との差(上がる・下がる・同じ・比べる版なし・評価のない版を飛ばす)、削除済み・記録なしの行、注記、空(14.1〜14.5)
- E2E: `admin-stats.spec.ts` の版ごとの表(質問して評価を付けると最新の版の行に回答と評価が数えられ、AGENT 設定を保存してから質問すると新しい版の行ができる)
- Unit(`admin-eval.spec.ts`): 質問の一覧(列・最新の結果・空)、追加・編集・削除(確認・送る内容・SKILL の選択と削除済みの名前・語句の行分け・400)、実行(モデル・開始・2 秒ごとの読み直しと終わり・止める・開いたときの実行中・破棄で止める・409)、結果(合否の印・足りない SKILL・語句・経路・時間・エラー・回答・確認)、過去の実行の選択(15.1〜15.6)
- Unit(`agent-config.spec.ts`): 比べる版の選択肢(直前の版・現在・開いた版を除く)、選ぶと比べた一覧と見出し・違いなし・読み込み中、ファイルを押すと比べた差分と見出し、戻すの表示の条件と確認、直前の版に戻す・版を開き直すと戻る、失敗の表示、古い応答を捨てる(16.1〜16.5)
- E2E: `agent-config.spec.ts`(AGENTS.md を 2 回保存して、最初の版を開いて「現在」と比べると 2 回分の違いが 1 つの差分に出て、このファイルを最初の版に戻せる)
- Unit(`agent-config-draft.spec.ts`): 編集・元の内容に戻すと変更なし・追加・名前の変更(ファイル・フォルダ・SKILL、編集した後の名前の変更、追加したファイルの名前の変更、名前を変えて元に戻す)・削除(ファイル・フォルダ・SKILL、追加したファイルの削除)・変更の求め方と種類・元に戻す・`toChanges` の形(書き込み・写し・削除)・パスの順・空にする(17.1、17.3)。`agent-config.spec.ts`: 操作が溜まり API を呼ばない・別のファイルを開いても保つ・確認が出ない、作業中の内容と元の保存済みの内容の読み込み、ツリーの印と取り消し線と削除の取り消し、名前の変更・作成の先の検証、帯の件数・一覧・開く・差分・元に戻す・すべて破棄の確認、保存(送る base・changes・note・空にする・読み直し・名前を変えた開いているファイル・同じ内容・失敗で保つ・409 の案内と読み直し・Enter)、戻すの確認文と破棄、beforeunload、試し実行の changes と表示、版の項目のメモと `title`・`files_changed` の文言、メモを書く・直す(Enter・Esc・IME・保存と置き換え・空で消す・保存中・失敗・閉じる)(17.1〜17.8)。`admin-stats.spec.ts`: 版ごとの表のメモ(17.9)
- E2E: `agent-config.spec.ts`(AGENTS.md の編集・新しいファイル・ファイルの名前の変更・削除を溜め、ツリーの印と帯の一覧を確かめてから、メモを添えて「変更を保存」すると 1 つの版になり、履歴にメモが出る。履歴で直す・消すができる。SKILL の名前の変更だけを保存すると「名前を変更」の版になる。すべて破棄で元に戻る)、`admin-stats.spec.ts`(メモを付けた版で質問すると、統計の版ごとの表にメモが出る)。既存の AGENT 設定の E2E は「変更を保存」で保存するように直す
- E2E: `admin-eval.spec.ts`(質問を 2 件登録し、1 件は満たせない語句にしてすべて実行すると「合格 1 / 2」になり、不合格の行に含まれない語句が出る。編集・削除ができる)
- Unit(`agent-config.spec.ts`・`config-import.spec.ts`): メニューの項目(置き場所・保存済みの SKILL・新しい SKILL と削除した SKILL には出さない)、書き出しのリンクと未保存の変更の確認、取り込み(ファイルの選択・新規 / 置き換え・取り込まないファイル・取り消し・未保存の変更の確認・新規は追加・置き換えは編集と削除と追加・メモ・開くファイルと一覧・失敗)(19.1〜19.6)。`AdminService` の送る内容
- E2E: `agent-runner.spec.ts`(設定タブで、エージェントの区分が AI 接続先より上にある。実行方式を Claude Code にして接続先種別を OpenAI 互換にするとエラーが出て保存できず、LiteLLM にすると API 形式が `Anthropic Messages API` になって保存でき、再読み込みしても残る。Gemini CLI にして Ollama を選ぶとエラーが出る。OpenCode を選ぶとサンドボックスなしの注意が出る。OpenAI を選び API キーが空だとエラーが出て、キーを入れると保存できる。最後に実行方式をモックに戻して終える)(22.1〜22.7)
- E2E: `agent-config.spec.ts`(SKILL を zip で書き出し、名前を変えた zip を取り込むと新しい SKILL として未保存の変更に加わり、保存すると 1 つの版になる。既にある SKILL の zip を取り込むと置き換えになり、zip にないファイルが削除になる。SKILL.md のない zip はエラー)
- Unit(`agent-config-draft.spec.ts`・`agent-config.spec.ts`・`config-draft-bar.spec.ts`): 保存済みの一覧の取り込み(追加・削除・変えたファイル)、作業の元と保存の base、確かめる時機(30 秒・フォーカス・表示・破棄で止める・重ねない)、未保存の変更がないときの読み直し、重ならないときの取り込み、重なるときの警告・差分・保存の無効・上書きを承知で続ける、409 の確かめ、比べられないとき(20.1〜20.7)
- E2E: `agent-config.spec.ts`(画面で AGENTS.md を編集中に API で同じファイルを保存すると、画面に戻ったときに警告が出て保存できず、「上書きを承知で続ける」で保存できる。別のファイルを API で保存すると取り込まれ、未保存の変更が残る)
- Unit(`admin.spec.ts`): アカウントの検索(ユーザ名・表示名の部分一致・大文字小文字・複数語の AND・前後と全角の空白・件数の表示・クリア・Esc・0 件の案内・絞り込み中の更新後も検索語が残り反映される・HTML として解釈しない)(24.1〜24.6)
- E2E(`admin-users.spec.ts`): 複数のアカウントを作って検索すると該当だけが残り、絞った行でロールを変更でき、クリアで全件に戻り、一致しない語で 0 件の案内が出る(24.2〜24.5)
- Unit(backend `audit.repository.test.ts`・`api-knowledge-admin.test.ts`): 条件なし(従来どおり新しい順・limit)、キーワード(ユーザ名・操作・詳細・大文字小文字・複数語の AND・全角の空白・`%` `_` `\` を文字として・SQL を含む語)、操作、期間(以上・未満)、組み合わせ、`total` と `limit`、`actions`、不正な日時は 400、一般ユーザは 403(25.2〜25.5、25.9)。バックエンドのカバレッジは 100% を保つ
- Unit(`admin.spec.ts`): 検索欄の表示と件数、キーワードの待ち・Enter、操作・日付の送信(日の始まりと翌日の始まり)、開始日 > 終了日、上限を超える案内、0 件、条件のクリア、更新が条件を保つ、古い応答の破棄、失敗で表を残す、操作の選択肢(25.1〜25.9)
- E2E(`admin-audit.spec.ts`): 操作を行ったあと、監査ログをキーワード・操作・期間で検索して該当だけが残り、0 件の案内とクリアで元に戻る(25.1〜25.6)

## システムとスキルの紐付け(要件 26)
- モック: `mockups/system-skills.html`
- 設定: `app.systemHarness: Record<string, { skills: string[] }>`(システム名 → 使う構成要素。既定 `{}`)を `appSchema` に加える。システム 20 件、1 システムあたりスキル 100 件まで、スキル名は `SKILL_NAME_RE`。将来のサブエージェント・フックは同じオブジェクトに `subagents: string[]`・`hooks: string[]` を足す(`.passthrough` ではなく、足すときにスキーマを広げる。保存済みの設定はキーがなくても読める)
- 読み込み時の整理: `app.systems` にないシステム、存在しないスキル名は、使う側(`AgentWorkspace.systemSkills(system)`)で除く。保存済みの設定は書き換えない
- 使うスキルの決め方: `AgentWorkspace.systemSkills(system: string | null): string[] | null`。`null`(対象システムなし)・そのシステムにチェックのあるスキルが 0 件のときは `null`(= すべて)を返す
- API: 既存の設定の更新(`PUT /api/admin/settings` の `app.systemHarness`)を使い、既存どおり `settings_updated` を監査ログに残す。画面は設定とスキル一覧(`GET /api/admin/skills`)から表を作る
- 画面: `AdminHarnessComponent` に `systems` のサブタブを「AGENT 設定」の次に加え、`SystemSkillsComponent`(`ng generate`、`.ts` / `.html` / `.css`)で表と保存を扱う。チェックは手元の状態だけに持ち、「保存」で送る。種類ごとの表を縦に足せる構造(今回はスキルだけ)
- AGENTS.md の自動生成(`buildAgentsMd`): スキルの行の末尾に「(使うシステム: a、b)」(どのシステムにもチェックがなければ「指定なし。対象システムを指定しない質問だけ」)、「スキルの選び方」の節に「対象システムが指定されたときは、そのシステムを使うスキルの中から選んでください。指定がないときは、すべてのスキルから選んでください。」を加える
- 質問の前の指示(`renderPrompt`): 対象システムに使うスキルの限りがあるとき、`system1 では、次のスキルの中から選んで使ってください: a、b。ほかのスキルは使わないでください。` を加える。`ChatService` が `systemSkills(system)` を渡す。AI への指示であり、実行ディレクトリのスキルを減らす制限はしない(経路の検証も変えない)
- テスト: バックエンド(設定の検証・除外、`systemSkills`、`buildAgentsMd`、`renderPrompt`)、フロントエンド(表・保存・未保存・システムなし)、E2E(`admin-systems.spec.ts`: 選んで保存すると AGENTS.md の自動生成と質問の指示に出る)

## サブエージェントとフック(要件 27)
- モック: `mockups/subagents-hooks.html`
- 方針: 選んだ構成の形式で、そのまま書く(形式の変換はしない)。SKILL と同じく、内部のパスで保存して版管理し、表示と実行のときに構成のパスへ変える。公式の形式は調べた範囲で、実装のときに各 CLI の最新の仕様を確かめ、模擬の CLI と契約テストの範囲で動作を確かめる
- 内部のパス: 既存の `AGENTS.md`・`skills/<名前>/<相対パス>` に、`agents/<名前>.<拡張子>`(サブエージェント。Codex は `.toml`、Claude Code・Copilot は `.md`)と `hooks/<名前>.json`(フック)を加える。`agent-layout.ts` の `LAYOUTS` に `agentsDir`・`agentExt`・`hooksDir`・`hooksTarget`(実行時にまとめて書く場所)を加え、`toLayoutPath`・`fromLayoutPath` を 4 種類のパスに広げる
  - Codex: `.codex/agents/<名前>.toml`、`.codex/hooks/<名前>.json` →(まとめて)`.codex/hooks.json`
  - Claude Code: `.claude/agents/<名前>.md`、`.claude/hooks/<名前>.json` →(まとめて)`.claude/settings.json`
  - Copilot: `.github/agents/<名前>.md`、`.github/hooks/<名前>.json` →(まとめて)`.github/hooks/knowledge-compass.json`(個別のファイルは実行ディレクトリへは置かない)
- 保存・読み込み: `AgentWorkspace` に `agentsDir`・`hooksDir`(`data/agents`・`data/hooks`)を加え、`listAgents()`・`listHooks()`(名前・説明・ファイル名)、`readConfigFiles`・`planConfigChanges`・`writeConfigFiles` の対象に 2 種類を加える。パスの検証(名前の規則・拡張子・サイズ・件数。1 種類あたり 100 件まで)は SKILL と同じ関数を使う。AGENT 設定の版・差分・戻す・試し実行・同時編集の警告は、パスの種類を増やすだけで同じ流れに乗る(`agent-history.service` の `skillOf` を「種類と名前」に広げる)
- 実行ディレクトリ(`prepareRun`): サブエージェントを構成のディレクトリへ写す。フックは `mergeHooks(files, system)`(`system-harness.ts`)で、読める JSON のルートの `hooks` をイベントごとの配列として連結し、ルートのほかのキー(`version` など)は最初のファイルのものを使い、構成の `hooksTarget` に書く。Claude Code は `.claude/settings.json` が既にあるときも、`hooks` だけを差し替える(ない場合は新規)
- Claude Code のランナー: サブエージェントがあるとき、`--allowedTools` に `Agent`・`Task` を加える(版によってツール名が違うため両方。ない版では無視される)。許可の一覧は `ALLOWED_TOOLS` の定数のままにして、加える分は呼び出し側で決める
- 対象システムの扱い: `system-harness.ts` を一般化して `selectForSystem(app, system, kind, names)`(`kind` は `skills`・`subagents`・`hooks`)にし、`skillsForSystem` は薄い別名にする。質問の前の指示は、サブエージェントのときだけ「<system> では、次のサブエージェントの中から選んで使ってください: a、b。ほかのサブエージェントは使わないでください。」を足す(スキルと同じ位置)。フックは指示ではなく、`prepareRun` に対象システムを渡して実行ごとにまとめる(`AgentRunInput` に `system` を加える)
- 設定: `appSchema.systemHarness` の各値を `{ skills, subagents, hooks }`(後ろ 2 つは省略時 `[]`)にする。名前の規則と上限は `skills` と同じ
- 点検(`agent-lint.ts`): サブエージェントは TOML(Codex。`name`・`description`・`developer_instructions`)か YAML フロントマター(Claude Code・Copilot。`name`・`description` と本文)として読め、名前がファイル名と合うこと。フックは JSON として読め、ルートに `hooks` のオブジェクトがあること。実行方式が構成と合わないとき(例: Claude Code 構成なのに実行方式が Gemini CLI)は、「この実行方式では使われません」の指摘を出す。依存の追加を避けるため、TOML・YAML は最小の読み取りか既存の依存の範囲で行う(実装時に決める)
- AGENTS.md の自動生成(`buildAgentsMd`): サブエージェントがあるときだけ「サブエージェント」の節を加え、行は `- \`名前\`: 説明`。どれかにシステムを紐付けているときだけ、スキルと同じく「(使うシステム: …)」を足す
- 画面: ファイルツリー(`ConfigTreeComponent`)に 2 種類のフォルダを加え、メニューに「新しいサブエージェント」「新しいフック」を足す(`new-skill` と同じポップアップ。名前と説明)。`config-editor` はファイルの種類に合わせた説明(サブエージェント・フックの短い説明と、フックの注意)を出す。「システムとスキル」タブは `SystemSkillsComponent` を `SystemHarnessComponent` に改め(`ng generate`)、3 つの表を `@for` で出して 1 つの「保存」で `app.systemHarness` を保存する
- 管理者ガイド・注意: フックの説明に、実行環境で任意のコマンドが動くこと、管理者だけが編集できる前提であることを書く
- テスト: バックエンド(パスの変換と検証、保存・版・戻す、`mergeHooks`、質問の指示、AGENTS.md、設定の検証、点検、Claude Code の許可)、フロントエンド(ツリー・メニュー・表)、E2E(サブエージェントとフックを作って保存し、システムに紐付けて、実行ディレクトリへの配置を確かめる)

### サブエージェント・フックを CLI に読み込ませる(要件 27.13)
実物の CLI(Claude Code 2.1.355・Codex 0.179.0・Copilot CLI 1.0.129)と模擬の接続先で確かめた結果、Codex と Copilot CLI は、ファイルを置くだけでは読み込まない。サブエージェント・フックを置いた実行だけ、次を加える。

| CLI | 加えるもの |
|---|---|
| Claude Code | なし(今のままで両方動く) |
| Codex | 実行ディレクトリを `trust_level = "trusted"` にする。フックがあるときは `--dangerously-bypass-hook-trust` |
| Copilot CLI | `--trust-folder`。サブエージェントがあるときは `--available-tools` に `task`・`read_agent`・`write_agent`・`list_agents` |

- `--dangerously-bypass-hook-trust` は、フックの内容の確認(ハッシュの記録)を省く。実行ディレクトリと `CODEX_HOME` は Knowledge Compass が作り、フックを書けるのは管理者だけなので使う
- 信頼するのは、Knowledge Compass が実行のたびに作る実行ディレクトリだけ

## サブエージェントの呼び出し回数(要件 28)
- モック: `mockups/subagent-stats.html`
- 呼び出しの読み取り(アダプタが `{ kind: 'subagent', id, name }` の事象にする。同じ id は 1 回)

| CLI | 読み取る場所 |
|---|---|
| Claude Code | 出力の `tool_use`(名前が `Agent`・`Task`)の `input.subagent_type`(省略は `general-purpose`) |
| Copilot CLI | 出力の `subagent.started` の `data.agentName` |
| Codex | 出力に名前がないため、Knowledge Compass が `SubagentStart` フックを加え、`agent_type` を実行ディレクトリの隣(`<実行ディレクトリ>.subagents.jsonl`)に追記して、終了後に読んで消す。処理はフックの設定の中に書く(フックはサンドボックスの外で動くため、AI が書き換えられる場所にスクリプトを置かない。`.codex/` はサンドボックスから書けないことを実機で確認) |

- ファイル内の `name` がファイル名と違うサブエージェントは、ファイル名で数える
- 記録: `answer_stats` に `subagents TEXT`(`{"名前": 回数}` の JSON。呼び出しがなければ NULL)を加える(DB の版を 1 つ上げる)
- 集計: `StatsService` が `subagents: Array<{ name, registered, calls, answers, avgDurationMs, good, bad }>` を返す。評価は、`feedback` の回答の記録に残った名前に数える(評価にも `subagents` の写しを持たせる)
- 表示: `admin-stats` の「SKILL ごと」の次に、同じ形の表を加える


## エージェント設定の説明(要件 29)

- 選択肢の文言(`runnerOptionLabel`)から SKILL の表示を外す
- 「エージェント」の欄の 1 行の説明を、指示ファイル・SKILL・サブエージェント・フックの表(置き場所と「使う / 使わない」)に置き換える。指示ファイルと SKILL は実行方式の場所、サブエージェントとフックは選んだ構成の場所を出す
- モック: `.kiro/specs/admin-view/mockups/original-agent-extras.html`

## 改善案を採用しない理由(要件 30)

- `AdminFeedbackComponent`: 「採用しない…」で理由の欄を出す。理由があれば `POST /feedback/rejections`、成功してから `setStatus(ids, 'done')`。「採用しなかった改善案」は `<details>` の表
- 自動の改善案は、記録に自動の改善案の ID を持たせ、状態 `rejected` にする
- モック: `.kiro/specs/admin-view/mockups/proposal-rejection.html`

## ガイドの表示と「i」ボタン(要件 32)

- サーバ: `GET /api/admin/docs/:id`(管理者のみ)。`id` は `harness`・`admin` の 2 つだけで、対応するリポジトリの `docs/` のファイルを返す。利用者の入力からパスを組み立てない
- 画面: `/help/:id`(管理者のみ)。チャットと同じ Markdown の部品で描き、左に見出しの目次を出す
- 「i」ボタン: 共通の部品 `shared/help-button.component`(何の説明か・説明の文・ガイドの見出し)
- 文書は画面とリポジトリで同じファイルを使う。配置にはリポジトリの `docs/` が要る
- モック: `.kiro/specs/admin-view/mockups/harness-help.html`

## システムごとの調べる候補(要件 33)

- 設定: `app.systemHarness` をなくし、`app.systemKnowledge: { unspecified: string[]; systems: Record<システム名, string[]> }` にする(既定はどちらも空)。古い `systemHarness` は読み捨てる
- 候補: `knowledgeCandidates(system)`(`system-knowledge.ts`)が、指定なしなら `unspecified`、指定ありなら `systems[system]` を読み、登録中のナレッジに絞る。空なら全部
- 選択: `KnowledgeSelector.select` は、ナレッジが 1 つなら `single`、候補が 1 つなら `system`(AI を呼ばない)、2 つ以上なら候補の説明だけを AI に渡して `ai`、失敗は候補のすべて(`all`)
- スラッシュコマンドで指定したナレッジは、今までどおり候補に関わらず調べる対象に加える
- なくすもの: `system-harness.ts`、実行配置での SKILL・サブエージェント・フックの絞り込み、質問の前の「この SKILL の中から選ぶ」指示、AGENTS.md の「(使うシステム: …)」
- 画面: `SystemHarnessComponent` を候補の表 1 つにする。保存は `PUT /api/admin/settings` の `app.systemKnowledge`
- モック: `.kiro/specs/admin-view/mockups/system-knowledge.html`
