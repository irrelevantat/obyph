const SECONDS = 1800

/** The highest value of each second of the last 30 minutes. Numbers only, in memory only. */
export class PeakHistory {
  private readonly peaks = new Map<number, number>()

  push(value: number, now: number): void {
    const second = Math.floor(now / 1000)
    this.peaks.set(second, Math.max(this.peaks.get(second) ?? 0, value))
    // Entries are in the order of time, so old ones are always at the front.
    for (const old of this.peaks.keys()) {
      if (old > second - SECONDS) break
      this.peaks.delete(old)
    }
  }

  /** One value per second since `start`, oldest first. `null` means that nothing was measured. */
  values(start: number, now: number): (number | null)[] {
    const last = Math.floor(now / 1000)
    const first = Math.max(Math.floor(start / 1000), last - SECONDS + 1)
    const values = Array.from(
      { length: Math.max(0, last - first + 1) },
      (_, i) => this.peaks.get(first + i) ?? null,
    )
    // The value of this second may still be on its way.
    if (values.at(-1) === null && values.length > 1) values.pop()
    // Heartbeats come about once per second, so now and then one second gets two and the next none.
    return values.map((value, i) => {
      const before = values[i - 1] ?? null
      return value === null && (values[i + 1] ?? null) !== null ? before : value
    })
  }
}
