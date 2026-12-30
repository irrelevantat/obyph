import { expect, test } from 'vitest'
import { factAge, LastSeen } from '../../src/last-seen'

test('knows nothing below the limit', () => {
  const last = new LastSeen()
  last.push(59, 1000)
  expect(last.at(60)).toBeNull()
  expect(last.current(60, 1000)).toBe(false)
})

test('goes on through short breaks', () => {
  const last = new LastSeen()
  last.push(60, 1000)
  last.push(10, 2000)
  expect(last.at(60)).toBe(1000)
  expect(last.current(60, 2500)).toBe(true)
  expect(last.current(60, 2501)).toBe(false)
})

test('is right for a limit that is set later', () => {
  const last = new LastSeen()
  last.push(80, 1000)
  last.push(50, 2000)
  last.push(20, 3000)
  expect([90, 70, 50, 10].map((limit) => last.at(limit))).toEqual([null, 1000, 2000, 3000])
})

test('is fresh up to exactly 2 minutes and recent up to exactly 30 minutes', () => {
  const minute = 60_000
  expect([0, 10_000, 2 * minute].map(factAge)).toEqual(['fresh', 'fresh', 'fresh'])
  expect([2 * minute + 1, 12 * minute, 30 * minute].map(factAge)).toEqual([
    'recent',
    'recent',
    'recent',
  ])
  expect([30 * minute + 1, 60 * minute].map(factAge)).toEqual(['old', 'old'])
})
