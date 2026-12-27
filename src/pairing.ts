export interface Pairing {
  roomId: string
  key: string
  /** `userId` of the partner device, set on the first successful connection. */
  pin?: string
}

const ROOM_BYTES = 16
const KEY_BYTES = 24
// Unpadded base64url lengths of 16 and 24 bytes.
const LINK = /(?:^|#)pair=v1\.([\w-]{22})\.([\w-]{32})$/

const randomBase64Url = (length: number): string =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(length))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

export const createPairing = (): Pairing => ({
  roomId: randomBase64Url(ROOM_BYTES),
  key: randomBase64Url(KEY_BYTES),
})

export const buildLink = (base: string, { roomId, key }: Pairing): string =>
  `${base}#pair=v1.${roomId}.${key}`

/** Accepts a full link or only its fragment. */
export const parseLink = (text: string): Pairing | null => {
  const [, roomId, key] = LINK.exec(text.trim()) ?? []
  return roomId && key ? { roomId, key } : null
}

/** Opening the same link again must not remove an existing pin. */
export const mergePairing = (current: Pairing | null, next: Pairing): Pairing =>
  current?.roomId === next.roomId && current.key === next.key ? current : next

export const isPairing = (value: unknown): value is Pairing => {
  if (typeof value !== 'object' || value === null) return false
  const { roomId, key, pin } = value as Record<string, unknown>
  return (
    typeof roomId === 'string' &&
    typeof key === 'string' &&
    (pin === undefined || typeof pin === 'string')
  )
}

export const isForeign = (pairing: Pairing, userId: string): boolean =>
  pairing.pin !== undefined && pairing.pin !== userId
