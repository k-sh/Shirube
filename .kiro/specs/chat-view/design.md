# Design Document

## Overview
**Purpose**: チャット画面(`/chat`、`/chat/<id>`)で、セッションの切替、質問の送信と回答の表示、回答のコピー、添付、根拠、モデル選択、
経路の表示、確認(問い返し)への回答を提供する。
**Users**: 質問する利用者。
**Impact**: 既存実装(`ChatPage`)に、経路の表示(要件 7)・確認への回答(要件 8)・ウェルカムのシステム一覧(2.7)、質問の日時と回答にかかった時間(2.8、2.9)、思考の過程の表示(要件 9)を加える。
見た目は `DESIGN.md`(8.2、9.13、9.14)に従う。DESIGN.md による既存部分の見た目の変更は実装済み。

### Goals
- 画面での表示と操作を要件 1〜8 に対応付け、`knowledge-qa-system` の API との境界を明確にする
- 経路と確認を、回答と同じ流れの中で静かに示す(選ばれたものだけを強調する)

### Non-Goals
- 回答本文の Markdown 表示の仕組み(`MarkdownComponent`)、根拠ファイルの表示(`knowledge-view`)
- 経路の取り出しと検証(`knowledge-qa-system` 18)。画面は受け取った `routes` / `clarify` をそのまま表示する

## Boundary Commitments

### This Spec Owns
- `ChatPage`(サイドバー、メッセージ一覧、入力欄、添付、根拠一覧、モデル選択、コピー表示、途中の経路、読み上げの文言の状態)
- `RouteTrailComponent`(経路の表示)、`ClarifyCardComponent`(確認の表示と選択)
- チャット画面のスタイル(`styles.css` のチャット部分)

### Out of Boundary
- セッション・メッセージ・ファイル・モデルの API と規則、SSE イベントの生成(`knowledge-qa-system`)
- Markdown のレンダリングと `knowledge://` リンクの変換(`knowledge-qa-system` 9)

### Allowed Dependencies
- `core/chat.service.ts`(`list` / `create` / `rename` / `remove` / `messages` / `ask` / `upload` / `models` / `setModel`)、`core/sse.ts`
- `core/auth.service.ts`(タイトル・ウェルカム)、`core/util.ts`(`errorMessage` / `formatBytes` / `knowledgeQuery` / `copyText`)
- `shared/markdown.component.ts`、`shared/icon.component.ts`、Angular Router

### Revalidation Triggers
- SSE イベント(`user_message` / `progress` / `route` / `assistant_message` / `error`)の形、`Message`(`routes` / `clarify`)/ `ChatSession` / `ModelChoices` / `AppConfig.systems` の型の変更
- `DESIGN.md` 9.13 / 9.14 の部品の変更
- ナレッジ画面の URL 形式の変更(根拠・原本リンク)

## Architecture
- 単一のページコンポーネント。状態は signal(`sessions`、`currentId`、`messages`、`pendingFiles`、`busy`、`uploading`、`progress`、`error`、
  `editingId`、`modelChoices`、`draftModel`、`copied`、`pendingAgents`、`announce`)と computed(`selectedModel`、`otherModels`、`currentTitle`、`answeredOptions`)
- 送信待ち(要件 14)は ChatPage の signal `queue: { sessionId: string | null; items: string[]; stopped: boolean }`(永続化しない)。
  `send()` は、生成中なら入力(空でなく 5 件未満)を `queue.items` に加えて入力欄を空にする。生成中でなければ質問を送る(`submit`)。
  `submit` が成功(エラー・失敗なし)で終わるたびに、同じセッションを表示していれば先頭の項目を取り出して続けて送り、なくなるまで繰り返す(再帰せずループ)。
  エラーの回答を受けた(`onEvent` が `assistant_message` の `status === 'error'` を見る)・送れなかった・表示中のセッションが違うときは `stopped` にして残りを残す。
  表示は `queue.sessionId` が表示中のセッションと同じときだけ(別のセッションでは隠し、戻ると出る)。再読み込み・ログアウトで消える(サーバには保存しない)
