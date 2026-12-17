import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Info, X } from 'lucide-react'
import { ZODIACS, zodiacCardUrl, zodiacThumbUrl } from '../zodiac'
import './flash-cards.css'

const wrap = (index: number) => (index + ZODIACS.length) % ZODIACS.length

export default function FlashCards({ onBack }: { onBack: () => void }) {
  const [selected, setSelected] = useState(3)
  const [failed, setFailed] = useState<number[]>([])
  const [open, setOpen] = useState(false)
  const [frameState, setFrameState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const didSwipe = useRef(false)
  const meta = ZODIACS[selected]

  useEffect(() => {
    if (open) dialog.current?.showModal()
    else if (dialog.current?.open) dialog.current.close()
  }, [open])

  useEffect(() => {
    if (!open || frameState !== 'loading') return
    const poll = window.setInterval(() => {
      const doc = frame.current?.contentDocument
      if (doc && !doc.querySelector('#loading') && doc.querySelector('canvas, .fallback3d')) setFrameState('ready')
    }, 250)
    const timer = window.setTimeout(() => setFrameState('error'), 15000)
    return () => { window.clearTimeout(timer); window.clearInterval(poll) }
  }, [open, frameState, attempt])

  const move = (step: number) => setSelected((old) => wrap(old + step))
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  const launch = () => { setFrameState('loading'); setOpen(true) }

  return (
    <div className="flash-gallery">
      <header className="flash-topbar">
        <nav className="flash-breadcrumb" aria-label="当前位置">
          <span className="flash-wordmark">人生系统</span><span aria-hidden="true">/</span>
          <button onClick={onBack}>生肖画像</button><span aria-hidden="true">/</span><span>闪卡馆</span>
        </nav>
        <button className="flash-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />返回生肖画像</button>
      </header>
      <div className="flash-heading">
        <div><h1>闪卡馆</h1><p>十二灵曜，一卡一性格</p></div>
        <p className="flash-disclaimer"><Info size={16} aria-hidden="true" />浏览闪卡不会改写今日画像。</p>
      </div>
      <section className="flash-carousel" aria-label="生肖闪卡轮播" aria-roledescription="轮播" tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault(); move(event.key === 'ArrowLeft' ? -1 : 1)
          }
        }}
        onPointerDown={(event) => { pointer.current = { x: event.clientX, y: event.clientY }; didSwipe.current = false }}
        onPointerUp={(event) => {
          const start = pointer.current; pointer.current = null
          if (!start) return
          const dx = event.clientX - start.x
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(event.clientY - start.y)) {
            didSwipe.current = true; move(dx < 0 ? 1 : -1)
          }
        }} onPointerCancel={() => { pointer.current = null }}>
        <button className="flash-arrow flash-prev" aria-label="上一张闪卡" onClick={() => move(-1)}><ChevronLeft size={28} aria-hidden="true" /></button>
        <div className="flash-card-stage">
          {ZODIACS.map((z, index) => {
            let offset = wrap(index - selected)
            if (offset > 6) offset -= 12
            const visible = Math.abs(offset) <= 2
            return (
              <button key={z.number} className={`flash-art${offset === 0 ? ' is-selected' : ''}`}
                style={{ '--offset': offset, '--shift': Math.sign(offset) * (Math.abs(offset) === 1 ? .96 : 1.72), '--distance': Math.abs(offset), '--angle': offset * -6, zIndex: 5 - Math.abs(offset) } as CSSProperties}
                aria-label={offset === 0 ? `查看${z.name}全息闪卡` : `选择${z.name}闪卡`}
                aria-hidden={!visible} tabIndex={visible ? 0 : -1} hidden={!visible} data-distance={Math.abs(offset)}
                onClick={(event) => {
                  if (didSwipe.current && event.detail > 0) { didSwipe.current = false; return }
                  didSwipe.current = false
                  if (offset === 0) launch(); else setSelected(index)
                }}>
                <span className="flash-art-crop">
                  {failed.includes(z.number) ? <span className="flash-art-error">{z.name}<small>卡面暂不可用<br />仍可查看全息闪卡</small></span> :
                    <img src={zodiacThumbUrl(z.number)} alt={`${z.name} · ${z.technique}`} draggable={false} decoding="async"
                      onError={() => setFailed((old) => old.includes(z.number) ? old : [...old, z.number])} />}
                </span>
              </button>
            )
          })}
        </div>
        <button className="flash-arrow flash-next" aria-label="下一张闪卡" onClick={() => move(1)}><ChevronRight size={28} aria-hidden="true" /></button>
      </section>
      <section className="flash-details" aria-label="所选闪卡介绍">
        <span className="flash-page-count">{String(meta.number).padStart(2, '0')}<span> / 12</span></span>
        <div aria-live="polite" aria-atomic="true"><h2>{meta.name} · {meta.technique}</h2><p className="flash-tagline">{meta.tagline}</p><p className="flash-personality">{meta.personality}</p></div>
        <button ref={trigger} className="flash-open" onClick={launch}>查看全息闪卡<ArrowRight size={20} aria-hidden="true" /></button>
      </section>
      <nav className="flash-index" aria-label="十二生肖闪卡">
        {ZODIACS.map((z, index) => <button key={z.number} aria-current={index === selected ? 'true' : undefined} onClick={() => setSelected(index)}>{z.name}</button>)}
      </nav>
      <dialog ref={dialog} className="flash-dialog" aria-labelledby="flash-dialog-title" onCancel={close} onClose={close}>
        <div className="flash-dialog-head"><h2 id="flash-dialog-title">{meta.name} · {meta.technique}</h2><button autoFocus className="flash-close" onClick={close} aria-label="关闭全息闪卡"><X size={22} aria-hidden="true" /></button></div>
        {open && <div className="flash-viewer">
          {frameState === 'loading' && <p className="flash-viewer-status" role="status">正在加载全息闪卡…</p>}
          <iframe ref={frame} key={`${meta.number}-${attempt}`} src={zodiacCardUrl(meta.number)} title={`${meta.name}全息闪卡`} />
          {frameState === 'error' && <div className="flash-viewer-error" role="alert"><p>全息闪卡暂未加载成功，请确认本机后端与素材库可用。</p><button className="btn" onClick={() => { setFrameState('loading'); setAttempt((old) => old + 1) }}>重新加载</button><a href={zodiacCardUrl(meta.number)} target="_blank" rel="noreferrer">单独打开闪卡</a></div>}
        </div>}
        <p className="flash-dialog-foot">拖动旋转 · 在卡页内切换正反面与材质 · 按 Esc 或关闭按钮返回卡廊</p>
      </dialog>
    </div>
  )
}
