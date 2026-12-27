import { LOSS_SECONDS, NOISE_LEVEL, NOISE_SECONDS } from './config'
import { DEFAULT_QUALITY, isQuality, type Quality } from './media/quality'
import { isPairing, type Pairing } from './pairing'

export type Role = 'baby' | 'parent'

export interface Settings {
  lossSeconds: number
  noiseAlarm: boolean
  noiseLevel: number
  noiseSeconds: number
  quality: Quality
}

export const DEFAULT_SETTINGS: Settings = {
  lossSeconds: LOSS_SECONDS.default,
  noiseAlarm: false,
  noiseLevel: NOISE_LEVEL.default,
  noiseSeconds: NOISE_SECONDS.default,
  quality: DEFAULT_QUALITY,
}

const PREFIX = 'obyph.v1.'

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null')
  } catch {
    return null
  }
}

const write = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage can be full or blocked. The session keeps working, it just is not remembered.
  }
}

// One slot per role, so opening a pairing link never overwrites a baby device's own pairing.
export const loadPairing = (role: Role): Pairing | null => {
  const value = read(`${role}.pairing`)
  return isPairing(value) ? value : null
}

export const savePairing = (role: Role, pairing: Pairing): void => write(`${role}.pairing`, pairing)

export const clearPairing = (role: Role): void => {
  try {
    localStorage.removeItem(`${PREFIX}${role}.pairing`)
  } catch {
    // Nothing stored if storage is blocked.
  }
}

export const loadSettings = (): Settings => {
  const stored = read('settings')
  if (typeof stored !== 'object' || stored === null) return { ...DEFAULT_SETTINGS }
  // Keep only known keys whose type still matches, so old or damaged data cannot break the app.
  const known = Object.entries(stored).filter(
    ([key, value]) =>
      key in DEFAULT_SETTINGS && typeof value === typeof DEFAULT_SETTINGS[key as keyof Settings],
  )
  const settings: Settings = { ...DEFAULT_SETTINGS, ...Object.fromEntries(known) }
  if (!isQuality(settings.quality)) settings.quality = DEFAULT_QUALITY
  return settings
}

export const saveSettings = (change: Partial<Settings>): void =>
  write('settings', { ...loadSettings(), ...change })