- 経路と確認は表示専用の子コンポーネントに分ける(入力のみ、状態は持たない。確認の選択は出力で親に返す)
- `/chat` と `/chat/:id` は同じルート(`chatMatcher`)でコンポーネントを再利用し、`paramMap` でセッションを切り替える
- 送信時に作ったセッションへの URL 遷移では履歴を再読込しない(`skipLoadFor`)
- 生成中のセッション(`streamingId`)と表示中のセッションが違うとき(生成中に上部の「チャット」やブラウザの戻るで移ったとき)は、
  SSE のメッセージ・進捗・経路を画面に入れず、一覧の更新だけ行う。戻ったときは履歴を取り直し、同じ ID のメッセージは重ねない
- 質問が受け付けられる(`user_message` を受け取る)前に送信が失敗したら、入力と添付を戻して送り直せるようにする
- セッションを切り替えるたびに進捗の表示を消す。別の画面で生成中(`busy`)なら、終わるまで間隔(既定 3 秒)をあけて履歴を取り直し、終わったら進捗を消す。
  切替・画面を離れたときは確認を止める
- 質問の送信は `fetch` のため HttpClient のインターセプタを通らない。401 は `ChatService.ask` でログイン状態を消してログイン画面へ戻す

```mermaid
stateDiagram-v2
  [*] --> 新規チャット
  新規チャット --> 生成中: 送信(セッション作成 → ask)
  セッション表示 --> 生成中: 送信(ask)
  生成中 --> 生成中: route(途中の経路を表示)
  生成中 --> セッション表示: assistant_message / error
  生成中 --> 確認待ち: assistant_message(clarify 付き)
  確認待ち --> 生成中: 選択肢を押す / 自由に送信
  セッション表示 --> 新規チャット: 新しいチャット / 表示中を削除
  セッション表示 --> セッション表示: 別セッションを選択
```

## File Structure Plan
```
frontend/src/app/pages/chat/
├── chat.page.ts        # 状態と操作(ChatPage)
├── chat.page.html      # サイドバー・メッセージ・入力欄・モデル選択
├── chat.page.spec.ts
├── route-trail.component.ts       # 経路の表示(新規、要件 7)
├── clarify-card.component.ts      # 確認の表示と選択(新規、要件 8)
└── chat-parts.spec.ts             # 上記 2 つの単体テスト(新規)
```

### サイドバーの開閉(要件 15)
- 画面イメージ案: `mockups/sidebar-toggle.html`
- **共通の部品**: `core/sidebar-state.ts` に `createSidebarState(key)` を置く。`localStorage` の `knowledge-compass.sidebar.<key>`(`open` / `closed`)を読んで `open = signal(true)` を作り、`toggle()` で反転して保存する。`localStorage` が使えない(例外)・値が不正なときは開いた状態にし、保存の失敗は無視する(開閉はその画面の中では動く)。チャット画面は `chat`、ナレッジ画面は `knowledge` のキーで、状態は別々に保つ(15.5)
- **開閉のボタン**(15.1〜15.3): 既存の「新しいチャット」を `.sidebar-head`(flex)に入れて右に `<button class="icon sidebar-toggle">`(アイコン `panel-left-close`、`title`・`aria-label`「サイドバーを閉じる」、`aria-expanded="true"`、testid `sidebar-close`)を置く。閉じたときの帯 `.sidebar-rail` には開くボタン(アイコン `panel-left-open`、「サイドバーを開く」、`aria-expanded="false"`、testid `sidebar-open`)だけを置く
- **状態を保つ**(15.3): サイドバーの中身を `<div class="sidebar-body" [hidden]="!open()">` に入れ、閉じても DOM から外さず `hidden` にする。質問履歴の検索(`HistorySearchComponent`)の入力・結果・一覧のスクロール位置は、そのまま残る。`aside` に `.collapsed` を付け、幅を 48px にして `overflow: hidden` にする
- **フォーカス**(15.4): `toggle()` の後、描画が終わってからもう一方のボタン(`viewChild`)にフォーカスを移す(`afterNextRender`)
- **アニメーション**(15.6): 幅の `transition` を付けない
- **アイコン**: `IconComponent` に `panel-left-close`・`panel-left-open`(lucide)を加える

