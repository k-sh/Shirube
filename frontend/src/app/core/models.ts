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
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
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
  original?: string;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  status: 'ok' | 'blocked' | 'error';
  citations: Citation[];
  createdAt: string;
  files: FileInfo[];
}

export type ChatEvent =
  | { type: 'user_message'; message: Message; session: { id: string; title: string } }
  | { type: 'progress'; text: string }
  | { type: 'assistant_message'; message: Message }
  | { type: 'done' };

export type KnowledgeKind = 'markdown' | 'text' | 'image' | 'excel' | 'other';
export type KnowledgeRoot = 'knowledge' | 'originals';

export interface TreeEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  kind?: KnowledgeKind;
  size?: number;
}

export interface SheetView {
  name: string;
  rows: string[][];
  merges: string[];
  truncated: boolean;
}

export interface KnowledgeFile {
  root: KnowledgeRoot;
  path: string;
  name: string;
  kind: KnowledgeKind;
  size: number;
  content?: string;
  sheets?: SheetView[];
  rawUrl: string;
  original?: string;
}

export interface AppSettings {
  llm: { provider: 'ollama' | 'litellm' | 'openai'; baseUrl: string; apiKey: string; model: string; wireApi: 'responses' | 'chat' };
  lightModel: { baseUrl: string; apiKey: string; embeddingModel: string; summaryModel: string };
  agent: {
    runner: 'codex' | 'direct' | 'mock';
    codexPath: string;
    sandbox: 'read-only' | 'workspace-write';
    timeoutSec: number;
    maxConcurrent: number;
    extraConfigToml: string;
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
  app: { title: string; welcomeMessage: string };
}

export interface Skill {
  name: string;
  description: string;
  files: string[];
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
  knowledgeDir: string;
  originalsDir: string | null;
  codexHome: string;
  runningAgents: number;
  waitingAgents: number;
  nodeVersion: string;
}
