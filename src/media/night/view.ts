import { onVideoFrames } from './frames'
import { NightRenderer } from './renderer'
import type { ViewSettings } from './settings'

/** N3: shows a filtered copy of the remote video on a canvas above it. */
export class FilteredView {
  readonly canvas = document.createElement('canvas')
  private renderer: NightRenderer | null = null
  private stopFrames: (() => void) | null = null
  private settings: ViewSettings | null = null

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly onFailure: () => void,
  ) {
    this.canvas.className = 'filtered'
    this.canvas.hidden = true
  }

  set(settings: ViewSettings): void {
    this.settings = settings
    // The style sheet cuts the canvas, so the raw video below it is seen beside the filtered one.
    this.canvas.classList.toggle('split', settings.split)
    if (!settings.on) this.stop()
    else if (!this.stopFrames) this.stopFrames = onVideoFrames(this.video, () => this.draw())
  }

  stop(): void {
    this.stopFrames?.()
    this.stopFrames = null
    this.canvas.hidden = true
  }

  private draw(): void {
    const { video, settings } = this
    if (!settings) return
    try {
      this.renderer ??= new NightRenderer(this.canvas)
      const { videoWidth, videoHeight } = video
      this.renderer.render(video, videoWidth, videoHeight, settings.filter)
      this.canvas.hidden = false
    } catch {
      // The plain video below the canvas becomes visible again.
      this.stop()
      this.onFailure()
    }
  }
}
