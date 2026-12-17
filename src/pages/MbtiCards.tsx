import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  personaImageUrl,
  setPersonaGender,
  usePersonaGender,
  type PersonaGender,
} from './personaGender'

/* 十六型人格图鉴 · 手账拼贴风
 * 男版图片在 public/mbti-cards/（原画 @tohiro1 / 志島とひろ），
 * 女版图片在 public/mbti-cards-female/（网络收集的韩风女拟人化），均按类型码命名。
 * 三种用法（都嵌在「人格变化」页内，不单独占导航）：
 * 1. PersonaPortrait —— 自报类型 / 快照类型的小画像贴纸，点开看大图
 * 2. PersonaCompare  —— 自报与快照类型不同时，顶部双画像对照
 * 3. PersonaGallery  —— 「总览」按钮打开的全屏十六型手账图鉴
 * 弹层统一用 createPortal 挂到 body：页面进场动画会给根节点留一个
 * identity transform，导致 position:fixed 相对页面定位、弹层无法滚动。 */

/** 引用计数的背景滚动锁：图鉴和灯箱可能同时存活，谁最后退出谁恢复 */
let bodyLockCount = 0
let bodyOverflowBefore = ''

function lockBodyScroll(): () => void {
  if (bodyLockCount === 0) bodyOverflowBefore = document.body.style.overflow
  bodyLockCount += 1
  document.body.style.overflow = 'hidden'
  let released = false
  return () => {
    if (released) return
    released = true
    bodyLockCount = Math.max(0, bodyLockCount - 1)
    if (bodyLockCount === 0) document.body.style.overflow = bodyOverflowBefore
  }
}

type GroupId = 'analyst' | 'diplomat' | 'sentinel' | 'explorer'
type Filter = GroupId | 'all'

interface PersonaInfo {
  code: string
  name: string
  groupId: GroupId
  groupName: string
  groupColor: string
}

interface GroupDef {
  id: GroupId
  no: string
  name: string
  color: string
  personas: { code: string; name: string }[]
}

const GROUPS: GroupDef[] = [
  {
    id: 'analyst',
    no: '01',
    name: '分析家',
    color: '#7a5aa0',
    personas: [
      { code: 'INTJ', name: '建筑师' },
      { code: 'INTP', name: '逻辑学家' },
      { code: 'ENTJ', name: '指挥官' },
      { code: 'ENTP', name: '辩论家' },
    ],
  },
  {
    id: 'diplomat',
    no: '02',
    name: '外交官',
    color: '#4f8a5f',
    personas: [
      { code: 'INFJ', name: '提倡者' },
      { code: 'INFP', name: '调停者' },
      { code: 'ENFJ', name: '主人公' },
      { code: 'ENFP', name: '竞选者' },
    ],
  },
  {
    id: 'sentinel',
    no: '03',
    name: '守卫者',
    color: '#3d6e8f',
    personas: [
      { code: 'ISTJ', name: '物流师' },
      { code: 'ISFJ', name: '守卫者' },
      { code: 'ESTJ', name: '总经理' },
      { code: 'ESFJ', name: '执政官' },
    ],
  },
  {
    id: 'explorer',
    no: '04',
    name: '探索家',
    color: '#bd8a2e',
    personas: [
      { code: 'ISTP', name: '鉴赏家' },
      { code: 'ISFP', name: '探险家' },
      { code: 'ESTP', name: '企业家' },
      { code: 'ESFP', name: '表演者' },
    ],
  },
]

/** 拍平后保持「分组-组内」顺序，灯箱翻页按这个顺序走 */
export const PERSONAS: PersonaInfo[] = GROUPS.flatMap((group) =>
  group.personas.map((persona) => ({
    ...persona,
    groupId: group.id,
    groupName: group.name,
    groupColor: group.color,
  })),
)

const BY_CODE = new Map(PERSONAS.map((persona) => [persona.code, persona]))

/** 容忍大小写；拿不到配置就返回 null（AI/手输的非法类型不渲染画像） */
export function personaOf(code: string | undefined | null): PersonaInfo | null {
  if (!code) return null
  return BY_CODE.get(code.trim().toUpperCase()) ?? null
}

/** 每张贴纸固定的小倾角，模拟手账粘贴的随意感 */
const TILTS = [-1.4, 1.1, -0.7, 1.6, -1.1, 0.8, 1.3, -0.9]

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'analyst', label: '分析家' },
  { id: 'diplomat', label: '外交官' },
  { id: 'sentinel', label: '守卫者' },
  { id: 'explorer', label: '探索家' },
]

/* ---------------- 男版 / 女版切换 ---------------- */

export function GenderToggle({ compact = false }: { compact?: boolean }) {
  const gender = usePersonaGender()
  const options: { id: PersonaGender; label: string }[] = [
    { id: 'male', label: '男版' },
    { id: 'female', label: '女版' },
  ]
  return (
    <span
      className={`mbz-gender${compact ? ' compact' : ''}`}
      role="group"
      aria-label="画像版本"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={gender === option.id ? 'on' : ''}
          aria-pressed={gender === option.id}
          onClick={() => setPersonaGender(option.id)}
        >
          {option.label}
        </button>
      ))}
    </span>
  )
}

