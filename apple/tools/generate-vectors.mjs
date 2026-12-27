// Writes test vectors for ObyphCore. They come from the installed Trystero and from the web app's
// own modules, so the Swift port is checked against the code it has to talk to.
//
//     node apple/tools/generate-vectors.mjs [output file]
import { writeFile } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { createECDH, webcrypto as crypto } from 'node:crypto'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { createServer } from 'vite'

const root = new URL('../../', import.meta.url)
const trystero = (path) => import(new URL(`node_modules/@trystero-p2p/${path}`, root))
const [primitives, utils, crypto_, identity, handshake, signals, wire, nostr, nostrIndex] =
  await Promise.all([
    trystero('core/dist/primitives.mjs'),
    trystero('core/dist/utils.mjs'),
    trystero('core/dist/crypto.mjs'),
    trystero('core/dist/identity.mjs'),
    trystero('core/dist/handshake.mjs'),
    trystero('core/dist/signal-handler.mjs'),
    trystero('core/dist/action-wire.mjs'),
    trystero('nostr/dist/protocol.mjs'),
    trystero('nostr/dist/index.mjs'),
  ])

const vite = await createServer({
  root: fileURLToPath(root),
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, watch: null },
  appType: 'custom',
})
const app = {
  config: await vite.ssrLoadModule('/src/config.ts'),
  pairing: await vite.ssrLoadModule('/src/pairing.ts'),
  protocol: await vite.ssrLoadModule('/src/protocol.ts'),
}

const appId = app.config.APP_ID
const roomId = 'AAECAwQFBgcICQoLDA0ODw'
const password = 'EBESExQVFhcYGRobHB0eHyAhIiMkJSYn'
const base64 = (bytes) => Buffer.from(bytes).toString('base64')
const base64Url = (bytes) => Buffer.from(bytes).toString('base64url')

/** An identity with a known secret key. Trystero creates its keys the same way, but at random. */
const makeIdentity = async (seed) => {
  const secret = Buffer.alloc(32, seed)
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(secret)
  const point = ecdh.getPublicKey()
  const jwk = {
    crv: 'P-256',
    kty: 'EC',
    x: base64Url(point.subarray(1, 33)),
    y: base64Url(point.subarray(33)),
  }
  const key = await crypto.subtle.importKey(
    'jwk',
    { ...jwk, d: base64Url(secret) },
    crypto_.ecdsaKeyAlgo,
    false,
    ['sign'],
  )
  const record = await identity.getVerifiedPubKeyRecord(jwk)
  return {
    secret: base64(secret),
    peerId: record.peerId,
    userId: record.userId,
    compact: record.compactPub,
    signPubJwk: record.cleanJwk,
    sign: (payload) => crypto_.ecdsaSign(key, payload),
  }
}
const publicPart = ({ secret, peerId, userId, compact }) => ({ secret, peerId, userId, compact })

const strings = ['', 'a', 'obyph', appId, 'Kinderzimmer äöü 👶', '"\\/\b\f\n\r\t\u0001\u007f\u2028']

// --- Signatures

const signatures = []
for (const seed of [1, 2, 3]) {
  const signer = await makeIdentity(seed)
  for (const text of strings) {
    const signature = await signer.sign(primitives.encodeBytes(text))
    signatures.push({ compact: signer.compact, text, signature: base64Url(signature) })
  }
}
// Every signature exists in two forms. Trystero accepts only one of them.
const order = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n
const lowS = signatures.slice(0, 6).map(({ signature }) => {
  const low = Buffer.from(signature, 'base64url')
  const s = order - BigInt(`0x${low.subarray(32).toString('hex')}`)
  const high = Buffer.concat([
    low.subarray(0, 32),
    Buffer.from(s.toString(16).padStart(64, '0'), 'hex'),
  ])
  if (crypto_.isLowSP256Signature(high) || !crypto_.isLowSP256Signature(low))
    throw new Error('low S')
  return { high: base64(high), low: base64(crypto_.normalizeLowSP256Signature(high)) }
})

// --- Room keys and encryption

