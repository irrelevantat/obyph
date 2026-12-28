import { describe, expect, it } from 'vitest'
import { LastSeen } from '../../src/last-seen'

describe('LastSeen', () => {
  it('knows nothing at first', () => {
    const last = new LastSeen()
    last.push(59, 60, 1000)
    expect(last.at).toBeNull()
    expect(last.current(1000)).toBe(false)
  })

  it('is current from the limit on, through short breaks', () => {
    const last = new LastSeen()
    last.push(60, 60, 1000)
    last.push(10, 60, 2000)
    expect(last.at).toBe(1000)
    expect(last.current(2500)).toBe(true)
    expect(last.current(2501)).toBe(false)
  })
})
