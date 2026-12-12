# Design Document

## Overview
**Purpose**: アカウント画面(`/account`)で、利用者が自分の情報を確認し、パスワードを変更できるようにする。
**Users**: すべての利用者。
**Impact**: 既存実装(`AccountPage`)を本 spec の設計として記録する。今回の変更はない。

### Goals
- 自分の情報の表示とパスワード変更の入力・確認・結果表示を定める(1.1〜1.6)

### Non-Goals
- 表示名の変更、他ユーザの操作

## Boundary Commitments

### This Spec Owns
- `AccountPage`(表示、入力、確認一致の検証、結果表示)

### Out of Boundary
- パスワードの規則と変更処理(`knowledge-qa-system` 1.6)

### Allowed Dependencies
- `core/auth.service.ts`(`user`、`changePassword`)、`core/util.ts`(`errorMessage`)

### Revalidation Triggers
- `AuthService.changePassword` の契約、パスワード規則(文字数)の変更

## Architecture
- 単一のスタンドアロンコンポーネント。結果は signal(`error`、`done`)、入力は `ngModel`
- 確認の不一致は画面内で判定し、API を呼ばない

## File Structure Plan
```
frontend/src/app/pages/account/
└── account.page.ts      # 表示とパスワード変更(AccountPage)
frontend/src/app/pages/login/login.page.spec.ts   # AccountPage のテストを含む(既存の配置)
```

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1 | ユーザ名・表示名 | AccountPage(auth.user) |
| 1.2 | 入力欄と変更ボタン | AccountPage(template) |
| 1.3 | 未入力でボタン無効 | AccountPage(template の disabled 条件) |
| 1.4 | 確認の不一致 | AccountPage.submit |
| 1.5 | 成功表示と入力のクリア | AccountPage.submit(`done`) |
| 1.6 | 失敗時のエラー表示 | AccountPage.submit(`error`) |

## Components and Interfaces
```typescript
class AccountPage {
  current: string; next: string; confirm: string;
  readonly error: WritableSignal<string>;
  readonly done: WritableSignal<boolean>;
  /** 送信中。続けて押しても 2 回目を送らない(2 回目は古いパスワードで失敗し、成功したのに失敗と表示されるため) */
  readonly busy: WritableSignal<boolean>;
  submit(): Promise<void>;
}
```

## Testing Strategy
- Unit: 不一致で API を呼ばない、成功で表示と入力のクリア、失敗のエラー表示(1.4〜1.6)。テンプレートの無効条件(1.3)
- E2E: `auth.spec.ts`「1.6 パスワード変更後は新しいパスワードでのみログインできる」(1.2、1.5)
