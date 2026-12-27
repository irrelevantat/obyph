import { describe, expect, test } from 'vitest'
import {
  canFloat,
  FloatingGuard,
  PICTURE_STALL_MS,
  WINDOW_STALL_MS,
  type FloatingInput,
} from '../../src/floating'

const STEP_MS = 250

/** Runs checks for a while. Every running counter gets one frame per check. */
const simulate = (filtered: boolean) => {
  let now = 0
  let videoFrames = 5
  let shownFrames = 0
  const guard = new FloatingGuard({ now, filtered, videoFrames })
  const run = (
    ms: number,
    { live = true, video = true, shown = true, step = STEP_MS, on = filtered } = {},
  ) => {
    let result: ReturnType<FloatingGuard['check']> | undefined
    for (const end = now + ms; now < end;) {
      now += step
      if (video) videoFrames++
      if (shown) shownFrames++
      const input: FloatingInput = { now, live, filtered: on, videoFrames, shownFrames }
      result = guard.check(input)
      if (result === 'close') break
    }
    return result
  }
  return {
    guard,
    run,
    newStream: () => {
      videoFrames = 0
    },
  }
}

describe('what the floating window shows', () => {
  test('the picture, brightened if there is a brightened copy', () => {
    expect(simulate(false).run(10_000)).toBe('video')
    expect(simulate(true).run(10_000)).toBe('filtered')
  })

  test('the card at once when the page has no live picture, and the picture again afterwards', () => {
    const { run } = simulate(true)
    run(1000)
    expect(run(STEP_MS, { live: false })).toBe('card')
    expect(run(60_000, { live: false, video: false })).toBe('card')
    expect(run(STEP_MS)).toBe('filtered')
  })

  test('the card when the video stands still although the heartbeat goes on', () => {
    const { run } = simulate(false)
    run(1000)
    expect(run(PICTURE_STALL_MS - STEP_MS, { video: false, shown: false })).toBe('video')
    expect(run(STEP_MS, { video: false, shown: false })).toBe('card')
    expect(run(STEP_MS)).toBe('video')
  })

  test('the plain video when only the brightened copy stands still, until the filter is restarted', () => {
    const { guard, run } = simulate(true)
    run(1000)
    expect(run(WINDOW_STALL_MS, { shown: false })).toBe('video')
    expect(guard.unfiltered).toBe(true)
    expect(run(5000)).toBe('video')
    run(STEP_MS, { on: false })
    expect(guard.unfiltered).toBe(false)
    expect(run(STEP_MS)).toBe('filtered')
  })

  test('nothing when neither the video nor the card reaches the window', () => {
    const video = simulate(false)
    video.run(1000)
    expect(video.run(10_000, { shown: false })).toBe('close')
    const card = simulate(false)
    card.run(1000, { live: false })
    expect(card.run(10_000, { live: false, video: false, shown: false })).toBe('close')
  })

  test('a new stream starts its counter again', () => {
    const { run, newStream } = simulate(false)
    run(1000)
    newStream()
    expect(run(STEP_MS)).toBe('video')
  })

  test('one late check does not close the window', () => {
    const { run } = simulate(false)
    run(1000)
    expect(run(60_000, { shown: false, step: 60_000 })).toBe('video')
  })

  test('a low frame rate is not a standstill', () => {
    const { run } = simulate(true)
    for (let i = 0; i < 20; i++) {
      expect(run(750, { video: false, shown: false })).toBe('filtered')
      expect(run(STEP_MS)).toBe('filtered')
    }
  })
})

test('the control is offered only where the window works', () => {
  const chrome = { enabled: true, presentation: undefined, ios: false }
  expect(canFloat(chrome)).toBe(true)
  expect(canFloat({ ...chrome, presentation: true })).toBe(true)
  expect(canFloat({ ...chrome, presentation: false })).toBe(false)
  expect(canFloat({ ...chrome, ios: true })).toBe(false)
  expect(canFloat({ ...chrome, enabled: false })).toBe(false)
})
