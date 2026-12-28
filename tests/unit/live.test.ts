import { describe, expect, test } from 'vitest'
import { FRESH_MS } from '../../src/config'
import { liveStatus, stageMode, type Signals } from '../../src/live'
import { FRAMES_MS, PictureClock } from '../../src/picture'
import { decodedFrames } from '../../src/stats'

const fine: Signals = {
  connected: true,
  micOk: true,
  lostMs: null,
  beatMs: 500,
  soundBlocked: false,
  picture: 'live',
}

describe('live status', () => {
  test.each<[string, Partial<Signals>, string, string]>([
    ['everything arrives', {}, 'live', 'live'],
    ['a silent microphone', { micOk: false }, 'noSound', 'live'],
    [
      'a silent microphone before the first sound',
      { micOk: false, beatMs: null },
      'noSound',
      'live',
    ],
    ['an outage', { connected: false, lostMs: 42_000, beatMs: 52_000 }, 'lost', 'stale'],
    ['no heartbeat yet', { connected: false, beatMs: null }, 'connecting', 'waiting'],
    ['a late heartbeat', { beatMs: FRESH_MS + 1 }, 'late', 'stale'],
    ['blocked sound', { soundBlocked: true }, 'muted', 'live'],
    ['sound only by choice', { picture: 'off' }, 'soundOnly', 'audio'],
    ['a frozen or missing picture', { picture: 'missing' }, 'soundOnly', 'stale'],
    ['a new connection without a frame', { picture: 'pending' }, 'connecting', 'waiting'],
  ])('%s', (_, change, status, stage) => {
    const signals = { ...fine, ...change }
    expect(liveStatus(signals).kind).toBe(status)
    expect(stageMode(signals)).toBe(stage)
  })

  test('the first row that applies wins', () => {
    const everything: Signals = {
      connected: true,
      micOk: false,
      lostMs: 1000,
      beatMs: 20_000,
      soundBlocked: true,
      picture: 'missing',
    }
    expect(liveStatus(everything)).toEqual({ kind: 'noSound' })
    const heard = { ...everything, micOk: true }
    expect(liveStatus(heard)).toEqual({ kind: 'lost', ms: 1000 })
    expect(liveStatus({ ...heard, lostMs: null })).toEqual({ kind: 'late', ms: 20_000 })
    expect(liveStatus({ ...heard, lostMs: null, beatMs: 0 }).kind).toBe('muted')
  })

  test('it is live only while picture and sound both arrive', () => {
    for (const micOk of [true, false]) {
      for (const beatMs of [null, 0, 9000]) {
        for (const soundBlocked of [true, false]) {
          for (const picture of ['live', 'pending', 'missing', 'off'] as const) {
            const signals = { ...fine, micOk, beatMs, soundBlocked, picture }
            const all = micOk && beatMs === 0 && !soundBlocked && picture === 'live'
            expect(liveStatus(signals).kind === 'live').toBe(all)
          }
        }
      }
    }
  })
})

describe('picture clock', () => {
  /** Ten frames per second until `end`, looked at every half second. */
  const play = (offset: number, end: number, to: number) => {
    const clock = new PictureClock()
    let staleAt: number | null = null
    for (let now = 0; now <= to; now += 50) {
      if (now % FRAMES_MS === offset) clock.push(Math.floor(Math.min(now, end) / 100), now)
      if (now > 1000 && !clock.fresh(now)) staleAt ??= now
    }
    return staleAt
  }

  test('a picture that stands still is noticed within 4 seconds, but not too early', () => {
    for (let offset = 0; offset < FRAMES_MS; offset += 50) {
      const after = (play(offset, 10_000, 20_000) ?? Infinity) - 10_000
      expect(after).toBeGreaterThanOrEqual(2500)
      // The page looks four times per second.
      expect(after + 250).toBeLessThanOrEqual(4000)
    }
    expect(play(0, Infinity, 60_000)).toBeNull()
  })

  test('starts without a picture and forgets the count of the old connection', () => {
    const clock = new PictureClock()
    expect(clock.fresh(0)).toBe(false)
    clock.push(0, 0)
    expect(clock.fresh(0)).toBe(false)
    clock.push(500, 500)
    expect(clock.fresh(500)).toBe(true)
    clock.push(null, 10_000)
    clock.push(3, 10_500)
    expect(clock.fresh(10_500)).toBe(true)
    expect(clock.moving(13_000)).toBe(false)
  })

  test('a look that comes late does not make the picture old', () => {
    const clock = new PictureClock()
    clock.push(1, 0)
    clock.push(900, 60_000)
    expect(clock.fresh(60_000)).toBe(true)
  })
})

test('counts the frames of all received videos', () => {
  const video = { id: 'v', type: 'inbound-rtp', kind: 'video' }
  expect(decodedFrames([])).toBeNull()
  expect(decodedFrames([{ ...video, kind: 'audio' }])).toBeNull()
  expect(
    decodedFrames([
      { ...video, framesDecoded: 7 },
      { ...video, framesDecoded: 5 },
    ]),
  ).toBe(12)
  expect(decodedFrames([video])).toBe(0)
})
