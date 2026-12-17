import { Suspense, lazy, useCallback, useEffect, useState, type ReactElement } from 'react'
import { clearLegacyDb } from './db'
import ErrorBoundary from './ErrorBoundary'
import Chat from './pages/Chat'
import MoodTracker from './pages/MoodTracker'
import Decision from './pages/Decision'
import Actions from './pages/Actions'
import Principles from './pages/Principles'
import Review from './pages/Review'
import Journal from './pages/Journal'
import MbtiTracker from './pages/MbtiTracker'
import Settings from './pages/Settings'
import Zodiac from './pages/Zodiac'
import FlashCards from './pages/FlashCards'
import StartupIntro from './components/StartupIntro'
import { INTRO_REPLAY_EVENT, isIntroEnabled } from './lib/startup-intro'

// 星环页依赖 three.js + 后处理，体积较大，单独分包按需加载
const Orbit = lazy(() => import('./pages/Orbit'))
// 人生大树依赖 framer-motion + lucide，单独分包
const LifeTreePage = lazy(() => import('./pages/life-tree/LifeTreePage'))
const ProjectPlan = lazy(() => import('./pages/ProjectPlan'))
const Experiences = lazy(() => import('./pages/Experiences'))

type PageId =
  | 'chat'
  | 'mood'
  | 'decision'
  | 'actions'
  | 'principles'
  | 'review'
  | 'journal'
  | 'mbti'
  | 'orbit'
  | 'tree'
  | 'zodiac'
  | 'flashcards'
  | 'settings'
  | 'plan'
  | 'experiences'

type Theme = 'auto' | 'light' | 'dark'

const THEME_KEY = 'life-os-theme'
/** 旧版 IndexedDB 清理标记：只清一次 */
const MIGRATED_KEY = 'life-os-migrated'

/** 线性图标（stroke = currentColor，跟随导航态变色发光） */
const ICONS: Record<PageId, ReactElement> = {
  chat: (
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H9l-4.2 3.4c-.3.25-.8 0-.8-.4V5.5Z" />
  ),
  mood: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.4 14.1c1.1 1.7 2.2 2.4 3.6 2.4s2.5-.7 3.6-2.4M9 9.7h.01M15 9.7h.01" />
    </>
  ),
  decision: (
    <>
      <path d="M12 3.5v17M6 20.5h12" />
      <path d="M12 6 5.5 8.5 3 13a3.2 3.2 0 0 0 6 0L6.5 8.5M12 6l6.5 2.5L21 13a3.2 3.2 0 0 1-6 0l2.5-4.5" />
    </>
  ),
  actions: <path d="M13.2 2.8 5 13.4h5.4L9.8 21.2 19 10.6h-5.4l3.4-7.8Z" />,
  principles: (
    <>
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5v-15Z" />
      <path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H19v3H6.5A1.5 1.5 0 0 1 5 19.5ZM9.5 7.5h5" />
    </>
  ),
  review: (
    <>
      <path d="M5 4.5h14v16H5z" />
      <path d="M8.5 9.5h7M8.5 13h7M8.5 16.5h4" />
      <path d="m7.6 9.4.5.5 1-1M7.6 12.9l.5.5 1-1M7.6 16.4l.5.5 1-1" />
    </>
  ),
  journal: (
    <>
      <path d="M16.8 3.7a2.1 2.1 0 0 1 3 3L8.5 18 4 19l1-4.5L16.8 3.7Z" />
      <path d="m14.5 6 3 3" />
    </>
  ),
  mbti: (
    <>
      <path d="M4 6.5h16M4 12h16M4 17.5h16" />
      <circle cx="8" cy="6.5" r="2" />
      <circle cx="15" cy="12" r="2" />
      <circle cx="10.5" cy="17.5" r="2" />
    </>
  ),
  orbit: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M20.5 9.5c1.4.7 1.5 1.9-.5 3.2-2.6 1.7-7 2.6-11 1.9-3-.5-4.6-1.7-4.5-2.9M3.6 13.8c-1.3-.8-1.2-2 .8-3.2 2.8-1.6 7.4-2.3 11.2-1.4" />
    </>
  ),
  tree: (
    <>
      <path d="M12 2.8 7.8 7.6h2.6L7 12h2.4L6 16.4h12L14.6 12H17l-3.4-4.4h2.6L12 2.8Z" />
      <path d="M12 16.4V21M9.6 21h4.8" />
    </>
  ),
  zodiac: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M12 7.2l1.35 2.7 3 .44-2.18 2.1.52 2.98L12 14.1l-2.69 1.32.52-2.98-2.18-2.1 3-.44L12 7.2Z" />
    </>
  ),
  flashcards: <></>,
  plan: <></>,
  experiences: <><path d="M6 3h9l4 4v14H6V3Z"/><path d="M14 3v5h5M9 12h7M9 16h5"/></>,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7" />
    </>
  ),
}

