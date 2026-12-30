import { t } from '../i18n'
import {
  between,
  fillOf,
  limitView,
  MAX_ZOOM,
  middleOf,
  MIDDLE,
  moveView,
  settleZoom,
  shownZoom,
  stepZoom,
  stretchZoom,
  throwView,
  transformOf,
  turnSize,
  WHOLE,
  type Point,
  type Turn,
  type View,
} from '../zoom'
import { h, setText } from './dom'
import { onGestures } from './gestures'
import { stageButton, type Stage } from './watching'

/** What a double tap leads to. */
const CLOSE_UP = 2.5

const GLIDE_MS = 250
const WHEEL_MS = 120
/** A thrown picture goes as far as the hand would have moved it in this time. */
const THROW_MS = 200
/** Pixels per millisecond. A slower hand has put the picture down. */
const THROW_SPEED = 0.2

/** Taps this soon after a button were meant for it, even if it has just disappeared. */
const BUTTON_MS = 1000

const ARROW_STEP = 0.1
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: ARROW_STEP, y: 0 },
  ArrowRight: { x: -ARROW_STEP, y: 0 },
  ArrowUp: { x: 0, y: ARROW_STEP },
  ArrowDown: { x: 0, y: -ARROW_STEP },
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

/**
 * Lets the picture on a stage be enlarged and moved, on this device only. The view belongs to the
 * stage, so it outlasts reconnects and new streams, but every session starts with the whole picture.
 */