## Requirements Traceability
| Req | Summary | Components |
|---|---|---|
| 1.1 | 一覧と新しいチャット | ChatPage(sessions, loadSessions) |
| 1.2 | 最初の送信・添付でセッション作成 | ChatPage.ensureSession / newChat |
| 1.3, 1.4 | 選択と URL | ChatPage.select / paramMap 購読 |
| 1.5 | 自動タイトルの反映 | ChatPage.onEvent(assistant_message 後の一覧更新) |
| 1.6 | 名前の変更 | ChatPage.startRename / commitRename |
| 1.7 | 削除 | ChatPage.remove |
| 1.8 | 生成中は切替不可 | ChatPage.select / newChat(busy) |
| 1.9 | 取得失敗 | ChatPage(error) |
| 2.1 | 送信と表示、Enter / Shift+Enter / IME | ChatPage.send / onKeydown / onEvent |
| 2.2 | 進捗・順番待ち、入力無効 | ChatPage(progress, busy) |
| 2.3 | 送信しない条件 | ChatPage.send |
| 2.4, 2.5 | 遮断・エラー表示 | chat.page.html(status-label) |
| 2.6 | 最新へスクロール | ChatPage.scrollToBottom(effect) |
| 2.7 | ウェルカム・案内できるシステム | chat.page.html(welcome、`auth.config().systems` のチップ) |
| 2.8 | 質問の日時 | chat.page.html(`<time>`、testid `message-time`)、`formatDateTime`(core/util) |
| 9.1 | 生成中の思考の過程 | ChatPage(`liveThoughts`、`onEvent` の `thought`)、ThoughtListComponent |
| 9.2 | 回答の思考の過程(折りたたみ) | chat.page.html(`<details class="thoughts">`、testid `thoughts`)、ThoughtListComponent |
| 9.3 | 思考とコマンドの表示 | ThoughtListComponent(補間・`<code>`・アイコン `brain` / `terminal`) |
| 10.1 | 対象システム選択欄 | chat.page.html(testid `system-select`)、ChatPage(`systems`、`selectedSystem`) |
| 10.2、10.3 | 新規・既存での指定 | ChatPage.changeSystem、ChatService(core)`create(model, system)`・`setSystem` |
| 10.4、10.5 | 生成中の無効・外されたシステム | chat.page.html(`[disabled]="busy()"`)、ChatPage.selectedSystem |
| 10.6 | 質問の対象システム | chat.page.html(testid `question-system`) |
| 10.7 | ウェルカムのシステムで選ぶ | chat.page.html(`welcome-system-chip` を `<button>` に) |
| 11.1、11.4 | ピン留めのボタンと印 | chat.page.html(testid `pin-session`・`pin-mark`、アイコン `pin` / `pin-off`) |
| 11.2、11.3、11.5 | 欄の分け方と並び | ChatPage(`pinnedSessions`・`recentSessions`)、togglePin |
| 11.6、11.7 | 失敗・生成中 | ChatPage.togglePin |
| 13.1〜13.9 | 質問履歴の検索 | HistorySearchComponent(検索欄・結果・強調)、ChatPage(`openHit`・`focusMessageId`・結果の表示中の一覧の切替)、ChatService(core)`searchHistory`、`splitRanges`(core/util へ移す) |
| 14.1〜14.3 | 送信待ちに加える・順に送る | ChatPage(`queue`・`enqueue`・`drainQueue`)、chat.page.html(送信ボタンの切替、`send-queue`) |
| 15.1〜15.6 | サイドバーの開閉 | ChatPage(`sidebarOpen`・`toggleSidebar`)、`core/sidebar-state.ts`、chat.page.html(`sidebar-close`・`sidebar-open`・`.sidebar-body`)、IconComponent(`panel-left-close`・`panel-left-open`)、styles.css(`.sidebar-head`・`.sidebar.collapsed`・`.sidebar-rail`) |
| 14.4 | エラー・送れなかったときの停止と再開 | ChatPage.onEvent(エラーの回答で `queue.stopped`)、`resumeQueue` |
| 14.5 | 取り消し(空の入力欄に戻す) | ChatPage.cancelQueued |
| 14.6 | セッションごとの扱い | ChatPage(`queueVisible`、`drainQueue` がセッション不一致で止める) |
| 14.7, 14.8 | 保持・テキスト表示・読み上げ | ChatPage(状態は signal のみ・永続化しない)、`announce` |
| 12.1〜12.7 | 回答へのフィードバック | FeedbackBarComponent(評価のボタン・メモ欄・保存済みのメモ)、ChatService(core)`setFeedback`・`deleteFeedback` |
| 9.4 | コピーに含めない | ChatPage.copyMessage(本文だけ。変更なし) |
| 2.10 | ↑↓ で過去の質問を入力欄に出す | ChatPage.onKeydown / browseHistory(`historyIndex`・`historyText`。セッションの切替で戻す) |
| 2.9 | 回答にかかった時間 | chat.page.html(answer-footer、testid `answer-duration`)、`formatDuration`(core/util) |
| 3.1〜3.4 | 回答のコピー | ChatPage.copyMessage(`copied`), copyText |
| 4.1〜4.3 | 添付・アップロード中・拒否 | ChatPage.onFiles / removePending(uploading, error) |
| 4.4 | ファイルリンク・期限切れ | chat.page.html(file-list) |
| 5.1, 5.2 | 根拠一覧・原本(種類の表示) | chat.page.html(citations, knowledgeQuery), originalKind |
| 6.1〜6.7 | モデル選択 | ChatPage(modelChoices, selectedModel, otherModels, changeModel, loadModels) |
| 7.1, 7.2 | 経路の行・選んだ理由の開閉 | RouteTrailComponent(`<details>` / `<summary>`) |
| 7.3 | 生成中の途中の経路と「見極め中」 | ChatPage.onEvent(`route` → pendingAgents), RouteTrailComponent(pending) |
| 7.4 | 経路がない回答では出さない | chat.page.html(`m.routes?.length`) |
| 7.5 | 読み上げ | ChatPage(announce)+ `aria-live="polite"` の領域 |
| 7.6 | 順序付きリスト・区切りを読まない | RouteTrailComponent(`<ol aria-label="選んだ経路">`、区切りは `aria-hidden`) |
| 8.1 | 確認の表示 | ClarifyCardComponent |
| 8.2 | 選択肢を送信・読み取り専用と印 | ChatPage.chooseOption, answeredOptions, ClarifyCardComponent(answered) |
| 8.3 | 自由な質問も受け付ける | ChatPage.send(確認中も入力欄は有効) |
| 8.4 | 生成中は押せない | ClarifyCardComponent(disabled = busy) |
| 8.5 | 同じ重さで表示 | ClarifyCardComponent(すべて `clarify-option`、主ボタンを使わない) |

