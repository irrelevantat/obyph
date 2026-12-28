import { describe, expect, it } from 'vitest'
import { encodeWav, renderTones, type Pattern } from '../../src/wav'

const pattern: Pattern = {
  wave: 'square',
  tones: [[0.1, 440]],
  length: 0.2,
  vibration: [],
  repeat: [1, 1],
}

describe('renderTones', () => {
  it('is loud during a tone and silent around it', () => {
    const samples = renderTones(pattern, 0.5)
    const peak = (from: number, to: number) =>
      Math.max(...samples.subarray(from * 44_100, to * 44_100).map(Math.abs))
    expect(samples).toHaveLength(22_050)
    expect(peak(0, 0.09)).toBe(0)
    expect(peak(0.15, 0.25)).toBeCloseTo(0.9)
    expect(peak(0.31, 0.5)).toBe(0)
  })
})

describe('encodeWav', () => {
  it('writes a header that matches the samples', () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1])))
    const text = (at: number) =>
      String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)))
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
    expect(view.byteLength).toBe(50)
    expect(view.getUint32(4, true)).toBe(42)
    expect(view.getUint32(40, true)).toBe(6)
    expect([44, 46, 48].map((at) => view.getInt16(at, true))).toEqual([0, 32767, -32767])
  })
})