export const zoomable = (
  stage: Stage,
  video: HTMLVideoElement,
): Stage & {
  /** An alarm shows the whole picture, and nothing on it can be used until it is over. */
  lock: (locked: boolean) => void
  /** Turns the picture and shows all of it. */
  turn: (turn: Turn) => void
} => {
  const { element, content } = stage
  /** What is on the screen now, and where a running glide leads. */
  let view = WHOLE
  let goal = WHOLE
  let turn: Turn = 0
  /** Where the hand was last. */
  let grip = MIDDLE
  let frame = 0
  let live = false
  let locked = false
  let pressedAt = -Infinity
  let said: string = t.parent.wholePicture

  const status = h('span', { className: 'ob-spoken', role: 'status' })
  /** Only there while the picture is enlarged. */
  const all = stageButton(t.parent.wholePicture, () => {
    pressedAt = performance.now()
    zoomTo(1)
  })

  const usable = () => live && !locked

  const fill = (): Point =>
    fillOf(
      element.getBoundingClientRect(),
      turnSize({ width: video.videoWidth, height: video.videoHeight }, turn),
    )
  const toStage = ({ x, y }: Point): Point => {
    const { left, top, width, height } = element.getBoundingClientRect()
    return { x: (x - left) / width - 0.5, y: (y - top) / height - 0.5 }
  }

  /** The view itself stays as it was set. Only what is shown has to fit a stage that has changed. */
  const show = (next: View) => {
    view = next
    const shape = fill()
    const shown = limitView(view, shape)
    content.style.transform = transformOf(shown, shape)
    content.style.setProperty('--middle', middleOf(shown, shape))
  }

  const aim = (next: View) => {
    goal = next
    element.classList.toggle('ob-enlarged', goal.zoom > 1)
    showButton()
  }

  const showButton = () => {
    const hidden = !usable() || goal.zoom === 1
    // The stage keeps the place of a focused button that disappears.
    if (hidden && all === document.activeElement) element.focus({ preventScroll: true })
    all.hidden = hidden
  }

  /** Says the factor once the picture rests, not on every step of the way. */
  const rest = () => {
    const text = goal.zoom > 1 ? t.parent.closeUp(shownZoom(goal.zoom)) : t.parent.wholePicture
    if (text !== said) setText(status, text)
    said = text
  }

  const jump = (to: View) => {
    cancelAnimationFrame(frame)
    aim(to)
    show(to)
  }

  const glide = (to: View, duration = GLIDE_MS) => {
    if (reducedMotion.matches) {
      jump(to)
      rest()
      return
    }
    cancelAnimationFrame(frame)
    aim(to)
    const from = limitView(view, fill())
    const start = performance.now()
    const step = (now: number) => {
      const left = 1 - Math.min(1, Math.max(0, now - start) / duration)
      show(left > 0 ? between(from, to, 1 - left ** 3) : to)
      if (left > 0) frame = requestAnimationFrame(step)
      else rest()
    }
    frame = requestAnimationFrame(step)
  }

  /** Without a hand, everything starts from what is seen and ends at the edges. */
  const lead = (from: Point, to: Point, zoom = goal.zoom) => {
    const shape = fill()
    glide(limitView(moveView(limitView(goal, shape), shape, from, to, zoom), shape))
  }
  const zoomTo = (zoom: number) => lead(MIDDLE, MIDDLE, zoom)

  onGestures(element, {
    enabled: usable,
    enlarged: () => goal.zoom > 1,
    hold: () => {
      if (locked) return
      const shape = fill()
      goal = limitView(goal, shape)
      // A thrown picture stops, but a zoom that is on its way gets there.
      if (view.zoom === goal.zoom) jump(limitView(view, shape))
    },
    move: ({ from, to, scale }) => {
      // An alarm may come up while the fingers are still on the glass.
      if (locked) return
      const end = reducedMotion.matches ? MAX_ZOOM : Infinity
      const zoom = Math.min(end, stretchZoom(view.zoom, scale))
      grip = to
      jump(moveView(view, fill(), toStage(from), toStage(to), zoom))
    },
    step: ({ from, to, scale }) => {
      if (locked) return
      const zoom = settleZoom(goal.zoom * scale)
      glide(moveView(goal, fill(), toStage(from), toStage(to), zoom), WHEEL_MS)
    },
    release: ({ x, y }) => {
      if (locked) return
      const zoom = settleZoom(view.zoom)
      if (zoom !== view.zoom) {
        glide(moveView(view, fill(), toStage(grip), toStage(grip), zoom))
      } else if (Math.hypot(x, y) > THROW_SPEED && !reducedMotion.matches) {
        const { width, height } = element.getBoundingClientRect()
        const by = { x: (x * THROW_MS) / width, y: (y * THROW_MS) / height }
        const { to, share } = throwView(view, fill(), by)
        // This way it leaves the hand as fast as the hand was, and does not creep to an edge.
        glide(to, 3 * THROW_MS * share)
      } else rest()
    },
    doubleTap: (at) => {
      if (locked || performance.now() - pressedAt < BUTTON_MS) return
      if (goal.zoom > 1) glide(WHOLE)
      else lead(toStage(at), MIDDLE, CLOSE_UP)
    },
  })

  element.onkeydown = (event) => {
    if (!usable() || event.ctrlKey || event.metaKey || event.altKey) return
    const arrow = ARROWS[event.key]
    if (event.key === '+' || event.key === '=') zoomTo(stepZoom(goal.zoom, 1))
    else if (event.key === '-') zoomTo(stepZoom(goal.zoom, -1))
    else if (event.key === '0') zoomTo(1)
    else if (arrow && goal.zoom > 1) lead(MIDDLE, arrow)
    else return
    event.preventDefault()
  }

  const refit = () => show(view)
  new ResizeObserver(refit).observe(element)
  // The baby device was turned, or it sends another size.
  video.addEventListener('resize', refit)

  element.classList.add('ob-zoom')
  element.ariaKeyShortcuts = 'Plus - 0 ArrowUp ArrowDown ArrowLeft ArrowRight'
  element.ariaLabel = t.parent.video
  element.append(all, status)
  aim(WHOLE)

  const showUsable = () => {
    element.tabIndex = usable() ? 0 : -1
    showButton()
  }

  return {
    ...stage,
    set: (mode, text, details) => {
      stage.set(mode, text, details)
      if (live === (mode === 'live')) return
      live = mode === 'live'
      showUsable()
    },
    lock: (next) => {
      locked = next
      if (locked) {
        jump(WHOLE)
        said = t.parent.wholePicture
        setText(status, '')
      }
      showUsable()
    },
    turn: (next) => {
      turn = next
      content.dataset.turn = String(turn)
      jump(WHOLE)
      rest()
    },
  }
}