/* ---------------- 大图灯箱 ---------------- */

function Lightbox({ startIndex, onClose }: { startIndex: number; onClose: () => void }) {
  const [index, setIndex] = useState(startIndex)
  const gender = usePersonaGender()

  const step = useCallback(
    (delta: number) => setIndex((cur) => (cur + delta + PERSONAS.length) % PERSONAS.length),
    [],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    const unlock = lockBodyScroll()
    return () => {
      window.removeEventListener('keydown', onKey)
      unlock()
    }
  }, [onClose, step])

  const persona = PERSONAS[index]

  return createPortal(
    <div
      className="mbz-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`${persona.code} ${persona.name}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <button type="button" className="mbz-lbtn mbz-lclose" onClick={onClose} aria-label="关闭">
        ✕
      </button>
      <button type="button" className="mbz-lbtn mbz-lprev" onClick={() => step(-1)} aria-label="上一张">
        ‹
      </button>
      <img src={personaImageUrl(persona.code, gender)} alt={`${persona.code} ${persona.name}`} />
      <button type="button" className="mbz-lbtn mbz-lnext" onClick={() => step(1)} aria-label="下一张">
        ›
      </button>
      <div className="mbz-lcap">
        <b>{persona.code}</b> {persona.name} · {persona.groupName}组 &nbsp; {index + 1} / {PERSONAS.length}
      </div>
    </div>,
    document.body,
  )
}

/* ---------------- 小画像贴纸 ---------------- */

export function PersonaPortrait({
  code,
  label,
  tilt,
  width = 172,
}: {
  code: string
  /** 贴纸上边的小标注，如「你认同的自己」 */
  label?: string
  /** 不传则按类型取固定倾角；传 0 贴正 */
  tilt?: number
  width?: number
}) {
  const persona = personaOf(code)
  const gender = usePersonaGender()
  const [zoom, setZoom] = useState(false)
  if (!persona) return null
  const flatIndex = PERSONAS.findIndex((item) => item.code === persona.code)
  const angle = tilt ?? TILTS[flatIndex % TILTS.length]

  return (
    <span className="mbz-portrait" style={{ width }}>
      {label && <span className="mbz-portrait-label">{label}</span>}
      <button
        type="button"
        className="mbz-card"
        onClick={() => setZoom(true)}
        aria-label={`查看 ${persona.code} ${persona.name} 大图`}
      >
        <span className="mbz-paper" style={{ ['--mbz-tilt' as string]: `${angle}deg` }}>
          <span className="mbz-pin" aria-hidden />
          <img src={personaImageUrl(persona.code, gender)} alt={`${persona.code} ${persona.name}`} draggable={false} />
          <span className="mbz-row">
            <span className="mbz-code">{persona.code}</span>
            <span className="mbz-name">{persona.name}</span>
            <span className="mbz-gname" style={{ color: persona.groupColor }}>
              {persona.groupName}
            </span>
          </span>
        </span>
      </button>
      {zoom && <Lightbox startIndex={flatIndex} onClose={() => setZoom(false)} />}
    </span>
  )
}

/* ---------------- 历史快照迷你画像 ---------------- */

const THUMB_TILTS = [-1.1, 0.9, -0.7, 1.2]

export function PersonaThumb({ code, seq = 0 }: { code: string; seq?: number }) {
  const persona = personaOf(code)
  const gender = usePersonaGender()
  const [zoom, setZoom] = useState(false)
  if (!persona) return null
  const flatIndex = PERSONAS.findIndex((item) => item.code === persona.code)
  return (
    <span className="mbz-thumb">
      <button
        type="button"
        className="mbz-card"
        onClick={() => setZoom(true)}
        aria-label={`查看 ${persona.code} ${persona.name} 大图`}
      >
        <span className="mbz-paper" style={{ ['--mbz-tilt' as string]: `${THUMB_TILTS[seq % THUMB_TILTS.length]}deg` }}>
          <span className="mbz-pin" aria-hidden />
          <img src={personaImageUrl(persona.code, gender)} alt={`${persona.code} ${persona.name}`} loading="lazy" draggable={false} />
        </span>
      </button>
      {zoom && <Lightbox startIndex={flatIndex} onClose={() => setZoom(false)} />}
    </span>
  )
}

/* ---------------- 双画像对照 ---------------- */

export function PersonaCompare({ fromCode, toCode }: { fromCode: string; toCode: string }) {
  const from = personaOf(fromCode)
  const to = personaOf(toCode)
  if (!from || !to || from.code === to.code) return null
  return (
    <section className="card mbz-compare-card">
      <div className="mbz-compare-head">认同的自己，与此刻的行为倾向</div>
      <div className="mbz-compare">
        <PersonaPortrait code={from.code} label="你认同的自己" tilt={-1.4} width={158} />
        <span className="mbz-arrow" aria-hidden>
          →
        </span>
        <PersonaPortrait code={to.code} label="此刻的行为倾向" tilt={1.2} width={158} />
      </div>
    </section>
  )
}

