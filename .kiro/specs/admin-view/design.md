# Design Document

## Overview
**Purpose**: 管理画面(`/admin`)で、管理者がアカウント・設定・AGENTS.md・SKILL を管理し、監査ログとシステム情報を確認できるようにする。
**Users**: 管理者。
**Impact**: 既存実装(`AdminPage` と各タブのコンポーネント)を本 spec の設計として記録する。設定タブの「画面」に「案内できるシステム」(2.10)と「表示形式の規則」(2.11)を加える。見た目の DESIGN.md への変更(カード・2 列の並び・下端の保存の帯)は実装済み。複数のナレッジ(`knowledge-qa-system` 22)に合わせ、SKILL タブにスキルごとの参照するナレッジ(4.8〜4.10)を、システム情報にナレッジごとのディレクトリ(5.1)を加える。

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
- `SkillSummary`(`knowledge` / `knowledgeMissing`)・`SystemInfo`(`knowledgeBases`)の形の変更
- 管理 API の URL・応答の変更

## Architecture
- `AdminPage` が `tab` signal でタブを切り替え、各タブはスタンドアロンコンポーネントとして自分のデータを読み込む
- `prompt` / `confirm` を使う操作: アカウント削除、SKILL のファイル追加・ファイル削除・スキル削除
- パスワード再設定は `prompt` を使わず、表の上に伏せ字の入力欄と確認入力のフォーム(`resetTarget`)を出す。確認が一致しなければ送らない
- AGENTS.md タブは読み込みに成功するまで(`loaded`)編集欄と「保存」を無効にし、失敗時は「再読み込み」を出す(空の内容で AGENTS.md を上書きしない)
- SKILL の「+ ファイル」は作成 API(`POST /api/admin/skills/<name>/files`、既にあれば 409)を使い、既存のファイル(SKILL.md など)を空で上書きしない。
  ファイルを開く要求は連番(`openSeq`)で管理し、遅れて返った前のファイルの内容を後で選んだファイルとして表示・保存しない
- 監査ログ / システムタブは、読み込み・クリーンアップに成功したら前のエラー表示を消す
- **スキルの参照するナレッジ**(4.8〜4.10): SKILL タブのスキル一覧の各スキルに、ラベル「参照するナレッジ」の `<select>` を出す。
  選択肢は「すべてのナレッジ」(値 `null`)と、`AuthService.config().knowledge.names` の名前(登録順)。単一構成では選び分ける意味がないため、選択肢を「すべてのナレッジ」だけにして選択欄を無効にする(名前 `default` は出さない)。
  変えたら `PUT /api/admin/skills/<name>/knowledge` で保存し、成功したら一覧を読み直して完了メッセージ、失敗したらエラーを出して選択を元に戻す。
  `knowledgeMissing` のスキルには「設定されたナレッジが見つからないため、すべてのナレッジとして扱っています」を警告の色で出す(4.9)。
  タブの説明に「SKILL のファイルの `{{KNOWLEDGE_DIR}}` は、参照するナレッジの場所(例 `knowledge/system1/`。すべてのナレッジなら `knowledge/`)に置き換わります」を加える(4.10)
- **AGENTS.md タブ**(3.1): プレースホルダの説明に `{{KNOWLEDGE_LIST}}`(ナレッジの一覧と、それぞれを参照するスキル)を加える
- **システム情報**(5.1): `knowledgeBases` を表(名前・ナレッジディレクトリ・原本ディレクトリ。原本がなければ「なし」)で出す。単一構成では名前の列を出さない
- 設定タブは取得した `AppSettings` を編集用の signal に複製し、一覧項目(`models` / `blockedPatterns` / `blockedExamples` / `allowedExtensions`)は
  改行区切りの文字列で編集する。接続先種別の変更時に Wire API とベース URL を自動入力する

## File Structure Plan
```
frontend/src/app/pages/admin/
├── admin.page.ts                  # タブ(AdminPage)
├── admin-users.component.ts       # アカウントタブ
├── admin-settings.component.ts    # 設定タブ(PROVIDER_DEFAULTS、一覧の変換、接続テスト)
├── admin-settings.component.html
├── format-rules.component.ts      # 新規: 表示形式の規則の編集(2.11)
├── admin-agents.component.ts      # AGENTS.md タブ
├── admin-skills.component.ts      # SKILL タブ
├── admin-audit.component.ts       # 監査ログ・システム情報タブ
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
| 2.10 | 案内できるシステム | AdminSettingsComponent(「画面」の `lists.systems` ⇔ `app.systems`、fromLines) |
| 3.1〜3.3 | AGENTS.md タブ | AdminAgentsComponent |
| 4.1〜4.7 | SKILL タブ | AdminSkillsComponent(create, open, save, newFile, removeFile, removeSkill) |
| 5.1〜5.3 | 監査ログ・システム情報 | AdminAuditComponent(system, cleanup, load。5.1 は knowledgeBases の表) |
| 4.8〜4.10 | スキルの参照するナレッジ | AdminSkillsComponent(setKnowledge)、AdminService.setSkillKnowledge |
| 3.1(ナレッジの一覧) | `{{KNOWLEDGE_LIST}}` の説明 | AdminAgentsComponent |

## Components and Interfaces
```typescript
type AdminTab = 'users' | 'settings' | 'agents' | 'skills' | 'audit';
export const PROVIDER_DEFAULTS: Record<LlmProvider, { baseUrl: string; wireApi: 'responses' }>;
/** 表示形式の規則の編集。行は上から評価される。値の検証はサーバ(knowledge-qa-system 19.5)が行い、エラーの項目(app.formatRules.N.value など)を表示する */
class FormatRulesComponent { rules: ModelSignal<FormatRule[]>; add(): void; remove(i: number): void; move(i: number, delta: -1 | 1): void }
class AdminSkillsComponent { setKnowledge(skill: string, knowledge: string | null): Promise<void> } // 追加分
class AdminSettingsComponent { onProviderChange(f: AppSettings, provider: LlmProvider): void; save(): Promise<void>; test(kind: 'llm' | 'embedding' | 'summary'): Promise<void> }
```

## Testing Strategy
- Unit(`admin.spec.ts`、`testing-templates.spec.ts`): タブ、アカウント操作と自分の行の無効化、設定の保存・検証エラー・一覧の変換・自動入力・接続テスト、
  AGENTS.md、SKILL の操作、監査ログ・クリーンアップ、案内できるシステムの 1 行 1 件の変換(1.1〜5.3、2.10)、
  表示形式の規則の追加・削除・並べ替え(端での移動の無効化)・保存内容・検証エラーの表示(2.11)、
  参照するナレッジの選択肢・保存・失敗で元に戻す・見つからない警告・単一構成での無効化(4.8〜4.10)、ナレッジごとのディレクトリの表(5.1)
- E2E: `admin-users.spec.ts`(1.x)、`admin-settings.spec.ts`(2.x〜5.x。2.10 は保存後に `/api/config` の `systems` を確認。2.11 は規則を保存し、ナレッジ画面の表示形式が変わることを確認)、`models.spec.ts`(2.4、2.5)。4.8〜4.10 は複数構成のプロジェクト `multi` で、選んだナレッジが AGENTS.md の一覧とスキルの置換に反映されることを、モックのエージェントの作業ディレクトリではなく API(`GET /api/admin/skills`)で確認する