const NAV_GROUPS: { label: string; items: { id: PageId; label: string; desc: string }[] }[] = [
  {
    label: '日常',
    items: [
      { id: 'chat', label: '总控对话', desc: '说一句话，系统替你查数据、给判断、画图表' },
      { id: 'mood', label: '心情追踪', desc: '用一次轻量打卡，看清本周心情的变化' },
      { id: 'experiences', label: '经历记录', desc: '保留原素材，让 AI 的每一个发现都有依据' },
      { id: 'decision', label: '决策台', desc: '遇到犹豫的事，按流程走一遍，让原则替你做主' },
      { id: 'actions', label: '行动池', desc: '不知道做什么时，告诉系统你的现状，它替你挑一件事' },
    ],
  },
  {
    label: '沉淀',
    items: [
      { id: 'principles', label: '原则库', desc: '你的处事原则，决策时的依据' },
      { id: 'review', label: '每周复盘', desc: '用事实复盘行动、实验与状态，再决定下一周' },
      { id: 'journal', label: '决策日志', desc: '每一次决定的记录，方便事后复盘' },
    ],
  },
  {
    label: '探索',
    items: [
      { id: 'mbti', label: '人格变化', desc: '让 AI 从原则与决策中看见行为倾向的变化' },
      { id: 'orbit', label: '人生星环', desc: '把你的原则和决策摆成一片会公转的星系，走进去看' },
      { id: 'tree', label: '人生大树', desc: '把人生活成一棵树：向下扎根，向上生长，叶开花结果' },
      { id: 'zodiac', label: '生肖画像', desc: '打卡后让 AI 看看，今天的你最像哪个生肖的性格' },
    ],
  },
]

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items)

/** 这几页自带整屏画布，不用统一的标题排版 */
const FLUSH_PAGES: PageId[] = ['chat', 'orbit', 'tree']

function NavButton({ id, label, active, onNav }: { id: PageId; label: string; active: boolean; onNav: (p: PageId) => void }) {
  return (
    <button className={`nav-item${active ? ' active' : ''}`} onClick={() => onNav(id)}>
      <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {ICONS[id]}
      </svg>
      {label}
    </button>
  )
}

