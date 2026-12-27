import { MOTION_SECONDS } from '../config'
import { t } from '../i18n'
import {
  FRAME,
  MOTION_SHARE,
  MotionDetector,
  SENSITIVITIES,
  toBlocks,
  type Blocks,
} from '../motion'
import type { ReceivedVideo } from '../stats'
import type { Settings } from '../storage'
import { choice, note, notice, slider, toggle } from './components'
import { h } from './dom'
import { motionMeter, type StageMode } from './watching'

const SAMPLE_MS = 200
const SHOW_MS = 1000
/** Statistics arrive once per second, so a missing picture is only certain after a while. */
const BLIND_MS = 3000
const PEAKS = 60

export type MotionProblem = 'audio' | 'picture' | 'failed'

export interface MotionWatchOptions {
  video: HTMLVideoElement
  settings: Settings
  /** Stores an update of the settings. */
  change: (update: Partial<Settings>) => void
  /** What the stage shows right now. Only a live picture is examined. */
  mode: () => StageMode
  /** Whether the settings are visible. They show the measured movement even without the alarm. */
  visible: () => boolean
  onMotion: (share: number) => void
}

/**
 * Looks for movement in the received picture, before any filter of this device. The pictures are tiny,
 * stay in memory and are gone after a second.
 */
export const motionWatch = (options: MotionWatchOptions) => {
  const { video, settings, change, mode, visible, onMotion } = options
  const detector = new MotionDetector(
    MOTION_SHARE[settings.motionSensitivity],
    settings.motionSeconds * 1000,
  )
  let context: CanvasRenderingContext2D | null = null
  let failed = false
  let arriving = false
  /** Since when no picture arrives although one should. */
  let blindSince: number | null = null
  let source = ''
  let shownAt = 0
  let peak: number | null = null
  let peaks: (number | null)[] = []

  const problemNotice = notice('wait')
  const measured = note()
  const meter = motionMeter()

  const problem = (now: number): MotionProblem | null => {
    if (failed) return 'failed'
    const shown = mode()
    if (shown === 'audio') return 'audio'
    if (shown === 'stale') return 'picture'
    return blindSince !== null && now - blindSince >= BLIND_MS ? 'picture' : null
  }

  const show = () => {
    const found = problem(performance.now())
    problemNotice.set(found && settings.motionAlarm ? t.motion.problems[found] : null)
    const current = peaks.at(-1) ?? null
    meter.set(current, detector.minShare)
    const highest = Math.max(...peaks.map((value) => value ?? 0))
    measured.set(current === null ? t.motion.noValue : t.motion.value(current, highest))
  }

  const forget = () => {
    detector.reset()
    peak = null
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
    if (!settings.motionAlarm && !visible()) {
      forget()
      peaks = []
      return
    }
    const now = performance.now()
    const live = mode() === 'live'
    if (!live || arriving) blindSince = null
    else blindSince ??= now
    // A new stream or another size is a new picture, not a movement.
    const { srcObject, videoWidth, videoHeight } = video
    const next = `${(srcObject as MediaStream | null)?.id} ${videoWidth} ${videoHeight}`
    if (next !== source || !live || !arriving) forget()
    source = next
    if (live && arriving && !failed && videoWidth > 0) {
      const blocks = look()
      const moving = blocks !== null && detector.push(blocks, now)
      const { share } = detector
      if (share !== null) peak = Math.max(peak ?? 0, share)
      if (moving && settings.motionAlarm) onMotion(share ?? 0)
    }
    if (now - shownAt < SHOW_MS) return
    shownAt = now
    peaks = [...peaks, peak].slice(-PEAKS)
    show()
    peak = null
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
      choice({
        label: t.motion.sensitivity,
        options: SENSITIVITIES.map((value) => ({
          value,
          label: t.motion.sensitivities[value],
          hint: t.motion.from(MOTION_SHARE[value]),
        })),
        value: settings.motionSensitivity,
        onChange: (motionSensitivity) => {
          detector.minShare = MOTION_SHARE[motionSensitivity]
          change({ motionSensitivity })
          show()
        },
      }),
      h('div', { className: 'ob-meter-row' }, meter.element, measured.element),
      slider({
        ...MOTION_SECONDS,
        label: t.motion.seconds,
        value: settings.motionSeconds,
        format: t.parent.seconds,
        onInput: (motionSeconds) => {
          detector.minDurationMs = motionSeconds * 1000
          change({ motionSeconds })
        },
      }),
    ],
    /** Why movement cannot be seen at the moment, or null. */
    problem,
    /** Feed it the statistics of the connection. A frozen picture shows up there first. */
    setReceived: (received: ReceivedVideo | null) => {
      arriving = (received?.frameRate ?? 0) > 0
    },
    /** Call it when a setting is about to change the picture. */
    reset: forget,
    pause: (now: number, durationMs: number) => detector.pause(now, durationMs),
    pausedFor: (now: number) => detector.pausedFor(now),
    stop: () => clearInterval(timer),
  }
}
