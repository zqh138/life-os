export const INTRO_PREFERENCE_KEY = 'life-os-intro-enabled'
export const INTRO_REPLAY_EVENT = 'life-os-replay-intro'
export const INTRO_DURATION_MS = 4500
export const INTRO_EXIT_MS = 300
export const INTRO_REDUCED_DURATION_MS = 900
export const INTRO_REDUCED_EXIT_MS = 150

type IntroStorage = Pick<Storage, 'getItem' | 'setItem'>

export function isIntroEnabled(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(INTRO_PREFERENCE_KEY) !== '0'
  } catch {
    // 存储不可用时不阻挡用户进入工作台。
    return false
  }
}

export function saveIntroPreference(storage: IntroStorage, enabled: boolean): boolean {
  try {
    storage.setItem(INTRO_PREFERENCE_KEY, enabled ? '1' : '0')
    return true
  } catch {
    return false
  }
}
