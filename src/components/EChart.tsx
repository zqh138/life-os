import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'

type Option = echarts.EChartsCoreOption

interface Props {
  option: Option
  /** 容器高度，数字按 px 处理；默认 260 与 .chart-box 一致 */
  height?: number | string
  /** 事件名 -> 回调，例如 { click: (p) => ... } */
  onEvents?: Record<string, (params: unknown) => void>
  className?: string
}

/**
 * ECharts 轻量封装。
 * 只做四件事：初始化、随容器尺寸自适应、option 变化后重绘、卸载时销毁。
 * 任何一步出错都降级成一行提示文字，绝不把整个页面带崩。
 */
export default function EChart({ option, height = 260, onEvents, className }: Props) {
  const elRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  // 初始化 + 自适应 + 销毁
  useEffect(() => {
    const el = elRef.current
    if (!el) return
    let chart: echarts.ECharts | null = null
    try {
      chart = echarts.init(el, undefined, { renderer: 'canvas' })
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
      return
    }
    chartRef.current = chart

    let raf = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        try {
          chart?.resize()
        } catch {
          /* 容器尺寸异常时忽略 */
        }
      })
    })
    ro.observe(el)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      chart?.dispose()
      chartRef.current = null
    }
  }, [])

  // option 变化后重绘（notMerge=true，避免残留上一份配置）
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    try {
      chart.setOption(option, true)
      setFailed(null)
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }, [option])

  // 事件绑定
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || !onEvents) return
    const entries = Object.entries(onEvents)
    for (const [name, fn] of entries) chart.on(name, fn)
    return () => {
      for (const [name, fn] of entries) chart.off(name, fn)
    }
  }, [onEvents])

  if (failed) {
    return (
      <div className="empty" role="status">
        图表渲染失败：{failed}
      </div>
    )
  }

  return <div ref={elRef} className={className} style={{ width: '100%', height }} />
}