const roomKey = crypto_.genKey(password, appId, roomId)
const encrypted = []
for (const [index, text] of strings.entries()) {
  const aad = signals.buildSignalAad('offer', `peer${index}`, 'offer-1')
  encrypted.push({ aad, text, sealed: await crypto_.encrypt(roomKey, text, aad) })
}
const peerId = (await makeIdentity(1)).peerId

// --- Nostr. The clock and the randomness stand still, so that the result can be compared.

const createdAt = 1_800_000_000
const { now } = Date
const { getRandomValues } = crypto
Date.now = () => createdAt * 1000
crypto.getRandomValues = (bytes) => bytes.fill(7)
const events = []
for (const topic of ['topic', await crypto_.hashTopic('x')]) {
  for (const content of strings) {
    const signer = nostr.createSigner()
    events.push({
      topic,
      content,
      secret: base64(signer.secretKey),
      pubkey: signer.pubkey,
      kind: nostr.topicToKind(topic),
      message: await nostr.createEvent(topic, content, signer),
    })
  }
}
Date.now = now
crypto.getRandomValues = getRandomValues

// --- Identity handshake, recorded from both sides

const sdp = (fingerprint) =>
  `v=0\r\na=fingerprint:sha-256 ${fingerprint}\r\nm=audio 9 X\r\na=fingerprint:sha-256 ${fingerprint}\r\n`
const pair = [await makeIdentity(11), await makeIdentity(12)].sort((a, b) =>
  a.peerId < b.peerId ? -1 : 1,
)
const users = [await makeIdentity(21), await makeIdentity(22)]
const descriptions = [sdp('AA:BB:01'), sdp('CC:DD:02')]
const handshakeMessages = []
const inboxes = [[], []]
const waiting = [[], []]
const deliver = (to, data) => {
  handshakeMessages.push(data)
  const waiter = waiting[to].shift()
  if (waiter) waiter({ data })
  else inboxes[to].push({ data })
}
const verified = await Promise.all(
  [0, 1].map((side) =>
    handshake
      .createIdentityHandshake({
        endpointIdentityP: Promise.resolve(pair[side]),
        appId,
        roomId: Promise.resolve(roomId),
        getUserIdentity: () => Promise.resolve(users[side]),
      })
      .run(
        pair[1 - side].peerId,
        async (data) => deliver(1 - side, JSON.parse(JSON.stringify(data))),
        () =>
          new Promise((resolve) => {
            const message = inboxes[side].shift()
            if (message) resolve(message)
            else waiting[side].push(resolve)
          }),
        side === 0,
        {
          connection: {
            localDescription: { sdp: descriptions[side] },
            remoteDescription: { sdp: descriptions[1 - side] },
          },
        },
      ),
  ),
)

// --- Action frames

/** Two action managers that are connected with each other. */
const connect = () => {
  const frames = []
  const managers = [0, 1].map((side) =>
    wire.createActionWireManager({
      resolveTransport: () => ({
        isOpen: true,
        bufferedAmount: 0,
        waitForDrain: () => true,
        sendFrame: (bytes) => {
          frames.push({ from: side, frame: base64(bytes) })
          const copy = bytes.slice()
          void Promise.resolve().then(() => managers[1 - side].handleData('peer', copy.buffer))
        },
      }),
      getPeerIds: () => ['peer'],
      canReceiveFromPeer: () => true,
      onPeerError: (_, error) => {
        throw error
      },
    }),
  )
  return { frames, managers }
}
const actionFrames = []
for (const [type, payload, metadata] of [
  ['ctl', { v: 1, type: 'hello', role: 'baby', seen: false }],
  ['@_hsready', ''],
  ['@_hsready', { ok: false, err: 'room full' }],
  ['ctl', 'Text äöü 👶'],
  ['ctl', [1, 2.5, -0.001, 1e21, 1e-7, null, true]],
  ['meta', { a: 1 }, { b: ['ü'] }],
  ['binary', new Uint8Array([0, 1, 254, 255])],
]) {
  const { frames, managers } = connect()
  managers[1].makeWireAction(type).onMessage(() => undefined)
  await managers[0].makeWireAction(type).send(payload, 'peer', metadata)
  const isBinary = payload instanceof Uint8Array
  actionFrames.push({
    type,
    format: isBinary ? 'binary' : typeof payload === 'string' ? 'text' : 'json',
    payload: isBinary
      ? base64(payload)
      : typeof payload === 'string'
        ? payload
        : JSON.stringify(payload),
    metadata: metadata === undefined ? null : JSON.stringify(metadata),
    frame: frames[0].frame,
  })
}
const bulkText = 'äbc'.repeat(12_000)
const { frames: bulkFrames, managers } = connect()
const received = new Promise((resolve) => managers[1].makeWireAction('ctl').onMessage(resolve))
await managers[0].makeWireAction('ctl').send(bulkText, 'peer')
if ((await received) !== bulkText) throw new Error('bulk transfer failed')

