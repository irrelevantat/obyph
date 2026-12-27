import { devices as phones, type Page } from '@playwright/test'
import { connect, expect, expectLive, openTray, pairedDevices, startBaby, test } from './fixtures'

const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = phones['iPhone 15']

type Spot = [x: number, y: number]

/** Where the picture really is on the screen, including bars and transforms. */
const look = async (page: Page) => {
  const { stage, picture, zoom } = await page.locator('.ob-stage').evaluate((element) => {
    const video = element.querySelector('video') as HTMLVideoElement
    const frame = element.getBoundingClientRect()
    const box = video.getBoundingClientRect()
    const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight)
    const [width, height] = [video.videoWidth * scale, video.videoHeight * scale]
    return {
      stage: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
      picture: {
        x: box.x + (box.width - width) / 2,
        y: box.y + (box.height - height) / 2,
        width,
        height,
      },
      zoom: box.width / frame.width,
    }
  })
  return {
    stage,
    picture,
    zoom,
    /** A place on the stage, from 0 to 1, in pixels of the page. */
    at: (x: number, y: number): Spot => [stage.x + stage.width * x, stage.y + stage.height * y],
    /** Which part of the picture is seen there, from 0 to 1. */
    spot: ([x, y]: Spot) => ({
      x: (x - picture.x) / picture.width,
      y: (y - picture.y) / picture.height,
    }),
  }
}

type Seen = Awaited<ReturnType<typeof look>>

const expectSpot = (actual: { x: number; y: number }, expected: { x: number; y: number }) => {
  expect(Math.abs(actual.x - expected.x), 'sideways').toBeLessThan(0.006)
  expect(Math.abs(actual.y - expected.y), 'up or down').toBeLessThan(0.006)
}

/** No empty area: each side is covered, or the picture is centered because it is too short. */
const expectCovered = ({ stage, picture }: Seen) => {
  const left = picture.x - stage.x
  const right = stage.x + stage.width - picture.x - picture.width
  const top = picture.y - stage.y
  const bottom = stage.y + stage.height - picture.y - picture.height
  for (const [start, end] of [
    [left, right],
    [top, bottom],
  ] as const) {
    if (start > 0.5 || end > 0.5) expect(Math.abs(start - end)).toBeLessThan(1)
  }
}

/** Waits until the picture has not moved for some frames, then looks. */
const settled = async (page: Page): Promise<Seen> => {
  await page.locator('.ob-stage').evaluate(
    (stage) =>
      new Promise<void>((resolve) => {
        const video = stage.querySelector('video') as HTMLVideoElement
        let before = ''
        let still = 0
        const check = () => {
          const now = JSON.stringify([stage, video].map((e) => e.getBoundingClientRect()))
          still = now === before ? still + 1 : 0
          before = now
          if (still < 6) requestAnimationFrame(check)
          else resolve()
        }
        check()
      }),
  )
  return look(page)
}

const expectZoom = async (page: Page, zoom: number): Promise<Seen> => {
  await expect.poll(async () => (await look(page)).zoom).toBeCloseTo(zoom, 2)
  return settled(page)
}

/** Fingers on the glass. They take the way of real ones, so the browser could still scroll or zoom.
 *  Their clock is set by hand, because a throw or a double tap must not depend on a busy machine. */
const hand = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page)
  let fingers: Spot[] = []
  let clock = Date.now()
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', spots: (Spot | undefined)[]) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: spots.flatMap((spot, id) => (spot ? [{ id, x: spot[0], y: spot[1] }] : [])),
      timestamp: clock / 1000,
    })
  const wait = (ms: number) => {
    clock += ms
  }
  return {
    wait,
    press: async (...spots: Spot[]) => {
      clock = Math.max(clock, Date.now())
      fingers = [...fingers, ...spots]
      await send('touchStart', fingers)
    },
    /** Moves all fingers to new places, 10 ms for each step. */
    move: async (to: Spot[], steps = 10) => {
      const from = fingers
      for (let step = 1; step <= steps; step++) {
        wait(10)
        fingers = from.map(([x, y], id) => {
          const [endX, endY] = to[id] ?? [x, y]
          return [x + ((endX - x) * step) / steps, y + ((endY - y) * step) / steps]
        })
        await send('touchMove', fingers)
      }
    },
    /** Lifts the last finger, or all of them. */
    liftOne: async () => {
      await send(
        'touchEnd',
        fingers.map((spot, id) => (id === fingers.length - 1 ? spot : undefined)),
      )
      fingers = fingers.slice(0, -1)
    },
    lift: async () => {
      await send('touchEnd', [])
      fingers = []
    },
    doubleTap: async (spot: Spot) => {
      clock = Math.max(clock, Date.now())
      for (let i = 0; i < 2; i++) {
        await send('touchStart', [spot])
        wait(40)
        await send('touchEnd', [])
        wait(80)
      }
    },
  }
}

