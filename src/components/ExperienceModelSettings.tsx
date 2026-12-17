import { useState } from "react";
import {
  loadExperienceCapabilities,
  saveExperienceCapabilities,
} from "../lib/experience-client";
import type { ExperienceModel } from "../lib/experiences";

export default function ExperienceModelSettings() {
  const [cfg, setCfg] = useState(loadExperienceCapabilities);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const setModel = (
    kind: "vision" | "audio",
    patch: Partial<ExperienceModel>,
  ) => setCfg((c) => ({ ...c, [kind]: { ...c[kind], ...patch } }));
  return (
    <div className="card">
      <h3 className="card-title">经历素材识别</h3>
      <p className="card-hint">
        文字分析使用上方接口。照片与扫描 PDF
        需要支持图片的聊天模型；音频需要兼容 /audio/transcriptions
        的转录模型（verbose_json）。配置保存在此浏览器，不进入 SQLite
        或备份；调用时相关文件会发送到所填接口。接口填错可能导致素材外发，请核对服务商。
      </p>
      <label
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <input
          type="checkbox"
          checked={cfg.reuseVision}
          onChange={(e) =>
            setCfg((c) => ({ ...c, reuseVision: e.target.checked }))
          }
        />
        我的文字模型支持图片，显式复用它识别图片
      </label>
      {(["vision", "audio"] as const).map((kind) => (
        <fieldset
          key={kind}
          disabled={kind === "vision" && cfg.reuseVision}
          style={{ border: 0, padding: 0, margin: "16px 0" }}
        >
          <legend style={{ fontWeight: 600, marginBottom: 8 }}>
            {kind === "vision" ? "图片识别接口" : "音频转录接口"}
          </legend>
          <div className="field-row">
            <div>
              <label className="field" htmlFor={`experience-${kind}-url`}>
                接口地址（至 /v1）
              </label>
              <input
                id={`experience-${kind}-url`}
                value={cfg[kind].baseURL}
                onChange={(e) => setModel(kind, { baseURL: e.target.value })}
                placeholder="https://你的服务商/v1"
              />
            </div>
          </div>
          <div className="field-row">
            <div>
              <label className="field" htmlFor={`experience-${kind}-key`}>
                API Key
              </label>
              <input
                id={`experience-${kind}-key`}
                type="password"
                autoComplete="off"
                value={cfg[kind].apiKey}
                onChange={(e) => setModel(kind, { apiKey: e.target.value })}
              />
            </div>
            <div>
              <label className="field" htmlFor={`experience-${kind}-model`}>
                模型名称
              </label>
              <input
                id={`experience-${kind}-model`}
                value={cfg[kind].model}
                onChange={(e) => setModel(kind, { model: e.target.value })}
                placeholder={
                  kind === "vision" ? "支持图片的模型" : "支持转录的模型"
                }
              />
            </div>
          </div>
        </fieldset>
      ))}
      <button
        className="btn btn-primary"
        onClick={() => {
          try {
            saveExperienceCapabilities(cfg);
            setMessage(
              "素材识别配置已保存。真正的格式支持需要用一个样本验证。",
            );
            setError("");
          } catch {
            setError("浏览器拒绝保存，请检查本地存储权限");
          }
        }}
      >
        保存素材识别配置
      </button>
      {message && (
        <p className="ok" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
