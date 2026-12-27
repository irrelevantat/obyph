import { expect, test } from 'vitest'
import { Watchdog } from '../../src/watchdog'

test('stays quiet until the first sign of life', () => {
  const dog = new Watchdog(10_000)
  expect(dog.expired(1_000_000)).toBe(false)
  expect(dog.trip()).toBe(false)
})

test('fires once per outage and re-arms with the next beat', () => {
  const dog = new Watchdog(10_000)
  dog.beat(0)
  expect(dog.expired(9_999)).toBe(false)
  expect(dog.expired(10_000)).toBe(true)
  expect(dog.expired(20_000)).toBe(false)
  dog.beat(30_000)
  expect(dog.expired(40_000)).toBe(true)
})

test('a hard failure fires immediately, but not twice', () => {
  const dog = new Watchdog(10_000)
  dog.beat(0)
  expect(dog.trip()).toBe(true)
  expect(dog.trip()).toBe(false)
  expect(dog.expired(99_999)).toBe(false)
})
