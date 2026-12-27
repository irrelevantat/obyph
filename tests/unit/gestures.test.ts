import { expect, test, vi } from 'vitest'
import { Fingers, type Move, type Press } from '../../src/ui/gestures'
import type { Point } from '../../src/zoom'

const TOUCH: Press = { slop: 8, tap: true }
const BUTTON: Press = { slop: 16, tap: false }

const setup = () => {
  const on = {
    hold: vi.fn<() => void>(),
    move: vi.fn<(move: Move) => void>(),
    release: vi.fn<(speed: Point) => void>(),
    doubleTap: vi.fn<(at: Point) => void>(),
  }
  const fingers = new Fingers(on)
  return {
    on,
    fingers,
    /** Everything the hand did so far, as one move. */
    total: () => {
      const moves = on.move.mock.calls.map(([move]) => move)
      return {
        x: moves.reduce((sum, { from, to }) => sum + to.x - from.x, 0),
        y: moves.reduce((sum, { from, to }) => sum + to.y - from.y, 0),
        scale: moves.reduce((product, { scale }) => product * scale, 1),
      }
    },
    tap: (at: Point, time: number, how = TOUCH) => {
      fingers.press(1, at, time, how)
      return fingers.lift(1, time + 50)
    },
    /** One finger to the right, a move every 10 ms. */
    drag: (id: number, from: Point, speed: number, time: number, moves = 10) => {
      for (let i = 1; i <= moves; i++) {
        fingers.move(id, { x: from.x + speed * 10 * i, y: from.y }, time + 10 * i)
      }
      return time + 10 * moves
    },
  }
}

const at = (x: number, y: number): Point => ({ x, y })

test('a finger that trembles moves nothing', () => {
  const { on, fingers } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.move(1, at(105, 104), 20)
  expect(fingers.busy).toBe(false)
  expect(on.move).not.toHaveBeenCalled()
  expect(fingers.lift(1, 50)).toBe(false)
  expect(on.release).not.toHaveBeenCalled()
})

test('a drag starts without a jump and follows the finger', () => {
  const { on, fingers, total } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.move(1, at(106, 100), 10)
  fingers.move(1, at(110, 100), 20)
  expect(fingers.busy).toBe(true)
  expect(on.move).toHaveBeenCalledExactlyOnceWith({
    from: at(106, 100),
    to: at(110, 100),
    scale: 1,
  })
  fingers.move(1, at(90, 130), 30)
  expect(total()).toEqual({ x: -16, y: 30, scale: 1 })
  expect(fingers.lift(1, 40)).toBe(true)
  expect(fingers.busy).toBe(false)
})

test('a new finger on the glass stops what still moves', () => {
  const { on, fingers } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  expect(on.hold).toHaveBeenCalledOnce()
  fingers.press(2, at(200, 100), 10, TOUCH)
  expect(on.hold).toHaveBeenCalledOnce()
})

test('two fingers scale from the first move on and move with their middle', () => {
  const { fingers, on, total } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.press(2, at(200, 100), 5, TOUCH)
  expect(fingers.busy).toBe(true)
  fingers.move(1, at(99, 100), 10)
  expect(on.move).toHaveBeenCalledOnce()
  fingers.move(1, at(60, 140), 20)
  fingers.move(2, at(260, 140), 20)
  const { x, y, scale } = total()
  expect(x).toBeCloseTo(10)
  expect(y).toBeCloseTo(40)
  expect(scale).toBeCloseTo(2)
})

test('a pinch turns into a drag and back without a jump', () => {
  const { fingers, on, total } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.press(2, at(200, 100), 5, TOUCH)
  fingers.move(2, at(300, 100), 20)
  expect(total().scale).toBeCloseTo(2)
  expect(fingers.lift(2, 30)).toBe(true)
  on.move.mockClear()
  // No slop this time: the picture is already in the hand.
  fingers.move(1, at(101, 100), 40)
  expect(on.move).toHaveBeenCalledExactlyOnceWith({
    from: at(100, 100),
    to: at(101, 100),
    scale: 1,
  })
  fingers.press(3, at(101, 200), 50, TOUCH)
  fingers.move(3, at(101, 300), 60)
  const { x, y, scale } = total()
  expect([x, y]).toEqual([1, 50])
  expect(scale).toBeCloseTo(2)
  expect(on.release).not.toHaveBeenCalled()
  fingers.lift(1, 70)
  fingers.lift(3, 80)
  expect(on.release).toHaveBeenCalledOnce()
})

test('fingers that touch each other do not make the scale explode', () => {
  const { fingers, total } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.press(2, at(101, 100), 5, TOUCH)
  fingers.move(2, at(110, 100), 20)
  expect(total().scale).toBe(1)
  fingers.move(2, at(148, 100), 30)
  expect(total().scale).toBeCloseTo(2)
})

test('a third finger joins without a jump', () => {
  const { fingers, on } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.press(2, at(200, 100), 5, TOUCH)
  fingers.press(3, at(150, 300), 10, TOUCH)
  fingers.move(3, at(150, 300), 15)
  expect(on.move).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scale: 1 }))
  expect(fingers.count).toBe(3)
})