## Components and Interfaces
```typescript
class ChatPage {
  newChat(): void; select(id: string): Promise<void>;
  startRename(s: ChatSession): void; commitRename(s: ChatSession): Promise<void>; remove(s: ChatSession): Promise<void>;
  send(): Promise<void>;                              // 生成中は入力を送信待ちに加える(enqueue)。そうでなければ送り、回答後に送信待ちを順に送る
  cancelQueued(index: number): void; resumeQueue(): Promise<void>;  // 送信待ちの取り消し・「続きを送る」
  onKeydown(ev: KeyboardEvent): void; onEvent(e: ChatEvent): void;
  onFiles(ev: Event): Promise<void>; removePending(f: FileInfo): void;
  changeModel(value: string): Promise<void>;          // '' は既定のモデル
  togglePin(s: ChatSession): Promise<void>;           // PATCH {pinned}。成功したら一覧を読み直す
  openHit(sessionId: string, messageId: number | null): Promise<void>;  // 検索結果から開く。messageId があればその質問へスクロールして強調
  readonly searching: WritableSignal<boolean>;        // 検索欄に語がある間は一覧の代わりに結果を出す
  readonly pinnedSessions: Signal<ChatSession[]>;     // pinnedAt の新しい順
  readonly recentSessions: Signal<ChatSession[]>;     // ピン留めなし。sessions の順(質問の送信で先頭へ移る)
  changeSystem(value: string): Promise<void>;         // '' は自動(指定なし)
  readonly draftSystem: Signal<string | null>;        // 新規チャットで選んだ対象システム
  readonly selectedSystem: Signal<string>;            // 表示する選択('' は自動。外されたシステムも '')
  copyMessage(m: Message): Promise<void>;             // copied を 2 秒表示
  chooseOption(option: string): Promise<void>;        // input に入れて send()
  readonly pendingAgents: Signal<string[]>;           // 生成中に route で受け取ったエージェント(送信ごとに空にする)
  readonly announce: Signal<string>;                  // 読み上げの文言(route / 経路付き回答 / 確認の受信時)
  readonly answeredOptions: Signal<Map<number, string>>; // 確認のメッセージ ID → 直後の利用者の質問が選択肢と一致したらその文言
  readonly liveThoughts: Signal<ThoughtStep[]>;       // 生成中に thought で受け取ったもの(送信ごと・回答の受信で空にする)
}

@Component({ selector: 'app-thought-list' })
class ThoughtListComponent {
  steps: InputSignal<ThoughtStep[]>;     // 受け取った順
}

@Component({ selector: 'app-route-trail' })
class RouteTrailComponent {
  routes: InputSignal<RouteStep[]>;      // 確定した経路(最大 3)
  pending: InputSignal<string[]>;        // 生成中のエージェント。routes が空のときだけ使う
}

@Component({ selector: 'app-clarify-card' })
class ClarifyCardComponent {
  clarify: InputSignal<Clarify>;
  answered: InputSignal<string | null>;  // 選ばれた選択肢。null なら未回答
  disabled: InputSignal<boolean>;
  choose: OutputEmitterRef<string>;
}
```
- 経路の行: 目印(8px の角丸四角)→ システム › 環境 › エージェント。環境がない段は省く。エージェントのチップだけ `route-step-agent`(DESIGN.md 9.13)
- 生成中の表示: 確定前は「見極め中」の破線の段を先頭に置き、受け取ったエージェントを末尾に表示する。`assistant_message` で確定した `routes` に置き換える
- 読み上げの文言: 経路は「system1・本番・運用手順を選びました」、確認は「確認があります: <問い>」。同じ文言の連続を避けるため、毎回いったん空にしてから入れる
- 確認のメッセージでは回答の本文を出さず、カードだけを出す(コピーは問いと理由を写す)
- 選択肢の文言は補間で表示し、HTML として解釈しない
- **質問の日時**(2.8): 質問の吹き出しの下に `<time [attr.datetime]="m.createdAt" data-testid="message-time">` で `formatDateTime(m.createdAt)`(端末の時刻、`YYYY/MM/DD HH:mm`、ゼロ埋め)を出す。秒までの日時は `title` に入れる。読めない日時は何も出さない
- **回答にかかった時間**(2.9): 回答の `answer-footer` のモデル名の隣に「回答時間 <formatDuration(m.durationMs)>」(testid `answer-duration`)を出す。`durationMs` が null なら出さない
  - `formatDuration(ms)`: 60 秒未満は小数 1 桁の秒(`0.4 秒`、`12.3 秒`。59.95 秒以上は 1 分として扱う)、60 秒以上は `1 分 05 秒`(秒は四捨五入、2 桁)。負の値は 0 とする
