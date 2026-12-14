# Design Document

## Overview
**Purpose**: ログイン画面(`/login`)で、利用者がユーザ名とパスワードでログインし、目的の画面へ移動できるようにする。
**Users**: すべての利用者。
**Impact**: 既存実装(`LoginPage`)を本 spec の設計として記録する。今回の変更はない。

### Goals
- 入力・送信・エラー表示・ログイン後の移動先を定める(1.1〜1.5)

### Non-Goals
- 認証方式、パスワード変更、SSO

## Boundary Commitments

### This Spec Owns
- `LoginPage`(フォーム、送信中の状態、エラー表示、`returnUrl` の検証と移動)

### Out of Boundary
- 認証 API とエラーメッセージの内容、レート制限(`knowledge-qa-system` 1)
- 未ログイン時にログイン画面へ移動させる処理(`knowledge-qa-system` 8.3 の `authGuard`)

### Allowed Dependencies
- `core/auth.service.ts`(`login`、`config`)、`core/util.ts`(`errorMessage`)、Angular Router

### Revalidation Triggers
- `authGuard` が付与するクエリ名(`returnUrl`)の変更
- `AuthService.login` の契約の変更

## Architecture
- 単一のスタンドアロンコンポーネント。状態は signal(`busy`、`error`)と `ngModel` の入力値
- 移動先: `returnUrl` が `/` で始まり `//` で始まらない場合のみ使用し、それ以外は `/chat`(オープンリダイレクト防止)

## File Structure Plan
```
frontend/src/app/pages/login/
├── login.page.ts        # フォームと送信処理(LoginPage)
└── login.page.spec.ts   # ログイン成功・失敗・returnUrl の検証
```
- 共通: `frontend/src/app/testing-templates.spec.ts`(テンプレートのイベント結合)

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1 | タイトル・役割の説明・入力欄・ボタン | LoginPage(template, auth.config) |
| 1.2 | 未入力・処理中はボタン無効 | LoginPage(`busy`, 入力値) |
| 1.3 | 成功でチャットへ | LoginPage.submit |
| 1.4 | returnUrl へ(同一サイトのみ) | LoginPage.submit(returnUrl 検証) |
| 1.5 | 失敗時のエラー表示 | LoginPage(`error`, errorMessage) |

## Components and Interfaces
```typescript
class LoginPage {
  username: string; password: string;
  readonly busy: WritableSignal<boolean>;
  readonly error: WritableSignal<string>;
  submit(): Promise<void>;   // login → navigateByUrl(安全な returnUrl ?? '/chat')。失敗時は error を設定し入力は保持
}
```

## Testing Strategy
- Unit: 成功時の移動先(returnUrl あり・なし・`//evil` などの拒否)、失敗時のエラー表示と入力保持、ボタンの無効条件(1.2〜1.5)
- E2E: `auth.spec.ts` のログイン成功・失敗・停止アカウント・未ログイン時の移動とログイン後の復帰(1.3〜1.5)