const window = (page: Page) =>
  page.evaluate(() => ({ scroll: Math.round(scrollY), zoom: visualViewport?.scale }))

const press = (page: Page, name: string) => page.getByRole('button', { name }).click()

const closeUp = (page: Page) => page.locator('.ob-stage-caption')

test.describe('on a phone', () => {
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })

  test('a pinch enlarges what is between the fingers, and one finger goes on', async ({
    devices,
  }) => {
    const { parent } = await pairedDevices(devices)
    const touch = await hand(parent)
    const whole = await look(parent)
    const [x, y] = whole.at(0.3, 0.4)
    const spot = whole.spot([x, y])

    await touch.press([x - 20, y], [x + 20, y])
    await touch.move([
      [x - 50, y],
      [x + 50, y],
    ])
    let now = await look(parent)
    expect(now.zoom).toBeCloseTo(2.5, 1)
    expectSpot(now.spot([x, y]), spot)
    await expect(closeUp(parent)).toHaveText('Live Ausschnitt 2,5×')

    // One finger leaves. The other one keeps what it holds, without a jump.
    const held = now.spot([x - 50, y])
    await touch.liftOne()
    await touch.move([[x + 10, y + 40]])
    now = await look(parent)
    expectSpot(now.spot([x + 10, y + 40]), held)
    expect(now.zoom).toBeCloseTo(2.5, 1)

    // The second one comes back, and both together cannot leave an empty area.
    await touch.press([x + 60, y + 40])
    await touch.move([
      [x + 100, y + 150],
      [x + 150, y + 150],
    ])
    expectCovered(await look(parent))
    await touch.lift()
    await settled(parent)
    // All that time the page itself neither scrolled nor grew.
    expect(await window(parent)).toEqual({ scroll: 0, zoom: 1 })

    // Beyond the maximum the picture gives way a little and then comes back.
    const middle = whole.at(0.5, 0.5)
    await touch.press([middle[0] - 20, middle[1]], [middle[0] + 20, middle[1]])
    await touch.move([
      [middle[0] - 120, middle[1]],
      [middle[0] + 120, middle[1]],
    ])
    now = await look(parent)
    expect(now.zoom).toBeGreaterThan(4.1)
    expect(now.zoom).toBeLessThan(6)
    await expect(closeUp(parent)).toHaveText('Live Ausschnitt 4×')
    await touch.lift()
    expectCovered(await expectZoom(parent, 4))

    // At the other end there is a hard stop, so nothing around the picture ever shows.
    await touch.press([middle[0] - 150, middle[1]], [middle[0] + 150, middle[1]])
    await touch.move([
      [middle[0] - 20, middle[1]],
      [middle[0] + 20, middle[1]],
    ])
    expect((await look(parent)).zoom).toBeCloseTo(1)
    await touch.lift()
    await expect(closeUp(parent)).toHaveText('Live')
    expect((await look(parent)).picture).toEqual(whole.picture)

    // The first finger slips before the second one lands. Only what comes then is a pinch.
    await touch.press([x - 60, y])
    await touch.move([[x - 20, y]])
    await touch.press([x + 20, y])
    await touch.move([
      [x - 50, y],
      [x + 50, y],
    ])
    expectSpot((await expectZoom(parent, 2.5)).spot([x, y]), spot)
    await touch.lift()
    expect(await window(parent)).toEqual({ scroll: 0, zoom: 1 })
  })

  test('one finger scrolls the page, or moves an enlarged picture', async ({ devices }) => {
    const { parent } = await pairedDevices(devices)
    const touch = await hand(parent)
    let now = await look(parent)
    const [x, y] = now.at(0.5, 0.8)
    await touch.press([x, y])
    await touch.move([[x, y - 150]], 15)
    // After a rest the page does not roll on.
    touch.wait(200)
    await touch.lift()
    await expect.poll(async () => (await window(parent)).scroll).toBeGreaterThan(100)
    expect((await settled(parent)).zoom).toBe(1)
    await parent.evaluate(() => {
      scrollTo(0, 0)
    })

    await press(parent, 'Vergrößern')
    await expectZoom(parent, 1.5)
    await press(parent, 'Vergrößern')
    now = await expectZoom(parent, 2)
    const middle = now.at(0.5, 0.5)
    const held = now.spot(middle)
    const before = await window(parent)
    await touch.press(middle)
    await touch.move([[middle[0] + 40, middle[1] - 60]], 20)
    touch.wait(200)
    await touch.lift()
    now = await settled(parent)
    expect(await window(parent)).toEqual(before)
    // The first few pixels only show that this is no tap.
    const { x: heldX, y: heldY } = now.spot([middle[0] + 40, middle[1] - 60])
    expect(Math.abs(heldX - held.x)).toBeLessThan(0.02)
    expect(Math.abs(heldY - held.y)).toBeLessThan(0.02)

    // Thrown, it goes on after the finger has left.
    await touch.press(middle)
    await touch.move([[middle[0] - 48, middle[1]]], 8)
    const left = (await look(parent)).picture.x
    await touch.lift()
    now = await settled(parent)
    expect(now.picture.x).toBeLessThan(left - 30)
    expectCovered(now)

    // Far too strong, it still ends at the edge.
    await touch.press(middle)
    await touch.move([[middle[0] - 150, middle[1] - 150]], 8)
    await touch.lift()
    now = await settled(parent)
    expectCovered(now)
    expect(now.picture.x + now.picture.width).toBeCloseTo(now.stage.x + now.stage.width, 0)
  })

  test('a double tap enlarges the tapped spot, and the next one shows everything', async ({
    devices,
  }) => {
    const { parent } = await pairedDevices(devices)
    const touch = await hand(parent)
    const whole = await look(parent)
    const spot = whole.at(0.3, 0.35)
    await touch.doubleTap(spot)
    const near = await expectZoom(parent, 2.5)
    expectSpot(near.spot(near.at(0.5, 0.5)), whole.spot(spot))
    await touch.doubleTap(near.at(0.6, 0.4))
    await expectZoom(parent, 1)

    // Here the buttons come up right under the finger. They must not take the second tap as a click.
    await touch.doubleTap(whole.at(0.2, 0.92))
    expectCovered(await expectZoom(parent, 2.5))
    // More taps, now that the button has disappeared, were still meant for it.
    await press(parent, 'Alles zeigen')
    await touch.doubleTap(whole.at(0.2, 0.92))
    await parent.waitForTimeout(400)
    expect((await look(parent)).zoom).toBe(1)
    expect(await window(parent)).toEqual({ scroll: 0, zoom: 1 })
  })

  test('the buttons are easy to hit and the labels keep their size', async ({ devices }) => {
    const { parent } = await pairedDevices(devices)
    const all = parent.locator('.ob-stage-actions button')
    const floating = all.filter({ hasText: 'Kleines Fenster' })
    const buttons = all.filter({ hasNotText: 'Kleines Fenster' })
    const live = parent.locator('.ob-stage-caption > :first-child')
    const before = await live.boundingBox()
    const places = () =>
      Promise.all([floating, buttons.filter({ hasText: 'Vergrößern' })].map((b) => b.boundingBox()))
    const placesBefore = await places()
    await expect(buttons.filter({ visible: true })).toHaveText(['Vergrößern'])

    for (const text of ['1,5×', '2×', '3×', '4×']) {
      await press(parent, 'Vergrößern')
      await expect(closeUp(parent)).toHaveText(`Live Ausschnitt ${text}`)
    }
    const larger = parent.getByRole('button', { name: 'Vergrößern' })
    await expect(larger).toHaveAttribute('aria-disabled', 'true')
    await expectZoom(parent, 4)
    expect(await live.boundingBox()).toEqual(before)
    // A quick second tap must hit the same button again.
    expect(await places()).toEqual(placesBefore)

    for (const width of [360, 375, 393, 734]) {
      await parent.setViewportSize({ width, height: width === 734 ? 331 : 659 })
      const { stage } = await settled(parent)
      const boxes = await buttons.evaluateAll((list) => list.map((e) => e.getBoundingClientRect()))
      expect(boxes).toHaveLength(3)
      const [first] = boxes
      for (const box of boxes) {
        expect(box.height).toBeGreaterThanOrEqual(60)
        expect(box.y, `one row at ${width}`).toBe(first?.y)
        expect(box.x).toBeGreaterThanOrEqual(stage.x)
        expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width)
        expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height + 0.5)
      }
      // The button for the floating window is above them.
      const other = await floating.evaluate((e) => e.getBoundingClientRect())
      const last = boxes[2] as DOMRect
      expect(other.height).toBeGreaterThanOrEqual(60)
      expect(other.x).toBeGreaterThanOrEqual(stage.x)
      expect(other.x + other.width).toBeLessThanOrEqual(stage.x + stage.width)
      expect(other.y + other.height, `no overlap at ${width}`).toBeLessThanOrEqual(last.y + 0.5)
      // Beside an enlarged picture there is always room to scroll the page.
      const height = await parent.evaluate(() => innerHeight)
      expect(height - stage.height).toBeGreaterThanOrEqual(60)
    }

    await press(parent, 'Verkleinern')
    await expectZoom(parent, 3)
    await press(parent, 'Alles zeigen')
    await expectZoom(parent, 1)
    await expect(buttons.filter({ visible: true })).toHaveText(['Vergrößern'])
  })

  test('a picture with bars and a turned phone never leave an empty area', async ({ devices }) => {
    const { parent } = await pairedDevices(devices)
    const touch = await hand(parent)
    // The fake camera is never upright, so a drawing takes its place.
    await parent.locator('video').evaluate(async (video: HTMLVideoElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 640
      const context = canvas.getContext('2d') as CanvasRenderingContext2D
      setInterval(() => {
        context.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`
        context.fillRect(0, 0, 480, 640)
      }, 50)
      video.srcObject = canvas.captureStream()
      await video.play()
    })
    await expect.poll(async () => (await look(parent)).picture.width).toBeLessThan(300)
    const whole = await look(parent)
    expectCovered(whole)

    // The bars keep it in the middle at first, but in the end the spot is between the fingers.
    const [x, y] = whole.at(0.42, 0.6)
    await touch.press([x - 30, y], [x + 30, y])
    await touch.move(
      [
        [x - 90, y],
        [x + 90, y],
      ],
      20,
    )
    const near = await look(parent)
    expectCovered(near)
    expectSpot(near.spot([x, y]), whole.spot([x, y]))
    await touch.lift()
    await press(parent, 'Alles zeigen')
    await expectZoom(parent, 1)

    // Still narrower than the stage: it only moves up and down.
    await press(parent, 'Vergrößern')
    let now = await expectZoom(parent, 1.5)
    const middle = now.at(0.5, 0.5)
    await touch.press(middle)
    await touch.move([[middle[0] + 150, middle[1] + 30]])
    now = await look(parent)
    expectCovered(now)
    expect(now.spot(now.at(0.5, 0.5)).x).toBeCloseTo(0.5)
    expect(now.spot(now.at(0.5, 0.5)).y).toBeLessThan(0.48)
    touch.wait(200)
    await touch.lift()

    await press(parent, 'Vergrößern')
    await press(parent, 'Vergrößern')
    await expectZoom(parent, 3)
    await touch.press(middle)
    await touch.move([[middle[0] + 150, middle[1] + 60]])
    touch.wait(200)
    await touch.lift()
    now = await settled(parent)
    expectCovered(now)
    const spot = now.spot(now.at(0.5, 0.5))
    expect(spot.x).toBeLessThan(0.4)

    // On its side the picture fits differently. Turned back, everything is as before.
    await parent.setViewportSize({ width: 734, height: 331 })
    await expect.poll(async () => (await look(parent)).stage.width).toBeGreaterThan(700)
    now = await settled(parent)
    expectCovered(now)
    expect(now.zoom).toBeCloseTo(3)
    await parent.setViewportSize({ width: viewport.width, height: viewport.height })
    await expect.poll(async () => (await look(parent)).stage.width).toBeLessThan(400)
    now = await settled(parent)
    expectSpot(now.spot(now.at(0.5, 0.5)), spot)
  })
})

test.use({ viewport: { width: 1280, height: 900 } })

test('the wheel enlarges only with Ctrl and otherwise scrolls the page', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  // Small enough that the page has to scroll.
  await parent.setViewportSize({ width: 600, height: 600 })
  const cursor = async () => {
    const now = await settled(parent)
    const point = now.at(0.7, 0.3)
    await parent.mouse.move(...point)
    return { point, spot: now.spot(point) }
  }
  await cursor()
  await parent.mouse.wheel(0, 80)
  await expect.poll(async () => (await window(parent)).scroll).toBeGreaterThan(50)
  expect((await look(parent)).zoom).toBe(1)

  const { point, spot } = await cursor()
  const { scroll } = await window(parent)
  await parent.keyboard.down('Control')
  for (let i = 0; i < 3; i++) await parent.mouse.wheel(0, -120)
  let now = await expectZoom(parent, 1.35 ** 3)
  expectSpot(now.spot(point), spot)
  // A pinch on a trackpad comes in small steps and follows the fingers exactly.
  for (let i = 0; i < 10; i++) await parent.mouse.wheel(0, 3)
  now = await expectZoom(parent, 1.35 ** 3 * Math.exp(-0.3))
  expectSpot(now.spot(point), spot)
  expect(await window(parent)).toEqual({ scroll, zoom: 1 })
  await parent.keyboard.up('Control')

  // Enlarged, the page still goes first. Sideways it cannot move, so the picture does.
  await parent.mouse.wheel(0, 60)
  await expect.poll(async () => (await window(parent)).scroll).toBeGreaterThan(scroll + 30)
  const before = await settled(parent)
  await parent.mouse.wheel(50, 0)
  await expect
    .poll(async () => (await look(parent)).picture.x)
    .toBeCloseTo(before.picture.x - 50, 0)

  // Where the page fits the window, the wheel moves the picture up and down too.
  await parent.setViewportSize({ width: 1280, height: 900 })
  await settled(parent)
  await cursor()
  const high = await settled(parent)
  await parent.mouse.wheel(0, 40)
  await expect.poll(async () => (await look(parent)).picture.y).toBeCloseTo(high.picture.y - 40, 0)
  // Slightly enlarged is not meant, so it goes back.
  await press(parent, 'Alles zeigen')
  await expectZoom(parent, 1)
  const slightly = await parent.locator('.ob-stage').evaluate((stage) => {
    const turn = { deltaY: -5, ctrlKey: true, bubbles: true, cancelable: true }
    stage.dispatchEvent(new WheelEvent('wheel', turn))
    const video = stage.querySelector('video') as HTMLVideoElement
    return video.getBoundingClientRect().width / stage.getBoundingClientRect().width
  })
  expect(slightly).toBeCloseTo(1.05)
  await expectZoom(parent, 1)
})

test('the mouse drags the picture and enlarges it with a double click', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const stage = parent.locator('.ob-stage')
  const whole = await look(parent)
  await expect(stage).toHaveCSS('cursor', 'auto')
  const spot = whole.at(0.35, 0.6)
  await parent.mouse.dblclick(...spot)
  let now = await expectZoom(parent, 2.5)
  expectSpot(now.spot(now.at(0.5, 0.5)), whole.spot(spot))
  await expect(stage).toHaveCSS('cursor', 'grab')

  const [x, y] = now.at(0.5, 0.5)
  const held = now.spot([x, y])
  await parent.mouse.move(x, y)
  await parent.mouse.down()
  await parent.mouse.move(x + 90, y + 40, { steps: 10 })
  now = await look(parent)
  expect(Math.abs(now.spot([x + 90, y + 40]).x - held.x)).toBeLessThan(0.01)
  await expect(stage).toHaveCSS('cursor', 'grabbing')
  // Held, it follows even outside. Let go above a button, it presses nothing.
  await parent.mouse.move(5, 5)
  now = await look(parent)
  expectCovered(now)
  expect(Math.abs(now.spot([5, 5]).x - held.x)).toBeLessThan(0.01)
  const button = await parent.getByRole('button', { name: 'Alles zeigen' }).boundingBox()
  await parent.mouse.move((button?.x ?? 0) + 40, (button?.y ?? 0) + 30)
  await parent.mouse.up()
  const dropped = await look(parent)
  await parent.waitForTimeout(400)
  expect(await look(parent)).toEqual(
    expect.objectContaining({ picture: dropped.picture, zoom: 2.5 }),
  )

  await parent.mouse.dblclick(...now.at(0.5, 0.4))
  await expectZoom(parent, 1)
})

test('Safari on a Mac pinches with its own events', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const whole = await look(parent)
  const at = whole.at(0.25, 0.3)
  const gesture = (type: string, scale: number) =>
    parent.locator('.ob-stage').evaluate(
      (element, [name, value, clientX, clientY]) => {
        const event = new Event(name, { bubbles: true, cancelable: true })
        element.dispatchEvent(Object.assign(event, { scale: value, clientX, clientY }))
        return event.defaultPrevented
      },
      [type, scale, ...at] as const,
    )
  expect(await gesture('gesturestart', 1)).toBe(true)
  await gesture('gesturechange', 1.4)
  await gesture('gesturechange', 2.2)
  expect(await gesture('gestureend', 2.2)).toBe(true)
  const now = await expectZoom(parent, 2.2)
  expectSpot(now.spot(at), whole.spot(at))
  await gesture('gesturestart', 1)
  await gesture('gesturechange', 0.3)
  await gesture('gestureend', 0.3)
  await expectZoom(parent, 1)
})

test('the keyboard enlarges and moves, and a screen reader hears it', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const stage = parent.locator('.ob-stage')
  const status = stage.getByRole('status')
  const keys = async (...names: string[]) => {
    for (const name of names) await parent.keyboard.press(name)
  }
  await stage.focus()
  await keys('ArrowLeft', 'ArrowDown')
  expect((await look(parent)).zoom).toBe(1)
  await keys('+', '+')
  let now = await expectZoom(parent, 2)
  await expect(status).toHaveText('Ausschnitt 2×')
  await expect(parent.getByRole('figure', { name: 'Live Ausschnitt 2×' })).toBeFocused()

  // The picture moves like a window over it: right shows more of the right.
  const before = now.spot(now.at(0.5, 0.5))
  await keys('ArrowRight', 'ArrowUp', 'ArrowUp')
  now = await settled(parent)
  expect(now.spot(now.at(0.5, 0.5)).x).toBeGreaterThan(before.x + 0.03)
  expect(now.spot(now.at(0.5, 0.5)).y).toBeLessThan(before.y - 0.06)
  await keys(...Array<string>(12).fill('ArrowRight'))
  expectCovered(await settled(parent))

  // When its button disappears, the focus stays at the picture.
  await keys('Tab')
  await expect(parent.getByRole('button', { name: 'Kleines Fenster öffnen' })).toBeFocused()
  await keys('Tab')
  await expect(parent.getByRole('button', { name: 'Alles zeigen' })).toBeFocused()
  await keys('ArrowLeft', 'Enter')
  await expectZoom(parent, 1)
  await expect(stage).toBeFocused()
  await expect(status).toHaveText('Ganzes Bild')
  await keys('Tab')
  await expect(parent.getByRole('button', { name: 'Kleines Fenster öffnen' })).toBeFocused()
  await keys('Tab')
  await expect(parent.getByRole('button', { name: 'Vergrößern' })).toBeFocused()
  await keys('Enter', '-')
  await expectZoom(parent, 1)
  await keys('+', '+', '0')
  await expectZoom(parent, 1)
})

test('the section outlasts other streams and gaps, but not the session', async ({ devices }) => {
  const { babyDevice, baby, parent } = await pairedDevices(devices)
  const stage = parent.locator('.ob-stage')
  const actions = parent.locator('.ob-stage-actions')
  const whole = await look(parent)
  await parent.mouse.dblclick(...whole.at(0.3, 0.3))
  const { spot, at } = await expectZoom(parent, 2.5)
  const section = spot(at(0.5, 0.5))
  const expectSection = async () => {
    const now = await expectZoom(parent, 2.5)
    expectSpot(now.spot(now.at(0.5, 0.5)), section)
    expectCovered(now)
  }

  await openTray(parent, 'Bild')
  const choose = (quality: string) => parent.getByRole('radio', { name: quality }).check()
  const width = () => parent.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)
  await choose('Niedrig')
  await expect.poll(width).toBe(320)
  await expectSection()
  await choose('Nur Ton')
  await expect(stage).toHaveAttribute('data-mode', 'audio')
  await expect(actions).toBeHidden()
  await expect(closeUp(parent)).toBeHidden()
  await stage.dblclick()
  await choose('Mittel')
  await expect(stage).toHaveAttribute('data-mode', 'live')
  // Usually 640, but a busy device sends less.
  await expect.poll(width).toBeGreaterThan(320)
  await expectSection()

  // The alarm lies above everything, and nothing of the enlarged picture is left below it.
  await parent.getByRole('button', { name: 'Verkleinern' }).focus()
  await baby.close()
  const alarm = parent.getByRole('alertdialog', { name: 'Kein Signal' })
  await expect(alarm).toBeVisible({ timeout: 12_000 })
  await expect(parent.getByRole('button', { name: 'Alarm ausschalten' })).toBeFocused()
  for (const place of [at(0.5, 0.5), at(0.05, 0.05), at(0.95, 0.95)]) {
    const covered = ([x, y]: Spot) =>
      document.elementFromPoint(x, y)?.closest('.ob-alarm, .ob-stage')?.className
    expect(await parent.evaluate(covered, place)).toBe('ob-alarm')
  }
  await expect(stage).toHaveAttribute('data-mode', 'stale')
  await expect(actions).toBeHidden()
  await expect(parent.locator('video')).toBeHidden()

  await startBaby(devices, babyDevice)
  await expect(parent.getByText('Die Verbindung ist wieder da.')).toBeVisible({ timeout: 40_000 })
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expectLive(parent)
  await expect(actions).toBeVisible()
  await expectSection()

  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expect(closeUp(parent)).toHaveText('Live')
  expect((await look(parent)).zoom).toBe(1)
})

test('the filtered picture and its comparison are enlarged like the raw one', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  const stage = parent.locator('.ob-stage')
  const canvas = parent.locator('canvas.filtered')
  await openTray(parent, 'Dunkles Zimmer')
  await parent.getByLabel('Bild aufhellen').fill('3')
  await openTray(parent, 'Technik')
  const n3 = parent.getByRole('group', { name: 'N3' })
  await n3.getByLabel('Graustufen').check()
  await expect(canvas).toBeVisible()

  /** How colorful the stage is left and right of its middle. The filter shows gray only. */
  const colors = async () => {
    const image = (await stage.screenshot()).toString('base64')
    return parent.evaluate(async (data) => {
      const img = new Image()
      img.src = `data:image/png;base64,${data}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const context = canvas.getContext('2d') as CanvasRenderingContext2D
      const { width, height } = img
      return [0.32, 0.53].map((x) => {
        context.drawImage(img, x * width, height * 0.3, width * 0.15, height * 0.4, 0, 0, 1, 1)
        const color = [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
        return Math.max(...color) - Math.min(...color) > 80 ? 'color' : 'gray'
      })
    }, image)
  }
  await expect.poll(colors).toEqual(['gray', 'gray'])
  await n3.getByLabel('Vergleich').check()
  await expect.poll(colors).toEqual(['color', 'gray'])

  // Wherever the picture is moved, the original stays on the left and the filtered one on the right.
  await stage.focus()
  for (let i = 0; i < 4; i++) await parent.keyboard.press('+')
  await expectZoom(parent, 4)
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    for (let i = 0; i < 32; i++) await parent.keyboard.press(key)
    const now = await settled(parent)
    expectCovered(now)
    expect(await canvas.boundingBox()).toEqual(await parent.locator('video').boundingBox())
    await expect.poll(colors).toEqual(['color', 'gray'])
  }
})

test('with reduced motion the picture is there at once', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await parent.emulateMedia({ reducedMotion: 'reduce' })
  const zoom = () =>
    parent.locator('.ob-stage').evaluate((stage) => {
      const [button] = [...stage.querySelectorAll('button')].filter(
        ({ textContent }) => textContent === 'Vergrößern',
      )
      button?.click()
      const video = stage.querySelector('video') as HTMLVideoElement
      return video.getBoundingClientRect().width / stage.getBoundingClientRect().width
    })
  expect(await zoom()).toBeCloseTo(1.5)
  await parent.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await zoom()).toBeCloseTo(1.5)
  await expectZoom(parent, 2)
})
