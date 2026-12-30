import { devices as phones, type Locator, type Page } from '@playwright/test'
import {
  change,
  closeSettings,
  expect,
  expectLive,
  openSettings,
  openTray,
  pairedDevices,
  pairingLink,
  roomCamera,
  test,
  trayOf,
} from './fixtures'

const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = phones['iPhone 15']

/** Headless browsers often refuse to keep the screen on, which is a notice of its own. */
const awake = async (page: { addInitScript: (script: () => void) => Promise<unknown> }) => {
  await page.addInitScript(() => {
    const lock = () =>
      Promise.resolve(Object.assign(new EventTarget(), { release: async () => {} }))
    Object.defineProperty(navigator, 'wakeLock', { value: { request: lock } })
  })
}

/** Whether the picture is seen in its middle and close to its corners, with nothing above it. */
const uncovered = (page: Page) =>
  page.locator('.ob-stage').evaluate((stage) => {
    const { x, y, width, height } = stage.getBoundingClientRect()
    const inside = x >= 0 && y >= 0 && x + width <= innerWidth && y + height <= innerHeight
    const top = document.elementFromPoint(x + width / 2, y + height / 2)
    return inside && height > 120 && top?.closest('.ob-stage') === stage
  })

test.describe('on a phone', () => {
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })

  test('the main screen has exactly one button while everything works', async ({ devices }) => {
    const { parent } = await pairedDevices(devices, undefined, awake)
    const buttons = parent.getByRole('button')
    await expect(buttons).toHaveText(['Einstellungen'])
    await expect(parent.getByRole('slider')).toHaveCount(0)
    const stage = await parent.locator('.ob-stage').boundingBox()
    expect(stage).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height })

    // One more while the picture is enlarged.
    await parent.locator('.ob-stage').dblclick()
    await expect(buttons).toHaveText(['Ganzes Bild', 'Einstellungen'])
    await parent.getByRole('button', { name: 'Ganzes Bild' }).click()
    await expect(buttons).toHaveText(['Einstellungen'])
  })

  test('the picture stays visible in the settings and does not scroll away', async ({
    devices,
  }) => {
    const { parent } = await pairedDevices(devices)
    const video = parent.locator('.ob-stage video')
    const node = await video.elementHandle()
    await openSettings(parent)
    for (const size of [viewport, { width: 734, height: 331 }, { width: 1280, height: 800 }]) {
      await parent.setViewportSize(size)
      const last = parent.getByRole('button', { name: 'Überwachung beenden' })
      await last.scrollIntoViewIfNeeded()
      await expect(last).toBeInViewport()
      await expect.poll(() => uncovered(parent), `at ${size.width}`).toBe(true)
      expect(await parent.evaluate(() => scrollY)).toBe(0)
    }
    await expectLive(parent)
    await closeSettings(parent)
    expect(await video.evaluate((element, before) => element === before, node)).toBe(true)
  })
})

test('no setting of version 1 is lost', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const expected = {
    Geräuschalarm: ['Alarm bei Geräuschen', 'Grenze', 'Mindestens so lange laut'],
    Bewegungsalarm: ['Alarm bei Bewegung', 'Bewegung mindestens'],
    'Alarm ohne Signal': ['Alarm ohne Signal nach'],
    Bild: [/^Nur Ton/, /^Niedrig/, /^Mittel/, /^Hoch/, 'Kleines Fenster öffnen'],
    'Dunkles Zimmer': ['Bild aufhellen', 'Rotes Nachtlicht', 'Stärke des Nachtlichts'],
    Anzeige: ['Tag', 'Nacht', 'Rot'],
    Technik: ['Belichtungszeit', '5 Bilder/s', 'Graustufen', 'Vergleich', 'Einschalten'],
  }
  for (const [title, controls] of Object.entries(expected)) {
    await openTray(parent, title)
    const tray = trayOf(parent, title)
    for (const name of controls) {
      const control = tray.getByLabel(name).or(tray.getByRole('button', { name })).first()
      await expect(control, `${title}: ${name}`).toBeVisible()
    }
  }
  await expect(parent.getByRole('button', { name: 'Alarm testen' })).toBeVisible()
  await expect(parent.getByRole('button', { name: 'Überwachung beenden' })).toBeVisible()
})

test('the last sound and the last movement are named, even with both alarms off', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  const facts = parent.locator('.ob-facts')
  await expect(facts).toContainText(/Kein Geräusch ?seit \d\d:\d\d Uhr/)
  await expect(facts).toContainText(/Keine Bewegung ?seit \d\d:\d\d Uhr/)

  await change(baby, { moving: true })
  await expect(facts.locator('[data-now="motion"]')).toContainText('jetzt')
  await change(baby, { moving: false })
  await expect(facts).toContainText(/Bewegung ?vor 10 Sekunden/)

  await change(baby, { sound: 0.8 })
  await expect(facts.locator('[data-now="loud"]')).toContainText('jetzt')
  await change(baby, { sound: 0 })
  await expect(facts).toContainText(/Geräusch ?vor 10 Sekunden/)
  await expect(parent.getByRole('alertdialog')).toBeHidden()
})

