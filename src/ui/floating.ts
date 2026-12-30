import { canFloat, FloatingGuard, type FloatingSource } from '../floating'
import { t } from '../i18n'
import type { StageMode } from '../live'
import { onVideoFrames } from '../media/night/frames'
import { button, notice } from './components'
import { h, noop, SHAPES } from './dom'
import { STAGE_SHAPES } from './watching'

const OPEN_TIMEOUT_MS = 3000
const CARD_WIDTH = 640

const isSupported = (video: HTMLVideoElement): boolean => {
  const { webkitSupportsPresentationMode } = video as HTMLVideoElement & {
    webkitSupportsPresentationMode?: (mode: string) => boolean
  }
  return canFloat({
    enabled: document.pictureInPictureEnabled === true,
    presentation: webkitSupportsPresentationMode?.call(video, 'picture-in-picture'),
    // An iPad pretends to be a Mac, but no Mac has a touch screen.
    ios: 'standalone' in navigator && navigator.maxTouchPoints > 1,
  })
}

/** Counts new frames. Neither source alone is reliable in every browser and in hidden pages. */
const countFrames = (video: HTMLVideoElement) => {
  let seen = 0
  const stop = onVideoFrames(video, () => seen++)
  return { read: () => seen + video.getVideoPlaybackQuality().totalVideoFrames, stop }
}

/** The state as a picture: a floating window can only show video, and it stands alone. */
const drawCard = (canvas: HTMLCanvasElement, mode: StageMode, text: string): void => {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height } = canvas
  const style = getComputedStyle(document.documentElement)
  const state = STAGE_SHAPES[mode]
  context.fillStyle = style.getPropertyValue(`--${state}`)
  context.fillRect(0, 0, width, height)
  context.fillStyle = style.getPropertyValue(`--on-${state}`)
  context.save()
  // The shapes are 48 units wide.
  context.translate(width / 2 - 96, height / 2 - 150)
  context.scale(4, 4)
  context.fill(new Path2D(SHAPES[state]), 'evenodd')
  context.restore()
  context.font = `700 60px ${style.getPropertyValue('--font-display')}`
  context.textAlign = 'center'
  context.fillText(text, width / 2, height / 2 + 130, width - 48)
}

/**
 * Picture-in-picture on the parent device.
 *
 * The window gets its own silent video element. Whatever happens to it, the main element keeps
 * playing the sound, and its source can change without a new tap.
 */
