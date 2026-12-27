import { onVideoFrames } from './frames'
import { NightRenderer } from './renderer'
import type { Filter } from './settings'

export type ToWorker =
  | { type: 'probe' }
  | { type: 'filter'; filter: Filter }
  | { type: 'start'; track: MediaStreamTrack }

export type FromWorker =
  | { type: 'probed'; supported: boolean }
  | { type: 'started'; track: MediaStreamTrack }
  | { type: 'frame' }
  | { type: 'failed' }

export interface Processor {
  readonly path: 'worker' | 'canvas'
  readonly track: MediaStreamTrack
  setFilter(filter: Filter): void
  /** Frames since the last call. */
  takeFrameCount(): number
  stop(): void
}

const WORKER_TIMEOUT_MS = 3000

const expectMessage = <T extends FromWorker['type']>(
  worker: Worker,
  type: T,
): Promise<Extract<FromWorker, { type: T }>> =>
  new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('Worker timeout')), WORKER_TIMEOUT_MS)
    worker.addEventListener('error', () => reject(new Error('Worker error')))
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === type) resolve(data as Extract<FromWorker, { type: T }>)
      else if (data.type === 'failed') reject(new Error('Worker failed'))
    })
  })

/** Preferred path: everything happens off the main thread. Safari 18 and newer. */
const startInWorker = async (
  source: MediaStreamTrack,
  filter: Filter,
  onFailure: () => void,
): Promise<Processor> => {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const send = (message: ToWorker, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer)
  let input: MediaStreamTrack | null = null
  try {
    const probed = expectMessage(worker, 'probed')
    send({ type: 'probe' })
    if (!(await probed).supported) throw new Error('Not supported')
    send({ type: 'filter', filter })
    // Transferring ends the track here, and the original is still needed for the preview.
    input = source.clone()
    const started = expectMessage(worker, 'started')
    // A track alone proves nothing. Only a finished frame shows that the whole path works.
    const firstFrame = expectMessage(worker, 'frame')
    firstFrame.catch(() => undefined)
    send({ type: 'start', track: input }, [input as MediaStreamTrack & Transferable])
    const { track } = await started
    await firstFrame
    let frames = 0
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'frame') frames++
      else if (data.type === 'failed') onFailure()
    })
    return {
      path: 'worker',
      track,
      setFilter: (next) => send({ type: 'filter', filter: next }),
      takeFrameCount: () => {
        const count = frames
        frames = 0
        return count
      },
      stop: () => {
        track.stop()
        worker.terminate()
      },
    }
  } catch (error) {
    input?.stop()
    worker.terminate()
    throw error
  }
}

/** Fallback for browsers without insertable streams in workers. `video` has to play the source. */
const startOnCanvas = (
  video: HTMLVideoElement,
  initial: Filter,
  onFailure: () => void,
): Processor => {
  const canvas = document.createElement('canvas')
  const renderer = new NightRenderer(canvas)
  const track = canvas.captureStream().getVideoTracks()[0]
  if (!track) throw new Error('captureStream is not available')
  let filter = initial
  let frames = 0
  const stopFrames = onVideoFrames(video, () => {
    try {
      renderer.render(video, video.videoWidth, video.videoHeight, filter)
      frames++
    } catch {
      stopFrames()
      onFailure()
    }
  })
  return {
    path: 'canvas',
    track,
    setFilter: (next) => {
      filter = next
    },
    takeFrameCount: () => {
      const count = frames
      frames = 0
      return count
    },
    stop: () => {
      stopFrames()
      track.stop()
      renderer.dispose()
    },
  }
}

/** N4: filters the camera picture before WebRTC encodes it. */
export const startProcessor = async (
  source: MediaStreamTrack,
  video: HTMLVideoElement,
  filter: Filter,
  onFailure: () => void,
): Promise<Processor> => {
  try {
    return await startInWorker(source, filter, onFailure)
  } catch {
    return startOnCanvas(video, filter, onFailure)
  }
}
