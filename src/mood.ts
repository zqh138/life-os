export type MoodScore = 1 | 2 | 3 | 4 | 5

export const MOOD_LABELS: Record<MoodScore, string> = {
  1: '紧绷',
  2: '低落',
  3: '平稳',
  4: '轻松',
  5: '愉悦',
}

export function clampMood(value: number): MoodScore {
  if (!Number.isFinite(value)) return 3
  return Math.max(1, Math.min(5, Math.round(value))) as MoodScore
}
