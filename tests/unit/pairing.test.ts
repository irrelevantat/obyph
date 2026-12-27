import { describe, expect, test } from 'vitest'
import {
  buildLink,
  createPairing,
  isForeign,
  isPairing,
  mergePairing,
  parseLink,
} from '../../src/pairing'

describe('pairing', () => {
  test('creates unique secrets of the required length', () => {
    const a = createPairing()
    const b = createPairing()
    // 22 and 32 base64url characters are 128 and 192 bits.
    expect(a.roomId).toMatch(/^[\w-]{22}$/)
    expect(a.key).toMatch(/^[\w-]{32}$/)
    expect(a).not.toEqual(b)
  })

  test('link round trip, as a full link and as a fragment', () => {
    const pairing = createPairing()
    const link = buildLink('https://example.github.io/obyph/', pairing)
    expect(parseLink(` ${link}\n`)).toEqual(pairing)
    expect(parseLink(new URL(link).hash)).toEqual(pairing)
    expect(new URL(link).search).toBe('')
  })

  test.each([
    '',
    '#parent',
    '#pair=v1.short.key',
    `#pair=v2.${'a'.repeat(22)}.${'b'.repeat(32)}`,
    `#pair=v1.${'a'.repeat(22)}.${'b'.repeat(33)}`,
    `#pair=v1.${'a'.repeat(21)}<.${'b'.repeat(32)}`,
  ])('rejects %j', (text) => expect(parseLink(text)).toBeNull())

  test('the same link keeps the pin, a new link drops it', () => {
    const pinned = { ...createPairing(), pin: 'user' }
    const { roomId, key } = pinned
    expect(mergePairing(pinned, { roomId, key })).toBe(pinned)
    const next = createPairing()
    expect(mergePairing(pinned, next)).toBe(next)
    expect(mergePairing(null, next)).toBe(next)
  })

  test('only a different user is foreign, and only after pinning', () => {
    const pairing = createPairing()
    expect(isForeign(pairing, 'x')).toBe(false)
    expect(isForeign({ ...pairing, pin: 'x' }, 'x')).toBe(false)
    expect(isForeign({ ...pairing, pin: 'x' }, 'y')).toBe(true)
  })

  test('recognises stored pairings', () => {
    expect(isPairing(createPairing())).toBe(true)
    expect(isPairing({ roomId: 'a', key: 'b', pin: 3 })).toBe(false)
    expect(isPairing(null)).toBe(false)
  })
})
