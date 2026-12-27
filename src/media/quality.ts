export const QUALITIES = ['audio', 'low', 'medium', 'high'] as const
export type Quality = (typeof QUALITIES)[number]

export interface VideoPreset {
  width: number
  height: number
  frameRate: number
  /** Bits per second. */
  maxBitrate: number
}

/** `null` means that no video is sent. */
export const PRESETS: Record<Quality, VideoPreset | null> = {
  audio: null,
  low: { width: 320, height: 240, frameRate: 10, maxBitrate: 150_000 },
  medium: { width: 640, height: 480, frameRate: 15, maxBitrate: 400_000 },
  high: { width: 1280, height: 720, frameRate: 24, maxBitrate: 1_200_000 },
}

export const DEFAULT_QUALITY: Quality = 'medium'

export const isQuality = (value: unknown): value is Quality =>
  (QUALITIES as readonly unknown[]).includes(value)

export const videoConstraints = ({
  width,
  height,
  frameRate,
}: VideoPreset): MediaTrackConstraints => ({
  width: { ideal: width },
  height: { ideal: height },
  // `max` as well: browsers treat a lone ideal frame rate as a weak hint.
  frameRate: { ideal: frameRate, max: frameRate },
})

/** Applies the encoder limits of a preset to a video sender. */
export const limitSender = async (
  sender: RTCRtpSender,
  preset: VideoPreset | null,
): Promise<void> => {
  const parameters = sender.getParameters()
  // Empty until the connection has been negotiated. The caller tries again.
  if (!parameters.encodings?.length) throw new Error('sender not negotiated yet')
  for (const encoding of parameters.encodings) {
    encoding.active = preset !== null
    if (preset) {
      encoding.maxBitrate = preset.maxBitrate
      encoding.maxFramerate = preset.frameRate
    }
  }
  await sender.setParameters(parameters)
}
