import { expect, test } from 'vitest'
import { NoiseDetector } from '../../src/noise'

test('needs the threshold for the whole minimum duration', () => {
  const detector = new NoiseDetector(50, 1500)
  expect(detector.push(80, 0)).toBe(false)
  expect(detector.push(50, 1000)).toBe(false)
  expect(detector.push(60, 1500)).toBe(true)
})

test('a quiet moment starts the measurement again', () => {
  const detector = new NoiseDetector(50, 1500)
  detector.push(80, 0)
  expect(detector.push(49, 1000)).toBe(false)
  expect(detector.push(80, 2000)).toBe(false)
  expect(detector.push(80, 3500)).toBe(true)
})

test('a pause suppresses the alarm, and the duration counts anew afterwards', () => {
  const detector = new NoiseDetector(50, 1500)
  detector.push(80, 0)
  detector.pause(2000, 60_000)
  expect(detector.pausedFor(22_000)).toBe(40_000)
  expect(detector.pausedFor(70_000)).toBe(0)
  expect(detector.push(80, 30_000)).toBe(false)
  expect(detector.push(80, 62_000)).toBe(false)
  expect(detector.push(80, 63_500)).toBe(true)
})

test('threshold changes apply at once', () => {
  const detector = new NoiseDetector(90, 0)
  expect(detector.push(80, 0)).toBe(false)
  detector.threshold = 70
  expect(detector.push(80, 1)).toBe(true)
})
