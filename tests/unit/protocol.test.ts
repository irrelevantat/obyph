import { expect, test } from 'vitest'
import { DEFAULT_NIGHT } from '../../src/media/night/settings'
import { encode, parseMessage, type BabyState, type Message } from '../../src/protocol'

const state: BabyState = {
  quality: 'low',
  width: 320,
  height: 240,
  frameRate: 10,
  maxBitrate: 150_000,
  camera: { iso: 400 },
  filterPath: 'worker',
  filterFps: 9,
  lightOn: false,
  error: '',
}

test.each<Message>([
  { type: 'hello', role: 'baby', seen: false },
  { type: 'hb', level: 42, mic: true, camera: false },
  { type: 'setQuality', quality: 'audio' },
  { type: 'state', state },
  { type: 'setNight', night: DEFAULT_NIGHT },
  { type: 'setLight', light: { on: true, intensity: 5 } },
  { type: 'caps', caps: { exposureMode: ['manual'], iso: { min: 1, max: 2, step: 0.1 } } },
])('round trip of $type', (message) => {
  expect(parseMessage(JSON.parse(JSON.stringify(encode(message))))).toEqual(message)
})

test.each([
  null,
  'hb',
  [],
  {},
  { v: 2, type: 'hb', level: 1, mic: true, camera: true },
  { v: 1, type: 'unknown' },
  { v: 1, type: 'constructor' },
  { v: 1, type: 'hb' },
  { v: 1, type: 'hb', level: 101, mic: true, camera: true },
  { v: 1, type: 'hb', level: NaN, mic: true, camera: true },
  { v: 1, type: 'hb', level: '1', mic: true, camera: true },
  { v: 1, type: 'setQuality', quality: 'ultra' },
  { v: 1, type: 'state' },
  { v: 1, type: 'setNight', night: {} },
  { v: 1, type: 'setLight', light: { on: true, intensity: 500 } },
  { v: 1, type: 'state', state: { ...state, filterPath: 'gpu' } },
  { v: 1, type: 'state', state: { ...state, width: '320' } },
  { v: 1, type: 'state', state: { ...state, error: 'x'.repeat(101) } },
  { v: 1, type: 'hello', role: 'admin', seen: true },
])('drops malformed message %j', (data) => expect(parseMessage(data)).toBeNull())

test('strips unknown fields', () => {
  const data = { v: 1, type: 'hello', role: 'baby', seen: true, extra: 'x' }
  expect(parseMessage(data)).toEqual({ type: 'hello', role: 'baby', seen: true })
})
