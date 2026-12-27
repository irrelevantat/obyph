const FLOOR_DB = -70
const CEILING_DB = -10
const SAMPLE_MS = 100
// About 170 ms of audio, more than the sampling interval, so no short sound falls into a gap.
const WINDOW = 8192
const BLOCK = 1024

/** Maps the loudness of an audio block to 0–100 on a decibel scale. */
export const levelFromSamples = (samples: Float32Array): number => {
  if (samples.length === 0) return 0
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const db = 10 * Math.log10(sum / samples.length)
  const level = ((db - FLOOR_DB) / (CEILING_DB - FLOOR_DB)) * 100
  return Math.round(Math.min(100, Math.max(0, level)))
}

/** The loudest block counts. An average over the whole window would hide short sounds. */
export const peakLevel = (samples: Float32Array): number => {
  let peak = 0
  for (let start = 0; start < samples.length; start += BLOCK) {
    peak = Math.max(peak, levelFromSamples(samples.subarray(start, start + BLOCK)))
  }
  return peak
}

/** Measures microphone loudness. `takePeak` returns the maximum since the last call. */
export class LevelMeter {
  private readonly context = new AudioContext()
  private readonly analyser = new AnalyserNode(this.context, { fftSize: WINDOW })
  private readonly source: MediaStreamAudioSourceNode
  private readonly samples = new Float32Array(this.analyser.fftSize)
  private readonly timer: number
  private peak = 0

  constructor(track: MediaStreamTrack, onLevel: (level: number) => void) {
    this.source = new MediaStreamAudioSourceNode(this.context, {
      mediaStream: new MediaStream([track]),
    })
    this.source.connect(this.analyser)
    this.timer = window.setInterval(() => {
      this.analyser.getFloatTimeDomainData(this.samples)
      const level = peakLevel(this.samples)
      this.peak = Math.max(this.peak, level)
      onLevel(level)
    }, SAMPLE_MS)
  }

  /** A suspended context reads as silence, which must not be mistaken for a quiet room. */
  get running(): boolean {
    return this.context.state === 'running'
  }

  resume(): void {
    void this.context.resume().catch(() => undefined)
  }

  takePeak(): number {
    const { peak } = this
    this.peak = 0
    return peak
  }

  stop(): void {
    clearInterval(this.timer)
    this.source.disconnect()
    void this.context.close()
  }
}
