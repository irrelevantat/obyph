import { PROTOCOL_VERSION } from './config'
import { isQuality, type Quality } from './media/quality'
import type { Role } from './storage'

/** What the baby device really does, as opposed to what was asked for. */
export interface BabyState {
  quality: Quality
  /** Camera settings reported by the browser. Zero if unknown. */
  width: number
  height: number
  frameRate: number
  /** Encoder limit in bits per second, 0 if none is active. */
  maxBitrate: number
  /** Name of the last error while applying settings, or an empty string. */
  error: string
}

export type Message =
  /** Sent by both sides first. `seen` tells the partner that its own hello has arrived. */
  | { type: 'hello'; role: Role; seen: boolean }
  /** `mic` and `camera` are false while the device delivers no usable signal. */
  | { type: 'hb'; level: number; mic: boolean; camera: boolean }
  | { type: 'setQuality'; quality: Quality }
  | { type: 'state'; state: BabyState }

export type WireMessage = Message & { v: number }

type Fields = Record<string, unknown>

export const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max

const isShortText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 100

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

const parseState = (data: unknown): BabyState | null => {
  if (typeof data !== 'object' || data === null) return null
  const { quality, width, height, frameRate, maxBitrate, error } = data as Fields
  return isQuality(quality) &&
    inRange(width, 0, 10_000) &&
    inRange(height, 0, 10_000) &&
    inRange(frameRate, 0, 1000) &&
    inRange(maxBitrate, 0, 1e9) &&
    isShortText(error)
    ? { quality, width, height, frameRate, maxBitrate, error }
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
