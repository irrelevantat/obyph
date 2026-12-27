import { expect, test } from 'vitest'
import { rateLink, StatsReader } from '../../src/stats'

const report = (packetsReceived: number, packetsLost: number, currentRoundTripTime = 0.02) => [
  {
    id: 'a',
    type: 'candidate-pair',
    nominated: false,
    state: 'succeeded',
    currentRoundTripTime: 9,
  },
  { id: 'b', type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime },
  {
    id: 'v',
    type: 'inbound-rtp',
    kind: 'video',
    packetsReceived,
    packetsLost,
    frameWidth: 640,
    frameHeight: 480,
    framesPerSecond: 14.6,
  },
]

test('reads the active connection and the received video', () => {
  expect(new StatsReader().read(report(100, 0))).toEqual({
    video: { width: 640, height: 480, frameRate: 15 },
    rtt: 20,
    loss: 0,
    quality: 'good',
  })
})

test('counts only the losses since the last report', () => {
  const reader = new StatsReader()
  expect(reader.read(report(50, 50)).loss).toBe(50)
  expect(reader.read(report(140, 60)).loss).toBe(10)
  expect(reader.read(report(240, 58)).loss).toBe(0)
})

test('an empty report is not an error', () => {
  expect(new StatsReader().read([])).toMatchObject({ video: null, rtt: null, loss: 0 })
})

test('rates by the worse of both values', () => {
  expect(rateLink(20, 0)).toBe('good')
  expect(rateLink(200, 0)).toBe('fair')
  expect(rateLink(20, 5)).toBe('fair')
  expect(rateLink(500, 0)).toBe('poor')
  expect(rateLink(20, 20)).toBe('poor')
})
