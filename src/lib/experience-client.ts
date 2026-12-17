import { loadAiConfig } from "../ai";
import type {
  ExperienceRecord,
  ExperienceModels,
  ExperienceModel,
  ExperienceAnalysisOptions,
} from "./experiences";

async function fetchExperience(url: string, init?: RequestInit) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof TypeError)
      throw new Error(
        "无法连接本机服务，请检查启动终端是否仍在运行，再重试。记录不会因此被删除。",
      );
    throw error;
  }
}

export async function experienceRequest<T>(
  path: string,
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetchExperience(`/api/experiences${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers:
      data === undefined || data instanceof FormData || data instanceof File
        ? {}
        : { "Content-Type": "application/json" },
    body:
      data === undefined
        ? undefined
        : data instanceof FormData || data instanceof File
          ? data
          : JSON.stringify(data),
    signal,
  });
  const value = await res.json();
  if (!res.ok) throw new Error(value.error || `请求失败（${res.status}）`);
  return value;
}
export const getExperience = (id: string, signal?: AbortSignal) =>
  experienceRequest<ExperienceRecord>(
    `/detail?id=${encodeURIComponent(id)}`,
    undefined,
    signal,
  );
export const analyzeExperience = (
  record: ExperienceRecord,
  options: ExperienceAnalysisOptions,
) =>
  experienceRequest<{ jobId: string }>("/analyze", {
    id: record.id,
    version: record.version,
    options,
    models: experienceModels(),
  });
const CAPABILITY_KEY = "life-os-experience-models";
export function loadExperienceCapabilities(): {
  vision: ExperienceModel;
  audio: ExperienceModel;
  reuseVision: boolean;
} {
  try {
    const saved = JSON.parse(localStorage.getItem(CAPABILITY_KEY) ?? "{}");
    return {
      vision: { baseURL: "", apiKey: "", model: "", ...saved.vision },
      audio: { baseURL: "", apiKey: "", model: "", ...saved.audio },
      reuseVision: saved.reuseVision === true,
    };
  } catch {
    return {
      vision: { baseURL: "", apiKey: "", model: "" },
      audio: { baseURL: "", apiKey: "", model: "" },
      reuseVision: false,
    };
  }
}
export function saveExperienceCapabilities(
  cfg: ReturnType<typeof loadExperienceCapabilities>,
) {
  localStorage.setItem(CAPABILITY_KEY, JSON.stringify(cfg));
}
export function experienceModels(): ExperienceModels {
  const text = loadAiConfig();
  const cfg = loadExperienceCapabilities();
  return {
    text,
    vision: cfg.reuseVision ? text : cfg.vision,
    audio: cfg.audio,
  };
}
export async function experienceDownload(url: string, name: string) {
  const res = await fetchExperience(url);
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.error || "导出失败");
  }
  const objectUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