- 見た目は既存のモデル名(`model-label`)と同じ控えめな文字(`--muted`、小さい文字)にそろえる
- **思考の過程**(要件 9):
  - 生成中(9.1): 進捗の下に `ThoughtListComponent`(testid `live-thoughts`)で `liveThoughts` を出す。生成中の質問のセッション(`liveSession`)を表示しているときだけ出す。生成中に別のセッションへ移っても集め続け(消さない)、戻ると離れていた間の分も含めて出す。回答の受信(表示していなくても)と送信の終了で空にする。高さを抑え(最大 12rem)、内側でスクロールし、追加のたびに末尾までスクロールする。進捗と同じく `role="status"` の外に置き、読み上げは進捗の文言だけにする(1 件ずつ読み上げると煩わしいため)
  - 回答(9.2): 経路の上に `<details class="thoughts" data-testid="thoughts">`。`<summary>` は「思考の過程(N 件)」。既定は閉じた状態。開くと `ThoughtListComponent`
  - 1 件の表示(9.3): `reasoning` はアイコン `brain` と本文(`white-space: pre-wrap` の補間)、`command` はアイコン `terminal` と `<code>` の本文。アイコンは読み上げず(`aria-hidden`)、読み上げ用の文言(`sr-only` の「考え」「実行」)と `title`(「考え」「実行したコマンド」)を付ける。Markdown の部品は使わない
  - コピー(9.4): `copyMessage` は従来どおり `m.content`(と確認の問い)だけを写す

