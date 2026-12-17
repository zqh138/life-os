import { useSyncExternalStore } from 'react'

/* MBTI 画像的「男版 / 女版」全局选择
 * 男版：@tohiro1（志島とひろ）原画，public/mbti-cards/
 * 女版：网络收集的韩风女拟人化，public/mbti-cards-female/
 * 选择持久化在 localStorage，默认男版。图鉴弹窗与追踪页共用同一状态。 */

export type PersonaGender = 'male' | 'female'

const STORAGE_KEY = 'life-os.mbti.gender'

function readInitial(): PersonaGender {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'female' ? 'female' : 'male'
  } catch {
    return 'male'
  }
}

let gender: PersonaGender = readInitial()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function getPersonaGender(): PersonaGender {
  return gender
}

export function setPersonaGender(next: PersonaGender) {
  if (next === gender) return
  gender = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* 隐私模式等场景下仅内存生效 */
  }
  emit()
}

export function usePersonaGender(): PersonaGender {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
    getPersonaGender,
  )
}

/** 该版本画像图片地址。两套图都按类型码命名（ENTP.jpg 等） */
export function personaImageUrl(code: string, version: PersonaGender = gender): string {
  return version === 'female' ? `/mbti-cards-female/${code}.jpg` : `/mbti-cards/${code}.jpg`
}
