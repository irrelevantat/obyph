import type { BabyState } from '../protocol'
import { Capture } from './capture'
import { applyCamera, readCaps, readValues } from './night/camera'
import { startProcessor, type Processor } from './night/processor'
import { DEFAULT_NIGHT, type NightSettings } from './night/settings'
import { DEFAULT_QUALITY, limitSender, PRESETS, type Quality, type VideoPreset } from './quality'

const STALL_SECONDS = 5

export interface MediaHandlers {
  /** An outgoing track was replaced. The connection has to follow. */
  onReplace(old: MediaStreamTrack, next: MediaStreamTrack): void
  onAudio(track: MediaStreamTrack): void
  /** Something changed that the parent device should know. */
  onChange(): void
}

/** Camera, night filter and encoder limits of the baby device. */
export class BabyMedia {
  readonly capture = new Capture()
  /** What the parent device gets. The video track is the filtered one while N4 runs. */
  readonly outgoing = new MediaStream()
  private quality: Quality = DEFAULT_QUALITY
  private night: NightSettings = DEFAULT_NIGHT
  private processor: Processor | null = null
  private filterFailed = false
  private processingFps = 0
  private stalledSeconds = 0
  private error = ''
  private limited: { sender: RTCRtpSender; limits: string } | null = null
  private maxBitrate = 0
  private queue = Promise.resolve()
  private stopped = false

  /** `preview` has to play `capture.stream`. The filter fallback reads its frames. */
  constructor(
    private readonly preview: HTMLVideoElement,
    private readonly handlers: MediaHandlers,
  ) {
    this.capture.onTrack = (track) => {
      if (track.kind === 'audio') {
        this.send(track)
        handlers.onAudio(track)
        return
      }
      if (!this.processor) this.send(track)
      // A new camera starts without the night settings and without the filter.
      this.enqueue(() => this.applyVideo())
    }
  }

  setQuality(quality: Quality): void {
    if (quality === this.quality) return
    this.quality = quality
    this.enqueue(() => this.applyVideo())
  }

  setNight(night: NightSettings): void {
    const old = this.night
    this.night = night
    // Dragging a filter slider must not restart the camera or the filter.
    if (JSON.stringify({ ...old, filter: night.filter }) === JSON.stringify(night)) {
      this.processor?.setFilter(night.filter)
    } else this.enqueue(() => this.applyVideo())
  }

  async switchCamera(): Promise<void> {
    await this.capture.switchCamera()
    await this.queue
  }

  /**
   * Every connection has a new sender, which only accepts limits once it is negotiated. Calling this
   * once per second covers both.
   */
  async limitEncoder(connection: RTCPeerConnection | null): Promise<void> {
    const video = this.outgoing.getVideoTracks()[0]
    const sender = connection?.getSenders().find(({ track }) => track !== null && track === video)
    const { preset } = this
    const limits = JSON.stringify(preset)
    if (!sender || (this.limited?.sender === sender && this.limited.limits === limits)) return
    try {
      await limitSender(sender, preset)
      this.limited = { sender, limits }
      this.maxBitrate = preset?.maxBitrate ?? 0
      this.handlers.onChange()
    } catch {
      this.limited = null
    }
  }

  /** Call once per second. */
  measure(): void {
    this.processingFps = this.processor?.takeFrameCount() ?? 0
    const stalled = this.processor && this.processingFps === 0 && this.capture.cameraLive
    this.stalledSeconds = stalled ? this.stalledSeconds + 1 : 0
    if (this.stalledSeconds >= STALL_SECONDS) this.failFilter()
  }

  readState(): Omit<BabyState, 'lightOn'> {
    const track = this.capture.videoTrack
    const { width = 0, height = 0, frameRate = 0 } = track?.getSettings() ?? {}
    return {
      quality: this.quality,
      width,
      height,
      frameRate: Math.round(frameRate),
      maxBitrate: this.preset ? this.maxBitrate : 0,
      camera: readValues(track),
      filterPath: this.processor?.path ?? (this.filterFailed ? 'failed' : 'off'),
      filterFps: this.processingFps,
      error: this.error,
    }
  }

  readCaps() {
    return readCaps(this.capture.videoTrack)
  }

  stop(): void {
    this.stopped = true
    this.processor?.stop()
    this.processor = null
    this.capture.stop()
  }

  private get preset(): VideoPreset | null {
    const preset = PRESETS[this.quality]
    if (!preset || this.night.frameRate === 0) return preset
    return { ...preset, frameRate: this.night.frameRate }
  }

  /** Runs changes one after another. Parallel applyConstraints calls cancel each other. */
  private enqueue(change: () => Promise<void>): void {
    this.queue = this.queue
      .then(() => (this.stopped ? undefined : change()))
      .then(
        () => {
          this.error = ''
        },
        (error: unknown) => {
          this.error = error instanceof Error ? error.name : 'Error'
        },
      )
      .then(() => this.handlers.onChange())
  }

  private async applyVideo(): Promise<void> {
    const { capture, preset, night } = this
    let failure: unknown = null
    try {
      await capture.setPreset(preset, (track, base) => applyCamera(track, base, night.camera))
    } catch (error) {
      // The filter still has to follow the new settings.
      failure = error
    }
    await this.applyFilter(night.filterOn && preset !== null)
    if (failure) throw failure as Error
  }

  /** Restarts the filter, because its input track has fixed settings. */
  private async applyFilter(on: boolean): Promise<void> {
    const raw = this.capture.videoTrack
    if (!raw) return
    const previous = this.processor
    this.processor = null
    this.filterFailed = false
    if (on) {
      try {
        const next = await startProcessor(raw, this.preview, this.night.filter, () =>
          this.failFilter(),
        )
        if (this.stopped) {
          next.stop()
          return
        }
        // Slider changes can arrive while the filter starts.
        next.setFilter(this.night.filter)
        this.processor = next
        this.send(next.track)
      } catch {
        this.filterFailed = true
      }
    }
    if (!this.processor) this.send(raw)
    previous?.stop()
  }

  /** A broken filter must never cost the picture, so the original takes over. */
  private failFilter(): void {
    this.filterFailed = true
    this.processor?.stop()
    this.processor = null
    const raw = this.capture.videoTrack
    if (raw) this.send(raw)
    this.handlers.onChange()
  }

  private send(track: MediaStreamTrack): void {
    const old = this.outgoing.getTracks().find(({ kind }) => kind === track.kind)
    if (old === track) return
    if (old) this.outgoing.removeTrack(old)
    this.outgoing.addTrack(track)
    if (old) this.handlers.onReplace(old, track)
  }
}
