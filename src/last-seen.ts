import { REST_MS } from './motion'

/** Remembers when a value reached its limit for the last time, whether or not that alarm is on. */
export class LastSeen {
  at: number | null = null

  push(value: number, limit: number, now: number): void {
    if (value >= limit) this.at = now
  }

  /** Whether it is still going on. */
  current(now: number): boolean {
    return this.at !== null && now - this.at <= REST_MS
  }
}