export const floatingPicture = (video: HTMLVideoElement, filtered: HTMLCanvasElement) => {
  const hint = notice('plain')
  const problem = notice('wait')
  const element = h('video', { muted: true, playsInline: true })
  const card = h('canvas')
  let guard: FloatingGuard | null = null
  let counters: ReturnType<typeof countFrames>[] = []
  /** The track of the main video that the window shows right now. */
  let shownTrack: MediaStreamTrack | undefined
  let stopSource: () => void = noop
  let opening = false
  let disposed = false
  let mode: StageMode = 'waiting'
  let turned = false
  let text = ''

  const toggle = button({
    label: t.floating.open,
    onClick: () => void (guard ? close() : open()),
  })
  const showButton = () => {
    toggle.textContent = guard ? t.floating.close : t.floating.open
    toggle.hidden = mode === 'audio'
    toggle.disabled = !guard && mode !== 'live'
  }
  const play = () => void element.play().catch(noop)
  const videoTrack = () => (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
  const paintCard = () => drawCard(card, mode, text)

  const show = (source: FloatingSource) => {
    stopSource()
    stopSource = noop
    shownTrack = source === 'video' ? videoTrack() : undefined
    if (source === 'video') {
      element.srcObject = new MediaStream(shownTrack ? [shownTrack] : [])
    } else {
      if (source === 'card') {
        // Same shape as the picture, so the window keeps its size.
        const { videoWidth, videoHeight } = video
        card.width = CARD_WIDTH
        card.height = videoWidth ? Math.round((CARD_WIDTH * videoHeight) / videoWidth) : 480
      }
      const stream = (source === 'card' ? card : filtered).captureStream()
      stopSource = () => stream.getTracks().forEach((track) => track.stop())
      element.srcObject = stream
      if (source === 'card') paintCard()
    }
    play()
  }

  const release = () => {
    guard = null
    for (const { stop } of counters) stop()
    counters = []
    stopSource()
    stopSource = noop
    element.srcObject = null
    showButton()
    hint.set(null)
  }

  const close = () => {
    if (document.pictureInPictureElement === element) {
      void document.exitPictureInPicture().catch(noop)
    }
    release()
  }

  const showHint = () => {
    const parts = [
      guard?.unfiltered && t.floating.unfiltered,
      turned && t.floating.unturned,
      t.floating.hint,
    ]
    hint.set(parts.filter(Boolean).join(' '))
  }

  const open = async () => {
    if (opening) return
    opening = true
    problem.set(null)
    const source = filtered.hidden ? 'video' : 'filtered'
    try {
      show(source)
      // The browser refuses an element that has no picture yet.
      await new Promise<void>((resolve, reject) => {
        element.onloadedmetadata = () => resolve()
        setTimeout(() => reject(new Error('No picture')), OPEN_TIMEOUT_MS)
      })
      await element.requestPictureInPicture()
      if (disposed) {
        close()
        return
      }
      const main = countFrames(video)
      counters = [main, countFrames(element)]
      guard = new FloatingGuard({
        now: performance.now(),
        filtered: source === 'filtered',
        videoFrames: main.read(),
      })
      showButton()
      showHint()
      check()
    } catch {
      release()
      problem.set(t.floating.failed)
    } finally {
      opening = false
    }
  }

  const check = () => {
    const [main, shown] = counters
    if (!guard || !main || !shown) return
    if (mode === 'audio') {
      close()
      return
    }
    const before = guard.current
    const next = guard.check({
      now: performance.now(),
      live: mode === 'live',
      filtered: !filtered.hidden,
      videoFrames: main.read(),
      shownFrames: shown.read(),
    })
    if (next === 'close') {
      close()
      problem.set(t.floating.stuck)
      return
    }
    // A reconnection brings a new track.
    if (next !== before || (next === 'video' && shownTrack !== videoTrack())) show(next)
    else if (next === 'card') paintCard()
    showHint()
  }

  // Also fires when the window's own button closed it.
  element.addEventListener('leavepictureinpicture', () => {
    if (guard) release()
  })
  // Media keys and the window itself can pause it, and a paused picture looks like a live one.
  element.addEventListener('pause', () => {
    if (guard && element.srcObject) play()
  })
  showButton()
  // The browser's own floating window would keep showing the last picture after a loss.
  video.disablePictureInPicture = true

  return {
    /** Empty where the browser cannot do it. */
    controls: isSupported(element) ? [toggle] : [],
    notices: [hint.element, problem.element],
    /** Call this several times per second with what the stage shows. */
    update: (nextMode: StageMode, nextText: string) => {
      const changed = mode !== nextMode
      mode = nextMode
      text = nextText
      if (changed) showButton()
      check()
    },
    /** The window shows the picture as it arrives. It only says so. */
    setTurned: (next: boolean) => {
      turned = next
      if (guard) showHint()
    },
    stop: () => {
      disposed = true
      close()
    },
  }
}

/** A monitor has no pause. Media keys or the browser's own controls must not silence it. */
export const keepPlaying = (video: HTMLVideoElement, play: () => void): void => {
  video.addEventListener('pause', () => {
    // A stream that has ended pauses too, and playing it again would end it again.
    if ((video.srcObject as MediaStream | null)?.active) play()
  })
  video.addEventListener('volumechange', () => {
    if (video.muted) video.muted = false
  })
}
