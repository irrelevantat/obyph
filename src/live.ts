import { FRESH_MS } from './config'

/**
 * What is known about the picture. `off` was chosen by the parent, `pending` means that a new
 * connection has not delivered the first frame yet.
 */
export type PictureState = 'live' | 'pending' | 'missing' | 'off'

export interface Signals {
  connected: boolean
  /** The baby device says that its microphone works. */
  micOk: boolean
  /** Length of the current outage, null if there is none. */
  lostMs: number | null
  /** Age of the last heartbeat with a working microphone, null before the first one. */
  beatMs: number | null
  /** The browser refuses to play the sound. */
  soundBlocked: boolean
  picture: PictureState
}

export type LiveStatus =
  | { kind: 'noSound' | 'connecting' | 'muted' | 'soundOnly' | 'live' }
  | { kind: 'lost' | 'late'; ms: number }

/** Is what the parent sees and hears happening now? The first answer that applies wins. */
export const liveStatus = (signals: Signals): LiveStatus => {
  const { connected, micOk, lostMs, beatMs, soundBlocked, picture } = signals
  if (connected && !micOk) return { kind: 'noSound' }
  if (lostMs !== null) return { kind: 'lost', ms: lostMs }
  if (beatMs === null) return { kind: 'connecting' }
  if (beatMs > FRESH_MS) return { kind: 'late', ms: beatMs }
  if (soundBlocked) return { kind: 'muted' }
  if (picture === 'pending') return { kind: 'connecting' }
  return { kind: picture === 'live' ? 'live' : 'soundOnly' }
}

/** What the stage shows. Only `live` shows the picture: a frozen one must never pass for a live one. */
export type StageMode = 'live' | 'waiting' | 'stale' | 'audio'

export const stageMode = (signals: Signals): StageMode => {
  const { connected, micOk, lostMs, beatMs, picture } = signals
  // A broken microphone takes nothing away from the picture.
  const arriving = connected && (!micOk || (beatMs !== null && beatMs <= FRESH_MS))
  if (!arriving) return beatMs === null && lostMs === null ? 'waiting' : 'stale'
  if (picture === 'off') return 'audio'
  if (picture === 'live') return 'live'
  return picture === 'pending' ? 'waiting' : 'stale'
}
