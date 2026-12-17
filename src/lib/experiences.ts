export type ExperienceStatus =
  | "saved"
  | "queued"
  | "extracting"
  | "analyzing"
  | "researching"
  | "complete"
  | "partial"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "waiting-config";
export type ExperienceScope = "current" | "project" | "selected" | "all";
export interface ExperienceSource {
  id: string;
  recordId: string;
  fileId?: string;
  label: string;
  text: string;
  originalText: string;
  page?: number;
  start?: number;
  end?: number;
  confirmed: boolean;
  personal: boolean;
  method: "user" | "text" | "pdf" | "docx" | "vision" | "transcription";
  revision: number;
}
export interface ExperienceFile {
  id: string;
  name: string;
  bytes: number;
  mime: string;
  hash: string;
  kind: "image" | "pdf" | "audio" | "document";
  personal: boolean;
  status: "saved" | "ready" | "waiting-config" | "failed";
  error?: string;
  preview?: string;
  pages?: number;
}
export interface ExperienceCitation {
  sourceId: string;
  recordId: string;
  quote: string;
  label: string;
  confirmed: boolean;
}
export interface ExperienceFinding {
  title: string;
  detail: string;
  aboutUser: boolean;
  citations: ExperienceCitation[];
}
export interface ExperienceWebSource {
  title: string;
  url: string;
  excerpt: string;
  fetchedAt: number;
  mode: "page" | "snippet";
}
export type ExperienceContextKind = "action" | "decision" | "principle";
export interface ExperienceContextRef {
  kind: ExperienceContextKind;
  id: number;
  title: string;
  fingerprint: string;
  source: ExperienceSource;
}
export interface ExperienceSuggestion extends ExperienceFinding {
  id: string;
  steps: string[];
  minutes: number;
  successCriteria: string;
  reviewDay: string;
}
export interface ExperienceReview {
  facts: ExperienceFinding[];
  causes: ExperienceFinding[];
  alternatives: ExperienceFinding[];
  changes: ExperienceFinding[];
  suggestions: ExperienceSuggestion[];
  coverage: { label: string; included: number; available: number; reason: string }[];
  context: ExperienceContextRef[];
  model: string;
}
export interface ExperienceFollowup {
  id: string;
  createdAt: number;
  kind: "question" | "correction" | "result";
  text: string;
  reportId: string;
  suggestionId?: string;
  sourceId: string;
}
export interface ExperienceAdoption {
  reportId: string;
  suggestionId: string;
  target: ExperienceContextKind;
  entityId: number;
  createdAt: number;
  restored?: true;
}
export interface ExperienceReport {
  id: string;
  createdAt: number;
  sourceVersion: number;
  scope: ExperienceScope;
  scopeIds: string[];
  sourceRefs: { id: string; revision: number }[];
  summary: string;
  findings: ExperienceFinding[];
  questions: string[];
  nextSteps: string[];
  materials: string[];
  external: ExperienceWebSource[];
  warnings: string[];
  incomplete?: boolean;
  stale?: boolean;
  review?: ExperienceReview;
}
export interface ExperienceRecord {
  id: string;
  demo?: true;
  title: string;
  day: string;
  projectId: number | null;
  projectName: string;
  note: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  files: ExperienceFile[];
  sources: ExperienceSource[];
  reports: ExperienceReport[];
  status: ExperienceStatus;
  progress: string;
  error?: string;
  followups?: ExperienceFollowup[];
  adoptions?: ExperienceAdoption[];
}
export interface ExperienceModel {
  baseURL: string;
  apiKey: string;
  model: string;
}
export interface ExperienceModels {
  text: ExperienceModel;
  vision?: ExperienceModel;
  audio?: ExperienceModel;
}
export interface ExperienceAnalysisOptions {
  scope: ExperienceScope;
  selectedIds: string[];
  web: boolean;
  topic: string;
  context?: { actions: number[]; decisions: number[]; principles: number[] };
}
export const EXPERIENCE_LIMITS = {
  files: 5,
  fileBytes: 20 * 1024 * 1024,
  batchBytes: 50 * 1024 * 1024,
  pages: 50,
  text: 120_000,
  audioSeconds: 600,
};
export const EXPERIENCE_STATUS: Record<ExperienceStatus, string> = {
  saved: "已保存",
  queued: "等待处理",
  extracting: "正在识别素材",
  analyzing: "正在分析",
  researching: "正在查公开资料",
  complete: "分析完成",
  partial: "部分完成",
  failed: "分析失败",
  cancelled: "已取消",
  interrupted: "服务重启，请重试",
  "waiting-config": "待配置 AI",
};
export const experienceFileUrl = (
  recordId: string,
  fileId: string,
  preview = false,
) =>
  `/api/experiences/file?record=${encodeURIComponent(recordId)}&file=${encodeURIComponent(fileId)}${preview ? "&preview=1" : ""}`;
