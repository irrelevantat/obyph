import { LOSS_SECONDS, MOTION_LEVEL, MOTION_SECONDS, NOISE_LEVEL, NOISE_SECONDS } from './config'
import { isLanguage, type Language } from './i18n'
import {
  DEFAULT_LIGHT,
  DEFAULT_NIGHT,
  DEFAULT_VIEW,
  parseLight,
  parseNight,
  parseView,
  type LightSettings,
  type NightSettings,
  type ViewSettings,
} from './media/night/settings'
import { DEFAULT_QUALITY, isQuality, type Quality } from './media/quality'
import { isPairing, type Pairing } from './pairing'
import { isTheme, type Theme } from './theme'
import { inRange, isBool } from './validate'

export type Role = 'baby' | 'parent'

export interface Settings {
  lossSeconds: number
  noiseAlarm: boolean
  noiseLevel: number
  noiseSeconds: number
  motionAlarm: boolean
  /** Share of the picture, from 0 to 1. */
  motionLevel: number
  motionSeconds: number
  quality: Quality
  night: NightSettings
  view: ViewSettings
  light: LightSettings
  language: Language
  /** Of the running parent screen. */
  theme: Theme
  /** Where this device stood last time, so the app opens there again. */
  place: Role | null
}

export const DEFAULT_SETTINGS: Settings = {
  lossSeconds: LOSS_SECONDS.default,
  noiseAlarm: false,
  noiseLevel: NOISE_LEVEL.default,
  noiseSeconds: NOISE_SECONDS.default,
  motionAlarm: false,
  motionLevel: MOTION_LEVEL.default,
  motionSeconds: MOTION_SECONDS.default,
  quality: DEFAULT_QUALITY,
  night: DEFAULT_NIGHT,
  view: DEFAULT_VIEW,
  light: DEFAULT_LIGHT,
  language: 'de',
  theme: 'night',
  place: null,
}

const numberIn =
  ({ min, max }: { min: number; max: number }) =>
  (value: unknown): number | null =>
    inRange(value, min, max) ? value : null

/** Old or damaged stored data falls back to the default, value by value. */
const parsers: { [K in keyof Settings]: (value: unknown) => Settings[K] | null } = {
  lossSeconds: numberIn(LOSS_SECONDS),
  noiseAlarm: (value) => (isBool(value) ? value : null),
  noiseLevel: numberIn(NOISE_LEVEL),
  noiseSeconds: numberIn(NOISE_SECONDS),
  motionAlarm: (value) => (isBool(value) ? value : null),
  motionLevel: numberIn(MOTION_LEVEL),
  motionSeconds: numberIn(MOTION_SECONDS),
  quality: (value) => (isQuality(value) ? value : null),
  night: parseNight,
  view: parseView,
  light: parseLight,
  language: (value) => (isLanguage(value) ? value : null),
  theme: (value) => (isTheme(value) ? value : null),
  place: (value) => (value === 'baby' || value === 'parent' ? value : null),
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

/** Version 1 had three steps in place of the limit. */
const SENSITIVITIES = new Map<unknown, number>([
  ['low', 0.08],
  ['medium', 0.03],
  ['high', 0.01],
])

export const parseSettings = (data: unknown): Settings => {
  const stored = { ...(typeof data === 'object' ? data : null) } as Record<string, unknown>
  stored.motionLevel ??= SENSITIVITIES.get(stored.motionSensitivity)
  const entries = Object.entries(DEFAULT_SETTINGS).map(([key, fallback]) => [
    key,
    parsers[key as keyof Settings](stored[key]) ?? fallback,
  ])
  return Object.fromEntries(entries) as Settings
}

export const loadSettings = (): Settings => parseSettings(read('settings'))

export const saveSettings = (change: Partial<Settings>): void =>
  write('settings', { ...loadSettings(), ...change })
