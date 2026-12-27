import { PROTOCOL_VERSION } from './config'
import type { Role } from './storage'

export type Message =
  /** Sent by both sides first. `seen` tells the partner that its own hello has arrived. */
  | { type: 'hello'; role: Role; seen: boolean }
  /** `mic` and `camera` are false while the device delivers no usable signal. */
  | { type: 'hb'; level: number; mic: boolean; camera: boolean }

export type WireMessage = Message & { v: number }

type Fields = Record<string, unknown>

export const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

/** One parser per type. Each returns a fresh object, so unknown extra fields never get through. */
const parsers: { [T in Message['type']]: (m: Fields) => Extract<Message, { type: T }> | null } = {
  hello: ({ role, seen }) =>
    (role === 'baby' || role === 'parent') && isBool(seen) ? { type: 'hello', role, seen } : null,
  hb: ({ level, mic, camera }) =>
    inRange(level, 0, 100) && isBool(mic) && isBool(camera)
      ? { type: 'hb', level, mic, camera }
      : null,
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
