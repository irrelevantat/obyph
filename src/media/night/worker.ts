import { NightRenderer } from './renderer'
import type { FromWorker, ToWorker } from './processor'

// Not part of TypeScript's DOM types yet.
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack })
  readonly readable: ReadableStream<VideoFrame>
}
declare class VideoTrackGenerator {
  readonly writable: WritableStream<VideoFrame>
  readonly track: MediaStreamTrack
}

const post = (message: FromWorker, transfer: Transferable[] = []): void =>
  self.postMessage(message, { transfer })

let settings: Extract<ToWorker, { type: 'filter' }>['filter'] | null = null

const run = async (input: MediaStreamTrack): Promise<void> => {
  const canvas = new OffscreenCanvas(1, 1)
  const renderer = new NightRenderer(canvas)
  const generator = new VideoTrackGenerator()
  const reader = new MediaStreamTrackProcessor({ track: input }).readable.getReader()
  const writer = generator.writable.getWriter()
  // MediaStreamTrack is transferable here, but TypeScript's types do not say so.
  const output = generator.track as MediaStreamTrack & Transferable
  post({ type: 'started', track: output }, [output])
  for (;;) {
    const { value: frame, done } = await reader.read()
    if (done) return
    try {
      if (!settings) continue
      renderer.render(frame, frame.displayWidth, frame.displayHeight, settings)
      await writer.write(new VideoFrame(canvas, { timestamp: frame.timestamp }))
      post({ type: 'frame' })
    } finally {
      // Cameras stop delivering when too many frames stay open.
      frame.close()
    }
  }
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'filter') {
    settings = data.filter
  } else if (data.type === 'probe') {
    const supported = 'MediaStreamTrackProcessor' in self && 'VideoTrackGenerator' in self
    post({ type: 'probed', supported })
  } else {
    run(data.track).catch(() => post({ type: 'failed' }))
  }
}