// --- The app's own protocol

const state = {
  quality: 'low',
  width: 320,
  height: 240,
  frameRate: 10,
  maxBitrate: 150_000,
  camera: { iso: 400, exposureMode: 'manual', torch: 1, brightness: 'NOT A MODE' },
  filterPath: 'worker',
  filterFps: 9,
  lightOn: false,
  error: '',
}
const filter = { gain: 2, gamma: 1.5, contrast: 1, grayscale: false, average: 4 }
const night = { camera: { iso: 100 }, frameRate: 5, filterOn: true, filter }
const heartbeat = { v: 1, type: 'hb', level: 42, mic: true, camera: false }
const messages = [
  null,
  'hb',
  [],
  {},
  { v: 1, type: 'hello', role: 'baby', seen: false, extra: 'x' },
  { v: 1, type: 'hello', role: 'admin', seen: true },
  { v: 1, type: 'hello', role: 'parent', seen: 1 },
  heartbeat,
  { ...heartbeat, v: 2 },
  { ...heartbeat, v: '1' },
  { ...heartbeat, level: 0 },
  { ...heartbeat, level: 100 },
  { ...heartbeat, level: 100.5 },
  { ...heartbeat, level: '1' },
  { ...heartbeat, level: null },
  { ...heartbeat, camera: undefined },
  { v: 1, type: 'unknown' },
  { v: 1, type: 'constructor' },
  ...['audio', 'low', 'medium', 'high', 'ultra', 1].map((quality) => ({
    v: 1,
    type: 'setQuality',
    quality,
  })),
  { v: 1, type: 'setNight', night },
  { v: 1, type: 'setNight', night: {} },
  { v: 1, type: 'setNight', night: { ...night, camera: 7 } },
  { v: 1, type: 'setNight', night: { ...night, frameRate: 12 } },
  { v: 1, type: 'setNight', night: { ...night, filter: { ...filter, gain: 16 } } },
  { v: 1, type: 'setNight', night: { ...night, filter: { ...filter, gain: 16.1 } } },
  { v: 1, type: 'setNight', night: { ...night, filter: { ...filter, gamma: 0.4 } } },
  { v: 1, type: 'setNight', night: { ...night, filter: { ...filter, contrast: 3.1 } } },
  { v: 1, type: 'setNight', night: { ...night, filter: { ...filter, average: 0 } } },
  { v: 1, type: 'setNight', night: { ...night, filter: { ...filter, grayscale: 'yes' } } },
  { v: 1, type: 'setLight', light: { on: true, intensity: 5 } },
  { v: 1, type: 'setLight', light: { on: true, intensity: 0 } },
  { v: 1, type: 'setLight', light: { on: 1, intensity: 5 } },
  { v: 1, type: 'caps' },
  {
    v: 1,
    type: 'caps',
    caps: {
      exposureMode: ['manual', 'continuous', 'Bad Mode', 3],
      whiteBalanceMode: [],
      iso: { min: 25, max: 1600, step: 0 },
      exposureTime: { min: 1, max: 10_000, step: 0.5 },
      brightness: { min: 5, max: 5, step: 1 },
      contrast: { min: '1', max: 2 },
      torch: [true],
    },
  },
  { v: 1, type: 'caps', caps: { exposureMode: Array.from({ length: 30 }, () => 'auto') } },
  { v: 1, type: 'state' },
  { v: 1, type: 'state', state },
  { v: 1, type: 'state', state: { ...state, filterPath: 'gpu' } },
  { v: 1, type: 'state', state: { ...state, width: '320' } },
  { v: 1, type: 'state', state: { ...state, width: 10_001 } },
  { v: 1, type: 'state', state: { ...state, error: 'x'.repeat(100) } },
  { v: 1, type: 'state', state: { ...state, error: 'x'.repeat(101) } },
  { v: 1, type: 'state', state: { ...state, error: '👶'.repeat(51) } },
].map((message) => {
  const input = JSON.parse(JSON.stringify(message))
  const parsed = app.protocol.parseMessage(input)
  return {
    input: JSON.stringify(input),
    encoded: parsed && JSON.stringify(app.protocol.encode(parsed)),
  }
})

