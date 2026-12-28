import { describe, expect, it } from 'vitest'
import { ALARM_PAUSE_MS } from '../../src/config'
import { PeakHistory } from '../../src/history'
import { MotionDetector, REST_MS } from '../../src/motion'
import { NoiseDetector } from '../../src/noise'
import { replay, type AlarmRule } from '../../src/replay'

const PAUSE = ALARM_PAUSE_MS / 1000
const sound = (seconds: number): AlarmRule => ({ seconds, rest: 0, pause: PAUSE })
const motion = (seconds: number): AlarmRule => ({ seconds, rest: REST_MS / 1000, pause: PAUSE })

/** `count` times the same value. */
const run = (value: number | null, count: number) => Array<number | null>(count).fill(value)

describe('replay', () => {
  it('needs the limit for long enough', () => {
    const values = [...run(0, 5), ...run(60, 3), ...run(0, 5)]
    expect(replay(values, 60, sound(2))).toEqual([7])
    expect(replay(values, 60, sound(3))).toEqual([])
    expect(replay(values, 61, sound(2))).toEqual([])
  })

  it('starts again after a break of sound, but not after a short rest of movement', () => {
    const values = [80, 80, 0, 80, 80]
    expect(replay(values, 50, sound(3))).toEqual([])
    expect(replay(values, 50, motion(3))).toEqual([3])
    expect(replay([80, 80, 0, 0, 80, 80], 50, motion(3))).toEqual([])
  })

  it('pauses after an alarm', () => {
    expect(replay(run(80, 130), 50, sound(2))).toEqual([2, 64, 126])
  })

  it('starts again after a gap without a measurement', () => {
    expect(replay([80, 80, null, 80, 80], 50, motion(3))).toEqual([])
  })
})

/** The same pseudorandom numbers on every run. */
const randomFrom = (seed: number) => () => {
  seed = (seed * 48_271) % 0x7fffffff
  return seed / 0x7fffffff
}

/** Active phases of 1 to 8 seconds with breaks in between, and whether a moment is in one of them. */
const nightOf = (random: () => number, breakOf: () => number) => {
  const ends: number[] = []
  while ((ends.at(-1) ?? 0) < NIGHT) {
    const length = ends.length % 2 === 0 ? breakOf() : 1 + random() * 7
    ends.push((ends.at(-1) ?? 0) + length)
  }
  return (second: number) => ends.findIndex((end) => second < end) % 2 === 1
}

const NIGHT = 60
const SEEDS = Array.from({ length: 40 }, (_, i) => (i + 1) * 7919)

/**
 * One second more or less can decide whether a short phase counts at all. So the real alarm has to lie
 * between the estimates for a rule that is one second shorter and one that is one second longer.
 */
const expectEstimate = (
  values: (number | null)[],
  limit: number,
  rule: AlarmRule,
  real: number | null,
) => {
  const first = (seconds: number) => replay(values, limit, { ...rule, seconds })[0] ?? Infinity
  expect(real ?? Infinity).toBeGreaterThanOrEqual(first(rule.seconds - 1))
  expect(real ?? Infinity).toBeLessThanOrEqual(first(rule.seconds + 1))
}

describe('compared with the detectors', () => {
  it.each([0.5, 1.5, 3, 5])('finds the noise alarm after %f s, give or take a second', (length) => {
    let alarms = 0
    for (const seed of SEEDS) {
      const random = randomFrom(seed)
      const loud = nightOf(random, () => 1 + random() * 7)
      const detector = new NoiseDetector(60, length * 1000)
      const history = new PeakHistory()
      let real: number | null = null
      for (let second = 0; second < NIGHT; second++) {
        // A heartbeat is never exactly on time.
        const now = second * 1000 + 300 + random() * 100
        const level = loud(now / 1000) ? 80 : 10
        history.push(level, now)
        if (detector.push(level, now)) real ??= second
      }
      expectEstimate(history.values(0, NIGHT * 1000), 60, sound(length), real)
      if (real !== null) alarms++
    }
    expect(alarms).toBeGreaterThan(10)
  })

  it.each([1, 2, 4, 6])('finds the motion alarm after %f s, give or take a second', (length) => {
    let alarms = 0
    for (const seed of SEEDS) {
      const random = randomFrom(seed)
      // Breaks of about REST_MS are left out: one value per second cannot tell whether they count.
      const moving = nightOf(random, () => (random() < 0.5 ? 1 + random() * 0.3 : 4 + random() * 4))
      const detector = new MotionDetector(0.03, length * 1000)
      const history = new PeakHistory()
      let real: number | null = null
      let shift = 0
      for (let now = 0; now < NIGHT * 1000; now += 200) {
        if (moving(now / 1000)) shift += 20
        // A bright spot that jumps on an uneven background.
        const blocks = Array.from({ length: 432 }, (_, block) =>
          (block + 432 - (shift % 432)) % 432 < 30 ? 200 : 40 + (block % 24) * 3,
        )
        const alarm = detector.push(blocks, now)
        if (detector.share !== null) history.push(detector.share, now)
        if (alarm) real ??= Math.floor(now / 1000)
      }
      expectEstimate(history.values(0, NIGHT * 1000), 0.03, motion(length), real)
      if (real !== null) alarms++
    }
    expect(alarms).toBeGreaterThan(10)
  })
})
