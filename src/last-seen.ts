import { FACT_FRESH_MS, FACT_OLD_MS } from './config'
import { REST_MS } from './motion'

/** How fresh a fact on the main screen is. The fresher, the bigger it is shown. */
export type FactAge = 'now' | 'fresh' | 'recent' | 'old' | 'none'

/** The age of something that is over, from the time since it was seen. Both limits still belong to
 * the fresher side. */
export const factAge = (sinceMs: number): FactAge =>
  sinceMs <= FACT_FRESH_MS ? 'fresh' : sinceMs <= FACT_OLD_MS ? 'recent' : 'old'

/**
 * Remembers for every value when it was measured for the last time, so that the answer is right for
 * any limit, also for one that is set later. There are only a few hundred different values.
 */
export class LastSeen {
  private readonly times = new Map<number, number>()

  push(value: number, now: number): void {
    this.times.set(value, now)
  }

  /** When the limit was reached for the last time, or null. */
  at(limit: number): number | null {
    let latest: number | null = null
    for (const [value, time] of this.times) {
      if (value >= limit && (latest === null || time > latest)) latest = time
    }
    return latest
  }

  /** Whether it is still going on. */
  current(limit: number, now: number): boolean {
    const at = this.at(limit)
    return at !== null && now - at <= REST_MS
  }
}