- **対象システムの指定**(要件 10):
  - 選択欄(10.1): モデル選択欄の隣に「対象システム」の `<select>`(`aria-label="対象システム"`)。選択肢は「自動(質問から判断)」(値 '')と `auth.config().systems`(登録順)。システムが 0 件なら出さない
  - 選ぶ(10.2、10.3): モデルと同じ流れ。新規チャットでは `draftSystem` に持ち、セッション作成で送る。既存のセッションでは `PATCH` で保存し、成功したら一覧のセッションを差し替える。失敗したらエラーを出し、選択を元に戻す(`selectedSystem` はセッションの値から作るため、差し替えなければ戻る)
  - 生成中は無効(10.4)。セッションの値が `systems` にないときは ''(自動)を表示する(10.5)
  - 質問の対象(10.6): 質問の吹き出しの日時の隣に、`m.system` があればチップ(testid `question-system`、`title="対象システム"`)で名前を出す
  - ウェルカム(10.7): 「案内できるシステム」のチップを `<button type="button">` にし、押すと `changeSystem(名前)`。選ばれているものに `aria-pressed="true"` を付ける。生成中は押せない
  - コピー(要件 3)は従来どおり本文だけを写す

- **セッションのピン留め**(要件 11):
  - 欄(11.3): `pinnedSessions` が空なら従来どおり 1 つのリスト。空でなければ、見出し「ピン留め」「最近」(`aria-labelledby` でリストに名前を付ける)と 2 つのリストに分ける。「最近」が空なら「最近」の欄は出さない
  - 並び(11.2、11.5): `pinnedSessions` は `pinnedAt` の新しい順、`recentSessions` は `sessions` の順(質問の送信で先頭へ移る従来の動き)。ピン留めしたセッションで質問を送っても `pinnedAt` は変わらないため、「ピン留め」の欄の位置は変わらない。ピン留め・解除に成功したら一覧を読み直し、サーバの順(更新日時の順の位置)に合わせる
  - ボタン(11.1): 名前の変更の前に `<button class="icon">`(アイコン `pin`、ピン留め済みは `pin-off`。`aria-label` と `title` は「ピン留め」/「ピン留めを外す」)。印(11.4): ピン留めしたセッションの名前の前に小さな `pin` アイコン(`aria-hidden`。読み上げは欄の見出しで分かる)
  - 失敗(11.6): エラーを出し、一覧は変えない。生成中(11.7): ボタンは無効にしない
  - アイコン: lucide の `Pin`・`PinOff` を `IconComponent` に加える

- **回答へのフィードバック**(要件 12):
  - `FeedbackBarComponent`(`app-feedback-bar`。入力 `sessionId`・`message`、出力 `changed(Feedback | null)`): 回答のコピーの隣(`answer-actions` の中)に、アイコン `thumbs-up` / `thumbs-down` のボタン(`aria-label`・`title` は「役に立った」「役に立たなかった」、`aria-pressed`)。遮断・エラーの回答と生成中の回答には出さない(12.1)
  - 押す(12.2): 楽観的に選択状態にして `PUT`(今のメモを保つ)。選択中を押したら `DELETE`。失敗したら元に戻してエラーを出す(12.6)。成功したら `changed` で親のメッセージの `feedback` を差し替える
  - メモ(12.3、12.4): 評価を保存した直後に、ラベル付きの `<textarea>`(2,000 文字まで)と「保存」「閉じる」を開く。ラベルは評価で変える(「どう調べるとよかったか(任意)」/「メモ(任意)」)。「役に立たなかった」の例(placeholder): 「例: system2 の運用手順書も見てほしかった。『夜間バッチ』は『日次処理』とも書かれている」。保存したメモは回答の下に「メモ: …」(テキスト)と「編集」で出す
  - 共有の表示(12.5): メモ欄の下に「フィードバックは改善のため、質問・思考の過程・回答とともに管理者に共有されます(会話を削除しても残ります)」
  - 読み込み(12.7): `GET /api/sessions/:id/messages` の `feedback` から表示する

