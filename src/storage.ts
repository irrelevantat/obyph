import { LOSS_SECONDS, MOTION_LEVEL, MOTION_SECONDS, NOISE_LEVEL, NOISE_SECONDS } from './config'
import {
  addConnection,
  isSameLink,
  parseConnections,
  removeConnection,
  updateConnection,
  type Connection,
} from './connections'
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
  /** Only asked for in browsers that hide the Tailscale address. */
  tailscale: boolean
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
  tailscale: false,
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
  tailscale: (value) => (isBool(value) ? value : null),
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

/** Storage can be full or blocked. The session keeps working then, it just is not remembered. */
const write = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

const remove = (key: string): void => {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // Nothing stored if storage is blocked.
  }
}

// One slot per role, so opening a pairing link never overwrites a baby device's own pairing.
export const loadPairing = (role: Role): Pairing | null => {
  const value = read(`${role}.pairing`)
  return isPairing(value) ? value : null
}

export const savePairing = (role: Role, pairing: Pairing): void => {
  write(`${role}.pairing`, pairing)
}

export const clearPairing = (role: Role): void => remove(`${role}.pairing`)

const CONNECTIONS = 'parent.connections'

/** The baby devices this parent device was connected to, latest first. */
export const loadConnections = (): Connection[] => {
  const list = parseConnections(read(CONNECTIONS))
  const old = loadPairing('parent')
  if (!old?.pin) return list
  // Version 1 kept a single pairing in the slot that now holds a new link until its first connection.
  const moved = addConnection(list, old, null)
  if (write(CONNECTIONS, moved)) clearPairing('parent')
  return moved
}

/** A link that was opened, but has never connected. */
export const loadNewLink = (): Pairing | null => {
  loadConnections()
  const link = loadPairing('parent')
  return link?.pin === undefined ? link : null
}

/** Opening a known link again adds nothing. */
export const saveNewLink = (pairing: Pairing): void => {
  if (!loadConnections().some((entry) => isSameLink(entry, pairing))) savePairing('parent', pairing)
}

/** Call it with the pin of the first successful connection. */
export const rememberConnection = (pairing: Pairing): void => {
  const list = addConnection(loadConnections(), pairing, Date.now())
  const link = loadPairing('parent')
  if (write(CONNECTIONS, list) && link && isSameLink(link, pairing)) clearPairing('parent')
}

export const changeConnection = (
  pairing: Pairing,
  change: Partial<Pick<Connection, 'name' | 'lastAt' | 'turn'>>,
): void => {
  write(CONNECTIONS, updateConnection(loadConnections(), pairing, change))
}

/** Also for a new link. */
export const forgetConnection = (pairing: Pairing): void => {
  write(CONNECTIONS, removeConnection(loadConnections(), pairing))
  const link = loadPairing('parent')
  if (link && isSameLink(link, pairing)) clearPairing('parent')
}

export const forgetAllConnections = (): void => {
  clearPairing('parent')
  remove(CONNECTIONS)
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

export const saveSettings = (change: Partial<Settings>): void => {
  write('settings', { ...loadSettings(), ...change })
}
