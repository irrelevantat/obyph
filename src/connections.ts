import { isPairing, type Pairing } from './pairing'
import { TURNS, type Turn } from './zoom'

/** A baby device that this parent device was connected to. */
export interface Connection extends Pairing {
  pin: string
  /** Null until somebody types one. The default follows the language. */
  name: string | null
  /** Times in milliseconds. Null for a pairing from before there was a list. */
  firstAt: number | null
  lastAt: number | null
  /** How its picture is turned here. Each baby device stands in its own way. */
  turn: Turn
}

const MAX_CONNECTIONS = 8
export const MAX_NAME = 40

export const isSameLink = (a: Pairing, b: Pairing): boolean =>
  a.roomId === b.roomId && a.key === b.key

const parseTime = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

const parseName = (value: unknown): string | null =>
  (typeof value === 'string' && value.trim().slice(0, MAX_NAME).trim()) || null

const parseConnection = (value: unknown): Connection | null => {
  if (!isPairing(value) || value.pin === undefined) return null
  const { roomId, key, pin } = value
  const { name, firstAt, lastAt, turn } = value as unknown as Record<string, unknown>
  return {
    roomId,
    key,
    pin,
    name: parseName(name),
    firstAt: parseTime(firstAt),
    lastAt: parseTime(lastAt),
    turn: TURNS.find((known) => known === turn) ?? 0,
  }
}

/** Latest first, each link once, and not too many. */
const tidy = (list: readonly Connection[]): Connection[] =>
  list
    .toSorted((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
    .filter((entry, i, all) => all.findIndex((other) => isSameLink(entry, other)) === i)
    .slice(0, MAX_CONNECTIONS)

/** Damaged entries are left out, the others stay. */
export const parseConnections = (data: unknown): Connection[] =>
  Array.isArray(data) ? tidy(data.map(parseConnection).filter((entry) => entry !== null)) : []

/** For a pairing with a pin. `now` is null if nobody knows when it was used. */
export const addConnection = (
  list: readonly Connection[],
  { roomId, key, pin }: Pairing,
  now: number | null,
): Connection[] =>
  pin === undefined || list.some((entry) => isSameLink(entry, { roomId, key }))
    ? [...list]
    : tidy([{ roomId, key, pin, name: null, firstAt: now, lastAt: now, turn: 0 }, ...list])

/** Changes an entry if it is still there. One that was removed does not come back. */
export const updateConnection = (
  list: readonly Connection[],
  pairing: Pairing,
  change: Partial<Pick<Connection, 'name' | 'lastAt' | 'turn'>>,
): Connection[] =>
  tidy(
    list.map((entry) => {
      if (!isSameLink(entry, pairing)) return entry
      const next = { ...entry, ...change }
      return { ...next, name: parseName(next.name) }
    }),
  )

export const removeConnection = (list: readonly Connection[], pairing: Pairing): Connection[] =>
  list.filter((entry) => !isSameLink(entry, pairing))
