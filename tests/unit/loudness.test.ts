import { expect, test } from 'vitest'
import { LoudnessHistory, SLOT_MS, SLOTS } from '../../src/loudness'

test('keeps the loudest moment per slot, newest last', () => {
  const history = new LoudnessHistory()
  history.push(10, 0)
  history.push(70, 1000)
  history.push(20, 2000)
  history.push(5, SLOT_MS)
  expect(history.values(SLOT_MS).slice(-3)).toEqual([null, 70, 5])
})

test('a slot without signal is a gap, never a zero', () => {
  const history = new LoudnessHistory()
  history.push(0, 0)
  expect(history.values(2 * SLOT_MS).slice(-3)).toEqual([0, null, null])
})

test('old slots disappear, also after a gap', () => {
  const history = new LoudnessHistory()
  history.push(50, 0)
  expect(history.values((SLOTS - 1) * SLOT_MS)[0]).toBe(50)
  expect(history.values(SLOTS * SLOT_MS)).toEqual(Array(SLOTS).fill(null))
})
