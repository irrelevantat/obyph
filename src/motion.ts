export const SENSITIVITIES = ['low', 'medium', 'high'] as const
export type Sensitivity = (typeof SENSITIVITIES)[number]

export const isSensitivity = (value: unknown): value is Sensitivity =>
  (SENSITIVITIES as readonly unknown[]).includes(value)

/** Share of the picture that has to change. */
export const MOTION_SHARE: Record<Sensitivity, number> = { low: 0.08, medium: 0.03, high: 0.01 }

const COLUMNS = 24
const ROWS = 18
/** Edge of a block in pixels. Averaging over it removes most of the sensor noise. */
const BLOCK = 4
/** Size of the RGBA picture that `toBlocks` expects. */
export const FRAME = { width: COLUMNS * BLOCK, height: ROWS * BLOCK }

/** How much older the picture is that a new one is compared with. */
const LAG_MS = 600
/** After a longer gap the old picture says nothing about movement. */
const MAX_AGE_MS = 3000
/** Somebody moving also rests now and then. Shorter breaks do not end a movement. */
export const REST_MS = 1500
/** A new stream starts blurry and gets sharp within this time. */
export const SETTLE_MS = 2000

/** Limits for the brightness change of a block, on a scale of 0 to 255. */
const DELTA = { min: 3, max: 16 }

/** Average brightness of each block, row by row. */
export type Blocks = readonly number[]

export const toBlocks = (rgba: ArrayLike<number>): Blocks =>
  Array.from({ length: COLUMNS * ROWS }, (_, block) => {
    const left = (block % COLUMNS) * BLOCK
    const top = Math.floor(block / COLUMNS) * BLOCK
    let sum = 0
    for (let y = top; y < top + BLOCK; y++) {
      for (let x = left; x < left + BLOCK; x++) {
        const i = (y * FRAME.width + x) * 4
        sum += 0.299 * (rgba[i] ?? 0) + 0.587 * (rgba[i + 1] ?? 0) + 0.114 * (rgba[i + 2] ?? 0)
      }
    }
    return sum / BLOCK ** 2
  })

/** The same block in both pictures. */
interface Pair {
  old: number
  next: number
}

const average = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length

/** The value that this part of all values does not exceed. */
const quantile = (values: number[], part: number): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length * part)] ?? 0

/** Least squares for `next = gain * old + offset`. */
const fit = (pairs: Pair[]): ((old: number) => number) => {
  const oldMean = average(pairs.map(({ old }) => old))
  const nextMean = average(pairs.map(({ next }) => next))
  let variance = 0
  let covariance = 0
  for (const { old, next } of pairs) {
    variance += (old - oldMean) ** 2
    covariance += (old - oldMean) * (next - nextMean)
  }
  const slope = covariance / variance
  // An evenly gray picture has no slope. Then only the offset counts.
  const gain = slope > 0.2 && slope < 5 ? slope : 1
  return (old) => nextMean + gain * (old - oldMean)
}

/**
 * Share of blocks that changed in another way than the picture as a whole, from 0 to 1. Exposure and
 * room light change all blocks alike, so that part is removed first.
 */
export const changedShare = (old: Blocks, next: Blocks): number => {
  const pairs = old.map((value, i) => ({ old: value, next: next[i] ?? 0 }))
  const errorOf = (expect: (old: number) => number, pair: Pair) =>
    Math.abs(pair.next - expect(pair.old))
  let expect = fit(pairs)
  // The moving blocks distort the result, so the worst third is left out in the next rounds.
  for (let round = 0; round < 2; round++) {
    const limit = quantile(
      pairs.map((pair) => errorOf(expect, pair)),
      0.67,
    )
    expect = fit(pairs.filter((pair) => errorOf(expect, pair) <= limit))
  }
  const errors = pairs.map((pair) => errorOf(expect, pair))
  // Six standard deviations of the noise, which the median error shows even while something moves.
  const noise = Math.min(DELTA.max, Math.max(DELTA.min, 6 * 1.48 * quantile(errors, 0.5)))
  // New light never reaches all blocks evenly, so a big change raises the limit for a moment.
  const shift = average(pairs.map((pair) => Math.abs(expect(pair.old) - pair.old)))
  const limit = noise + shift / 2
  return errors.filter((error) => error > limit).length / errors.length
}

/** Decides when changes in the picture become an alarm. Feed it a few pictures per second. */
export class MotionDetector {
  private frames: { blocks: Blocks; at: number }[] = []
  private startedAt: number | null = null
  private movingSince = 0
  private lastMoving: number | null = null
  private pausedUntil = 0
  /** Changed share of the picture, null while there is nothing to compare with. */
  share: number | null = null

  constructor(
    public minShare: number,
    public minDurationMs: number,
  ) {}

  /** True while something has been moving for long enough. */
  push(blocks: Blocks, now: number): boolean {
    const last = this.frames.at(-1)
    if (last && now - last.at > MAX_AGE_MS) this.reset()
    this.startedAt ??= now
    if (now - this.startedAt < SETTLE_MS) return false

    this.frames.push({ blocks, at: now })
    while (this.frames[1] && now - this.frames[1].at >= LAG_MS) this.frames.shift()
    const [old] = this.frames
    if (!old || now - old.at < LAG_MS) return false

    this.share = changedShare(old.blocks, blocks)
    if (now < this.pausedUntil || this.share < this.minShare) return false
    if (this.lastMoving === null || now - this.lastMoving > REST_MS) this.movingSince = now
    this.lastMoving = now
    return now - this.movingSince >= this.minDurationMs
  }

  /** Forgets everything seen so far. Call it when the picture changes for technical reasons. */
  reset(): void {
    this.frames = []
    this.startedAt = null
    this.lastMoving = null
    this.share = null
  }

  /** Stays quiet for a while, so an acknowledged alarm does not restart at once. */
  pause(now: number, durationMs: number): void {
    this.pausedUntil = now + durationMs
    this.lastMoving = null
  }

  /** Remaining pause in milliseconds, 0 if there is none. */
  pausedFor(now: number): number {
    return Math.max(0, this.pausedUntil - now)
  }
}
