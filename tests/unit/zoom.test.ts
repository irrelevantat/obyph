import { expect, test } from 'vitest'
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
} from '../../src/zoom'

const FULL: Point = { x: 1, y: 1 }
const FILLS: Record<string, Point> = {
  'same shape': FULL,
  'bars at the sides': fillOf({ width: 400, height: 300 }, { width: 480, height: 640 }),
  'bars above and below': fillOf({ width: 400, height: 300 }, { width: 1280, height: 720 }),
  'a phone on its side': fillOf({ width: 726, height: 271 }, { width: 640, height: 480 }),
}

/** The spot of the picture that is seen at a point of the stage, computed from the CSS transform. */
const spotAt = (view: View, fill: Point, at: Point): Point => {
  const css = transformOf(limitView(view, fill), fill)
  const [x = NaN, y = NaN, zoom = NaN] = [...css.matchAll(/-?[\d.]+/g)].map(Number)
  return {
    x: 0.5 + (at.x - x / 100) / zoom / fill.x,
    y: 0.5 + (at.y - y / 100) / zoom / fill.y,
  }
}

const expectPoint = (actual: Point, expected: Point) => {
  expect(actual.x).toBeCloseTo(expected.x, 3)
  expect(actual.y).toBeCloseTo(expected.y, 3)
}

/** Every side of the picture covers the stage, or is centered because it is too short for that. */
const expectNoGap = (view: View, fill: Point) => {
  for (const axis of ['x', 'y'] as const) {
    const start = spotAt(view, fill, { x: -0.5, y: -0.5 })[axis]
    const end = spotAt(view, fill, { x: 0.5, y: 0.5 })[axis]
    if (fill[axis] * view.zoom > 1) {
      expect(start).toBeGreaterThan(-0.001)
      expect(end).toBeLessThan(1.001)
    } else expect(start + end).toBeCloseTo(1, 3)
  }
}

test('the whole picture fills the stage on one side at least', () => {
  expect(fillOf({ width: 400, height: 300 }, { width: 640, height: 480 })).toEqual(FULL)
  expect(FILLS['bars at the sides']).toEqual({ x: 0.5625, y: 1 })
  expect(FILLS['bars above and below']).toEqual({ x: 1, y: 0.75 })
})

test('a picture or stage without a size counts as filling', () => {
  const size = { width: 400, height: 300 }
  const none = { width: 0, height: 0 }
  expect(fillOf(size, none)).toEqual(FULL)
  expect(fillOf(none, size)).toEqual(FULL)
  expect(fillOf(none, none)).toEqual(FULL)
  expect(fillOf(size, { width: 640, height: 0 })).toEqual(FULL)
})

test('the whole picture is not transformed', () => {
  for (const fill of Object.values(FILLS)) {
    expect(transformOf(WHOLE, fill)).toBe('translate(0.000%, 0.000%) scale(1.0000)')
    expect(middleOf(WHOLE, fill)).toBe('50.000%')
  }
})

test.for(Object.entries(FILLS))('%s: there is never an empty area', ([, fill]) => {
  const ends = [-0.5, -0.2, 0, 0.35, 0.5]
  const points = ends.flatMap((x) => ends.map((y) => ({ x, y })))
  for (const zoom of [1, 1.2, 1.5, 2.6, 4]) {
    for (const from of points) {
      for (const to of points) {
        const start = moveView(WHOLE, fill, from, to, zoom)
        expectNoGap(start, fill)
        expectNoGap(moveView(start, fill, from, to), fill)
        expectNoGap(moveView(start, fill, from, from, 1.7), fill)
      }
    }
  }
  expectNoGap({ zoom: 3, x: -7, y: 12 }, fill)
})

