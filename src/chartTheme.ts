import { useEffect, useState } from 'react'

/**
 * 图表配色。
 * ECharts 用 canvas 绘制，无法直接吃 CSS 变量（var(--x) 不是合法颜色），
 * 所以这里从根节点读取当前主题下的实际颜色值，供 setOption 使用。
 */

// 浅色 / 深色两套强调色，保证文字与图形在两套主题下都清晰
const ACCENT_LIGHT = ['#6558e8', '#0891b2', '#db2777', '#0e9f6e', '#c27803', '#1c64f2', '#ea580c', '#e02424']
const ACCENT_DARK = ['#8b7cf6', '#4fd8e8', '#f472b6', '#34d399', '#fbbf24', '#6ea8fe', '#fb923c', '#f26d6d']

/** 手动锁定（html[data-theme]）优先，其次跟随系统 */
export function isDarkMode(): boolean {
  if (typeof window === 'undefined') return false
  const t = document.documentElement.dataset.theme
  if (t === 'dark') return true
  if (t === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export interface ChartTheme {
  深色: boolean
  text1: string
  text2: string
  text3: string
  border: string
  surface: string
  surface2: string
  brand: string
  blue: string
  warn: string
  danger: string
  accents: string[]
}

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

export function chartTheme(): ChartTheme {
  const dark = isDarkMode()
  return {
    深色: dark,
    text1: cssVar('--text', dark ? '#e7e9f0' : '#191c22'),
    text2: cssVar('--text-2', dark ? '#9ba1b0' : '#5a6270'),
    text3: cssVar('--text-3', dark ? '#646c7d' : '#969eae'),
    border: cssVar('--border', dark ? 'rgba(255,255,255,0.07)' : 'rgba(23,28,38,0.09)'),
    surface: cssVar('--surface', dark ? '#101116' : '#ffffff'),
    surface2: cssVar('--surface-2', dark ? '#16181f' : '#f3f4f7'),
    brand: cssVar('--brand', dark ? '#8b7cf6' : '#6558e8'),
    blue: cssVar('--blue', dark ? '#6ea8fe' : '#1c64f2'),
    warn: cssVar('--warn', dark ? '#e8b93e' : '#c27803'),
    danger: cssVar('--danger', dark ? '#f26d6d' : '#e02424'),
    accents: dark ? ACCENT_DARK : ACCENT_LIGHT,
  }
}

/** 线性渐变（竖向），用于柱状图 / 面积图，让色块有层次 */
export function vGrad(color: string, fromAlpha = 1, toAlpha = 0.25) {
  return {
    type: 'linear' as const,
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: withAlpha(color, fromAlpha) },
      { offset: 1, color: withAlpha(color, toAlpha) },
    ],
  }
}

/** 横向渐变，用于横向柱状图 */
export function hGrad(color: string, fromAlpha = 0.35, toAlpha = 1) {
  return {
    type: 'linear' as const,
    x: 0,
    y: 0,
    x2: 1,
    y2: 0,
    colorStops: [
      { offset: 0, color: withAlpha(color, fromAlpha) },
      { offset: 1, color: withAlpha(color, toAlpha) },
    ],
  }
}

/** 把 #rrggbb 转成 rgba，方便做渐变与阴影 */
export function withAlpha(color: string, alpha: number): string {
  const hex = color.trim()
  if (!hex.startsWith('#')) return hex
  let r: number
  let g: number
  let b: number
  if (hex.length === 4) {
    r = parseInt(hex[1] + hex[1], 16)
    g = parseInt(hex[2] + hex[2], 16)
    b = parseInt(hex[3] + hex[3], 16)
  } else {
    r = parseInt(hex.slice(1, 3), 16)
    g = parseInt(hex.slice(3, 5), 16)
    b = parseInt(hex.slice(5, 7), 16)
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** 统一的提示框样式 */
export function tooltipStyle(t: ChartTheme) {
  return {
    backgroundColor: t.surface,
    borderColor: t.border,
    borderWidth: 1,
    textStyle: { color: t.text1, fontSize: 12 },
    extraCssText: 'border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.14);',
  }
}

/** 统一的坐标轴文字样式 */
export function axisLabel(t: ChartTheme) {
  return { color: t.text3, fontSize: 11 }
}

/** 统一的网格线样式 */
export function splitLine(t: ChartTheme) {
  return { lineStyle: { color: t.border, type: 'dashed' as const } }
}

/**
 * 主题版本号：系统浅色/深色切换、或侧栏手动锁主题时会 +1。
 * 图表的 option 用 useMemo 计算时请把它放进依赖数组，
 * 这样切换主题后会重新取色并 setOption。
 */
export function useThemeVersion(): number {
  const [v, setV] = useState(0)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setV((x) => x + 1)
    mq.addEventListener('change', onChange)
    window.addEventListener('life-os-theme', onChange)
    return () => {
      mq.removeEventListener('change', onChange)
      window.removeEventListener('life-os-theme', onChange)
    }
  }, [])
  return v
}