const link = app.pairing.buildLink('https://example.org/obyph/', { roomId, key: password })
const links = [
  link,
  ` ${link}\n`,
  new URL(link).hash,
  link.replace('#', ''),
  `${link}x`,
  link.replace('v1', 'v2'),
  link.replace('#pair', '#xpair'),
  link.slice(0, -1),
  link.replace('AAEC', 'AA<C'),
  link.replace('#', '#a#'),
  '#parent',
  '',
].map((text) => ({ text, pairing: app.pairing.parseLink(text) }))

const vectors = {
  appId,
  roomId,
  password,
  config: {
    heartbeat: app.config.HEARTBEAT_MS / 1000,
    lossSeconds: app.config.LOSS_SECONDS,
    fresh: app.config.FRESH_MS / 1000,
    alarmPause: app.config.ALARM_PAUSE_MS / 1000,
    rejoin: app.config.REJOIN_MS / 1000,
    slowConnect: app.config.SLOW_CONNECT_MS / 1000,
  },
  hash32: strings.map((text) => ({ text, hash: primitives.hash32(text) })),
  shuffle: [0, 1, 42, 0xffffffff].map((seed) => ({
    seed,
    items: utils.shuffle(
      Array.from({ length: 20 }, (_, index) => index),
      seed,
    ),
  })),
  defaultRelays: nostrIndex.defaultRelayUrls,
  relays: [appId, 'another app'].map((id) => ({
    appId: id,
    urls: utils.shuffle(nostrIndex.defaultRelayUrls, utils.strToNum(id)).slice(0, 5),
  })),
  topics: await Promise.all(
    [
      ['Trystero', appId, roomId],
      [utils.topicPath('Trystero', appId, roomId), peerId],
    ].map(async (parts) => {
      const plain = utils.topicPath(...parts)
      return { parts, plain, hash: await crypto_.hashTopic(plain) }
    }),
  ),
  identities: await Promise.all(
    [1, 2, 3].map(async (seed) => publicPart(await makeIdentity(seed))),
  ),
  signatures,
  lowS,
  encrypted,
  authToken: {
    peerId,
    seq: 5,
    token: await crypto_.signRoomAuth(password, appId, roomId, peerId, 5),
  },
  events: { createdAt, random: base64(Buffer.alloc(32, 7)), items: events },
  handshake: {
    endpoints: pair.map(publicPart),
    users: users.map(publicPart),
    descriptions,
    messages: handshakeMessages.map((message) => JSON.stringify(message)),
    verified: verified.map(({ userId }) => userId),
  },
  actions: { inline: actionFrames, bulk: { text: bulkText, frames: bulkFrames } },
  messages,
  links,
  json: [
    ...strings,
    [0, -0, 1, -1, 0.1, 1e21, 123456789012345680000, 1e-6, 1e-7, 1.5e300, 5e-324, 2 ** 53],
    { b: 1, a: { '': [] }, 'ü/': {} },
  ].map((value) => JSON.stringify(value)),
}

const output =
  process.argv[2] ??
  new URL('../ObyphCore/Tests/ObyphCoreTests/Fixtures/vectors.json', import.meta.url)
await writeFile(output, `${JSON.stringify(vectors, null, 1)}\n`)
await vite.close()
process.exit(0)
