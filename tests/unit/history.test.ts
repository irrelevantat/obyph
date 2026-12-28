import { expect, test } from 'vitest'
import { PeakHistory } from '../../src/history'

test('keeps the highest value of each second, newest last', () => {
  const history = new PeakHistory()
  history.push(10, 0)
  history.push(70, 400)
  history.push(20, 900)
  history.push(5, 1000)
  expect(history.values(0, 1900)).toEqual([70, 5])
})

test('starts with the session, also if nothing was measured at first', () => {
  const history = new PeakHistory()
  history.push(3, 5000)
  expect(history.values(2000, 5000)).toEqual([null, null, null, 3])
})

test('a longer gap stays a gap, never a zero', () => {
  const history = new PeakHistory()
  history.push(0, 0)
  history.push(4, 3000)
  expect(history.values(0, 6000)).toEqual([0, null, null, 4, null, null])
})

test('heartbeats that come a little late leave no gap', () => {
  const history = new PeakHistory()
  for (const [at, level] of [
    [0, 1],
    [990, 2],
    [2010, 3],
    [3020, 4],
  ] as const) {
    history.push(level, at)
  }
  expect(history.values(0, 4000)).toEqual([2, 2, 3, 4])
})

test('holds 30 minutes and forgets what is older', () => {
  const history = new PeakHistory()
  for (let second = 0; second < 4000; second++) history.push(second, second * 1000)
  const values = history.values(0, 3_999_000)
  expect(values).toHaveLength(1800)
  expect([values[0], values.at(-1)]).toEqual([2200, 3999])
})
