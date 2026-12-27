import { expect, test } from 'vitest'
import { levelFromSamples, peakLevel } from '../../src/media/level'

const tone = (amplitude: number) =>
  Float32Array.from({ length: 4800 }, (_, i) => amplitude * Math.sin(i / 5))

test('maps loudness to 0–100', () => {
  expect(levelFromSamples(new Float32Array(0))).toBe(0)
  expect(levelFromSamples(new Float32Array(100))).toBe(0)
  expect(levelFromSamples(tone(1))).toBe(100)
  const quiet = levelFromSamples(tone(0.003))
  const loud = levelFromSamples(tone(0.1))
  expect(quiet).toBeGreaterThan(0)
  expect(loud).toBeGreaterThan(quiet)
  expect(loud).toBeLessThan(100)
})

test('a short sound counts fully, wherever it is in the window', () => {
  const samples = new Float32Array(8192)
  samples.set(tone(0.5).subarray(0, 1024), 6144)
  expect(peakLevel(samples)).toBe(levelFromSamples(tone(0.5).subarray(0, 1024)))
})
