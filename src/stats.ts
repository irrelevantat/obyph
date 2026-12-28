export interface ReceivedVideo {
  width: number
  height: number
  frameRate: number
}

export type LinkQuality = 'good' | 'fair' | 'poor'

export interface LinkStats {
  video: ReceivedVideo | null
  /** Round trip time in milliseconds, null if unknown. */
  rtt: number | null
  /** Lost packets since the last report, in percent. */
  loss: number
  quality: LinkQuality
}

interface Entry {
  id: string
  type: string
  kind?: string
  nominated?: boolean
  state?: string
  currentRoundTripTime?: number
  packetsLost?: number
  packetsReceived?: number
  frameWidth?: number
  frameHeight?: number
  framesPerSecond?: number
  framesDecoded?: number
}

export const rateLink = (rtt: number | null, loss: number): LinkQuality => {
  if ((rtt ?? 0) > 400 || loss > 8) return 'poor'
  if ((rtt ?? 0) > 150 || loss > 2) return 'fair'
  return 'good'
}

/** All video frames decoded so far, null if the connection has no video. */
export const decodedFrames = (report: Iterable<Entry>): number | null => {
  let frames: number | null = null
  for (const { type, kind, framesDecoded = 0 } of report) {
    if (type === 'inbound-rtp' && kind === 'video') frames = (frames ?? 0) + framesDecoded
  }
  return frames
}

/** Turns WebRTC statistics into the few numbers people can use. Feed it one connection's reports. */
export class StatsReader {
  private lost = 0
  private received = 0

  read(report: Iterable<Entry>): LinkStats {
    let video: ReceivedVideo | null = null
    let rtt: number | null = null
    let lost = 0
    let received = 0
    for (const entry of report) {
      if (entry.type === 'candidate-pair' && entry.nominated && entry.state === 'succeeded') {
        if (entry.currentRoundTripTime !== undefined) {
          rtt = Math.round(entry.currentRoundTripTime * 1000)
        }
      }
      if (entry.type !== 'inbound-rtp') continue
      lost += entry.packetsLost ?? 0
      received += entry.packetsReceived ?? 0
      if (entry.kind === 'video') {
        const { frameWidth = 0, frameHeight = 0, framesPerSecond = 0 } = entry
        video = { width: frameWidth, height: frameHeight, frameRate: Math.round(framesPerSecond) }
      }
    }
    // The lost counter can go down when late packets arrive after all.
    const newLost = Math.max(0, lost - this.lost)
    const newReceived = Math.max(0, received - this.received)
    this.lost = lost
    this.received = received
    const total = newLost + newReceived
    const loss = total === 0 ? 0 : Math.round((newLost / total) * 100)
    return { video, rtt, loss, quality: rateLink(rtt, loss) }
  }
}
