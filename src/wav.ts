export interface Pattern {
  wave: 'square' | 'triangle'
  /** Start in seconds, frequency in hertz. Each tone lasts `length` seconds. */
  tones: [start: number, frequency: number][]
  length: number
  vibration: number[]
  /** Seconds from one start to the next, at first and after a while. */
  repeat: [first: number, later: number]
}

export const VOLUME = 0.9
/** Short ramps avoid clicks. */
export const RAMP_SECONDS = 0.01

const SAMPLE_RATE = 44_100
const HEADER_BYTES = 44

const waveAt = (wave: Pattern['wave'], phase: number): number => {
  const position = phase % 1
  if (wave === 'square') return position < 0.5 ? 1 : -1
  return 1 - 4 * Math.abs(position - 0.5)
}

/** The tones as samples from -1 to 1, followed by silence up to `seconds`. */
export const renderTones = ({ wave, tones, length }: Pattern, seconds: number): Float32Array => {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE))
  const count = Math.round(length * SAMPLE_RATE)
  for (const [start, frequency] of tones) {
    const first = Math.round(start * SAMPLE_RATE)
    for (let i = 0; i < count && first + i < samples.length; i++) {
      const time = i / SAMPLE_RATE
      const ramp = Math.min(1, time / RAMP_SECONDS, (length - time) / RAMP_SECONDS)
      samples[first + i] = VOLUME * ramp * waveAt(wave, time * frequency)
    }
  }
  return samples
}

/** A WAV file with one channel and 16 bits per sample. */
export const encodeWav = (samples: Float32Array): ArrayBuffer => {
  const bytes = samples.length * 2
  const buffer = new ArrayBuffer(HEADER_BYTES + bytes)
  const view = new DataView(buffer)
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, HEADER_BYTES - 8 + bytes, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, bytes, true)
  samples.forEach((sample, i) =>
    view.setInt16(HEADER_BYTES + i * 2, Math.round(sample * 0x7fff), true),
  )
  return buffer
}
