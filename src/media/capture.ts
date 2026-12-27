import { DEFAULT_QUALITY, PRESETS, videoConstraints, type VideoPreset } from './quality'

export type Facing = 'user' | 'environment'

// The browser's voice filters would remove exactly the sounds a baby monitor is for.
const AUDIO: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false }

const isLive = (track: MediaStreamTrack | undefined): boolean =>
  track?.readyState === 'live' && !track.muted

/** Owns the camera and microphone of the baby device. */
export class Capture {
  /** Always the same object, so the connection can keep a reference across track changes. */
  readonly stream = new MediaStream()
  facing: Facing = 'user'
  private preset: VideoPreset | null = PRESETS[DEFAULT_QUALITY]

  /** Called with every new track. */
  onTrack: (track: MediaStreamTrack) => void = () => undefined

  get videoTrack(): MediaStreamTrack | undefined {
    return this.stream.getVideoTracks()[0]
  }

  get audioTrack(): MediaStreamTrack | undefined {
    return this.stream.getAudioTracks()[0]
  }

  get cameraLive(): boolean {
    return isLive(this.videoTrack)
  }

  get micLive(): boolean {
    return isLive(this.audioTrack)
  }

  /** Requests everything that is missing or has ended. */
  async acquire(): Promise<void> {
    if (!navigator.mediaDevices) throw new DOMException('No secure context', 'SecurityError')
    const needVideo = this.videoTrack?.readyState !== 'live'
    const needAudio = this.audioTrack?.readyState !== 'live'
    if (!needVideo && !needAudio) return
    const fresh = await navigator.mediaDevices.getUserMedia({
      video: needVideo && { ...this.constraints, facingMode: this.facing },
      audio: needAudio && AUDIO,
    })
    for (const track of fresh.getTracks()) this.swap(track)
  }

  /** `null` pauses the video track. The camera stays reserved, so it can come back without a tap. */
  async setPreset(
    preset: VideoPreset | null,
    apply: (track: MediaStreamTrack, constraints: MediaTrackConstraints) => Promise<void>,
  ): Promise<void> {
    this.preset = preset
    const track = this.videoTrack
    if (!track) return
    track.enabled = preset !== null
    if (preset) await apply(track, this.constraints)
  }

  async switchCamera(): Promise<void> {
    const previous = this.facing
    this.facing = previous === 'user' ? 'environment' : 'user'
    // iOS can only run one camera at a time, so the old one has to go first.
    this.videoTrack?.stop()
    try {
      await this.acquire()
    } catch (error) {
      this.facing = previous
      await this.acquire()
      throw error
    }
  }

  stop(): void {
    for (const track of this.stream.getTracks()) {
      track.stop()
      this.stream.removeTrack(track)
    }
  }

  private get constraints(): MediaTrackConstraints {
    return this.preset ? videoConstraints(this.preset) : {}
  }

  private swap(track: MediaStreamTrack): void {
    const old = track.kind === 'video' ? this.videoTrack : this.audioTrack
    if (track.kind === 'video') track.enabled = this.preset !== null
    if (old) this.stream.removeTrack(old)
    this.stream.addTrack(track)
    this.onTrack(track)
  }
}