export default function App() {
  const [page, setPage] = useState<PageId>(() => {
    if (/^#project\/\d+$/.test(window.location.hash)) return 'plan'
    if (window.location.hash === '#flashcards') return 'flashcards'
    if (window.location.hash === '#zodiac') return 'zodiac'
    if (window.location.hash === '#actions') return 'actions'
    if (/^#experiences?(?:$|\/)|^#experience\//.test(window.location.hash)) return 'experiences'
    const saved = localStorage.getItem('life-os-page')
    if (saved === 'settings') return 'settings'
    return (ALL_ITEMS.find((n) => n.id === saved)?.id ?? 'chat') as PageId
  })
  const [planProjectId, setPlanProjectId] = useState(() => Number(window.location.hash.match(/^#project\/(\d+)$/)?.[1] ?? 0))
  const [theme, setTheme] = useState<Theme>(() => {
    const t = localStorage.getItem(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : 'auto'
  })
  const [ready, setReady] = useState(false)
  const [introRun, setIntroRun] = useState<number | null>(() => isIntroEnabled(localStorage) ? 0 : null)
  const closeIntro = useCallback(() => setIntroRun(null), [])

  useEffect(() => {
    let run = 0
    const replay = () => setIntroRun(++run)
    window.addEventListener(INTRO_REPLAY_EVENT, replay)
    return () => window.removeEventListener(INTRO_REPLAY_EVENT, replay)
  }, [])

  useEffect(() => {
    // 首次打开时清掉旧版 IndexedDB。只做一次：它是历史副本，留着只会被误当成备份再迁回 SQLite。
    if (localStorage.getItem(MIGRATED_KEY) === '1') {
      setReady(true)
      return
    }
    void clearLegacyDb().finally(() => {
      localStorage.setItem(MIGRATED_KEY, '1')
      setReady(true)
    })
  }, [])

  useEffect(() => {
    localStorage.setItem('life-os-page', page)
    if (page !== 'flashcards' && page !== 'zodiac' && page !== 'plan' && page !== 'experiences' &&
        (window.location.hash === '#flashcards' || window.location.hash === '#zodiac' || window.location.hash.startsWith('#project/') || window.location.hash.startsWith('#experience'))) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [page])

  useEffect(() => {
    const syncGallery = () => {
      const projectMatch = window.location.hash.match(/^#project\/(\d+)$/)
      if (projectMatch) { setPlanProjectId(Number(projectMatch[1])); setPage('plan'); window.scrollTo(0, 0) }
      else if (window.location.hash === '#flashcards') setPage('flashcards')
      else if (window.location.hash === '#zodiac') setPage('zodiac')
      else if (window.location.hash === '#actions') setPage('actions')
      else if (window.location.hash.startsWith('#experience')) setPage('experiences')
      else if (!window.location.hash) {
        const saved = localStorage.getItem('life-os-page')
        setPage(saved === 'settings' ? 'settings' : ALL_ITEMS.find((item) => item.id === saved)?.id ?? 'zodiac')
      }
    }
    window.addEventListener('hashchange', syncGallery)
    return () => window.removeEventListener('hashchange', syncGallery)
  }, [])

  const openGallery = () => {
    window.location.hash = 'flashcards'
    setPage('flashcards')
    window.scrollTo(0, 0)
  }
  const closeGallery = () => {
    window.location.hash = 'zodiac'
    setPage('zodiac')
    window.scrollTo(0, 0)
  }

  // 跨页导航：子页面（如人生大树指导书兜底按钮）通过事件请求跳页
  useEffect(() => {
    const onNav = (e: Event) => {
      const id = (e as CustomEvent<{ page?: string }>).detail?.page
      if (id === 'settings' || (id && ALL_ITEMS.some((n) => n.id === id))) setPage(id as PageId)
    }
    window.addEventListener('life-os-nav', onNav)
    return () => window.removeEventListener('life-os-nav', onNav)
  }, [])

  // 主题落盘并通知图表重新取色（ECharts 吃不到 CSS 变量，得靠事件触发重算）
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'auto') delete root.dataset.theme
    else root.dataset.theme = theme
    localStorage.setItem(THEME_KEY, theme)
    window.dispatchEvent(new Event('life-os-theme'))
  }, [theme])

  const current = ALL_ITEMS.find((n) => n.id === page) ?? {
    id: 'settings' as PageId,
    label: '设置',
    desc: '配置 AI 接口，获得智能分析与洞察',
  }

  return (
    <>
    <div className="layout" inert={introRun !== null} aria-hidden={introRun !== null ? true : undefined}>
      {page !== 'flashcards' && <aside className="sidebar">
        <div className="logo">
          <img className="logo-mark" src="/brand/life-os-mark.png" width="20" height="20" alt="" aria-hidden="true" />
          人生<span>系统</span>
        </div>
        <nav className="nav">
          {NAV_GROUPS.map((g) => (
            <div className="nav-group" key={g.label}>
              <div className="nav-group-label">{g.label}</div>
              {g.items.map((n) => (
                <NavButton key={n.id} id={n.id} label={n.label} active={page === n.id || (page === 'plan' && n.id === 'actions')} onNav={setPage} />
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <NavButton id="settings" label="设置" active={page === 'settings'} onNav={setPage} />
          <div className="theme-switch" role="group" aria-label="主题">
            {(
              [
                {
                  id: 'light',
                  title: '浅色',
                  icon: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M19.4 4.6l-1.6 1.6M6.2 17.8l-1.6 1.6',
                },
                { id: 'auto', title: '跟随系统', icon: 'M4 6h16M4 12h16M4 18h10' },
                {
                  id: 'dark',
                  title: '深色',
                  icon: 'M20.4 14.5A8.5 8.5 0 0 1 9.5 3.6a8.5 8.5 0 1 0 10.9 10.9Z',
                },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.title}
                className={`theme-btn${theme === t.id ? ' active' : ''}`}
                onClick={() => setTheme(t.id)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={t.icon} />
                </svg>
              </button>
            ))}
          </div>
          <div className="sidebar-foot">主库在你自己电脑的 SQLite（data/life-os.db），服务只监听 127.0.0.1。</div>
        </div>
      </aside>}
      <main tabIndex={-1} className={`main${FLUSH_PAGES.includes(page) ? ' main-flush' : ''}${page === 'mood' || page === 'plan' || page === 'experiences' ? ' main-wide' : ''}${page === 'experiences' ? ' main-experiences' : ''}${page === 'flashcards' ? ' main-flashcards' : ''}`}>
        {ready && (
          <ErrorBoundary key={page}>
            {page === 'chat' ? (
              <Chat />
            ) : page !== 'mood' && page !== 'tree' && page !== 'orbit' && page !== 'flashcards' && page !== 'plan' && page !== 'experiences' ? (
              <>
                <h1 className="page-title">{current.label}</h1>
                <p className="page-sub">{current.desc}</p>
              </>
            ) : null}
            {page === 'mood' && <MoodTracker onNav={setPage} />}
            {page === 'decision' && <Decision />}
            {page === 'actions' && <Actions />}
            {page === 'experiences' && <Suspense fallback={<div className="empty">正在打开经历记录…</div>}><Experiences /></Suspense>}
            {page === 'plan' && <Suspense fallback={<div className="empty">正在打开完整计划…</div>}><ProjectPlan key={planProjectId} projectId={planProjectId} onBack={() => setPage('actions')} /></Suspense>}
            {page === 'principles' && <Principles />}
            {page === 'review' && <Review onNav={setPage} />}
            {page === 'journal' && <Journal />}
            {page === 'mbti' && <MbtiTracker onNav={setPage} />}
            {page === 'zodiac' && <Zodiac onNav={setPage} onOpenGallery={openGallery} />}
            {page === 'flashcards' && <FlashCards onBack={closeGallery} />}
            {page === 'orbit' && (
              <Suspense fallback={<div className="empty">正在点燃星环…</div>}>
                <Orbit />
              </Suspense>
            )}
            {page === 'tree' && (
              <Suspense fallback={<div className="empty">正在种下你的树…</div>}>
                <LifeTreePage />
              </Suspense>
            )}
            {page === 'settings' && <Settings />}
          </ErrorBoundary>
        )}
      </main>
    </div>
    {introRun !== null && <StartupIntro key={introRun} onComplete={closeIntro} />}
    </>
  )
}
