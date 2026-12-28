import { ALARM_PAUSE_MS, MOTION_LEVEL, MOTION_SECONDS } from '../config'
import { PeakHistory } from '../history'
import { t } from '../i18n'
import type { StageMode } from '../live'
import { LastSeen } from '../last-seen'
import { FRAME, MotionDetector, REST_MS, toBlocks, type Blocks } from '../motion'
import type { Settings } from '../storage'
import { note, notice, slider, toggle } from './components'
import { h } from './dom'
import { limitStrip } from './limit-strip'

const SAMPLE_MS = 200
const SHOW_MS = 1000

export type MotionProblem = 'audio' | 'picture' | 'failed'

export interface MotionWatchOptions {
  video: HTMLVideoElement
  settings: Settings
  /** Stores an update of the settings. */
  change: (update: Partial<Settings>) => void
  /** What the stage shows right now. Only a live picture is examined. */
  mode: () => StageMode
  /** Whether new frames keep coming. */
  arriving: (now: number) => boolean
  /** Start of the session, or null as long as nothing has arrived. */
  startedAt: () => number | null
  onMotion: (share: number) => void
}

/**
 * Looks for movement in the received picture, before any filter of this device. The pictures are tiny,
 * stay in memory and are gone after a second.
 */
export const motionWatch = (options: MotionWatchOptions) => {
  const { video, settings, change, mode, arriving, startedAt, onMotion } = options
  const detector = new MotionDetector(settings.motionLevel, settings.motionSeconds * 1000)
  let context: CanvasRenderingContext2D | null = null
  let failed = false
  let source = ''
  let shownAt = 0
  /** Both keep every measurement, also while the alarm is off. */
  const history = new PeakHistory()
  const last = new LastSeen()

  const problemNotice = notice('wait')

  const strip = limitStrip({
    ...MOTION_LEVEL,
    kind: 'motion',
    label: t.motion.strip,
    limitLabel: t.strip.limit,
    top: MOTION_LEVEL.max,
    root: true,
    limit: settings.motionLevel,
    format: t.motion.share,
    read: () => {
      const now = performance.now()
      const values = history.values(startedAt() ?? now, now)
      const current = values.at(-1) ?? null
      return { values, now: current === null ? t.facts.unmeasured : t.motion.now(current) }
    },
    rule: () => ({
      seconds: detector.minDurationMs / 1000,
      rest: REST_MS / 1000,
      pause: ALARM_PAUSE_MS / 1000,
    }),
    from: t.strip.from,
    to: t.strip.to,
    verdict: t.strip.verdict,
    empty: t.strip.empty,
    onLimit: (motionLevel) => {
      detector.minShare = motionLevel
      change({ motionLevel })
    },
  })

  const problem = (): MotionProblem | null => {
    if (failed) return 'failed'
    const shown = mode()
    if (shown === 'audio') return 'audio'
    return shown === 'stale' ? 'picture' : null
  }

  const show = () => {
    const found = problem()
    problemNotice.set(found && settings.motionAlarm ? t.motion.problems[found] : null)
    strip.refresh()
  }

  /** The current picture as brightness values. */
  const look = (): Blocks | null => {
    try {
      if (!context) {
        const canvas = h('canvas', FRAME)
        context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('no canvas')
        context.imageSmoothingQuality = 'high'
      }
      context.drawImage(video, 0, 0, FRAME.width, FRAME.height)
      return toBlocks(context.getImageData(0, 0, FRAME.width, FRAME.height).data)
    } catch {
      failed = true
      return null
    }
  }

  // A timer, because browsers stop the frame callbacks of a video in a background tab.
  const timer = window.setInterval(() => {
    const now = performance.now()
    const live = mode() === 'live' && arriving(now)
    // A new stream or another size is a new picture, not a movement.
    const { srcObject, videoWidth, videoHeight } = video
    const next = `${(srcObject as MediaStream | null)?.id} ${videoWidth} ${videoHeight}`
    if (next !== source || !live) detector.reset()
    source = next
    if (live && !failed && videoWidth > 0) {
      const blocks = look()
      const moving = blocks !== null && detector.push(blocks, now)
      const { share } = detector
      if (share !== null) {
        history.push(share, now)
        last.push(share, now)
      }
      if (moving && settings.motionAlarm) onMotion(share ?? 0)
    }
    if (now - shownAt < SHOW_MS) return
    shownAt = now
    show()
  }, SAMPLE_MS)

  show()

  return {
    elements: [
      toggle({
        label: t.motion.alarm,
        hint: t.motion.hint,
        checked: settings.motionAlarm,
        onChange: (motionAlarm) => {
          change({ motionAlarm })
          show()
        },
      }),
      problemNotice.element,
      note(t.motion.warning).element,
      strip.element,
      slider({
        ...MOTION_SECONDS,
        label: t.motion.seconds,
        value: settings.motionSeconds,
        format: t.parent.seconds,
        onInput: (motionSeconds) => {
          detector.minDurationMs = motionSeconds * 1000
          change({ motionSeconds })
          strip.refresh()
        },
      }),
    ],
    /** When the limit was reached for the last time, or null. */
    lastAt: () => last.at(detector.minShare),
    moving: (now: number) => last.current(detector.minShare, now),
    /** Why movement cannot be seen at the moment, or null. */
    problem,
    /** Call it when a setting is about to change the picture. */
    reset: () => detector.reset(),
    pause: (now: number, durationMs: number) => detector.pause(now, durationMs),
    pausedFor: (now: number) => detector.pausedFor(now),
    stop: () => clearInterval(timer),
  }
}
