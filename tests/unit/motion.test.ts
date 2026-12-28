import { expect, test } from 'vitest'
import { changedShare, FRAME, MotionDetector, toBlocks, type Blocks } from '../../src/motion'
import { DEFAULT_SETTINGS, parseSettings } from '../../src/storage'

/** The most and the least sensitive step of version 1. */
const HIGH = 0.01
const LOW = 0.08

type Scene = (x: number, y: number) => number

/** Repeatable random numbers with a normal distribution. */
let seed = 1
const random = (): number => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const gauss = (): number => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random())

const shoot = (scene: Scene, noise = 2): Blocks => {
  const rgba = new Uint8ClampedArray(FRAME.width * FRAME.height * 4)
  for (let i = 0; i < rgba.length / 4; i++) {
    const value = scene(i % FRAME.width, Math.floor(i / FRAME.width))
    for (let channel = 0; channel < 3; channel++) rgba[i * 4 + channel] = value + noise * gauss()
    rgba[i * 4 + 3] = 255
  }
  return toBlocks(rgba)
}

/** A cot in side light. */
const room: Scene = (x, y) => 60 + x * 0.6 + (y > 30 && y < 60 ? 50 : 0)
const dark: Scene = (x, y) => room(x, y) / 10
const flat: Scene = () => 40
/** A bright square of 12 pixels, which covers about 2 % of the picture. */
const withHand =
  (scene: Scene, left: number, contrast = 60): Scene =>
  (x, y) =>
    scene(x, y) + (x >= left && x < left + 12 && y >= 32 && y < 44 ? contrast : 0)

/** Five pictures per second. Returns the time of the first alarm, or null. */
const play = (
  detector: MotionDetector,
  sceneAt: (now: number) => Scene | null,
  { from = 0, to = 10_000, noise = 2 } = {},
): number | null => {
  for (let now = from; now < to; now += 200) {
    const scene = sceneAt(now)
    if (scene && detector.push(shoot(scene, noise), now)) return now
  }
  return null
}

const sensitive = (minDurationMs = 1000) => new MotionDetector(HIGH, minDurationMs)
const waving = (now: number): Scene => withHand(room, 10 + ((now / 40) % 60))

test('averages the brightness of the colors in every block', () => {
  const rgba = new Uint8ClampedArray(FRAME.width * FRAME.height * 4)
  // The first block is pure green, everything else is black.
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) rgba[(y * FRAME.width + x) * 4 + 1] = 200
  const blocks = toBlocks(rgba)
  expect(blocks[0]).toBeCloseTo(117.4, 1)
  expect(blocks.slice(1).every((value) => value === 0)).toBe(true)
})

test.each([
  ['a lit room', room, 2],
  ['a noisy room', room, 12],
  ['a dark and noisy room', dark, 8],
  ['a covered lens', flat, 0],
  ['a black picture', () => 0, 4],
])('noise in %s is no movement', (_, scene, noise) => {
  expect(play(sensitive(), () => scene, { to: 60_000, noise })).toBeNull()
})

test.each<[string, (value: number) => number]>([
  ['brighter', (value) => value * 1.6],
  ['darker', (value) => value * 0.4],
  ['a different exposure curve', (value) => 255 * (value / 255) ** 0.6],
  ['overexposed', (value) => value * 3],
])('a picture that gets %s as a whole is no movement', (_, light) => {
  const lit: Scene = (x, y) => light(room(x, y))
  expect(changedShare(shoot(room), shoot(lit))).toBeLessThan(HIGH)
  expect(play(sensitive(), (now) => (now < 5000 ? room : lit))).toBeNull()
})

test('slow changes of the exposure are no movement', () => {
  const breathing = (now: number): Scene => {
    const gain = 1 + 0.4 * Math.sin(now / 1000)
    return (x, y) => room(x, y) * gain
  }
  expect(play(sensitive(), breathing, { to: 60_000 })).toBeNull()
})

test('a lamp in one corner changes the picture once, which is too short for an alarm', () => {
  const lamp: Scene = (x, y) => room(x, y) + 150 * Math.exp(-(x + y) / 30)
  expect(play(sensitive(), (now) => (now < 5000 ? room : lamp))).toBeNull()
})

test('a small moving region counts with its share of the picture', () => {
  // The hand leaves nine blocks and covers nine others.
  const share = changedShare(shoot(withHand(room, 8)), shoot(withHand(room, 40)))
  expect(share).toBeCloseTo(18 / 432, 3)
})

test('movement is still found while the light changes', () => {
  const brighter: Scene = (x, y) => withHand(room, 40)(x, y) * 1.2
  expect(changedShare(shoot(withHand(room, 8)), shoot(brighter))).toBeGreaterThan(0.03)
})

