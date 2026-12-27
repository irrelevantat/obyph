import { expect, test, vi } from 'vitest'
import { applyCamera } from '../../src/media/night/camera'
import { averageWeight } from '../../src/media/night/renderer'
import {
  DEFAULT_LIGHT,
  DEFAULT_NIGHT,
  DEFAULT_VIEW,
  parseCameraCaps,
  parseCameraValues,
  parseLight,
  parseNight,
  parseView,
} from '../../src/media/night/settings'
import { DEFAULT_SETTINGS, parseSettings } from '../../src/storage'

test('defaults are valid', () => {
  expect(parseNight(DEFAULT_NIGHT)).toEqual(DEFAULT_NIGHT)
  expect(parseView(DEFAULT_VIEW)).toEqual(DEFAULT_VIEW)
  expect(parseLight(DEFAULT_LIGHT)).toEqual(DEFAULT_LIGHT)
})

test('rejects values out of range', () => {
  const { filter } = DEFAULT_NIGHT
  expect(parseNight({ ...DEFAULT_NIGHT, frameRate: 7 })).toBeNull()
  expect(parseNight({ ...DEFAULT_NIGHT, filter: { ...filter, gain: 1000 } })).toBeNull()
  expect(parseNight({ ...DEFAULT_NIGHT, filter: { ...filter, average: NaN } })).toBeNull()
  expect(parseLight({ on: true, intensity: 0 })).toBeNull()
  expect(parseView(null)).toBeNull()
})

test('the torch and unknown controls never get through', () => {
  const values = { torch: true, zoom: 2, iso: 800, exposureMode: 'manual', brightness: Infinity }
  expect(parseCameraValues(values)).toEqual({ iso: 800, exposureMode: 'manual' })
  expect(
    parseCameraCaps({
      torch: true,
      iso: { min: 50, max: 3200, step: 0 },
      exposureTime: { min: 5, max: 5 },
      exposureMode: ['manual', 'continuous', 3, '<b>'],
      whiteBalanceMode: [],
    }),
  ).toEqual({
    iso: { min: 50, max: 3200, step: 31.5 },
    exposureMode: ['manual', 'continuous'],
  })
})

const fakeTrack = (capabilities: object | undefined, apply: () => Promise<void>) => {
  const applyConstraints = vi.fn<(constraints: MediaTrackConstraints) => Promise<void>>(apply)
  const getCapabilities = capabilities && (() => capabilities)
  return {
    track: { applyConstraints, getCapabilities } as unknown as MediaStreamTrack,
    applyConstraints,
  }
}

test('applies only camera controls the device supports', async () => {
  const base = { width: 640 }
  const { track, applyConstraints } = fakeTrack({ iso: { min: 50, max: 3200, step: 1 } }, () =>
    Promise.resolve(),
  )
  await applyCamera(track, base, { iso: 800, exposureTime: 100 })
  expect(applyConstraints).toHaveBeenLastCalledWith({ ...base, advanced: [{ iso: 800 }] })
})

test('works without getCapabilities', async () => {
  const { track, applyConstraints } = fakeTrack(undefined, () => Promise.resolve())
  await applyCamera(track, {}, { iso: 800 })
  expect(applyConstraints).toHaveBeenCalledTimes(1)
})

test('averaging: one frame means no history, more frames mean less weight', () => {
  expect(averageWeight(1)).toBe(1)
  expect(averageWeight(16)).toBeLessThan(averageWeight(2))
})

test('damaged settings fall back value by value', () => {
  expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
  expect(parseSettings({ lossSeconds: 20, quality: 'ultra', night: { frameRate: 5 } })).toEqual({
    ...DEFAULT_SETTINGS,
    lossSeconds: 20,
  })
})
