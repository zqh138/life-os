import type { ExperienceModel, ExperienceWebSource } from './experiences.ts';
import type { PlanDraft, PlanProfile, PlanTask } from './project-plan.ts';

export interface StewardScope {
  experiences: boolean;
  actions: boolean;
  decisions: number[];
  principles: number[];
}
export interface StewardEvidence {
  id: string; label: string; text: string; personal: boolean;
  recordId?: string; sourceId?: string; revision?: number; actionId?: number;
}
export interface StewardCitation { id: string; quote: string }
export interface StewardMemory {
  id: string; kind: 'fact' | 'preference' | 'inference'; text: string;
  citations: StewardCitation[]; confirmed: boolean; createdAt: number;
  history: { text: string; kind: StewardMemory['kind']; at: number; citations?: StewardCitation[] }[];
  version?: string;
}
export interface StewardSuggestion {
  id: string; issue: string; explanation: string; change: string; verify: string;
  citations: StewardCitation[];
  taskKey?: string; minutes?: number; steps?: string;
  state: 'pending' | 'declined' | 'drafted'; reason?: string;
}
export interface StewardRun {
  id: string; createdAt: number; day: string; automatic: boolean;
  reason: string; fingerprint: string;
  state: 'running' | 'complete' | 'failed' | 'interrupted';
  error?: string; summary?: string; questions: string[];
  memories: StewardMemory[]; suggestions: StewardSuggestion[];
  evidence: StewardEvidence[]; external: ExperienceWebSource[]; warnings: string[];
}
export interface StewardSettings {
  projectId: number; enabled: boolean; scope: StewardScope;
  dailyHour: number; publicSearch: boolean; updatedAt: number;
  lastFingerprint: string; pendingFingerprint: string; pendingSince: number;
}
export interface StewardView {
  settings: StewardSettings | null; authorized: boolean; busy: boolean;
  automaticUsed: number; manualUsed: number; memories: StewardMemory[];
  runs: StewardRun[]; currentFingerprint: string;
  coverage: string[];
}
export interface StewardPlanBase { profile: PlanProfile; tasks: PlanTask[]; fingerprint: string; draftToken?: string }
export interface StewardPlanAdapter {
  read: (projectId: number) => StewardPlanBase | null;
  preview: (projectId: number, base: StewardPlanBase, tasks: PlanTask[]) => PlanDraft;
}
export async function stewardRequest<T>(operation: string, data?: unknown): Promise<T> {
  const res = await fetch(`/api/steward/${operation}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  }).catch(error => {
    if (error instanceof TypeError) throw new Error('无法连接本机服务，请检查启动终端后重试；本机记录不会因此删除');
    throw error;
  });
  const body = await res.json() as T & {error?:string};
  if (!res.ok) throw new Error(body.error || 'AI 管家请求失败');
  return body;
}
export type StewardGrant = { projectId: number; scope: StewardScope; dailyHour: number; publicSearch: boolean; confirmed: boolean; model: ExperienceModel };