/** The two lines, always in this order. */
const factsOf = (page: Page) => {
  const lines = page.locator('.ob-facts-list .ob-fact')
  return { sound: lines.nth(0), movement: lines.nth(1) }
}

const fontSize = (line: Locator) =>
  line.locator('strong').evaluate((time) => parseFloat(getComputedStyle(time).fontSize))

const height = (line: Locator) => line.evaluate((e) => e.getBoundingClientRect().height)

/** Something was heard and seen a moment ago. */
const makeFresh = async (baby: Page, parent: Page) => {
  const { sound, movement } = factsOf(parent)
  await change(baby, { sound: 0.8, moving: true })
  await expect(sound).toHaveAttribute('data-now', 'loud')
  await expect(movement).toHaveAttribute('data-now', 'motion')
  await change(baby, { sound: 0, moving: false })
  await expect(sound).toHaveAttribute('data-age', 'fresh')
  await expect(movement).toHaveAttribute('data-age', 'fresh')
}

test('the fresher a fact is, the bigger it is, and sound stays above movement', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera, (context) =>
    context.addInitScript(() => {
      const real = performance.now.bind(performance)
      Object.assign(window, { skipped: 0 })
      performance.now = () => real() + (window as unknown as { skipped: number }).skipped
    }),
  )
  /** For the app this is a gap without a signal, so it raises an alarm as well. */
  const skip = async (minutes: number) => {
    await parent.evaluate((ms) => {
      ;(window as unknown as { skipped: number }).skipped += ms
    }, minutes * 60_000)
    await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
    await expectLive(parent)
  }
  const { sound, movement } = factsOf(parent)
  await expect(sound).toHaveText(/^Kein Geräusch ?seit/)
  await expect(movement).toHaveText(/^Keine Bewegung ?seit/)
  await expect(movement).toHaveAttribute('data-age', 'none')

  await change(baby, { moving: true })
  await expect(movement).toHaveAttribute('data-age', 'now')
  await expect(movement.locator('svg')).toHaveCSS('width', '32px')
  expect(await fontSize(movement)).toBe(28)
  await change(baby, { moving: false })

  await expect(movement).toHaveText(/^Bewegung ?vor 10 Sekunden$/)
  await expect(movement).toHaveAttribute('data-age', 'fresh')
  await expect(movement.locator('svg')).toHaveCount(0)
  await expect(sound).toHaveText(/^Kein Geräusch ?seit/)
  expect(await fontSize(movement)).toBe(28)
  expect(await fontSize(sound)).toBe(16)
  expect(await height(movement)).toBeGreaterThan(1.8 * (await height(sound)))
  await expect(sound).toHaveCSS('color', 'rgb(203, 174, 163)')
  await expect(movement).toHaveCSS('color', 'rgb(247, 228, 207)')

  // Nothing happens from here on. Only the time goes by.
  await skip(1)
  await expect(movement).toHaveAttribute('data-age', 'fresh')
  await skip(1)
  await expect(movement).toHaveAttribute('data-age', 'recent')
  expect(await fontSize(movement)).toBe(17)
  await skip(26)
  await expect(movement).toHaveAttribute('data-age', 'recent')
  await skip(2)
  await expect(movement).toHaveAttribute('data-age', 'old')
  await expect(movement).toHaveText(/^Bewegung ?vor 3\d Minuten$/)
  expect(await fontSize(movement)).toBe(16)
  await expect(movement).toHaveCSS('color', 'rgb(203, 174, 163)')

  // The older line does not make room for the fresher one.
  await change(baby, { sound: 0.8 })
  await expect(sound).toHaveAttribute('data-now', 'loud')
  await change(baby, { sound: 0 })
  await expect(sound).toHaveText(/^Geräusch ?vor 10 Sekunden$/)
  await expect(movement).toHaveAttribute('data-age', 'old')
})

test('the facts have their own words in English', async ({ devices }) => {
  const english = async () => {
    const device = await devices.device()
    const page = await devices.open(device, '/')
    await page.getByRole('button', { name: 'English' }).click()
    await page.close()
    return device
  }
  const babyDevice = await english()
  await roomCamera(babyDevice)
  const baby = await devices.open(babyDevice, '/#baby')
  await baby.getByRole('button', { name: 'Start' }).click()
  await expect(baby.locator('.ob-state')).toBeVisible()
  const parent = await devices.open(await english(), await pairingLink(baby))
  await parent.getByRole('button', { name: /^Connect: / }).click()
  await expectLive(parent)
  const { sound, movement } = factsOf(parent)
  await expect(sound).toHaveText(/^No sound ?since \d/)
  await expect(movement).toHaveText(/^No movement ?since \d/)
  await change(baby, { moving: true })
  await expect(movement).toHaveText(/^Movement ?now$/)
  await change(baby, { moving: false })
  await expect(movement).toHaveText(/^Movement ?10 seconds ago$/)
})

