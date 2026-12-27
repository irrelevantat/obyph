/** Decides when a missing signal becomes an alarm. Fires once per outage. */
export class Watchdog {
  private last: number | null = null

  constructor(public timeoutMs: number) {}

  /** Armed only after the first sign of life, and disarmed again after it fired. */
  get armed(): boolean {
    return this.last !== null
  }

  beat(now: number): void {
    this.last = now
  }

  /** True exactly once when the signal has been missing for too long. */
  expired(now: number): boolean {
    if (this.last === null || now - this.last < this.timeoutMs) return false
    this.last = null
    return true
  }

  /** For hard failures, where waiting makes no sense. True if this ends an armed period. */
  trip(): boolean {
    const wasArmed = this.armed
    this.last = null
    return wasArmed
  }
}
