import { PROTOCOL_VERSION } from './config'
import {
  parseCameraCaps,
  parseCameraValues,
  parseLight,
  parseNight,
  type CameraCaps,
  type CameraValues,
  type LightSettings,
  type NightSettings,
} from './media/night/settings'
import { isQuality, type Quality } from './media/quality'
import type { Role } from './storage'
import { inRange, isBool, isShortText } from './validate'

const FILTER_PATHS = ['off', 'worker', 'canvas', 'failed'] as const
export type FilterPath = (typeof FILTER_PATHS)[number]

/** What the baby device really does, as opposed to what was asked for. */
export interface BabyState {
  quality: Quality
  /** Camera settings reported by the browser. Zero if unknown. */
  width: number
  height: number
  frameRate: number
  /** Encoder limit in bits per second, 0 if none is active. */
  maxBitrate: number
  camera: CameraValues
  /** How the N4 filter runs, and how many frames per second it manages. */
  filterPath: FilterPath
  filterFps: number
  /** Whether the red night light is showing. */
  lightOn: boolean
  /** Name of the last error while applying settings, or an empty string. */
  error: string
}

export type Message =
  /** Sent by both sides first. `seen` tells the partner that its own hello has arrived. */
  | { type: 'hello'; role: Role; seen: boolean }
  /** `mic` and `camera` are false while the device delivers no usable signal. */
  | { type: 'hb'; level: number; mic: boolean; camera: boolean }
  | { type: 'setQuality'; quality: Quality }
  | { type: 'setNight'; night: NightSettings }
  | { type: 'setLight'; light: LightSettings }
  | { type: 'caps'; caps: CameraCaps }
  | { type: 'state'; state: BabyState }

export type WireMessage = Message & { v: number }

type Fields = Record<string, unknown>

const parseState = (data: unknown): BabyState | null => {
  if (typeof data !== 'object' || data === null) return null
  const fields = data as Fields
  const { quality, width, height, frameRate, maxBitrate, filterFps, lightOn, error } = fields
  const filterPath = FILTER_PATHS.find((path) => path === fields.filterPath)
  return isQuality(quality) &&
    inRange(width, 0, 10_000) &&
    inRange(height, 0, 10_000) &&
    inRange(frameRate, 0, 1000) &&
    inRange(maxBitrate, 0, 1e9) &&
    filterPath !== undefined &&
    inRange(filterFps, 0, 1000) &&
    isBool(lightOn) &&
    isShortText(error)
    ? {
        quality,
        width,
        height,
        frameRate,
        maxBitrate,
        camera: parseCameraValues(fields.camera),
        filterPath,
        filterFps,
        lightOn,
        error,
      }
    : null
}

/** One parser per type. Each returns a fresh object, so unknown extra fields never get through. */
const parsers: { [T in Message['type']]: (m: Fields) => Extract<Message, { type: T }> | null } = {
  hello: ({ role, seen }) =>
    (role === 'baby' || role === 'parent') && isBool(seen) ? { type: 'hello', role, seen } : null,
  hb: ({ level, mic, camera }) =>
    inRange(level, 0, 100) && isBool(mic) && isBool(camera)
      ? { type: 'hb', level, mic, camera }
      : null,
  setQuality: ({ quality }) => (isQuality(quality) ? { type: 'setQuality', quality } : null),
  setNight: ({ night }) => {
    const parsed = parseNight(night)
    return parsed && { type: 'setNight', night: parsed }
  },
  setLight: ({ light }) => {
    const parsed = parseLight(light)
    return parsed && { type: 'setLight', light: parsed }
  },
  caps: ({ caps }) => ({ type: 'caps', caps: parseCameraCaps(caps) }),
  state: ({ state }) => {
    const parsed = parseState(state)
    return parsed && { type: 'state', state: parsed }
  },
}

export const encode = (message: Message): WireMessage => ({ v: PROTOCOL_VERSION, ...message })

/** Returns null for anything that is not a well-formed message of this protocol version. */
export const parseMessage = (data: unknown): Message | null => {
  if (typeof data !== 'object' || data === null) return null
  const fields = data as Fields
  if (fields.v !== PROTOCOL_VERSION || typeof fields.type !== 'string') return null
  if (!Object.hasOwn(parsers, fields.type)) return null
  return parsers[fields.type as Message['type']](fields)
}
