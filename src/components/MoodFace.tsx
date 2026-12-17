import { clampMood } from '../mood'

type Props = {
  score: number
  className?: string
}

/**
 * 人生系统已有的五档心情脸：轮廓和五官随分数变化，颜色由页面主题令牌提供。
 */
export default function MoodFace({ score, className = '' }: Props) {
  const mood = clampMood(score)
  const line = {
    fill: 'none',
    stroke: 'var(--mood-face-line, #20293a)',
    strokeWidth: 2.55,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }

  return (
    <svg className={`mood-face ${className}`.trim()} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {mood === 2 ? (
        <path d="M24 3.2c6.2 1.8 14.2 4.7 17.3 10.2 3.2 5.8 2.7 16.8-1.6 23.1-4.5 6.6-15.8 8.9-23.1 6.8C9.5 41.2 5 33 6.2 25.7c1.1-6.7 8.3-11.1 17.8-22.5Z" fill="currentColor" />
      ) : mood === 5 ? (
        <path d="M24.6 3.1c10.5.1 18.7 8.5 18.2 19.3-.4 10.9-8.8 20.7-19.6 20.7-10.9 0-19-9.7-18.1-20.6C6 12 14.1 3.1 24.6 3.1Z" fill="currentColor" />
      ) : (
        <circle cx="24" cy="24" r="20" fill="currentColor" />
      )}
      {mood === 1 && (
        <>
          <path d="m12.8 16.2 7.1 3.2m15.3-3.2-7.1 3.2" {...line} />
          <path d="M14.4 31.7Q24 25.5 33.6 31.7" {...line} />
        </>
      )}
      {mood === 2 && (
        <>
          <ellipse cx="17.8" cy="19.3" rx="2.7" ry="3.6" fill="var(--mood-face-line, #20293a)" />
          <ellipse cx="29.4" cy="18.2" rx="2.7" ry="3.6" fill="var(--mood-face-line, #20293a)" />
          <path d="M19.1 29.5q4.8-3.6 9.7.2" {...line} />
        </>
      )}
      {mood === 3 && (
        <>
          <circle cx="17.2" cy="19.2" r="2" fill="var(--mood-face-line, #20293a)" />
          <circle cx="30.8" cy="19.2" r="2" fill="var(--mood-face-line, #20293a)" />
          <path d="M17.4 30h13.2" {...line} />
        </>
      )}
      {mood === 4 && (
        <>
          <path d="M14 18.5q3.2-2.9 6.1 0m13.9 0q-3.2-2.9-6.1 0" {...line} />
          <path d="M15.1 29.2Q24 34.4 32.9 29.2" {...line} />
        </>
      )}
      {mood === 5 && (
        <>
          <path d="M12.9 17.4q3.9 4.8 7.8 0m7.4 0q3.9 4.8 7.8 0" {...line} />
          <path d="M14.2 28Q24 38 33.8 28" {...line} />
        </>
      )}
    </svg>
  )
}