const SIZES = [360, 375, 393, 734].map((width) => ({ width, height: width === 734 ? 331 : 659 }))

const boxOf = (locator: Locator) =>
  locator.evaluate((e) => {
    const { left, right, top, bottom } = e.getBoundingClientRect()
    return { left, right, top, bottom }
  })

const overlap = async (a: Locator, b: Locator) => {
  const [one, two] = [await boxOf(a), await boxOf(b)]
  return (
    one.left < two.right && two.left < one.right && one.top < two.bottom && two.top < one.bottom
  )
}

test('two fresh facts leave room for the button on the picture', async ({ devices }, info) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  await makeFresh(baby, parent)
  const { sound, movement } = factsOf(parent)
  const whole = parent.getByRole('button', { name: 'Ganzes Bild' })
  for (const size of SIZES) {
    await parent.setViewportSize(size)
    const at = `at ${size.width}`
    await expect(whole).toBeHidden()
    expect(await fontSize(sound), at).toBe(size.height < 420 ? 22 : 28)
    await parent.locator('.ob-stage').press('+')
    await expect(whole).toBeVisible()
    await expect(sound).toHaveAttribute('data-age', 'fresh')
    await expect(movement).toHaveAttribute('data-age', 'fresh')
    expect(await fontSize(sound), at).toBe(22)
    for (const line of [sound, movement]) expect(await overlap(line, whole), at).toBe(false)
    expect(await overlap(sound, parent.locator('.ob-live')), at).toBe(false)
    await parent.screenshot({ path: info.outputPath(`zoom-${size.width}.png`) })
    await whole.click()
  }
})

test('two fresh facts leave room for the reason on an empty stage', async ({ devices }, info) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  await makeFresh(baby, parent)
  await baby.close()
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  const { sound, movement } = factsOf(parent)
  const cover = parent.locator('.ob-stage-off')
  const retry = parent.getByRole('button', { name: 'Jetzt neu verbinden' })
  for (const size of SIZES) {
    await parent.setViewportSize(size)
    const at = `at ${size.width}`
    await expect(sound).toHaveAttribute('data-age', 'fresh')
    await expect(movement).toHaveAttribute('data-age', 'fresh')
    // The cover clips what it holds, so nothing in it can reach the facts.
    for (const line of [sound, movement]) {
      await expect.poll(() => overlap(line, cover), at).toBe(false)
    }
    await parent.screenshot({ path: info.outputPath(`empty-${size.width}.png`) })
    // Nothing hints at more below, so the button has to be seen without scrolling.
    await expect(retry, at).toBeInViewport({ ratio: 0.99 })
    for (const part of [cover.locator('.block-title'), retry]) {
      await part.scrollIntoViewIfNeeded()
      await expect(part, at).toBeInViewport({ ratio: 0.99 })
      const free = await part.evaluate((e) => {
        const { x, y, width, height } = e.getBoundingClientRect()
        const seen = [y + 2, y + height / 2, y + height - 2]
        return seen.every((at) => e.contains(document.elementFromPoint(x + width / 2, at)))
      })
      expect(free, at).toBe(true)
    }
  }
})

test('blocked sound and waiting notices are named on the main screen', async ({ devices }) => {
  const { parent } = await pairedDevices(devices, undefined, async (context) => {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'wakeLock', {
        value: { request: () => Promise.reject(new Error('refused')) },
      })
    })
  })
  await expect(parent.getByRole('button', { name: 'Einstellungen, 1 Hinweis' })).toBeVisible()
  await openSettings(parent)
  await expect(parent.getByText('Der Bildschirm bleibt hier nicht von selbst an.')).toBeVisible()
  await closeSettings(parent)

  // Browsers do this to a page that nobody has touched.
  await parent.locator('video').evaluate((video: HTMLVideoElement) => {
    const { play } = video
    video.play = () => {
      video.play = play
      return Promise.reject(new DOMException('', 'NotAllowedError'))
    }
    video.pause()
  })
  await expect(parent.locator('.ob-live')).toHaveText('Ton ist aus')
  await parent.getByRole('button', { name: 'Ton einschalten' }).click()
  await expectLive(parent)
  await expect(parent.getByRole('button', { name: 'Ton einschalten' })).toBeHidden()
})
