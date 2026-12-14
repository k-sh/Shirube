# Requirements Document

## Introduction
QA システムのログイン画面(`/login`)の表示と操作を定める。認証の規則(Cookie・エラーの区別をしない・レート制限・停止アカウント)は
`knowledge-qa-system` の Requirement 1 に従う。

## Boundary Context
- **In scope**: ログインフォームの表示、入力と送信、ログイン後の移動先、エラー表示
- **Out of scope**: 認証方式そのもの、パスワード変更(`account-view`)、SSO
- **Adjacent expectations**: `knowledge-qa-system` 1(認証とアクセス制御)、8.3(未ログイン時にログイン画面へ移動し、開こうとした画面を保持する)

## Requirements

### Requirement 1: ログイン
**Objective:** As a 利用者, I want ユーザ名とパスワードでログインしたい, so that QA システムを使い始められる

#### Acceptance Criteria
1. The ログイン画面 shall 管理者が設定したタイトルと役割の説明(「社内ナレッジの AI 司書」)、ユーザ名とパスワードの入力欄、ログインボタンを表示する
2. While ユーザ名またはパスワードが未入力、またはログイン処理中, the ログイン画面 shall ログインボタンを押せない状態にする
3. When ログインに成功した, the ログイン画面 shall チャット画面へ移動する
4. Where ログイン画面へ移動する前に開こうとした画面がある, when ログインに成功した, the ログイン画面 shall その画面へ移動する(同一サイト内のパスに限り、それ以外はチャット画面へ移動する)
5. If ログインに失敗した(資格情報の誤り・停止アカウント・試行回数の制限), then the ログイン画面 shall QA システムが返したエラーメッセージを表示し、入力した内容を残す

## 旧番号との対応
| 旧(knowledge-qa-system) | 新 |
|---|---|
| 1.1(チャット画面への遷移) | 1.3、1.4 |
| 1.2(エラー表示) | 1.5 |
