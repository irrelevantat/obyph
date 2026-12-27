import { resumeAudio, unlockAudio } from './audio'

export type AlarmKind = 'loss' | 'noise' | 'motion'

interface Pattern {
  wave: OscillatorType
  /** Start in seconds, frequency in hertz. Each tone lasts `length` seconds. */
  tones: [start: number, frequency: number][]
  length: number
  vibration: number[]
}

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

/** Repeats a tone pattern and vibration until stopped. */
export class AlarmSound {
  private timer = 0

  start(kind: AlarmKind): void {
    this.stop()
    this.play(PATTERNS[kind])
    this.timer = window.setInterval(() => this.play(PATTERNS[kind]), REPEAT_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    navigator.vibrate?.(0)
  }

  private play({ wave, tones, length, vibration }: Pattern): void {
    resumeAudio()
    const context = unlockAudio()
    for (const [start, frequency] of tones) {
      const begin = context.currentTime + start
      const oscillator = new OscillatorNode(context, { type: wave, frequency })
      const gain = new GainNode(context, { gain: 0 })
      // Short ramps avoid clicks.
      gain.gain.setValueAtTime(0, begin)
      gain.gain.linearRampToValueAtTime(0.9, begin + 0.01)
      gain.gain.setValueAtTime(0.9, begin + length - 0.02)
      gain.gain.linearRampToValueAtTime(0, begin + length)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(begin)
      oscillator.stop(begin + length)
    }
    navigator.vibrate?.(vibration)
  }
}