- **質問履歴の検索**(要件 13):
  - `HistorySearchComponent`(`app-history-search`。入力 `disabled`(生成中)、出力 `active(boolean)`・`openSession(id)`・`openMessage({sessionId, messageId})`): サイドバーの「新しいチャット」の下に置く。`active` が真の間、ChatPage はセッション一覧の欄を出さず、このコンポーネントの結果だけを出す(13.2、13.6)
  - 検索欄(13.1): `<input type="search">`(ラベル「質問履歴を検索」は `aria-label` と placeholder、アイコン `search`)、検索語があればクリアのボタン(`aria-label`「検索をクリア」、アイコン `x`)
  - 検索(13.2): 入力から 300 ミリ秒止まったら `GET /api/sessions/search`。Enter ですぐ送る。要求ごとに連番を振り、最新の連番の応答だけを表示する(遅れて返った前の結果で上書きしない)。前後の空白を除いて空なら検索せず一覧に戻す(13.6)
  - 結果(13.3、13.4): 見出し「検索結果(N 件)」(N はセッションの数)。セッションごとに、名前のボタン(`titleRanges` を `<mark>`)と、一致した質問のボタンのリスト(周辺の本文を `ranges` で `<mark>`、切った側に「…」、送った日時は `formatDateTime`)。`matchCount` が 3 を超えたら「ほか N 件」。0 件は「一致する質問はありません」、`truncated` は「新しい 30 件を表示しています」
  - 開く(13.5): 質問を選んだら `openMessage`。ChatPage は `focusMessageId` を立ててから `/chat/<id>` へ移る(同じセッションならそのまま)。メッセージの読み込み後、`data-message-id` の要素を `scrollIntoView({ block: 'center' })` し、2 秒間 `message-focus` の枠で強調する(2 秒は質問を見つけてスクロールしてから数え、読み込みが遅くても移る先を忘れない)。強調の対象がある間は末尾へのスクロールをしない。名前を選んだら `select(id)` と同じ
  - 生成中(13.7): 結果のボタンを無効にする(`disabled` 入力)。検索欄は有効のまま
  - 失敗(13.8): 結果の位置にエラーを出し(`role="alert"`)、検索欄の語は残す
  - 表示(13.9): 本文と名前は補間(`{{ }}`)で出し、`innerHTML` を使わない。`splitRanges` はナレッジの検索と共通にするため `core/util.ts` へ移す
  - 見た目: 結果はセッション一覧と同じ幅・余白。名前は `--text-sm` の太字、質問は `--text-sm`・`--muted` の 2 行まで(はみ出しは省略)、`<mark>` はナレッジの検索と同じ色。DESIGN.md のサイドバーの節に追記する
  - アイコン: lucide の `Search`(既存でなければ)・`X` を `IconComponent` に加える

## Testing Strategy
- Unit(`chat.page.spec.ts`): 生成中の追加(空・6 件目は加えない・入力欄が空になる)、回答の後に順に送ってなくなったら止まる、エラーの回答・送れなかったときの停止と「続きを送る」、取り消し(入力欄が空なら本文を戻す)、別のセッションへ移ると送らず隠し戻ると出る、HTML として解釈しない、読み上げ(14.1〜14.8)
- E2E(`chat.spec.ts`): 遅延する質問の生成中に 2 件を積んで一覧に出し、取り消し、回答の後に残りが順に送られる(14.1〜14.3、14.5)
- Unit(`chat-parts.spec.ts`): HistorySearchComponent の入力の待ち・Enter・連番(古い応答を捨てる)・空で戻る・Esc とクリア・結果の名前と質問の強調・「…」・「ほか N 件」・0 件・打ち切り・失敗で語を残す・生成中の無効・HTML として解釈しない(13.1〜13.4、13.6〜13.9)
- Unit(`chat.page.spec.ts`): 検索中は一覧の代わりに結果を出す、質問を選ぶとセッションを開いてその質問へスクロールして強調し末尾へスクロールしない、同じセッションの別の質問へ移る、名前を選ぶと通常どおり開く(13.2、13.5、13.6)
- Unit(`chat.page.spec.ts`): 一覧・選択・失敗表示、新規・送信中の無効、改名・削除、添付、Enter / IME、SSE の反映、遮断 / エラー表示、
  送信しない条件、スクロール、モデル選択と失敗、回答のコピー(1.1〜6.7)、`route` イベントと途中の経路、読み上げの文言、確認の選択と自由入力、
  回答済みの判定(2.7、7.3〜7.5、8.2〜8.4)、質問の日時・回答にかかった時間の表示と、時間のない回答で出さないこと(2.8、2.9)
