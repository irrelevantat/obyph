import { FRESH_MS } from './config'

/** How often the counter of decoded frames is read. */
export const FRAMES_MS = 500

/** Movement can only be measured while new frames keep coming. */
const MOVING_MS = 1500

/**
 * Knows when the last new video frame arrived. The connection can live on while the picture stands
 * still, and then neither the stage nor the motion alarm may take the old one for a live one.
 */
export class PictureClock {
  private frames: number | null = null
  private readAt = -Infinity
  /** When a new frame was there for the last time. */
  private seenAt = -Infinity

  /** Feed it the number of frames decoded so far, or null without a connection. */
  push(frames: number | null, now: number): void {
    // Not "greater than": a new connection starts to count again.
    if (frames !== null && frames !== (this.frames ?? 0)) {
      // The last frame came at some time since the previous look. The earliest one is assumed, so
      // that a picture that stands still never counts as live for too long.
      this.seenAt = Math.max(this.readAt, now - FRAMES_MS)
    }
    this.frames = frames
    this.readAt = now
  }

  /** Time since the last new frame. */
  age(now: number): number {
    return now - this.seenAt
  }

  fresh(now: number): boolean {
    return this.age(now) <= FRESH_MS
  }

  moving(now: number): boolean {
    return this.age(now) <= MOVING_MS
  }
}