test.for(Object.entries(FILLS))('%s: a pinch keeps what is between the fingers', ([, fill]) => {
  const start = moveView(WHOLE, fill, MIDDLE, MIDDLE, 3)
  const from = { x: 0.1, y: -0.2 }
  const to = { x: 0.13, y: -0.12 }
  const spot = spotAt(start, fill, from)
  expectPoint(spotAt(moveView(start, fill, from, from, 3.8), fill, from), spot)
  expectPoint(spotAt(moveView(start, fill, from, to, 3.6), fill, to), spot)
  expectPoint(spotAt(moveView(start, fill, from, to), fill, to), spot)
})

test.for(Object.entries(FILLS))('%s: a pinch in many steps does not lose its spot', ([, fill]) => {
  // With bars the picture first grows around its middle and cannot follow the fingers.
  const at = { x: -0.1, y: 0.15 }
  const spot = spotAt(WHOLE, fill, at)
  let view = WHOLE
  for (let step = 0; step < 50; step++) {
    view = moveView(view, fill, at, at, view.zoom * 4 ** (1 / 50))
    expectNoGap(view, fill)
  }
  expect(view.zoom).toBeCloseTo(4)
  expectPoint(spotAt(view, fill, at), spot)
})

test('without a pinch, a picture at its edge turns back at once', () => {
  const pushed = moveView({ zoom: 2, x: 0.5, y: 0.5 }, FULL, MIDDLE, { x: 1.2, y: 0 })
  expect(limitView(pushed, FULL).x).toBe(0.25)
  expect(moveView(pushed, FULL, MIDDLE, { x: -0.1, y: 0 }).x).toBeCloseTo(0.3)
})

test('what cannot reach the middle stops at the edge', () => {
  const corner = moveView(WHOLE, FULL, { x: -0.5, y: 0.5 }, MIDDLE, 2.5)
  expectPoint(spotAt(corner, FULL, MIDDLE), { x: 0.2, y: 0.8 })
  const tapped = moveView(WHOLE, FULL, { x: -0.1, y: 0.2 }, MIDDLE, 2.5)
  expectPoint(spotAt(tapped, FULL, MIDDLE), { x: 0.4, y: 0.7 })
})

test('a side with bars stays centered until the picture covers it', () => {
  const fill = { x: 0.5, y: 1 }
  const by = { x: 0.2, y: 0.1 }
  const moved = (zoom: number) =>
    spotAt(moveView({ zoom, x: 0.5, y: 0.5 }, fill, MIDDLE, by), fill, MIDDLE)
  expectPoint(moved(1.5), { x: 0.5, y: 0.5 - 0.1 / 1.5 })
  expectPoint(moved(3), { x: 0.5 - 0.2 / 1.5, y: 0.5 - 0.1 / 3 })
})

test('a view survives a change of the shape and comes back', () => {
  const { 'same shape': upright = FULL, 'a phone on its side': turned = FULL } = FILLS
  const view: View = { zoom: 1.5, x: 0.35, y: 0.4 }
  expect(limitView(view, turned)).toEqual({ zoom: 1.5, x: 0.5, y: view.y })
  expect(limitView(view, upright)).toEqual(view)
})

test('a throw ends at the edge, with the share of the way it got', () => {
  const view: View = { zoom: 2, x: 0.5, y: 0.5 }
  const free = throwView(view, FULL, { x: 0.2, y: -0.1 })
  expectPoint(free.to, { x: 0.4, y: 0.55 })
  expect(free.share).toBeCloseTo(1)
  const stopped = throwView(view, FULL, { x: 2, y: 0 })
  expectPoint(stopped.to, { x: 0.25, y: 0.5 })
  expect(stopped.share).toBeCloseTo(0.25)
  // One side is stopped, the other one goes on at its own pace.
  expect(throwView(view, FULL, { x: 2, y: 0.1 }).share).toBeCloseTo(1)
  const corner: View = { zoom: 2, x: 0.25, y: 0.25 }
  expect(throwView(corner, FULL, { x: 1, y: 1 })).toEqual({ to: corner, share: 0 })
  expect(throwView(view, FULL, MIDDLE)).toEqual({ to: view, share: 0 })
  // It starts from what is seen, not from where a pinch wanted to go.
  expect(throwView({ zoom: 2, x: -3, y: 0.5 }, FULL, { x: -0.2, y: 0 }).to.x).toBeCloseTo(0.35)
})

