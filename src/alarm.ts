import { unlockAudio } from './audio'
import { encodeWav, RAMP_SECONDS, renderTones, VOLUME, type Pattern } from './wav'

export type AlarmKind = 'loss' | 'noise' | 'motion'

const REPEAT_MS = 1500

const PATTERNS: Record<AlarmKind, Pattern> = {
  // Harsh two-tone siren.
  loss: {
    wave: 'square',
    tones: [
      [0, 880],
      [0.3, 620],
      [0.6, 880],
      [0.9, 620],
    ],
    length: 0.28,
    vibration: [400, 150, 400],
  },
  // Rising chime, clearly different from the siren.
  noise: {
    wave: 'triangle',
    tones: [
      [0, 660],
      [0.2, 990],
      [0.4, 1320],
    ],
    length: 0.19,
    vibration: [150, 100, 150],
  },
  // Two long falling tones, like a doorbell.
  motion: {
    wave: 'triangle',
    tones: [
      [0, 784],
      [0.5, 523],
    ],
    length: 0.48,
    vibration: [900],
  },
}

/** Made on the device: when the network is down, nothing can be loaded any more. */
const toUrl = (samples: Float32Array): string =>
  URL.createObjectURL(new Blob([encodeWav(samples)], { type: 'audio/wav' }))

const urls = new Map<AlarmKind, string>()
const urlOf = (kind: AlarmKind): string => {
  const url = urls.get(kind) ?? toUrl(renderTones(PATTERNS[kind], REPEAT_MS / 1000))
  urls.set(kind, url)
  return url
}

let shared: HTMLAudioElement | null = null
/** One element for all alarms, because iOS unlocks each element separately. */
const player = (): HTMLAudioElement => {
  if (!shared) {
    shared = new Audio()
    shared.loop = true
  }
  return shared
}

/** Call this inside a tap. Playing silence there allows the alarm to sound later without one. */
export const unlockAlarm = (): void => {
  const audio = player()
  const url = toUrl(new Float32Array(4410))
  audio.src = url
  void audio
    .play()
    .then(() => {
      // An alarm may have taken over in the meantime.
      if (audio.src === url) audio.pause()
    })
    .catch(() => undefined)
    .finally(() => URL.revokeObjectURL(url))
}

/**
 * Repeats a tone pattern and vibration until stopped.
 *
 * An audio element plays it. In Home Screen apps on iOS, Web Audio can be silent although it reports
 * that it is running, so it only steps in when the element does not play.
 */
export class AlarmSound {
  private timer = 0
  private kind: AlarmKind | null = null
  private advanced = false
  private readonly onProgress = () => {
    this.advanced = true
  }

  start(kind: AlarmKind): void {
    this.stop()
    this.kind = kind
    player().addEventListener('timeupdate', this.onProgress)
    this.play(kind).catch(() => {
      if (this.kind === kind) this.synthesize(PATTERNS[kind])
    })
    this.vibrate(kind)
    this.timer = window.setInterval(() => {
      // The system can pause or stall the element, for example during a phone call.
      if (!this.advanced) {
        this.play(kind).catch(() => undefined)
        this.synthesize(PATTERNS[kind])
      }
      this.advanced = false
      this.vibrate(kind)
    }, REPEAT_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    navigator.vibrate?.(0)
    if (!this.kind) return
    this.kind = null
    const audio = player()
    audio.removeEventListener('timeupdate', this.onProgress)
    audio.pause()
  }

  private play(kind: AlarmKind): Promise<void> {
    const audio = player()
    // Always set the source again: a reopened Home Screen app can otherwise stay silent.
    audio.src = urlOf(kind)
    return audio.play()
  }

  private vibrate(kind: AlarmKind): void {
    navigator.vibrate?.(PATTERNS[kind].vibration)
  }

  private synthesize({ wave, tones, length }: Pattern): void {
    const context = unlockAudio()
    for (const [start, frequency] of tones) {
      const begin = context.currentTime + start
      const oscillator = new OscillatorNode(context, { type: wave, frequency })
      const gain = new GainNode(context, { gain: 0 })
      gain.gain.setValueAtTime(0, begin)
      gain.gain.linearRampToValueAtTime(VOLUME, begin + RAMP_SECONDS)
      gain.gain.setValueAtTime(VOLUME, begin + length - RAMP_SECONDS)
      gain.gain.linearRampToValueAtTime(0, begin + length)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(begin)
      oscillator.stop(begin + length)
    }
  }
}
