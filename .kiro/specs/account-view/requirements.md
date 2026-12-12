# Requirements Document

## Introduction
QA システムのアカウント画面(`/account`)の表示と操作を定める。パスワード変更の規則は `knowledge-qa-system` の Requirement 1.6 に従う。

## Boundary Context
- **In scope**: 自分のアカウント情報の表示、自分のパスワード変更
- **Out of scope**: 他ユーザのアカウント操作(`admin-view`)、表示名の変更
- **Adjacent expectations**: `knowledge-qa-system` 1.6(パスワード変更の規則)、8(画面共通の枠)

## Requirements

### Requirement 1: アカウント情報とパスワード変更
**Objective:** As a 利用者, I want 自分のパスワードを変更したい, so that 初期パスワードや漏えいの恐れがあるパスワードを使い続けずに済む

#### Acceptance Criteria
1. The アカウント画面 shall ログイン中のユーザ名と表示名を表示する
2. The アカウント画面 shall 現在のパスワード、新しいパスワード(8 文字以上)、新しいパスワード(確認)の入力欄と変更ボタンを表示する
3. While 現在のパスワードまたは新しいパスワードが未入力, the アカウント画面 shall 変更ボタンを押せない状態にする
4. If 新しいパスワードと確認が一致しない, then the アカウント画面 shall 「新しいパスワードが一致しません」と表示し、変更を要求しない
5. When パスワードの変更に成功した, the アカウント画面 shall 「パスワードを変更しました」と表示し、入力欄を空にする
6. If パスワードの変更に失敗した(現在のパスワードの誤り・規則違反), then the アカウント画面 shall QA システムが返したエラーメッセージを表示する

## 旧番号との対応
| 旧(knowledge-qa-system) | 新 |
|---|---|
| 1.6(パスワード変更の入力) | 1.2〜1.6 |
