/** What the floating window shows. The card says in words that there is no picture. */
export type FloatingSource = 'video' | 'filtered' | 'card'

export interface FloatingInput {
  now: number
  /** The page claims that its picture is live. */
  live: boolean
  /** The brightened copy exists. */
  filtered: boolean
  /** Counters that grow with every new frame. */
  videoFrames: number
  shownFrames: number
}

/** Longer than the gap between two frames at the lowest frame rate, plus a bad moment. */
export const PICTURE_STALL_MS = 3500
export const WINDOW_STALL_MS = 2500

/** A check that comes late says little about the time in between, so it counts at most this much. */
const MAX_STEP_MS = 1000

/**
 * Decides what the floating window shows, so that an old picture never passes for a live one.
 * `close` means that the window no longer shows what it is given.
 */
export class FloatingGuard {
  private source: FloatingSource
  private videoFrames: number
  private shownFrames = 0
  private videoAt: number
  private checkedAt: number
  private stuckMs = 0
  private filterFailed = false

  constructor({ now, filtered, videoFrames }: Omit<FloatingInput, 'live' | 'shownFrames'>) {
    this.source = filtered ? 'filtered' : 'video'
    this.videoFrames = videoFrames
    this.videoAt = this.checkedAt = now
  }

  /** The brightened copy stood still while the video went on. */
  get unfiltered(): boolean {
    return this.filterFailed
  }

  get current(): FloatingSource {
    return this.source
  }

  check({
    now,
    live,
    filtered,
    videoFrames,
    shownFrames,
  }: FloatingInput): FloatingSource | 'close' {
    // Not "greater than": the counters start again with a new stream.
    const videoMoved = videoFrames !== this.videoFrames
    const shownMoved = shownFrames !== this.shownFrames
    this.videoFrames = videoFrames
    this.shownFrames = shownFrames
    if (videoMoved) this.videoAt = now
    if (!filtered) this.filterFailed = false

    const stalled = now - this.videoAt >= PICTURE_STALL_MS
    if (shownMoved) this.stuckMs = 0
    // The card is redrawn with every check. A picture can only move while the video does.
    else if (this.source === 'card' || videoMoved) {
      this.stuckMs += Math.min(now - this.checkedAt, MAX_STEP_MS)
    }
    this.checkedAt = now

    if (this.stuckMs >= WINDOW_STALL_MS) {
      if (this.source !== 'filtered') return 'close'
      this.filterFailed = true
    }
    const next = !live || stalled ? 'card' : filtered && !this.filterFailed ? 'filtered' : 'video'
    if (next !== this.source) {
      this.source = next
      this.stuckMs = 0
    }
    return next
  }
}

export interface FloatingSupport {
  enabled: boolean
  /** Safari's own answer. Undefined in other browsers. */
  presentation: boolean | undefined
  ios: boolean
}

/**
 * iOS is left out on purpose: it suspends pages in the background, and a suspended page cannot
 * replace a picture that stands still. In Home Screen apps the call fails anyway, although
 * `pictureInPictureEnabled` is true (https://bugs.webkit.org/show_bug.cgi?id=303885).
 */
export const canFloat = ({ enabled, presentation, ios }: FloatingSupport): boolean =>
  enabled && presentation !== false && !ios
