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
  WHOLE,
  type Point,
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
export const zoomable = (stage: Stage, video: HTMLVideoElement): Stage => {
  const { element, content, caption, actions } = stage
  /** What is on the screen now, and where a running glide leads. */
  let view = WHOLE
  let goal = WHOLE
  /** Where the hand was last. */
  let grip = MIDDLE
  let frame = 0
  let live = false
  let pressedAt = -Infinity
  let said: string = t.parent.wholePicture

  const factor = h('span', { className: 'ob-num', hidden: true })
  const status = h('span', { className: 'ob-spoken', role: 'status' })
  const zoomButton = (label: string, zoom: () => number) =>
    stageButton(label, () => {
      pressedAt = performance.now()
      zoomTo(zoom())
    })
  const all = zoomButton(t.parent.showAll, () => 1)
  const smaller = zoomButton(t.parent.smaller, () => stepZoom(goal.zoom, -1))
  const larger = zoomButton(t.parent.larger, () => stepZoom(goal.zoom, 1))

  const fill = (): Point =>
    fillOf(element.getBoundingClientRect(), { width: video.videoWidth, height: video.videoHeight })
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
    const enlarged = goal.zoom > 1
    const shown = shownZoom(goal.zoom)
    element.classList.toggle('ob-enlarged', enlarged)
    factor.hidden = shown === 1
    setText(factor, factor.hidden ? '' : t.parent.closeUp(shown))
    larger.ariaDisabled = String(shown === MAX_ZOOM)
    if (!enlarged && [all, smaller].some((button) => button === document.activeElement)) {
      element.focus({ preventScroll: true })
    }
    all.hidden = smaller.hidden = !enlarged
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
    enabled: () => live,
    enlarged: () => goal.zoom > 1,
    hold: () => {
      const shape = fill()
      goal = limitView(goal, shape)
      // A thrown picture stops, but a zoom that is on its way gets there.
      if (view.zoom === goal.zoom) jump(limitView(view, shape))
    },
    move: ({ from, to, scale }) => {
      const end = reducedMotion.matches ? MAX_ZOOM : Infinity
      const zoom = Math.min(end, stretchZoom(view.zoom, scale))
      grip = to
      jump(moveView(view, fill(), toStage(from), toStage(to), zoom))
    },
    step: ({ from, to, scale }) => {
      const zoom = settleZoom(goal.zoom * scale)
      glide(moveView(goal, fill(), toStage(from), toStage(to), zoom), WHEEL_MS)
    },
    release: ({ x, y }) => {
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
      if (performance.now() - pressedAt < BUTTON_MS) return
      if (goal.zoom > 1) glide(WHOLE)
      else lead(toStage(at), MIDDLE, CLOSE_UP)
    },
  })

  element.onkeydown = (event) => {
    if (!live || event.ctrlKey || event.metaKey || event.altKey) return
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
  caption.append(' ', factor)
  actions.append(h('div', { className: 'ob-stage-zoom' }, all, smaller, larger))
  element.append(status)
  aim(WHOLE)

  return {
    ...stage,
    set: (mode, text, details) => {
      // Focused buttons disappear with the picture. The stage keeps the place until it is back.
      const focused = actions.contains(document.activeElement)
      stage.set(mode, text, details)
      if (live === (mode === 'live')) return
      live = mode === 'live'
      element.tabIndex = live ? 0 : -1
      if (focused && !live) element.focus({ preventScroll: true })
    },
  }
}
