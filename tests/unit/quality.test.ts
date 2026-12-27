import { expect, test, vi } from 'vitest'
import { isQuality, limitSender, PRESETS, videoConstraints } from '../../src/media/quality'

const fakeSender = (encodings: RTCRtpEncodingParameters[]) => {
  const setParameters = vi.fn(() => Promise.resolve())
  const sender = { getParameters: () => ({ encodings }), setParameters }
  return { sender: sender as unknown as RTCRtpSender, setParameters }
}

test('knows its presets only', () => {
  expect(isQuality('high')).toBe(true)
  expect(isQuality('ultra')).toBe(false)
  expect(isQuality(undefined)).toBe(false)
})

test('limits the encoder to the preset', async () => {
  const { sender, setParameters } = fakeSender([{}])
  await limitSender(sender, PRESETS.low)
  expect(setParameters).toHaveBeenCalledWith({
    encodings: [{ active: true, maxBitrate: 150_000, maxFramerate: 10 }],
  })
})

test('audio only stops the encoder', async () => {
  const { sender, setParameters } = fakeSender([{}])
  await limitSender(sender, PRESETS.audio)
  expect(setParameters).toHaveBeenCalledWith({ encodings: [{ active: false }] })
})

test('reports a sender that is not negotiated yet', async () => {
  await expect(limitSender(fakeSender([]).sender, PRESETS.low)).rejects.toThrow()
})

test('never asks for more frames than the preset', () => {
  expect(videoConstraints(PRESETS.high ?? expect.fail()).frameRate).toEqual({ ideal: 24, max: 24 })
})
