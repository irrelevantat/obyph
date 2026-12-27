/** Decides when loudness becomes an alarm. */
export class NoiseDetector {
  private loudSince: number | null = null
  private pausedUntil = 0

  constructor(
    public threshold: number,
    public minDurationMs: number,
  ) {}

  /** Feed every level sample. True while the sound has been loud for long enough. */
  push(level: number, now: number): boolean {
    if (level < this.threshold || now < this.pausedUntil) {
      this.loudSince = null
      return false
    }
    this.loudSince ??= now
    return now - this.loudSince >= this.minDurationMs
  }

  /** Stays quiet for a while, so an acknowledged alarm does not restart at once. */
  pause(now: number, durationMs: number): void {
    this.pausedUntil = now + durationMs
    this.loudSince = null
  }

  /** Remaining pause in milliseconds, 0 if there is none. */
  pausedFor(now: number): number {
    return Math.max(0, this.pausedUntil - now)
  }
}
