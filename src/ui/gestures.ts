import type { Point } from '../zoom'

/** One move of the hand, in CSS pixels: what was at `from` is now at `to`. */
export interface Move {
  from: Point
  to: Point
  /** How much further apart the fingers are now. 1 for a single finger. */
  scale: number
}

export interface FingerHandlers {
  /** Something new begins. Whatever still moves should stop under the hand. */
  hold(): void
  move(move: Move): void
  /** The last finger is up. `speed` is how fast it was moving then, in pixels per millisecond. */
  release(speed: Point): void
  doubleTap(at: Point): void
}

export interface Press {
  /** Up to this distance it can still become a tap. */
  slop: number
  /** False where a tap means something else, like on a button. */
  tap: boolean
}

const TAP_MS = 300
const DOUBLE_TAP_PX = 40
/** Fingers that almost touch would make the scale jump. */
const MIN_SPREAD_PX = 12
/** The speed of a throw is measured over this last part of the movement … */
const THROW_MS = 100
/** … which has to be long enough to be meant, and must not end with a rest. */
const MIN_THROW_MS = 30
const REST_MS = 60
/** After a pinch, the fingers do not leave at the same time. What the last one does in this time
 *  is no throw. */
const LEAVING_MS = 100

const STILL: Point = { x: 0, y: 0 }

interface Sample {
  at: Point
  time: number
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Tells taps, drags and pinches apart. The middle of all fingers moves the picture and their
 * distance from it scales it, so a finger can join or leave at any time without a jump.
 */
export class Fingers {
  private readonly down = new Map<number, Point>()
  private start: Sample & Press = { at: STILL, time: 0, slop: 0, tap: false }
  private lastTap: Sample | null = null
  private trail: Sample[] = []
  private trailFrom = 0
  private moving = false

  constructor(private readonly on: FingerHandlers) {}

  get count(): number {
    return this.down.size
  }

  /** From the moment it is clear that this is no tap until the last finger is up. */
  get busy(): boolean {
    return this.moving
  }

  press(id: number, at: Point, time: number, how: Press): void {
    if (this.count === 0) {
      this.start = { at, time, ...how }
      this.trailFrom = time
      this.on.hold()
    } else this.moving = true
    this.down.set(id, at)
    this.trail = []
  }

  move(id: number, at: Point, time: number): void {
    if (!this.down.has(id)) return
    const from = this.hand()
    this.down.set(id, at)
    const to = this.hand()
    this.trail = this.trail.filter((sample) => time - sample.time <= THROW_MS)
    if (time >= this.trailFrom) this.trail.push({ at: to.middle, time })
    this.moving ||= distance(this.start.at, at) > this.start.slop
    if (this.moving) {
      this.on.move({ from: from.middle, to: to.middle, scale: to.spread / from.spread })
    }
  }

  /** Returns whether this was a gesture. A click that follows then means nothing. */
  lift(id: number, time: number): boolean {
    if (!this.down.delete(id)) return false
    if (this.count > 0) {
      this.trail = []
      this.trailFrom = time + LEAVING_MS
      return true
    }
    const { start, lastTap } = this
    this.lastTap = null
    if (this.moving) {
      this.moving = false
      this.on.release(this.speed(time))
      return true
    }
    if (!start.tap || time - start.time > TAP_MS) return false
    if (
      lastTap &&
      start.time - lastTap.time < TAP_MS &&
      distance(start.at, lastTap.at) < DOUBLE_TAP_PX
    ) {
      this.on.doubleTap(start.at)
      return true
    }
    this.lastTap = { at: start.at, time }
    return false
  }

  /** The browser took the finger, for example to scroll the page. */
  cancel(id: number): void {
    if (!this.down.delete(id)) return
    this.trail = []
    this.lastTap = null
    if (this.count > 0 || !this.moving) return
    this.moving = false
    this.on.release(STILL)
  }

  cancelAll(): void {
    for (const id of [...this.down.keys()]) this.cancel(id)
  }

  private hand(): { middle: Point; spread: number } {
    const points = [...this.down.values()]
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
    const middle = { x: mean(points.map(({ x }) => x)), y: mean(points.map(({ y }) => y)) }
    const spread = mean(points.map((point) => distance(point, middle)))
    return { middle, spread: Math.max(MIN_SPREAD_PX, spread) }
  }

  private speed(time: number): Point {
    const first = this.trail[0]
    const last = this.trail.at(-1)
    if (!first || !last || time - last.time > REST_MS) return STILL
    const took = last.time - first.time
    if (took < MIN_THROW_MS) return STILL
    return { x: (last.at.x - first.at.x) / took, y: (last.at.y - first.at.y) / took }
  }
}

export interface GestureHandlers extends FingerHandlers {
  /** False while there is no picture. The page then behaves as if none of this was here. */
  enabled(): boolean
  /** Only an enlarged picture can be moved by one finger or the plain wheel. */
  enlarged(): boolean
  /** Like `move`, but in the coarse steps of a mouse wheel. They should be smoothed. */
  step(move: Move): void
}

const TOUCH_SLOP_PX = 8
const MOUSE_SLOP_PX = 3
/** Browsers still count about this much movement as a tap on the button. */
const BUTTON_SLOP_PX = 16
/** A click this soon after a gesture belongs to it. */
const CLICK_MS = 350
const LINE_PX = 16
/** Trackpads report a pinch in small steps, a mouse wheel turns at least this much at once. */
const NOTCH_PX = 30
const NOTCH_SCALE = 1.35
const WHEEL_REST_MS = 200
/** As long as the cursor stays about here, the wheel means the same spot. */
const CURSOR_PX = 8

/** Safari only, so TypeScript does not know it. */
interface PinchEvent extends UIEvent {
  readonly scale: number
  readonly clientX: number
  readonly clientY: number
}

const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => ({
  x: clientX,
  y: clientY,
})

const onButton = ({ target }: Event): boolean =>
  target instanceof Element && target.closest('button') !== null

/** Whether the page, or the column that holds the element, can scroll up or down. */
const scrolls = (element: Element): boolean => {
  for (let box = element.parentElement; box; box = box.parentElement) {
    const scroller =
      box === document.scrollingElement || /auto|scroll/.test(getComputedStyle(box).overflowY)
    if (scroller && box.scrollHeight - box.clientHeight > 1) return true
  }
  return false
}

/**
 * Touch, mouse and trackpad on one element. The style sheet has to set `touch-action`: without it
 * the browser would scroll and enlarge the page.
 */
export const onGestures = (element: HTMLElement, on: GestureHandlers): void => {
  let mouse = false
  let endedAt = -Infinity

  const fingers = new Fingers({
    ...on,
    move: (move) => {
      if (isOurs()) on.move(move)
    },
    // A mouse is precise, so the picture stays where it was put.
    release: (speed) => on.release(mouse ? STILL : speed),
  })
  /** One finger on the whole picture is left to the page. */
  const isOurs = () => fingers.count > 1 || on.enlarged()

  const listen = <K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ) => element.addEventListener(type, listener, { passive: false })