- Unit(`util.spec.ts`): `formatDateTime`・`formatDuration` の境界(ゼロ埋め、読めない日時、0・59.94・59.95・60・3600 秒、負の値)
- Unit(`chat.page.spec.ts`): `thought` イベントで生成中の一覧に加わり、送信・回答の受信で消えること、回答の折りたたみと件数、思考の過程のない回答に出さないこと、コピーに含めないこと(9.1、9.2、9.4)
- Unit(`chat-parts.spec.ts`): FeedbackBarComponent の表示条件・押す・取り消す・失敗で戻す・メモ欄のラベル・保存・編集・共有の表示(12.1〜12.7)
- Unit(`chat.page.spec.ts`): ピン留めの欄と見出し・並び・印・押して移る・外して戻る・質問の送信で位置を保つ・失敗でエラー(11.1〜11.7)
- Unit(`chat.page.spec.ts`): 対象システム選択欄の表示・0 件で出さない・新規と既存での指定・失敗で元に戻す・外されたシステムは自動・生成中は無効・質問のチップ・ウェルカムのチップで選ぶ(10.1〜10.7)
- Unit(`chat-parts.spec.ts`): ThoughtListComponent のアイコンと読み上げ用の文言・コマンドの等幅・HTML として解釈しないこと(9.3)。経路の段・環境なし・理由の開閉・見極め中・区切りの `aria-hidden`、確認の選択肢・回答済み・無効(7.1、7.2、7.6、8.1、8.5)
- E2E: `chat.spec.ts`(1.x、2.x)、`guardrail.spec.ts`(2.4)、`files.spec.ts`(4.x)、`knowledge.spec.ts`(5.x)、`models.spec.ts`(6.x、2.2 の順番待ち)、
  `rendering.spec.ts`(3.x)、`routes.spec.ts`(新規。MockRunner の経路と確認で 7.x、8.x、2.7)、`chat.spec.ts` に 2.8・2.9(送信後と再読み込み後に日時と回答時間が出る)、9.x(MockRunner の思考の過程が生成中に出て、回答で折りたたまれ、再読み込み後も開ける)
- Unit(`chat.page.spec.ts`・`sidebar-state.spec.ts`): 閉じる・開く(ボタンの出し分け・`aria-expanded`・フォーカスの移動)、閉じても検索の入力が残る、保存した状態の復元(`localStorage` が使えない・不正な値は開く)(15.1〜15.5)
- E2E(`chat.spec.ts`): 閉じると帯になって会話の欄が広がり、開くと検索の入力が残っている、再読み込みしても閉じたまま(15.2、15.3、15.5)

## 回答の生成の中止(要件 19)

- API: `POST /api/sessions/:id/stop` に `{ messageId }`(止める質問)を送る(本人のセッションだけ)。その質問を生成中でなければ何もしない。`ChatService` がセッションごとの `AbortController` を持ち、中止する。生成中でなければ何もせず 204
- SSE の接続は切らない。中止したときは、エラーではなく「回答の生成を中止しました」の `assistant_message` を保存して送る(`status='ok'`、`messages.stopped` を 1(AI に渡す履歴には、この回答もその質問も含めない)、思考の過程と調べたナレッジを残し、`answerStats` には入れない)
- ブラウザの切断による中止は今までどおり
- 画面: ボタンは 1 つ。`busy()` か「別の画面で生成中」で入力欄が空なら「中止」(■、`type="button"`)、入力があれば「送信待ちに追加」(+)。別の画面で生成中のときに入力があれば、送信は押せない。中止した回答があれば、送信待ちは `stopped` にする
- モック: `.kiro/specs/chat-view/mockups/stop-answer.html`
