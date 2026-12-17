import { useState } from 'react'
import { aiChat, loadAiConfig, saveAiConfig, type AiConfig } from '../ai'
import BackupPanel from '../components/BackupPanel'
import ExperienceModelSettings from '../components/ExperienceModelSettings'
import { INTRO_REPLAY_EVENT, isIntroEnabled, saveIntroPreference } from '../lib/startup-intro'

export default function Settings() {
  const [cfg, setCfg] = useState<AiConfig>(() => loadAiConfig())
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [testing, setTesting] = useState(false)
  const [introEnabled, setIntroEnabled] = useState(() => isIntroEnabled(localStorage))
  const [introError, setIntroError] = useState('')

  const set = (patch: Partial<AiConfig>) => setCfg((c) => ({ ...c, ...patch }))

  const save = () => {
    saveAiConfig(cfg)
    setErr('')
    setMsg('已保存。AI 配置只存在你的浏览器本地。')
    setTimeout(() => setMsg(''), 3000)
  }

  const test = async () => {
    setErr('')
    setMsg('')
    setTesting(true)
    try {
      saveAiConfig(cfg)
      const reply = await aiChat('你是连接测试助手。', '只回复四个字：连接成功')
      setMsg(`测试通过，AI 返回：${reply}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setTesting(false)
    }
  }

  return (
    <>
      {msg && <div className="ok">{msg}</div>}
      {err && <div className="err">{err}</div>}

      <div className="card">
        <h3 className="card-title">AI 接口配置</h3>
        <p className="card-hint">
          填写任意 OpenAI 兼容接口即可（如 DeepSeek、Moonshot、智谱、OpenAI 等）：
          baseURL 填到 /v1 为止，例如 https://api.deepseek.com/v1。
          API Key 持久保存在浏览器 localStorage，不写入 SQLite；调用 AI 时，本机服务会将它转发给你配置的接口。
        </p>
        <div className="field-row">
          <div>
            <label className="field">接口地址（baseURL）</label>
            <input
              type="text"
              value={cfg.baseURL}
              placeholder="https://api.deepseek.com/v1"
              onChange={(e) => set({ baseURL: e.target.value })}
            />
          </div>
        </div>
        <div className="field-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div>
            <label className="field">API Key</label>
            <input
              type="password"
              value={cfg.apiKey}
              placeholder="sk-..."
              onChange={(e) => set({ apiKey: e.target.value })}
            />
          </div>
          <div>
            <label className="field">模型名称</label>
            <input
              type="text"
              value={cfg.model}
              placeholder="deepseek-chat / gpt-4o-mini"
              onChange={(e) => set({ model: e.target.value })}
            />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" onClick={save}>
            保存
          </button>
          <button className="btn" onClick={test} disabled={testing || !cfg.apiKey.trim()}>
            {testing ? <span className="spin" /> : null}
            {testing ? '测试中…' : '测试连接'}
          </button>
        </div>
      </div>

      <ExperienceModelSettings />
      <div className="card">
        <h3 className="card-title">开场动画</h3>
        <p className="card-hint">银蓝星轨开场，静音播放约 4.5 秒。随时点击「跳过」或按 Esc 进入；系统开启「减少动态效果」时使用短版。</p>
        <div className="intro-settings__controls">
          <label className="intro-settings__toggle">
            <input type="checkbox" checked={introEnabled} onChange={(e) => {
              const enabled = e.target.checked
              if (saveIntroPreference(localStorage, enabled)) {
                setIntroEnabled(enabled)
                setIntroError('')
              } else setIntroError('浏览器无法保存此设置，请检查本地存储权限。')
            }} />
            每次打开网页时播放
          </label>
          <button type="button" className="btn" onClick={() => window.dispatchEvent(new Event(INTRO_REPLAY_EVENT))}>重播开场</button>
        </div>
        {introError && <p className="err" role="status">{introError}</p>}
      </div>

      <BackupPanel />
      <div className="card">
        <h3 className="card-title">关于数据与隐私</h3>
        <p className="card-hint" style={{ marginBottom: 0 }}>
          所有的原则、决策、行动、打卡数据都保存在本机 SQLite 数据库（data/life-os.db），服务只监听
          127.0.0.1，外部网站读不到。旧版遗留在浏览器 IndexedDB 里的副本已在首次打开时清除。
          只有当你主动点击「AI 分析 / AI 洞察 / 对话 / AI 小问答 / 人格分析」时，相关内容才会发送到你自己配置的 AI 接口。
          对话输入框旁的「联网」开关打开后，仅搜索关键词会发给必应，个人数据不会外发。
        </p>
      </div>
    </>
  )
}