  listen('pointerdown', (event) => {
    const { pointerId, pointerType, isPrimary, button, timeStamp } = event
    // This is the only finger now. Any other that is still counted got lost.
    if (isPrimary) fingers.cancelAll()
    endedAt = -Infinity
    mouse = pointerType === 'mouse'
    const pressed = onButton(event)
    if (!on.enabled() || (mouse && (button !== 0 || pressed))) return
    const slop = mouse ? MOUSE_SLOP_PX : pressed ? BUTTON_SLOP_PX : TOUCH_SLOP_PX
    // A mouse has its own double click, with the speed that is set in the system.
    fingers.press(pointerId, pointOf(event), timeStamp, { slop, tap: !mouse && !pressed })
  })
  listen('pointermove', (event) => {
    const { pointerId, pointerType, buttons, timeStamp } = event
    // The picture can disappear under the hand, and a mouse button can come up unnoticed.
    if (!on.enabled()) fingers.cancelAll()
    else if (pointerType === 'mouse' && !(buttons & 1)) fingers.cancel(pointerId)
    fingers.move(pointerId, pointOf(event), timeStamp)
    // Touches stay with the element anyway.
    if (fingers.busy && pointerType !== 'touch') element.setPointerCapture(pointerId)
  })
  listen('pointerup', ({ pointerId, timeStamp }) => {
    if (fingers.lift(pointerId, timeStamp)) endedAt = timeStamp
  })
  listen('pointercancel', ({ pointerId }) => fingers.cancel(pointerId))
  // Some browsers also report it for two taps, which are counted above.
  listen('dblclick', (event) => {
    if (mouse && on.enabled() && !onButton(event)) on.doubleTap(pointOf(event))
  })
  // A drag can start on a button, and a double tap can bring one up under the finger.
  element.addEventListener(
    'click',
    (event) => {
      if (event.timeStamp - endedAt > CLICK_MS) return
      event.preventDefault()
      event.stopPropagation()
    },
    { capture: true },
  )

  // Safari needs this next to touch-action: that is fixed when a touch begins, so it does not know
  // a picture that is enlarged by this very touch. It also stops the swipe from the edge that goes
  // back a page, which would end the monitoring.
  listen('touchstart', (event) => {
    if (!on.enabled() || !event.cancelable) return
    if (fingers.count > 1 || (on.enlarged() && !onButton(event))) event.preventDefault()
  })
  listen('touchmove', (event) => {
    if (fingers.busy && isOurs() && event.cancelable) event.preventDefault()
  })

  let resting = 0
  let turnedAt = STILL
  listen('wheel', (event) => {
    if (!on.enabled()) return
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : LINE_PX
    const turn = { x: event.deltaX * unit, y: event.deltaY * unit }
    const at = pointOf(event)
    // A pinch on a trackpad arrives as a turned wheel with Ctrl.
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      clearTimeout(resting)
      if (distance(at, turnedAt) > CURSOR_PX) on.hold()
      turnedAt = at
      if (Math.abs(turn.y) < NOTCH_PX) {
        on.move({ from: at, to: at, scale: Math.exp(-turn.y / 100) })
        resting = window.setTimeout(() => on.release(STILL), WHEEL_REST_MS)
      } else on.step({ from: at, to: at, scale: NOTCH_SCALE ** -Math.sign(turn.y) })
      return
    }
    // The page goes first. But it never moves sideways, and there the browser would go back a page.
    if (!on.enlarged() || !event.cancelable) return
    if (Math.abs(turn.x) <= Math.abs(turn.y) && scrolls(element)) return
    event.preventDefault()
    on.step({ from: at, to: { x: at.x - turn.x, y: at.y - turn.y }, scale: 1 })
  })

  // Safari on a Mac reports a pinch on the trackpad only this way. On an iPhone these events come
  // along with the touches, and would enlarge the page.
  let pinched: number | null = null
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    element.addEventListener(type, (event) => {
      if (!on.enabled()) return
      event.preventDefault()
      const pinch = event as PinchEvent
      if (type === 'gesturestart') {
        pinched = fingers.count === 0 ? pinch.scale : null
        if (pinched !== null) on.hold()
      }
      if (pinched === null) return
      const at = pointOf(pinch)
      on.move({ from: at, to: at, scale: pinch.scale / pinched })
      pinched = pinch.scale
      if (type !== 'gestureend') return
      pinched = null
      on.release(STILL)
    })
  }
}
