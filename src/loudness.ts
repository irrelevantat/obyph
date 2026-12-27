export const SLOTS = 60
export const SLOT_MS = 30_000

/** The loudest moment of each of the last 30-second slots. Numbers only, in memory only. */
export class LoudnessHistory {
  private readonly peaks = new Map<number, number>()

  push(level: number, now: number): void {
    const slot = Math.floor(now / SLOT_MS)
    this.peaks.set(slot, Math.max(this.peaks.get(slot) ?? 0, level))
    this.peaks.delete(slot - SLOTS)
  }

  /** Oldest first. `null` means that no signal arrived in that slot. */
  values(now: number): (number | null)[] {
    const last = Math.floor(now / SLOT_MS)
    return Array.from({ length: SLOTS }, (_, i) => this.peaks.get(last - SLOTS + 1 + i) ?? null)
  }
}
