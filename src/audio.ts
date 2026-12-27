let context: AudioContext | null = null

/**
 * The shared audio context. Call this inside a user gesture first: browsers only allow sound that a
 * tap has unlocked.
 */
export const unlockAudio = (): AudioContext => {
  context ??= new AudioContext()
  void context.resume()
  return context
}

export const resumeAudio = (): void => {
  if (context && context.state !== 'running') void context.resume().catch(() => undefined)
}

/** iOS mutes web audio when the ring switch is off, unless the page declares itself a player. */
export const useLoudPlayback = (): void => {
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } }
  if (audioSession) audioSession.type = 'playback'
}
