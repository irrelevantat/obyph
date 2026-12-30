/**
 * Geometry of the enlarged picture. Points on the stage are shares of its size, measured from its
 * middle: -0.5 is the left or top edge. Without pixels, a view outlives another window size,
 * another quality and another stream.
 */
export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** `x` and `y` name the spot of the picture in the middle of the stage, from 0 (left, top) to 1. */
export interface View extends Point {
  zoom: number
}

export const MIDDLE: Point = { x: 0, y: 0 }
export const WHOLE: View = { zoom: 1, x: 0.5, y: 0.5 }

/** Leaves 160×120 pixels of a medium picture. More would only enlarge the blur. */
export const MAX_ZOOM = 4
const STEPS = [1, 1.5, 2, 3, MAX_ZOOM]
/** A picture that is left smaller than this was meant to be whole again. */
const ALMOST_WHOLE = 1.1
/** How much the picture still follows beyond the maximum. */
const GIVE = 0.2

/** Degrees clockwise. */
export const TURNS = [0, 90, 180, 270] as const
export type Turn = (typeof TURNS)[number]

export const nextTurn = (turn: Turn): Turn => TURNS[TURNS.indexOf(turn) + 1] ?? 0

/** The size of a picture once it is turned. */
export const turnSize = ({ width, height }: Size, turn: Turn): Size =>
  turn % 180 === 0 ? { width, height } : { width: height, height: width }

/** How much of the stage the whole picture fills. One side is always 1, bars take the rest. */
export const fillOf = (stage: Size, picture: Size): Point => {
  const ratio = (picture.width * stage.height) / (picture.height * stage.width)
  // Before the first frame the picture has no size.
  if (!(ratio > 0 && ratio < Infinity)) return { x: 1, y: 1 }
  return { x: Math.min(1, ratio), y: Math.min(1, 1 / ratio) }
}

/** The nearest view without empty stage. A side that is shorter than the stage stays centered. */
export const limitView = ({ zoom, x, y }: View, fill: Point): View => {
  const limit = (spot: number, length: number): number => {
    const half = 0.5 / length
    return half < 0.5 ? Math.min(1 - half, Math.max(half, spot)) : 0.5
  }
  return { zoom, x: limit(x, fill.x * zoom), y: limit(y, fill.y * zoom) }
}

/**
 * Brings what is seen at one point of the stage to another. The result is only limited when it is
 * shown: a pinch would lose its spot where bars or an edge hold the picture back. A plain move starts
 * from what is seen, so it can turn back at once.
 */
export const moveView = (
  view: View,
  fill: Point,
  from: Point,
  to: Point,
  zoom = view.zoom,
): View => {
  const start = zoom === view.zoom ? limitView(view, fill) : view
  const move = (axis: 'x' | 'y') =>
    start[axis] + (from[axis] / view.zoom - to[axis] / zoom) / fill[axis]
  return { zoom, x: move('x'), y: move('y') }
}

/** Where a thrown picture ends, and which share of the way an edge leaves it. */
export const throwView = (view: View, fill: Point, by: Point): { to: View; share: number } => {
  const from = limitView(view, fill)
  const to = limitView(moveView(from, fill, MIDDLE, by), fill)
  const share = (axis: 'x' | 'y') =>
    by[axis] === 0 ? 0 : ((from[axis] - to[axis]) * fill[axis] * view.zoom) / by[axis]
  return { to, share: Math.max(share('x'), share('y')) }
}

const soften = (zoom: number, give: number): number =>
  zoom > MAX_ZOOM ? MAX_ZOOM * (zoom / MAX_ZOOM) ** give : zoom

/** Scales with the fingers. The picture never gets smaller than the stage. Beyond the maximum it
 *  resists, so that the end can be felt, and comes back the same way. */
export const stretchZoom = (zoom: number, scale: number): number =>
  Math.max(1, soften(soften(zoom, 1 / GIVE) * scale, GIVE))

/** What remains when the fingers let go. */
export const settleZoom = (zoom: number): number =>
  zoom < ALMOST_WHOLE ? 1 : Math.min(MAX_ZOOM, zoom)

/** The factor as it is written on the stage. */
export const shownZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.round(zoom * 10) / 10)

/** Counts from the written factor. Otherwise "2×" could lead from 1.96 to 2, as if nothing happened. */
export const stepZoom = (zoom: number, direction: 1 | -1): number => {
  const shown = shownZoom(zoom)
  return direction > 0
    ? (STEPS.find((step) => step > shown) ?? MAX_ZOOM)
    : (STEPS.findLast((step) => step < shown) ?? 1)
}

/** A view on the way to another one. Moves so that a spot both show at the same place rests there. */
export const between = (from: View, to: View, share: number): View => {
  const zoom = from.zoom * (to.zoom / from.zoom) ** share
  const way =
    Math.abs(to.zoom - from.zoom) < 0.001
      ? share
      : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / to.zoom)
  return { zoom, x: from.x + (to.x - from.x) * way, y: from.y + (to.y - from.y) * way }
}

const percent = (share: number): string => `${(share * 100).toFixed(3)}%`

/** CSS for an element that covers the stage and is transformed around its middle. */
export const transformOf = ({ zoom, x, y }: View, fill: Point): string => {
  const shift = [(0.5 - x) * fill.x * zoom, (0.5 - y) * fill.y * zoom].map(percent)
  return `translate(${shift.join(', ')}) scale(${zoom.toFixed(4)})`
}

/** How far from its left edge that element is seen in the middle of the stage. */
export const middleOf = ({ x }: View, fill: Point): string => percent(0.5 + (x - 0.5) * fill.x)
