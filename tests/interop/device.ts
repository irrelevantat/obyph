import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Browser, BrowserContextOptions } from '@playwright/test'
import { WebSocketServer } from 'ws'
import type { AddressInfo } from 'node:net'
import type { FakeRelay } from '../e2e/relay'
import { Bridge } from './bridge'

/** Path of `interop-native` or `interop-bridge`. See docs/TESTING-APPLE.md. */
const PROGRAM = process.env.INTEROP_PROGRAM ?? ''
const USES_BRIDGE = PROGRAM.endsWith('interop-bridge')

type Line = Record<string, unknown> & { event?: string }

export interface Start {
  role: 'baby' | 'parent'
  link: string
  pin?: string
  /** Secret key of an earlier run, which makes the program the same device again. */
  identity?: string
}

/** What the native device plays right now. */
export interface Playing {
  frames: number
  width: number
  /** Loudness of the received sound, from 0 to 1. */
  sound: number
}

/** Serves the fake relay on a real port for programs that open their own sockets. */
export const serveRelay = async (relay: FakeRelay) => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise((resolve) => server.once('listening', resolve))
  server.on('connection', (socket) => {
    const { receive, close } = relay.connect({ send: (data) => socket.send(data) })
    socket.on('message', (data) => receive(String(data)))
    socket.on('close', close)
  })
  const { port } = server.address() as AddressInfo
  return {
    // Different paths stand for different relays, like the five the app uses.
    urls: Array.from({ length: 5 }, (_, index) => `ws://127.0.0.1:${port}/${index}`),
    close: () => {
      for (const socket of server.clients) socket.terminate()
      server.close()
    },
  }
}

/** The native code as one device, running as its own process. */
export class NativeDevice {
  readonly events: Line[] = []
  private bridge: Bridge | undefined

  private constructor(private readonly process: ChildProcessWithoutNullStreams) {
    this.process.stderr.on('data', (data) => this.errors.push(String(data)))
  }

  readonly errors: string[] = []

  static async start(
    start: Start,
    relay: FakeRelay,
    relays: string[],
    browser: Browser,
    options: BrowserContextOptions,
  ): Promise<NativeDevice> {
    if (!PROGRAM) throw new Error('INTEROP_PROGRAM is not set')
    const device = new NativeDevice(spawn(PROGRAM))
    if (USES_BRIDGE) {
      device.bridge = await Bridge.open(browser, options, relay, (line) => device.write(line))
    }
    createInterface({ input: device.process.stdout }).on('line', (text) => {
      const line = JSON.parse(text) as Line
      if (line.target) device.bridge?.handle(line)
      else device.events.push(line)
    })
    device.write({ do: 'start', relays, ...start })
    return device
  }

  write(line: object): void {
    if (this.process.stdin.writable) this.process.stdin.write(`${JSON.stringify(line)}\n`)
  }

  send(message: object): void {
    this.write({ do: 'send', message: { v: 1, ...message } })
  }

  /** All events of one kind so far. */
  of(event: string): Line[] {
    return this.events.filter((line) => line.event === event)
  }

  /** The messages of one type that the partner sent. */
  messages(type: string): Record<string, unknown>[] {
    return this.of('message')
      .map(({ message }) => message as Record<string, unknown>)
      .filter((message) => message.type === type)
  }

  get isConnected(): boolean {
    const last = this.events.findLast(({ event }) => /^(dis)?connected$/.test(event ?? ''))
    return last?.event === 'connected'
  }

  get identity(): string {
    return String(this.of('started')[0]?.identity)
  }

  get userId(): string {
    return String(this.of('started')[0]?.userId)
  }

  get pin(): string {
    return String(this.of('pinned')[0]?.pin)
  }

  async playing(): Promise<Playing> {
    if (!this.bridge) {
      const last = this.of('media').at(-1)
      return (last as unknown as Playing | undefined) ?? { frames: 0, width: 0, sound: 0 }
    }
    return this.bridge.page.evaluate(async () => {
      const video = document.querySelector('video') as HTMLVideoElement
      const stream = video.srcObject as MediaStream | null
      const frames = video.getVideoPlaybackQuality().totalVideoFrames
      if (!stream?.getAudioTracks().length) return { frames, width: video.videoWidth, sound: 0 }
      const context = new AudioContext()
      const analyser = context.createAnalyser()
      context.createMediaStreamSource(stream).connect(analyser)
      let sound = 0
      // The fake microphone beeps once per second.
      for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50))
        const samples = new Float32Array(analyser.fftSize)
        analyser.getFloatTimeDomainData(samples)
        sound = Math.max(sound, ...samples.map(Math.abs))
      }
      await context.close()
      return { frames, width: video.videoWidth, sound }
    })
  }

  /** Ends like a crash: nobody gets told. */
  async kill(): Promise<void> {
    const exited = this.exited()
    this.process.kill('SIGKILL')
    await exited
    await this.bridge?.close()
  }

  /** Ends like in the app, with a goodbye. */
  async stop(): Promise<void> {
    const exited = this.exited()
    this.write({ do: 'stop' })
    await exited
    await this.bridge?.close()
  }

  private exited(): Promise<unknown> {
    if (this.process.exitCode !== null || this.process.signalCode !== null) return Promise.resolve()
    return new Promise((resolve) => this.process.once('exit', resolve))
  }
}
