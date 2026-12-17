import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { INTRO_DURATION_MS, INTRO_EXIT_MS, INTRO_REDUCED_DURATION_MS, INTRO_REDUCED_EXIT_MS } from '../lib/startup-intro'
import './startup-intro.css'

const PARTICLES = Array.from({ length: 24 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  top: `${(i * 23 + 7) % 100}%`,
  '--intro-delay': `${(i % 8) * 120}ms`,
  '--intro-size': `${i % 5 === 0 ? 3 : 1.5}px`,
}))

export default function StartupIntro({ onComplete }: { onComplete: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const skipRef = useRef<HTMLButtonElement>(null)
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const completed = useRef(false)
  const previousFocus = useRef(document.activeElement)

  const complete = useCallback(() => {
    if (completed.current) return
    completed.current = true
    onComplete()
    requestAnimationFrame(() => {
      const previous = previousFocus.current
      if (previous instanceof HTMLElement && previous.isConnected && previous !== document.body) {
        previous.focus({ preventScroll: true })
      } else {
        document.querySelector<HTMLElement>('.main')?.focus({ preventScroll: true })
      }
    })
  }, [onComplete])

  const dismiss = useCallback(() => {
    if (exitTimer.current || completed.current) return
    setLeaving(true)
    exitTimer.current = setTimeout(complete, reduced ? INTRO_REDUCED_EXIT_MS : INTRO_EXIT_MS)
  }, [complete, reduced])

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const duration = reduced ? INTRO_REDUCED_DURATION_MS : INTRO_DURATION_MS
    const exit = reduced ? INTRO_REDUCED_EXIT_MS : INTRO_EXIT_MS
    const timer = setTimeout(dismiss, duration - exit)
    return () => clearTimeout(timer)
  }, [dismiss, reduced])

  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    skipRef.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        dismiss()
      } else if (event.key === 'Tab') {
        event.preventDefault()
        skipRef.current?.focus({ preventScroll: true })
      }
    }
    const onVisibility = () => { if (document.hidden) complete() }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [complete, dismiss])

  useEffect(() => () => { if (exitTimer.current) clearTimeout(exitTimer.current) }, [])

  return (
    <section className={`startup-intro${leaving ? ' startup-intro--leaving' : ''}${reduced ? ' startup-intro--reduced' : ''}`}
      role="dialog" aria-modal="true" aria-labelledby="intro-heading" aria-describedby="intro-description">
      <div className="startup-intro__atmosphere" aria-hidden="true" />
      <div className="startup-intro__portrait" aria-hidden="true">
        <img src="/intro/life-os-guide-original.png" alt="" width="1086" height="1448" fetchPriority="high" onError={dismiss} />
      </div>
      <div className="startup-intro__shade" aria-hidden="true" />
      <div className="startup-intro__particles" aria-hidden="true">
        {PARTICLES.map((style, i) => <i key={i} style={style as CSSProperties} />)}
      </div>
      <svg className="startup-intro__constellation" viewBox="0 0 720 260" fill="none" aria-hidden="true">
        <path className="startup-intro__constellation-path" pathLength="1000" d="M20 180 Q130 160 180 92 T360 130 T580 70 L690 36 M180 92 L226 30 M360 130 L408 212 M580 70 L546 182" />
        <path className="startup-intro__constellation-echo" d="M0 226 C180 230 328 10 700 8 M28 244 C260 280 422 34 720 18" />
        {[[20, 180], [180, 92], [226, 30], [360, 130], [408, 212], [580, 70], [546, 182], [690, 36]].map(([cx, cy], i) => (
          <g key={i} className="startup-intro__star" style={{ '--intro-delay': `${600 + i * 100}ms` } as CSSProperties}>
            <circle cx={cx} cy={cy} r={i % 3 === 0 ? 3 : 2} />
            {i % 3 === 0 && <path d={`M${cx - 9} ${cy}h18 M${cx} ${cy - 9}v18`} />}
          </g>
        ))}
      </svg>
      <svg className="startup-intro__orbit" viewBox="0 0 1000 500" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="intro-orbit-color" x1="0" y1="500" x2="900" y2="0" gradientUnits="userSpaceOnUse">
            <stop stopColor="#9b94f7" stopOpacity="0" /><stop offset=".55" stopColor="#8fbcf0" /><stop offset="1" stopColor="#edf4ff" />
          </linearGradient>
        </defs>
        <path className="startup-intro__orbit-line" pathLength="1000" d="M-60 370 C100 490 800 245 900 120 C1020 -30 560 55 220 200" stroke="url(#intro-orbit-color)" strokeWidth="1.2" />
        <path className="startup-intro__orbit-comet" pathLength="1000" d="M-60 370 C100 490 800 245 900 120 C1020 -30 560 55 220 200" stroke="#e8f3ff" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <header className="startup-intro__header">
        <span className="startup-intro__brand"><img className="startup-intro__mark" src="/brand/life-os-mark.png" width="24" height="24" alt="" aria-hidden="true" />人生系统</span>
        <button ref={skipRef} type="button" className="startup-intro__skip" onClick={dismiss} aria-label="跳过开场动画，进入人生系统">跳过 <span aria-hidden="true">↗</span></button>
      </header>
      <div className="startup-intro__content">
        <div className="startup-intro__wordmark" aria-hidden="true">Life OS<span>Life OS</span></div>
        <h1 id="intro-heading">把选择，活成你的方向。</h1>
        <p id="intro-description">欢迎回到人生系统</p>
        <div className="startup-intro__journey" aria-hidden="true">
          <span>原则</span><i /><span>选择</span><i /><span>行动</span>
        </div>
      </div>
      <footer className="startup-intro__footer">
        <span>向下扎根 · 向上生长</span>
        <span className="startup-intro__keyboard">按 Esc 即可进入</span>
      </footer>
    </section>
  )
}
