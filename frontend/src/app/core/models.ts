export type Role = 'admin' | 'user';

export interface User {
  id: number;
  username: string;
  displayName: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export interface AppConfig {
  title: string;
  welcomeMessage: string;
  maxUploadMb: number;
  allowedExtensions: string[];
  /** 案内できるシステム(ログイン済みのときだけ返る) */
  systems?: string[];
  /** 登録されたナレッジ(ログイン済みのときだけ返る) */
  knowledge?: KnowledgeConfig;
}

/** 登録されたナレッジの名前(登録順)。ナレッジパスの先頭はナレッジの名前になる */
export interface KnowledgeConfig {
  names: string[];
}

export interface ChatSession {
  id: string;
  title: string;
  /** 選択したモデル(null は既定のモデル) */
  model: string | null;
  /** 指定した対象システム(null は指定なし) */
  system: string | null;
  /** ピン留めした日時(null はピン留めなし) */
  pinnedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 質問履歴の検索で一致した質問 */
export interface HistoryMatch {
  messageId: number;
  createdAt: string;
  /** 一致箇所の周辺の本文(改行を空白にした 1 行) */
  text: string;
  /** 先頭・末尾を切ったか */
  before: boolean;
  after: boolean;
  ranges: SearchRange[];
}

/** 質問履歴の検索の結果(セッションごと) */
export interface HistoryResult {
  session: ChatSession;
  /** セッション名の中の一致位置(名前が一致しなければ空) */
  titleRanges: SearchRange[];
  /** 一致した質問の件数 */
  matchCount: number;
  /** 一致した質問(新しい順に 3 件まで) */
  matches: HistoryMatch[];
}

export interface HistorySearchResult {
  results: HistoryResult[];
  /** 30 件で打ち切ったか */
  truncated: boolean;
}

export interface FileInfo {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'upload' | 'output';
  messageId: number | null;
  expiresAt: string;
  expired: boolean;
  url: string;
}

export interface Citation {
  path: string;
  /** 原本(Excel・PDF など)のパス */
  original?: string;
  /** 原本 Excel のシート(1 始まりの番号またはシート名。原本が Excel のときだけ) */
  originalSheet?: string;
}

/** 回答で選んだ経路(システム › 環境 › エージェント) */
export interface RouteStep {
  system: string;
  environment?: string;
  agent: string;
  reason?: string;
}

/** 対象を決めきれないときの問い返し */
export interface Clarify {
  question: string;
  reason?: string;
  options: string[];
}

/** 思考の過程の 1 件(AI の思考の要約、または AI が実行したコマンド) */
export interface ThoughtStep {
  kind: 'reasoning' | 'command';
  text: string;
  /** どの調査のものか(ナレッジの名前か「まとめ」。実行が 1 つのときはなし) */
  knowledge?: string;
}

export type ResearchState = 'waiting' | 'running' | 'done' | 'failed';

/** 生成中の、ナレッジごとの調査の状態 */
export interface ResearchStatus {
  knowledge: string;
  state: ResearchState;
  added?: boolean;
  /** 最新の進捗 */
  text: string;
}

export interface KnowledgeSelection {
  names: string[];
  /** 対象システムの紐付け・AI の選択・すべて */
  source: 'system' | 'ai' | 'all';
  reason: string;
  /** 追加で調べたナレッジ(`names` にも含む) */
  added?: string[];
  /** 調べられなかったナレッジ */
  failed?: string[];
}

/** ナレッジのプロンプト(入力欄の先頭の `/` で呼び出す) */
export interface PromptInfo {
  command: string;
  name: string;
  knowledge: string;
  description: string;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  status: 'ok' | 'blocked' | 'error';
  citations: Citation[];
  /** 回答に使ったモデル */
  model: string | null;
  /** 選んだ経路(経路がない回答では省略) */
  routes?: RouteStep[];
  /** 問い返し(確認のメッセージのみ) */
  clarify?: Clarify;
  /** 質問を受け付けてから回答を保存するまでの時間(ミリ秒)。質問のメッセージと、記録前の回答は null */
  durationMs: number | null;
  /** 思考の過程(ある回答のみ) */
  thoughts?: ThoughtStep[];
  /** 対象システム(指定した質問のみ) */
  system?: string;
  /** 回答で調べたナレッジ(ナレッジが複数ある回答のみ) */
  knowledge?: KnowledgeSelection;
  /** 利用者が生成を中止した回答 */
  stopped?: boolean;
  /** 自分のフィードバック(ある回答のみ) */
  feedback?: Feedback;
  createdAt: string;
  files: FileInfo[];
}

export type ChatEvent =
  | { type: 'user_message'; message: Message; session: { id: string; title: string } }
  | { type: 'progress'; text: string; knowledge?: string }
  | { type: 'research'; knowledge: string; state: ResearchState; added?: boolean }
  | { type: 'route'; agent: string }
  | { type: 'thought'; step: ThoughtStep }
  | { type: 'assistant_message'; message: Message }
  | { type: 'done' };

export type KnowledgeKind = 'markdown' | 'text' | 'html' | 'image' | 'excel' | 'word' | 'powerpoint' | 'pdf' | 'other';
export type KnowledgeRoot = 'knowledge' | 'originals';

/** テキストファイルの表示形式 */
export type TextFormat = 'plain' | 'c' | 'makefile' | 'typescript' | 'yaml' | 'json' | 'sql' | 'xml' | 'shell' | 'powershell' | 'batch' | 'csv' | 'tsv';
export type RuleFormat = TextFormat | 'markdown' | 'html';

/** 表示形式の規則(上から評価し、最初の一致を使う) */
export interface FormatRule {
  type: 'ext' | 'name' | 'dir';
  value: string;
  format: RuleFormat;
}

export interface TreeEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  kind?: KnowledgeKind;
  /** kind が text のときの表示形式 */
  format?: TextFormat;
  size?: number;
}

/** 結合範囲(表示範囲内の 0 始まり) */
export interface MergeRange {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

export type BorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
export type BorderSide = 'top' | 'right' | 'bottom' | 'left';

/** セルの基本書式。色は '#rrggbb' */
export interface CellStyle {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  color?: string;
  background?: string;
  hAlign?: 'left' | 'center' | 'right' | 'justify';
  vAlign?: 'top' | 'middle' | 'bottom';
  wrap?: true;
  /** 文字の大きさ(pt)。既定の 11pt のときは持たない */
  size?: number;
  /** 横位置が「選択範囲内で中央」 */
  across?: true;
  border?: Partial<Record<BorderSide, { style: BorderStyle; color?: string }>>;
}

/** セルの中の文字の 1 区切りと、その書式 */
export interface CellRun {
  text: string;
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  color?: string;
  size?: number;
}

/** 条件付き書式のデータバーとアイコン */
export interface CellMark {
  bar?: { ratio: number; color: string };
  icon?: { char: string; color: string };
  hideValue?: true;
}

export interface SheetParagraph {
  align: 'left' | 'center' | 'right';
  runs: Array<{ text: string; bold?: true; italic?: true; size?: number; color?: string }>;
}

/** 描く命令。座標は図形の枠に対する比率 */
export type PathSegment = ['M' | 'L', number, number] | ['Q', number, number, number, number] | ['C', number, number, number, number, number, number] | ['Z'];

/** シートの図形。位置は表の左上(見出しを除く)からのピクセル */
export interface SheetShape {
  kind:
    | 'rect'
    | 'roundRect'
    | 'ellipse'
    | 'line'
    | 'diamond'
    | 'triangle'
    | 'rightArrow'
    | 'leftArrow'
    | 'upArrow'
    | 'downArrow'
    | 'chevron'
    | 'homePlate'
    | 'chart'
    | 'preset'
    | 'freeform'
    | 'unsupported';
  left: number;
  top: number;
  width: number;
  height: number;
  fill?: string;
  line?: string;
  lineWidth?: number;
  dashed?: true;
  flipH?: true;
  flipV?: true;
  headArrow?: true;
  tailArrow?: true;
  rotation?: number;
  label?: string;
  vAlign?: 'top' | 'middle' | 'bottom';
  paragraphs?: SheetParagraph[];
  preset?: string;
  adj?: Record<string, number>;
  paths?: Array<{ segments: PathSegment[]; noFill?: true; noStroke?: true }>;
  /** kind が 'chart' のときのグラフ */
  chart?: ChartView;
}

export interface ChartSeries {
  type: 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'bubble' | 'radar';
  name: string;
  color: string;
  colors?: string[];
  varied?: true;
  values: Array<number | null>;
  x?: Array<number | null>;
  sizes?: Array<number | null>;
  axis: 0 | 1;
  stack?: 'stacked' | 'percent';
  markers?: true;
  noLine?: true;
  smooth?: true;
  filled?: true;
  labels?: Array<string | null>;
  trends?: Array<{ points: Array<[number, number]>; label?: string; color: string; dashed?: true }>;
  errorBars?: Array<{ dir: 'x' | 'y'; color: string; noCap?: true; ranges: Array<[number, number] | null> }>;
}

export interface ChartAxis {
  min: number;
  max: number;
  ticks: Array<{ value: number; label: string }>;
  title?: string;
  hidden?: true;
  reverse?: true;
  grid?: true;
  log?: true;
}

export interface ChartView {
  title?: string;
  horizontal?: true;
  categories: string[];
  categoryTitle?: string;
  categoryReverse?: true;
  axes: ChartAxis[];
  xAxis?: ChartAxis;
  series: ChartSeries[];
  legend?: 'r' | 'l' | 't' | 'b';
  gap: number;
  overlap: number;
  hole?: number;
  truncated?: true;
}

/** シートの画像。位置と大きさは表の左上(見出しを除く)からのピクセル */
export interface SheetImage {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
  /** false: EMF / WMF などブラウザで表示できない形式 */
  supported: boolean;
  url?: string;
}

/** 表示用のシートデータ。座標は表示範囲内の 0 始まり、長さはピクセル */
export interface SheetView {
  name: string;
  rows: string[][];
  truncated: boolean;
  /** 列幅。非表示の列は 0 */
  colWidths: number[];
  /** 行の高さ。非表示の行は 0 */
  rowHeights: number[];
  merges: MergeRange[];
  /** rows と同じ形。styles の添字、-1 は書式なし */
  styleIds: number[][];
  styles: CellStyle[];
  images: SheetImage[];
  /** 右の空のセルへはみ出させないセル("行:列")。数値・日付などと、横位置が「繰り返し」のもの */
  noSpill?: string[];
  /** 文字は空だが値や数式のあるセル("行:列")。左の文字をここへはみ出させない */
  blankValues?: string[];
  /** 表示範囲の左上の行・列(0 始まり) */
  firstRow?: number;
  firstCol?: number;
  /** 印刷範囲で表示範囲を決めたか */
  printArea?: boolean;
  /** 一部の文字の書式が違うセル("行:列") */
  runs?: Record<string, CellRun[]>;
  marks?: Record<string, CellMark>;
  shapes?: SheetShape[];
}

export interface KnowledgeFile {
  root: KnowledgeRoot;
  path: string;
  name: string;
  kind: KnowledgeKind;
  /** kind が text のときの表示形式 */
  format?: TextFormat;
  size: number;
  content?: string;
  sheets?: SheetView[];
  rawUrl: string;
  /** HTML の表示用 URL(kind が html のとき) */
  htmlUrl?: string;
  /** Word・PowerPoint を画面で表示できるか */
  preview?: { ok: boolean; reason?: string };
  original?: string;
  originalSheet?: string;
}

/** ナレッジの検索 */
export type SearchMode = 'content' | 'name';

export interface SearchParams {
  /** 検索するナレッジの名前(必須) */
  kb?: string;
  /** 用語辞書で広げない */
  exact?: boolean;
  q: string;
  mode: SearchMode;
  regex: boolean;
  caseSensitive: boolean;
  dir: string;
  dirRegex: boolean;
}

/** 文字列内の一致位置 [開始, 終了) */
export type SearchRange = [number, number];

export interface SearchLineMatch {
  /** 1 始まりの行番号 */
  line: number;
  text: string;
  ranges: SearchRange[];
  /** 行の先頭・末尾を切り詰めたか */
  before: boolean;
  after: boolean;
}

export interface SearchHit {
  path: string;
  name: string;
  kind: KnowledgeKind;
  format?: TextFormat;
  /** ファイル名検索: name 内の一致位置 */
  ranges?: SearchRange[];
  /** 全文検索: 一致した行の数 */
  matchCount?: number;
  matches?: SearchLineMatch[];
}

export interface SearchResult {
  mode: SearchMode;
  /** 用語辞書で加えて検索した言葉 */
  expanded?: string[];
  files: SearchHit[];
  totalMatches: number;
  truncated?: 'files' | 'matches' | 'time' | 'scan' | 'depth';
  skippedLarge: number;
  scanned: number;
  elapsedMs: number;
}

export interface ModelChoices {
  models: string[];
  defaultModel: string;
}

/** 接続先種別。`openai-compatible` が OpenAI 互換、`openai` が OpenAI の API */
export type LlmProvider = 'ollama' | 'litellm' | 'vllm' | 'llamacpp' | 'openai-compatible' | 'openai';

export type AgentRunnerKind = 'codex' | 'opencode' | 'claude-code' | 'gemini-cli' | 'copilot-cli' | 'original-agent' | 'mock';

/** 接続先に対する API の形式 */
export type ApiFormat = 'responses' | 'chat-completions' | 'anthropic-messages' | 'gemini';

/** 実行方式の情報(バックエンドの対応表。`GET /api/admin/settings` の `runners`) */
export interface RunnerInfo {
  id: AgentRunnerKind;
  label: string;
  /** この方式が読む指示ファイル(direct・mock は null) */
  instructions: string | null;
  /** この方式が SKILL を探すディレクトリ(direct・mock は null) */
  skillsDir: string | null;
  /** コマンドを OS の機能で制限するか(direct・mock は null) */
  osSandbox: boolean | null;
  /** サブエージェント・フックを使える構成(same-layout は CLI と同じ構成だけ) */
  extras: 'same-layout' | 'any-layout' | 'none';
  /** 実行ファイルのパスを入れる設定の項目 */
  pathKey: 'codexPath' | 'opencodePath' | 'claudePath' | 'geminiPath' | 'copilotPath' | null;
  configEnv: string | null;
  /** 使える接続先種別と、そのときの API の形式 */
  providers: Partial<Record<LlmProvider, ApiFormat>>;
}

export interface AppSettings {
  llm: {
    provider: LlmProvider;
    baseUrl: string;
    apiKey: string;
    /** 既定のモデル */
    model: string;
    /** 利用者が選択できるモデル */
    models: string[];
    /** 実行方式と接続先種別から決まる API の形式(サーバが導出する) */
    wireApi: ApiFormat;
    /** LLM への同時接続数(システム全体) */
    maxConcurrent: number;
    timeoutSec: number;
  };
  lightModel: { provider: LlmProvider; baseUrl: string; apiKey: string; embeddingModel: string; summaryModel: string };
  agent: {
    runner: AgentRunnerKind;
    configLayout: AgentConfigLayout;
    codexPath: string;
    opencodePath: string;
    claudePath: string;
    geminiPath: string;
    copilotPath: string;
    sandbox: 'read-only' | 'workspace-write';
    extraConfigToml: string;
    fileOutput: boolean;
    scripts: boolean;
  };
  history: { compressThreshold: number; keepRecent: number; maxSummaryChars: number; maxCharsPerMessage: number };
  guardrail: {
    enabled: boolean;
    maxQuestionChars: number;
    blockedPatterns: string[];
    useEmbedding: boolean;
    blockedExamples: string[];
    similarityThreshold: number;
    failMode: 'open' | 'closed';
    blockMessage: string;
  };
  files: { retentionDays: number; maxUploadMb: number; allowedExtensions: string[]; cleanupIntervalMin: number };
  app: { title: string; welcomeMessage: string; systems: string[]; systemKnowledge: SystemKnowledge; glossary: GlossaryEntry[]; formatRules: FormatRule[] };
  /** 改善案の自動作成(毎日 1 回、サーバの時刻 HH:MM) */
  improvement: { autoEnabled: boolean; autoTime: string; autoModel: string | null };
}

export interface Skill {
  name: string;
  description: string;
  files: string[];
  /** 参照するナレッジ(ファイルに書かれた `knowledge/<名前>/`。番号順) */
  knowledge: { variable: string; name: string | null }[];
}

/** AGENTS.md の内容 */
export interface AgentsMd {
  content: string;
}

/** 接続先のモデル一覧(`GET /api/admin/llm/models`)。失敗も 200 で `ok: false` と理由を返す */
export type ProviderModels =
  { ok: true; models: string[]; /** 長すぎる ID・上限を超えた分を除いたなら true */ truncated: boolean } | { ok: false; message: string };

/** 管理画面に出すナレッジの情報(環境変数の名前と値、AI から見える場所) */
export interface KnowledgeBaseInfo {
  index: number;
  /** ナレッジの名前 */
  name: string;
  /** 名前の環境変数(`KNOWLEDGE_NAME<番号>`) */
  nameVar: string;
  dir: string;
  /** ナレッジディレクトリの環境変数(`KNOWLEDGE_DIR<番号>`) */
  dirVar: string;
  originalsDir: string | null;
  /** 原本ディレクトリの環境変数 */
  originalsVar: string;
  /** AI から見える場所(作業ディレクトリの中の、ナレッジへのリンク) */
  workspacePath: string;
}

/** 監査ログの検索条件(省略した条件では絞らない) */
export interface AuditFilter {
  q?: string;
  action?: string;
  /** この日時以上(ISO 8601) */
  from?: string;
  /** この日時より前(ISO 8601) */
  to?: string;
}

/** 監査ログの検索結果 */
export interface AuditSearchResult {
  logs: AuditLog[];
  /** 条件に一致した全件数(logs は新しい順に上限まで) */
  total: number;
  /** 記録にある操作名 */
  actions: string[];
}

export interface AuditLog {
  id: number;
  user_id: number | null;
  username: string | null;
  action: string;
  detail: string | null;
  created_at: string;
}

export interface SystemInfo {
  /** 登録されたナレッジ(番号順) */
  knowledgeBases: KnowledgeBaseInfo[];
  /** 選んだ実行方式の設定の場所(環境変数の名前と値)。direct・mock は null */
  configHome: { name: string; path: string } | null;
  runningAgents: number;
  waitingAgents: number;
  nodeVersion: string;
}

export type FeedbackRating = 'good' | 'bad';
export type FeedbackStatus = 'open' | 'done';

/** 回答への自分のフィードバック */
export interface Feedback {
  rating: FeedbackRating;
  /** 任意のメモ(空文字は未記入) */
  memo: string;
}

/** 管理画面のフィードバックの一覧の 1 行(質問・回答・メモは冒頭 200 文字) */
export interface FeedbackSummary {
  id: number;
  rating: FeedbackRating;
  memo: string;
  question: string;
  system: string | null;
  answer: string;
  thoughtCount: number;
  /** 利用者の表示名(アカウントが削除されていれば null) */
  userName: string | null;
  status: FeedbackStatus;
  /** 元の回答がまだあるか */
  messageExists: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 管理画面のフィードバックの詳細 */
export interface FeedbackDetail extends Omit<FeedbackSummary, 'thoughtCount'> {
  thoughts: ThoughtStep[];
  routes: RouteStep[];
  model: string | null;
}

/** 管理画面のフィードバックの絞り込み */
export interface FeedbackFilter {
  rating?: FeedbackRating;
  status?: FeedbackStatus;
  hasMemo?: boolean;
  limit?: number;
  offset?: number;
}

/** 改善案の 1 ファイルの変更 */
export interface ProposalChange {
  /** 'AGENTS.md' | 'skills/<名前>/SKILL.md' | 'skills/<名前>/references/<…>.md' */
  path: string;
  action: 'create' | 'update';
  reason: string;
  /** 今の内容(新規は null) */
  before: string | null;
  after: string;
}

/** フィードバックからの改善案(保存されない) */
export interface ProposalResult {
  summary: string;
  changes: ProposalChange[];
  /** 対象外などで除いた変更の件数 */
  ignored: number;
}

/** 自動で作った改善案の状態(未確認・対応済み・失敗) */
export type AutoProposalStatus = 'open' | 'done' | 'rejected' | 'failed';

/** 自動で作った改善案の一覧の行 */
export interface AutoProposalSummary {
  id: number;
  createdAt: string;
  trigger: 'schedule' | 'manual';
  model: string;
  /** 使ったフィードバックの ID */
  feedbackIds: number[];
  /** 失敗は null */
  summary: string | null;
  changeCount: number;
  /** 失敗の理由(成功は null) */
  error: string | null;
  status: AutoProposalStatus;
  /** 採用しなかった理由(不採用でなければ null) */
  rejectionReason: string | null;
}

/** 採用しなかった改善案を記録する内容 */
export interface NewProposalRejection {
  reason: string;
  summary: string;
  changes: Array<{ path: string; reason: string }>;
  /** 自動で作った改善案の ID(手で作ったものは null) */
  autoId: number | null;
}

/** 記録した「採用しなかった改善案」 */
export interface ProposalRejection extends NewProposalRejection {
  id: number;
  createdAt: string;
  userName: string | null;
}

/** 自動で作った改善案(失敗は proposal が null) */
export interface AutoProposal extends AutoProposalSummary {
  proposal: ProposalResult | null;
}

/** 統計の期間(直近の日数) */
export type StatsDays = 7 | 30 | 90;

/** 応答時間の要約(ミリ秒。記録がなければ null) */
export interface DurationSummary {
  avg: number | null;
  median: number | null;
  p90: number | null;
  /** 時間の記録がある回答の数 */
  count: number;
}

/** 日ごとの統計(日付は管理者の時差での YYYY-MM-DD) */
export interface DailyStat {
  date: string;
  questions: number;
  avgDurationMs: number | null;
  /** その日に付いた評価の数 */
  good: number;
  bad: number;
}

/** SKILL ごとの統計 */
export interface SkillStat {
  name: string;
  /** 登録済みのスキルか(false は削除されたスキル) */
  registered: boolean;
  uses: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}

/** サブエージェントごとの統計 */
export interface SubagentStat {
  name: string;
  /** 保存済みのサブエージェントか(false は CLI の組み込み・削除したもの) */
  registered: boolean;
  /** 呼び出した回数 */
  calls: number;
  /** 呼び出した回答の数 */
  answers: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
}

/** 利用状況の統計(`GET /api/admin/stats`) */
export interface UsageStats {
  period: { days: StatsDays; from: string; to: string; tzOffsetMinutes: number };
  summary: {
    questions: number;
    users: number;
    durationMs: DurationSummary;
    status: { ok: number; clarify: number; blocked: number; error: number };
    feedback: { good: number; bad: number };
  };
  daily: DailyStat[];
  skills: SkillStat[];
  subagents: SubagentStat[];
  /** スキルを使わなかった回答 */
  noRoute: { uses: number; good: number; bad: number };
  systems: Array<{ name: string; uses: number }>;
  models: Array<{ name: string; uses: number; avgDurationMs: number | null }>;
  /** AGENT 設定の版ごと(新しい版から。記録なしは最後) */
  versions: VersionStat[];
  /** 今の構成での指示ファイルのパス(版の操作の文言に使う) */
  instructions: string;
}

/** AGENT 設定の版ごとの統計(id が null の行は版の記録がないもの) */
export interface VersionStat {
  id: number | null;
  /** 版の日時(削除済み・記録なしは null) */
  createdAt: string | null;
  action: AgentChangeAction | null;
  /** 対象(構成のパス) */
  detail: AgentChangeDetail | null;
  /** 古い版を消したために残っていない */
  deleted: boolean;
  /** 回答の数(正常・確認・エラー。遮断は含まない) */
  answers: number;
  clarify: number;
  error: number;
  avgDurationMs: number | null;
  good: number;
  bad: number;
  /** 版のメモ(なし・削除済み・記録なしは null) */
  note: string | null;
}

/** AGENT 設定の版の対象(スキル名・パス・戻した版・名前の変更の前後) */
export interface AgentChangeDetail {
  name?: string;
  path?: string;
  from?: number | string;
  to?: string;
  /** 変わったファイルの数(files_changed) */
  count?: number;
}

/** AGENT 設定の版を作った操作 */
export type AgentChangeAction =
  | 'initial'
  | 'external'
  | 'agents_md_saved'
  | 'skill_created'
  | 'skill_deleted'
  | 'skill_file_saved'
  | 'skill_file_deleted'
  | 'renamed'
  | 'restored'
  | 'file_restored'
  | 'skill_restored'
  | 'files_changed';

/** 直前の版との違い */
export interface AgentFileChange {
  /** 構成のパス(例 `AGENTS.md`・`.agents/skills/<スキル名>/<相対パス>`) */
  path: string;
  kind: 'added' | 'modified' | 'deleted';
}

/** AGENT 設定の版(`GET /api/admin/agent-history`) */
export interface AgentVersionSummary {
  id: number;
  createdAt: string;
  /** 操作した管理者の表示名(起動時の版・削除されたアカウントは null) */
  userName: string | null;
  userDeleted: boolean;
  action: AgentChangeAction;
  /** 対象。`path` は skill_file_* では SKILL の中の相対パス、file_restored では構成のパス。`from`・`to` は renamed では構成のパス、戻した版では版の ID */
  detail: AgentChangeDetail | null;
  changes: AgentFileChange[];
  latest: boolean;
  /** 直前の版の ID(なければ null) */
  previous: number | null;
  /** 版のメモ(なければ null) */
  note: string | null;
}

/** まとめての保存・試し実行の変更(構成のパス)。書き込み・保存済みの `from` の内容の写し(名前の変更)・削除 */
export type ConfigChange = { path: string; content: string } | { path: string; from: string } | { path: string; deleted: true };

/** zip から読んだ SKILL(`POST /api/admin/agent-config/import`) */
export interface ArchiveSkill {
  /** SKILL の名前 */
  name: string;
  /** SKILL のフォルダからの相対パスと内容 */
  files: { path: string; content: string }[];
}

/** zip から取り込まないもの */
export interface ArchiveSkipped {
  /** zip の中のパス(SKILL ごと除くときは SKILL のフォルダ) */
  path: string;
  /** 取り込まない理由 */
  reason: string;
}

/** AGENT 設定のディレクトリ構成 */
export type AgentConfigLayout = 'codex' | 'claude-code' | 'copilot';

/** AGENT 設定のファイルの一覧(`GET /api/admin/agent-config/tree`。パスは構成のパス) */
export interface AgentConfigTree {
  layout: AgentConfigLayout;
  /** 指示ファイルのパス(例 `AGENTS.md`・`CLAUDE.md`) */
  instructions: string;
  /** SKILL のディレクトリ(例 `.agents/skills`) */
  skillsDir: string;
  /** サブエージェントのディレクトリ(例 `.codex/agents`) */
  agentsDir: string;
  /** フックのファイルのディレクトリ(例 `.codex/hooks`) */
  hooksDir: string;
  /** サブエージェントの形式(新しく作るときの拡張子) */
  agentExt: '.toml' | '.md';
  /** 実行のたびに、選んだフックをまとめて書くファイル */
  hooksTarget: string;
  /** この構成の CLI を使う実行方式 */
  runner: string;
  files: Array<{ path: string; skill: string | null }>;
  skills: Skill[];
  agents: ExtraSummary[];
  hooks: ExtraSummary[];
  /** 登録しているナレッジの名前 */
  knowledge?: string[];
  // ここから下は、画面で「対象」にナレッジを選んだときのツリーだけが持つ
  /** パスの前置き(`knowledge/<名前>/`)。ツリーの根の名前では省く */
  prefix?: string;
  rulesDir?: string;
  promptsDir?: string;
  ruleExt?: string;
  promptExt?: string;
  /** ナレッジのフォルダのファイル(読み取り専用) */
  readonly?: ReadonlySet<string>;
}

/** 1 つのナレッジの設定(`GET /api/admin/knowledge-config/:name`。パスは `knowledge/<名前>/` から) */
export interface KnowledgeConfigInfo {
  name: string;
  prefix: string;
  instructions: string;
  skillsDir: string;
  agentsDir: string;
  rulesDir: string;
  promptsDir: string;
  ruleExt: string;
  promptExt: string;
  descriptionPath: string;
  /** 登録した説明(なければ null) */
  description: string | null;
  autoDescription: string;
  folderFiles: string[];
  problems: Array<{ path: string; reason: string }>;
}

/** サブエージェント・フックの 1 つ分 */
export interface ExtraSummary {
  name: string;
  file: string;
  description: string;
}

/** AGENT 設定の試し実行の要求(`POST /api/admin/agent-config/trial`) */
export interface AgentTrialRequest {
  question: string;
  /** 選択可能なモデル。null なら既定 */
  model: string | null;
  /** 対象システム。null なら指定なし */
  system: string | null;
  /** 保存済みの設定に重ねる編集中の変更(構成のパス)。空なら保存済みのまま */
  changes: ConfigChange[];
}

/** 試し実行の結果 */
export interface AgentTrialResult {
  content: string;
  routes: RouteStep[];
  clarify: Clarify | null;
  durationMs: number;
  model: string;
  /** AI が書き出したファイルの名前(保存はしない) */
  outputs: string[];
  /** 重ねた変更の件数。保存済みのままなら 0 */
  changes: number;
}

/** 試し実行の SSE のイベント */
export type AgentTrialEvent =
  | { type: 'progress'; text: string; knowledge?: string }
  | { type: 'research'; knowledge: string; state: ResearchState; added?: boolean }
  | { type: 'route'; agent: string }
  | { type: 'thought'; step: ThoughtStep }
  | ({ type: 'trial_result' } & AgentTrialResult)
  | { type: 'error'; message: string };

/** AI に渡る内容のプレビュー(`POST /api/admin/agent-config/preview`) */
export interface AgentPreview {
  /** プレースホルダを置き換えた内容 */
  content: string;
}

/** AGENT 設定の点検の指摘の重さ */
export type LintLevel = 'error' | 'warning' | 'info';

/** AGENT 設定の点検の指摘 */
export interface LintFinding {
  level: LintLevel;
  /** 規則の名前 */
  rule: string;
  /** 説明 */
  message: string;
  /** 1 から数える行。ファイル全体の指摘は null */
  line: number | null;
}

/** AGENT 設定の点検の結果(エラー → 警告 → 情報、同じ重さは行の順) */
export interface AgentLint {
  findings: LintFinding[];
}

/** 確認用の質問(AGENT 設定を変えたあとに回答を確かめる質問) */
export interface EvalCase {
  id: number;
  question: string;
  /** 対象システム。null は指定なし */
  system: string | null;
  /** 回答で使われるはずの SKILL */
  skills: string[];
  /** 回答に含まれるはずの語句 */
  phrases: string[];
  memo: string;
  createdAt: string;
  updatedAt: string;
}

/** 確認用の質問の入力 */
export interface EvalCaseInput {
  question: string;
  system: string | null;
  skills: string[];
  phrases: string[];
  memo: string;
}

/** 確認用の質問の結果(質問は実行したときの写し) */
export interface EvalResult {
  caseId: number;
  question: string;
  system: string | null;
  skills: string[];
  phrases: string[];
  passed: boolean;
  /** 期待したのに経路にない SKILL */
  missingSkills: string[];
  /** 期待したのに回答にない語句 */
  missingPhrases: string[];
  content: string;
  routes: RouteStep[];
  clarify: Clarify | null;
  durationMs: number;
  /** 実行のエラー(なければ null) */
  error: string | null;
}

export type EvalRunStatus = 'running' | 'done' | 'aborted' | 'interrupted';

/** 確認用の質問集の実行の概要 */
export interface EvalRunSummary {
  id: number;
  createdAt: string;
  finishedAt: string | null;
  userName: string | null;
  /** 実行を始めたときの AGENT 設定の版(記録がなければ null) */
  agentVersion: number | null;
  model: string;
  status: EvalRunStatus;
  total: number;
  passed: number;
  /** 結果のある質問の数 */
  done: number;
}

/** 確認用の質問集の実行(実行中なら今の質問を添える) */
export interface EvalRun extends EvalRunSummary {
  current: { index: number; question: string } | null;
  results: EvalResult[];
}

/** 2 つの版の間に変わったファイル(`GET /api/admin/agent-history/compare`)。from は古い版、to は新しい版 */
export interface AgentVersionComparison {
  from: number;
  to: number;
  changes: AgentFileChange[];
}

/** 2 つの版のファイルの内容(`GET /api/admin/agent-history/compare/file`)。before は古い版、after は新しい版 */
export interface AgentVersionFileComparison {
  from: number;
  to: number;
  before: string | null;
  after: string | null;
}

/** 用語辞書の 1 行(`app.glossary` の値) */
export interface GlossaryEntry {
  term: string;
  synonyms: string[];
  note: string;
}

/** 対象システムごと(指定がないときを含む)の、調べるナレッジの候補(`app.systemKnowledge` の値) */
export interface SystemKnowledge {
  unspecified: string[];
  systems: Record<string, string[]>;
}