test('weak contrast in a dark room is enough', () => {
  const moving = (now: number) => withHand(dark, 10 + ((now / 40) % 60), 8)
  expect(play(sensitive(), moving, { noise: 3 })).not.toBeNull()
})

test('needs movement for the whole minimum duration', () => {
  const alarm = play(sensitive(3000), (now) => (now < 5000 ? room : waving(now)))
  expect(alarm).toBeGreaterThanOrEqual(8000)
  expect(alarm).toBeLessThan(8600)
})

test('one jerk is no alarm, and a short rest does not end a movement', () => {
  const jerk = (now: number) => withHand(room, now < 5000 ? 10 : 50)
  expect(play(sensitive(), jerk)).toBeNull()
  const resting = (now: number) => waving(now % 2000 < 1000 ? now : Math.floor(now / 1000) * 1000)
  expect(play(sensitive(4000), resting)).not.toBeNull()
})

test('a longer rest starts the measurement again', () => {
  const twice = (now: number) => (now % 5000 < 2000 ? waving(now) : withHand(room, 10))
  expect(play(sensitive(4000), twice, { to: 30_000 })).toBeNull()
})

test('the limit decides how much has to move', () => {
  const at = (share: number) => play(new MotionDetector(share, 1000), waving)
  expect(at(HIGH)).not.toBeNull()
  expect(at(LOW)).toBeNull()
})

test('a frozen picture is no movement, and neither is the jump when it continues', () => {
  const detector = sensitive()
  // Nothing arrives at all for ten seconds.
  const missing = (now: number) => (now < 4000 ? room : now < 14_000 ? null : withHand(room, 50))
  expect(play(detector, missing, { to: 20_000 })).toBeNull()

  // The same picture arrives again and again.
  const frozen = shoot(withHand(room, 10))
  for (let now = 20_000; now < 30_000; now += 200) expect(detector.push(frozen, now)).toBe(false)
  expect(detector.share).toBe(0)
  expect(play(detector, () => withHand(room, 50), { from: 30_000, to: 35_000 })).toBeNull()
})

test('after a gap it compares only new pictures', () => {
  const detector = sensitive()
  play(detector, waving, { to: 3000 })
  expect(detector.share).toBeGreaterThan(0)
  detector.push(shoot(waving(9000)), 9000)
  expect(detector.share).toBeNull()
})

test('a reset forgets the old picture and the running movement', () => {
  const detector = sensitive(2000)
  expect(play(detector, waving, { to: 4400 })).toBeNull()
  detector.reset()
  expect(detector.share).toBeNull()
  // Another camera. Its first two seconds are ignored.
  const alarm = play(detector, waving, { from: 4400 })
  expect(alarm).toBeGreaterThanOrEqual(4400 + 2000 + 600 + 2000)
})

test('works with one picture per second, as in a background tab', () => {
  const detector = sensitive(2000)
  const alarms = Array.from({ length: 10 }, (_, i) =>
    detector.push(shoot(waving(i * 1300)), i * 1000),
  )
  expect(alarms).toContain(true)
  const still = sensitive(1000)
  for (let i = 0; i < 60; i++) expect(still.push(shoot(room, 8), i * 1000)).toBe(false)
})

test('a pause suppresses the alarm but keeps measuring', () => {
  const detector = sensitive()
  detector.pause(0, 20_000)
  expect(detector.pausedFor(5000)).toBe(15_000)
  expect(play(detector, waving, { to: 20_000 })).toBeNull()
  expect(detector.share).toBeGreaterThan(HIGH)
  expect(detector.pausedFor(20_000)).toBe(0)
  expect(play(detector, waving, { from: 20_000, to: 25_000 })).toBeGreaterThanOrEqual(21_000)
})

test('stored settings are checked, and the alarm is off by default', () => {
  expect(DEFAULT_SETTINGS.motionAlarm).toBe(false)
  const stored = { motionAlarm: true, motionLevel: 0.125, motionSeconds: 4 }
  expect(parseSettings(stored)).toMatchObject(stored)
  const damaged = { motionAlarm: 'yes', motionLevel: 0.3, motionSeconds: 0 }
  expect(parseSettings(damaged)).toEqual(DEFAULT_SETTINGS)
})

test.each([
  ['low', 0.08],
  ['medium', 0.03],
  ['high', 0.01],
  ['extreme', 0.03],
])('the old sensitivity "%s" becomes a limit', (motionSensitivity, motionLevel) => {
  expect(parseSettings({ motionSensitivity }).motionLevel).toBe(motionLevel)
  // A limit that was set later counts more.
  expect(parseSettings({ motionSensitivity, motionLevel: 0.2 }).motionLevel).toBe(0.2)
})