test('scaling stops at the whole picture and resists beyond the maximum', () => {
  expect(stretchZoom(1, 1.5)).toBe(1.5)
  expect(stretchZoom(1.2, 0.5)).toBe(1)
  const beyond = stretchZoom(3, 2)
  expect(beyond).toBeGreaterThan(MAX_ZOOM)
  expect(beyond).toBeLessThan(MAX_ZOOM * 1.1)
  // The same way back, no matter in how many steps.
  expect(stretchZoom(beyond, 0.5)).toBeCloseTo(3)
  expect(stretchZoom(stretchZoom(beyond, 0.8), 0.625)).toBeCloseTo(3)
  expect(stretchZoom(beyond, 1)).toBeCloseTo(beyond)
})

test('a picture that is left almost whole or too large settles', () => {
  expect(settleZoom(1.05)).toBe(1)
  expect(settleZoom(1.2)).toBe(1.2)
  expect(settleZoom(4.4)).toBe(MAX_ZOOM)
})

test('the buttons go through the steps, from anywhere in between', () => {
  const walk = (from: number, direction: 1 | -1) => {
    const steps = [from]
    for (let i = 0; i < 5; i++) steps.push(stepZoom(steps.at(-1) ?? NaN, direction))
    return steps
  }
  expect(walk(1, 1)).toEqual([1, 1.5, 2, 3, 4, 4])
  expect(walk(4, -1)).toEqual([4, 3, 2, 1.5, 1, 1])
  expect(stepZoom(2.5, 1)).toBe(3)
  expect(stepZoom(2.5, -1)).toBe(2)
  // Written as 2×, so the next step must not look like that again.
  expect(shownZoom(1.96)).toBe(2)
  expect(stepZoom(1.96, 1)).toBe(3)
  expect(stepZoom(2.04, -1)).toBe(1.5)
  expect(shownZoom(4.6)).toBe(MAX_ZOOM)
})

test.for(Object.entries(FILLS))('%s: a glide starts and ends exactly, without gaps', ([, fill]) => {
  const near = limitView(moveView(WHOLE, fill, { x: 0.45, y: -0.4 }, MIDDLE, 2.5), fill)
  const moved = limitView(moveView(near, fill, MIDDLE, { x: 0.3, y: -0.6 }), fill)
  for (const [from, to] of [
    [WHOLE, near],
    [near, WHOLE],
    [near, moved],
  ] as const) {
    expect(between(from, to, 0)).toEqual(from)
    const end = between(from, to, 1)
    expect(end.zoom).toBeCloseTo(to.zoom)
    expectPoint(end, to)
    for (let share = 0; share <= 1; share += 0.05) {
      expectNoGap(between(from, to, share), fill)
    }
  }
})

test('during a glide around a point, that point rests', () => {
  const at = { x: 0.2, y: -0.1 }
  const from: View = { zoom: 1.5, x: 0.5, y: 0.5 }
  const to = moveView(from, FULL, at, at, 3)
  const spot = spotAt(from, FULL, at)
  for (const share of [0.1, 0.35, 0.7, 0.95]) {
    expectPoint(spotAt(between(from, to, share), FULL, at), spot)
  }
})

test('finds what is in the middle of the stage, also with bars', () => {
  const fill = { x: 0.5, y: 1 }
  const view = limitView(moveView(WHOLE, fill, { x: 0.25, y: 0 }, MIDDLE, 4), fill)
  // The right edge of the picture is as far right as it can be: 0.75 of the picture is in the middle.
  expect(view.x).toBeCloseTo(0.75)
  // The picture covers the middle half of the stage, so that is at 62.5 % of it.
  expect(middleOf(view, fill)).toBe('62.500%')
})
