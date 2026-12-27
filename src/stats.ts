export interface ReceivedVideo {
  width: number
  height: number
  frameRate: number
}

type InboundVideo = RTCInboundRtpStreamStats & { type: string }

/** What really arrives, as opposed to what the baby device was asked to send. */
export const readReceivedVideo = (report: RTCStatsReport): ReceivedVideo | null => {
  for (const entry of report.values() as Iterable<InboundVideo>) {
    if (entry.type === 'inbound-rtp' && entry.kind === 'video') {
      const { frameWidth = 0, frameHeight = 0, framesPerSecond = 0 } = entry
      return { width: frameWidth, height: frameHeight, frameRate: Math.round(framesPerSecond) }
    }
  }
  return null
}