test('a throw has the speed of the last moments', () => {
  const { fingers, on, drag } = setup()
  fingers.press(1, at(0, 0), 0, TOUCH)
  const slow = drag(1, at(0, 0), 0.1, 0, 20)
  const end = drag(1, at(20, 0), 1, slow, 12)
  fingers.lift(1, end + 10)
  const speed = on.release.mock.lastCall?.[0]
  expect(speed?.x).toBeCloseTo(1)
  expect(speed?.y).toBe(0)
})

test.for([
  ['rests before it leaves', 200, 10, 80],
  ['only jerks', 0, 2, 5],
] as const)('a finger that %s throws nothing', ([, , moves, pause]) => {
  const { fingers, on, drag } = setup()
  fingers.press(1, at(0, 0), 0, TOUCH)
  const end = drag(1, at(0, 0), 2, 0, moves)
  fingers.lift(1, end + pause)
  expect(on.release).toHaveBeenCalledExactlyOnceWith(at(0, 0))
})

test('the last finger of a pinch throws nothing, unless it goes on', () => {
  const { fingers, on, drag } = setup()
  const pinch = (time: number) => {
    fingers.press(1, at(100, 100), time, TOUCH)
    fingers.press(2, at(200, 100), time, TOUCH)
    fingers.move(2, at(260, 100), time + 50)
    fingers.lift(1, time + 60)
  }
  pinch(0)
  fingers.lift(2, drag(2, at(260, 100), 1, 60, 8))
  expect(on.release).toHaveBeenLastCalledWith(at(0, 0))
  pinch(1000)
  fingers.lift(2, drag(2, at(260, 100), 1, 1060, 25))
  expect(on.release.mock.lastCall?.[0].x).toBeCloseTo(1)
})

test('two quick taps at about the same place are a double tap', () => {
  const { on, tap } = setup()
  expect(tap(at(100, 100), 0)).toBe(false)
  expect(tap(at(110, 95), 200)).toBe(true)
  expect(on.doubleTap).toHaveBeenCalledExactlyOnceWith(at(110, 95))
  // The third one starts anew.
  expect(tap(at(110, 95), 400)).toBe(false)
  expect(tap(at(110, 95), 600)).toBe(true)
  expect(on.doubleTap).toHaveBeenCalledTimes(2)
})

test('taps far apart, slow taps and taps on buttons are no double tap', () => {
  const { on, tap, fingers } = setup()
  tap(at(100, 100), 0)
  tap(at(200, 100), 200)
  tap(at(200, 100), 1000)
  tap(at(200, 100), 1200, BUTTON)
  tap(at(200, 100), 1400)
  tap(at(200, 100), 3000)
  fingers.press(1, at(200, 100), 3200, TOUCH)
  fingers.lift(1, 3800)
  expect(on.doubleTap).not.toHaveBeenCalled()
})

test('a drag or a pinch between two taps separates them', () => {
  const { on, tap, fingers } = setup()
  tap(at(100, 100), 0)
  fingers.press(1, at(100, 100), 100, TOUCH)
  fingers.move(1, at(130, 100), 110)
  fingers.lift(1, 120)
  tap(at(100, 100), 200)
  expect(on.doubleTap).not.toHaveBeenCalled()
  fingers.press(1, at(100, 100), 300, TOUCH)
  fingers.press(2, at(120, 100), 310, TOUCH)
  fingers.lift(2, 320)
  fingers.lift(1, 330)
  tap(at(100, 100), 400)
  expect(on.doubleTap).not.toHaveBeenCalled()
})

test('a finger that the browser takes for scrolling leaves nothing behind', () => {
  const { on, tap, fingers } = setup()
  tap(at(100, 100), 0)
  fingers.press(1, at(100, 100), 100, TOUCH)
  fingers.cancel(1)
  expect(on.release).not.toHaveBeenCalled()
  tap(at(100, 100), 200)
  expect(on.doubleTap).not.toHaveBeenCalled()

  fingers.press(1, at(100, 100), 1000, TOUCH)
  fingers.move(1, at(100, 150), 1010)
  fingers.cancel(1)
  expect(on.release).toHaveBeenCalledExactlyOnceWith(at(0, 0))
  expect(fingers.busy).toBe(false)
  on.move.mockClear()
  fingers.move(1, at(100, 200), 1020)
  expect(fingers.lift(1, 1030)).toBe(false)
  expect(on.move).not.toHaveBeenCalled()
})

test('all fingers can be let go at once', () => {
  const { on, fingers } = setup()
  fingers.press(1, at(100, 100), 0, TOUCH)
  fingers.press(2, at(200, 100), 5, TOUCH)
  fingers.cancelAll()
  expect(fingers.count).toBe(0)
  expect(on.release).toHaveBeenCalledExactlyOnceWith(at(0, 0))
  fingers.cancelAll()
  expect(on.release).toHaveBeenCalledOnce()
})

test('a button takes more movement before it becomes a drag', () => {
  const { on, fingers } = setup()
  fingers.press(1, at(100, 100), 0, BUTTON)
  fingers.move(1, at(112, 100), 10)
  expect(fingers.lift(1, 20)).toBe(false)
  fingers.press(1, at(100, 100), 100, BUTTON)
  fingers.move(1, at(120, 100), 110)
  expect(on.move).toHaveBeenCalledOnce()
  expect(fingers.lift(1, 120)).toBe(true)
})
