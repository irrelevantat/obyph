import { devices as phones, type Page } from '@playwright/test'
import {
  change,
  closeSettings,
  expect,
  expectLive,
  openSettings,
  openTray,
  pairedDevices,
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
  await expect(facts).toContainText(/Letztes Geräusch ?keins seit \d\d:\d\d Uhr/)
  await expect(facts).toContainText(/Letzte Bewegung ?keine seit \d\d:\d\d Uhr/)

  await change(baby, { moving: true })
  await expect(facts.locator('[data-now="motion"]')).toContainText('jetzt')
  await change(baby, { moving: false })
  await expect(facts).toContainText(/Letzte Bewegung ?vor 10 Sekunden/)

  await change(baby, { sound: 0.8 })
  await expect(facts.locator('[data-now="loud"]')).toContainText('jetzt')
  await change(baby, { sound: 0 })
  await expect(facts).toContainText(/Letztes Geräusch ?vor 10 Sekunden/)
  await expect(parent.getByRole('alertdialog')).toBeHidden()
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
