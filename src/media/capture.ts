export type Facing = 'user' | 'environment'

const VIDEO: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 15 },
}

// The browser's voice filters would remove exactly the sounds a baby monitor is for.
const AUDIO: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false }

const isLive = (track: MediaStreamTrack | undefined): boolean =>
  track?.readyState === 'live' && !track.muted

/** Owns the camera and microphone of the baby device. */
export class Capture {
  /** Always the same object, so the connection can keep a reference across track changes. */
  readonly stream = new MediaStream()
  facing: Facing = 'user'

  /** Called with every new track. `old` is null for the first one of its kind. */
  onTrack: (track: MediaStreamTrack, old: MediaStreamTrack | null) => void = () => undefined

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
      video: needVideo && { ...VIDEO, facingMode: this.facing },
      audio: needAudio && AUDIO,
    })
    for (const track of fresh.getTracks()) this.swap(track)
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

  private swap(track: MediaStreamTrack): void {
    const old = track.kind === 'video' ? this.videoTrack : this.audioTrack
    if (old) this.stream.removeTrack(old)
    this.stream.addTrack(track)
    this.onTrack(track, old ?? null)
  }
}
