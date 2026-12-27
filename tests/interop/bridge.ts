import type { Browser, BrowserContextOptions, Page } from '@playwright/test'
import type { FakeRelay } from '../e2e/relay'

type Line = Record<string, unknown>
type Reply = (line: Line) => void

/** Runs inside the page and carries out what the Swift program would do with WebRTC. */
const installConnections = () => {
  const emit = (window as unknown as { emit(line: object): void }).emit
  const toBase64 = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)))
  const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  const connections = new Map<string, { pc: RTCPeerConnection; channel?: RTCDataChannel }>()
  const tracks = new Map<string, Promise<MediaStreamTrack>>()
  const streams = new Map<string, MediaStream>()
  // Transceivers of `addTrack` calls, which may still wait for the camera.
  const senders = new Map<string, Promise<RTCRtpSender>>()

  const capture = navigator.mediaDevices.getUserMedia({ audio: true, video: true })
  const trackOf = (id: string): Promise<MediaStreamTrack> => {
    const known = tracks.get(id)
    if (known) return known
    const created = (async () => {
      if (id === 'canvas') {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 240
        setInterval(() => {
          const context = canvas.getContext('2d')
          if (!context) return
          context.fillStyle = `hsl(${(performance.now() / 10) % 360} 100% 50%)`
          context.fillRect(0, 0, 320, 240)
        }, 50)
        return canvas.captureStream(20).getVideoTracks()[0]
      }
      const stream = await capture
      return id === 'camera' ? stream.getVideoTracks()[0] : stream.getAudioTracks()[0]
    })() as Promise<MediaStreamTrack>
    tracks.set(id, created)
    return created
  }

  const create = (target: string) => {
    const event = (name: string, fields: object = {}) => emit({ target, event: name, ...fields })
    const pc = new RTCPeerConnection()
    const entry: { pc: RTCPeerConnection; channel?: RTCDataChannel } = { pc }
    connections.set(target, entry)
    const adopt = (channel: RTCDataChannel) => {
      entry.channel = channel
      channel.binaryType = 'arraybuffer'
      channel.onopen = () => event('channelOpen')
      channel.onclose = () => event('channelClosed')
      channel.onmessage = ({ data }) =>
        typeof data === 'string'
          ? event('textMessage')
          : event('message', { value: toBase64(data as ArrayBuffer) })
    }
    pc.onnegotiationneeded = () => event('negotiationNeeded')
    pc.onicecandidate = ({ candidate }) => {
      if (candidate?.candidate) event('candidate', { candidate: candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => event('connectionState', { value: pc.connectionState })
    pc.oniceconnectionstatechange = () =>
      event('iceConnectionState', { value: pc.iceConnectionState })
    pc.ondatachannel = ({ channel }) => adopt(channel)
    pc.ontrack = ({ track, streams: [stream] }) => {
      if (!stream) return
      const video = document.querySelector('video') as HTMLVideoElement
      video.srcObject = stream
      void video.play()
      event('track', { value: track.id, kind: track.kind, streams: [stream.id] })
    }
    return { entry, adopt }
  }
  /** Browsers do not let a page choose the ID of a stream, so the description is corrected. */
  const named = (pc: RTCPeerConnection): string => {
    let sdp = pc.localDescription?.sdp ?? ''
    for (const [id, stream] of streams) sdp = sdp.replaceAll(stream.id, id)
    return sdp
  }
  const adopters = new Map<string, (channel: RTCDataChannel) => void>()

  const call = async (target: string, name: string, args: Record<string, string>) => {
    if (name === 'create') {
      adopters.set(target, create(target).adopt)
      return null
    }
    const entry = connections.get(target)
    if (!entry) throw new Error('no such connection')
    const { pc } = entry
    switch (name) {
      case 'openChannel':
        adopters.get(target)?.(pc.createDataChannel('data'))
        return null
      case 'setLocalDescription':
        await pc.setLocalDescription()
        return pc.localDescription && { type: pc.localDescription.type, sdp: named(pc) }
      case 'setRemoteDescription':
        await pc.setRemoteDescription(args as unknown as RTCSessionDescriptionInit)
        return null
      case 'rollback':
        await pc.setLocalDescription({ type: 'rollback' })
        return null
      case 'addCandidate':
        await pc.addIceCandidate(args)
        return null
      case 'send':
        entry.channel?.send(fromBase64(args.data ?? ''))
        return null
      case 'addTrack': {
        const id = args.stream ?? ''
        const added = trackOf(args.track ?? '').then((track) => {
          const stream = streams.get(id) ?? new MediaStream()
          streams.set(id, stream)
          return pc.addTrack(track, stream)
        })
        senders.set(`${target} ${args.track}`, added)
        await added
        return null
      }
      case 'replaceTrack': {
        const sender = await senders.get(`${target} ${args.old}`)
        await sender?.replaceTrack(await trackOf(args.new ?? ''))
        if (sender) senders.set(`${target} ${args.new}`, Promise.resolve(sender))
        return null
      }
      case 'close':
        pc.close()
        connections.delete(target)
        return null
      default:
        throw new Error(`unknown call ${name}`)
    }
  }
  Object.assign(window, { call })
  document.body.replaceChildren(document.createElement('video'))
}

/** Gives a Swift program without its own WebRTC the one of a browser page. */
export class Bridge {
  private readonly sockets = new Map<string, ReturnType<FakeRelay['connect']>>()

  private constructor(
    readonly page: Page,
    private readonly relay: FakeRelay,
    private readonly reply: Reply,
  ) {}

  static async open(
    browser: Browser,
    options: BrowserContextOptions,
    relay: FakeRelay,
    reply: Reply,
  ): Promise<Bridge> {
    const context = await browser.newContext(options)
    await context.route('**/bridge', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>bridge</title>' }),
    )
    const page = await context.newPage()
    await page.exposeFunction('emit', reply)
    await page.goto('/bridge')
    // Playing with sound needs a tap here, just like in the app.
    await page.mouse.click(5, 5)
    await page.evaluate(installConnections)
    return new Bridge(page, relay, reply)
  }

  async close(): Promise<void> {
    for (const socket of this.sockets.values()) socket.close()
    await this.page.context().close()
  }

  handle(line: Line): void {
    const { target, call, args, seq } = line as {
      target: string
      call: string
      args: Record<string, string>
      seq?: number
    }
    if (target.startsWith('ws')) {
      this.handleSocket(target, call, args)
      return
    }
    this.page
      .evaluate(
        ([id, name, values]) =>
          (window as unknown as { call(...args: unknown[]): Promise<unknown> }).call(
            id,
            name,
            values,
          ),
        [target, call, args] as const,
      )
      .then(
        (result) => {
          if (seq !== undefined) this.reply({ seq, result: result ?? null })
        },
        (error: unknown) => {
          if (seq !== undefined) this.reply({ seq, error: String(error) })
        },
      )
  }

  private handleSocket(target: string, call: string, args: Record<string, string>): void {
    if (call === 'open') {
      const send = (text: string) => this.reply({ target, event: 'text', text })
      this.sockets.set(target, this.relay.connect({ send }))
      this.reply({ target, event: 'open' })
    } else if (call === 'send') {
      this.sockets.get(target)?.receive(args.text ?? '')
    } else {
      this.sockets.get(target)?.close()
      this.sockets.delete(target)
    }
  }
}