/* ---------------- 全屏十六型图鉴 ---------------- */

export function PersonaGallery({ open, onClose }: { open: boolean; onClose: () => void }) {
  const gender = usePersonaGender()
  const [filter, setFilter] = useState<Filter>('all')
  const [zoomIndex, setZoomIndex] = useState<number | null>(null)
  const [seen, setSeen] = useState<Set<number>>(new Set())
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([])
  const ioRef = useRef<IntersectionObserver | null>(null)

  // 每次打开都重置到顶部与「全部」
  useEffect(() => {
    if (open) {
      setFilter('all')
      setZoomIndex(null)
      setSeen(new Set())
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && zoomIndex === null) onClose()
    }
    window.addEventListener('keydown', onKey)
    const unlock = lockBodyScroll()
    return () => {
      window.removeEventListener('keydown', onKey)
      unlock()
    }
  }, [open, zoomIndex, onClose])

  // 滚到可见区域时再「啪」地贴进手账本；切换筛选会重新挂载卡片，这里也要重新观察
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      const nodes = cardRefs.current.filter((el): el is HTMLButtonElement => el !== null)
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return
            const index = Number((entry.target as HTMLElement).dataset.index)
            setSeen((prev) => {
              if (prev.has(index)) return prev
              const next = new Set(prev)
              next.add(index)
              return next
            })
            io.unobserve(entry.target)
          })
        },
        { threshold: 0.1 },
      )
      nodes.forEach((node) => io.observe(node))
      ioRef.current = io
    }, 60)
    return () => {
      window.clearTimeout(timer)
      ioRef.current?.disconnect()
      ioRef.current = null
    }
  }, [open, filter])

  const groups = useMemo(
    () => GROUPS.filter((group) => filter === 'all' || group.id === filter),
    [filter],
  )

  if (!open) return null

  return createPortal(
    <div className="mbz-overlay">
      <header className="mbz-overlay-bar">
        <span className="mbz-overlay-brand">
          <span className="mbz-hanko">人格</span>人格手账 16
        </span>
        <span className="mbz-overlay-actions">
          <GenderToggle compact />
          <button type="button" className="mbz-tab" onClick={onClose}>
            收起图鉴 ✕
          </button>
        </span>
      </header>

      <div className="mbz-wrap">
        <div className="mbz-intro">
          <h2 className="mbz-title">
            十六型<span className="mbz-u">人物手账</span>
            <span className="mbz-title-edition">{gender === 'female' ? '· 女版' : '· 男版'}</span>
          </h2>
          <p className="mbz-jp">十六型人物録 · コラージュ</p>
          <p className="mbz-note">
            点开任意一张看大图。角上的靶心与叉号标着这个人格最合得来 / 最合不来的类型，
            {gender === 'female' ? '四张' : '五张'}字条是这个人格的典型特征。
          </p>
          <span className="mbz-stamp" aria-hidden>
            十六型
            <small>COLLECTION</small>
          </span>
        </div>

        <div className="mbz-tabs" role="tablist" aria-label="按气质组筛选">
          {FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`mbz-tab${filter === tab.id ? ' on' : ''}`}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {groups.map((group) => (
          <section className="mbz-group" key={group.id}>
            <div className="mbz-gt">
              <span className="mbz-gno">FILE {group.no}</span>
              <h3>{group.name}</h3>
              <span className="mbz-dash" />
            </div>
            <div className="mbz-grid">
              {group.personas.map((persona) => {
                const flatIndex = PERSONAS.findIndex((item) => item.code === persona.code)
                return (
                  <button
                    type="button"
                    key={persona.code}
                    data-index={flatIndex}
                    ref={(el) => {
                      cardRefs.current[flatIndex] = el
                    }}
                    className={`mbz-card${seen.has(flatIndex) ? ' in' : ''}`}
                    style={{ transitionDelay: `${(flatIndex % 4) * 60}ms` }}
                    onClick={() => setZoomIndex(flatIndex)}
                    aria-label={`查看 ${persona.code} ${persona.name} 大图`}
                  >
                    <span className="mbz-paper" style={{ ['--mbz-tilt' as string]: `${TILTS[flatIndex % TILTS.length]}deg` }}>
                      <span className="mbz-pin" aria-hidden />
                      <img src={personaImageUrl(persona.code, gender)} alt={`${persona.code} ${persona.name}`} loading="lazy" draggable={false} />
                      <span className="mbz-row">
                        <span className="mbz-code">{persona.code}</span>
                        <span className="mbz-name">{persona.name}</span>
                        <span className="mbz-gname" style={{ color: group.color }}>
                          {group.name}
                        </span>
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        ))}

        {gender === 'male' && (
          <div className="mbz-credit">角色原画与设定 © @tohiro1（志島とひろ） · 中文版仅作个人收藏展示</div>
        )}
      </div>

      {zoomIndex !== null && <Lightbox startIndex={zoomIndex} onClose={() => setZoomIndex(null)} />}
    </div>,
    document.body,
  )
}
