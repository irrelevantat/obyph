import type { Page } from '@playwright/test'
import { expect, expectLive, openTray, pairedDevices, startBaby, test } from './fixtures'

// The headless browser implements the whole API and its events, but draws no window. The tests look
// at the element that the window would show.

const OPEN = 'Kleines Fenster öffnen'
const CLOSE = 'Kleines Fenster schließen'

interface Shown {
  /** Average color. */
  color: number[]
  frames: number
  paused: boolean
}

const shown = (page: Page): Promise<Shown | null> =>
  page.evaluate(() => {
    const video = document.pictureInPictureElement as HTMLVideoElement | null
    if (!video) return null
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d') as CanvasRenderingContext2D
    context.drawImage(video, 0, 0, 1, 1)
    return {
      color: [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)],
      frames: video.getVideoPlaybackQuality().totalVideoFrames,
      paused: video.paused,
    }
  })

/** The fake camera picture is green, the brightened one is set to gray, the card is red. */
const kind = async (page: Page): Promise<string> => {
  const picture = await shown(page)
  if (!picture) return 'closed'
  const [red = 0, green = 0] = picture.color
  if (Math.abs(red - green) < 10) return 'gray'
  return green > red ? 'video' : 'card'
}

const expectMoving = async (page: Page) => {
  const before = (await shown(page))?.frames ?? 0
  await expect.poll(async () => (await shown(page))?.frames ?? 0).toBeGreaterThan(before + 5)
}

const openWindow = async (page: Page) => {
  await openTray(page, 'Bild')
  await page.getByRole('button', { name: OPEN }).click()
  await expect(page.getByRole('button', { name: CLOSE })).toBeVisible()
}

test('the picture floats, and every way to close the window resets the button', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  await openWindow(parent)
  await expect.poll(() => kind(parent)).toBe('video')
  await expectMoving(parent)
  await expect(parent.getByText('Lass diese Seite offen und das Gerät wach.')).toBeVisible()
  // The page keeps its own picture and the sound.
  await expect(parent.locator('.ob-stage')).toHaveAttribute('data-mode', 'live')
  await expectLive(parent)

  await parent.getByRole('button', { name: CLOSE }).click()
  await expect.poll(() => kind(parent)).toBe('closed')
  await expect(parent.getByRole('button', { name: OPEN })).toBeVisible()

  // The window's own button causes the same event.
  await openWindow(parent)
  await parent.evaluate(() => document.exitPictureInPicture())
  await expect(parent.getByRole('button', { name: OPEN })).toBeVisible()
  await expect(parent.getByText('Lass diese Seite offen und das Gerät wach.')).toBeHidden()
  await expectLive(parent)

  await openWindow(parent)
  await parent.getByRole('button', { name: 'Überwachung beenden' }).click()
  await expect.poll(() => kind(parent)).toBe('closed')
})

test('a lost connection replaces the picture, and a new stream brings it back', async ({
  devices,
}) => {
  const { babyDevice, baby, parent } = await pairedDevices(devices)
  await openWindow(parent)
  await expect.poll(() => kind(parent)).toBe('video')
  await baby.close()
  await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeVisible()
  await expect.poll(() => kind(parent)).toBe('card')

  await startBaby(devices, babyDevice)
  await expect.poll(() => kind(parent), { timeout: 40_000 }).toBe('video')
  await expectMoving(parent)
})

test('a frozen baby page does not leave its last picture in the window', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  await openWindow(parent)
  const frozen = baby.evaluate(() => {
    const end = Date.now() + 9000
    while (Date.now() < end);
  })
  await expect.poll(() => kind(parent), { timeout: 8000 }).toBe('card')
  await frozen
  await expect.poll(() => kind(parent)).toBe('video')
})

test('the window shows the brightened picture, or the plain one if brightening stops', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  await openTray(parent, 'Dunkles Zimmer')
  await openTray(parent, 'Technik')
  await parent.getByLabel('Bild aufhellen').fill('2')
  await parent.getByRole('group', { name: 'N3' }).getByLabel('Graustufen').check()
  await openWindow(parent)
  await expect.poll(() => kind(parent)).toBe('gray')
  await expectMoving(parent)

  await parent.getByLabel('Bild aufhellen').fill('1')
  await expect.poll(() => kind(parent)).toBe('video')
  await parent.getByLabel('Bild aufhellen').fill('2')
  await expect.poll(() => kind(parent)).toBe('gray')

  // Without frame callbacks the canvas is never drawn again, as in a page that is not rendered.
  await parent.locator('video').evaluate((video: HTMLVideoElement) => {
    video.requestVideoFrameCallback = () => 0
  })
  await expect.poll(() => kind(parent)).toBe('video')
  await expect(parent.getByText('zeigt das Bild ohne Aufhellung')).toBeVisible()
  await expectMoving(parent)
})

test('sound only closes the window and takes the button away', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await openWindow(parent)
  await openTray(parent, 'Bild')
  await parent.getByRole('radio', { name: 'Nur Ton' }).check()
  await expect.poll(() => kind(parent)).toBe('closed')
  await expect(parent.getByRole('button', { name: /Kleines Fenster/ })).toBeHidden()
  await parent.getByRole('radio', { name: 'Niedrig' }).check()
  await expect(parent.getByRole('button', { name: OPEN })).toBeVisible()
})

test('nothing can pause or mute the monitor', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await openWindow(parent)
  await parent.evaluate(() => (document.pictureInPictureElement as HTMLVideoElement).pause())
  await expect.poll(async () => (await shown(parent))?.paused).toBe(false)
  await expectMoving(parent)
  await parent.locator('video').evaluate((video: HTMLVideoElement) => {
    video.pause()
    video.muted = true
  })
  await expectLive(parent)
})

test('a refused window is explained, and a missing API leaves no button', async ({ devices }) => {
  const { parent, parentDevice } = await pairedDevices(devices)
  await parent.evaluate(() => {
    HTMLVideoElement.prototype.requestPictureInPicture = () =>
      Promise.reject(new DOMException('', 'NotSupportedError'))
  })
  await openTray(parent, 'Bild')
  await parent.getByRole('button', { name: OPEN }).click()
  await expect(parent.getByText('lässt sich hier nicht öffnen')).toBeVisible()
  await expect(parent.getByRole('button', { name: OPEN })).toBeVisible()
  await expectLive(parent)

  await parentDevice.addInitScript(() =>
    Object.defineProperty(document, 'pictureInPictureEnabled', { value: undefined }),
  )
  await parent.reload()
  await parent.getByRole('button', { name: 'Verbinden', exact: true }).click()
  await expectLive(parent)
  await openTray(parent, 'Bild')
  await expect(parent.getByRole('radio', { name: 'Niedrig' })).toBeVisible()
  await expect(parent.getByRole('button', { name: /Kleines Fenster/ })).toBeHidden()
})

test('the motion alarm keeps watching while the picture floats', async ({ devices }) => {
  // The fake camera moves all the time.
  const { parent } = await pairedDevices(devices)
  await openWindow(parent)
  await openTray(parent, 'Bewegungsalarm')
  await parent.getByLabel('Alarm bei Bewegung').check()
  await parent.getByRole('radio', { name: 'Hoch ab 1 %' }).check()
  await expect(parent.getByRole('alertdialog')).toHaveAttribute('data-kind', 'motion')
  await expect.poll(() => kind(parent)).toBe('video')
  await expectMoving(parent)
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expectLive(parent)
})

test('an enlarged picture floats as a whole, and the motion alarm still sees all of it', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  const content = parent.locator('.ob-stage-picture')
  const zoom = () => content.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)
  await parent.locator('.ob-stage').focus()
  for (let i = 0; i < 4; i++) await parent.keyboard.press('+')
  await expect.poll(zoom).toBe(4)

  await openWindow(parent)
  await expect.poll(() => kind(parent)).toBe('video')
  await expectMoving(parent)
  // The window has its own element, which nobody enlarges.
  expect(
    await parent.evaluate(() => {
      const video = document.pictureInPictureElement as HTMLVideoElement
      return [video.isConnected, video.style.transform]
    }),
  ).toEqual([false, ''])
  expect(await zoom()).toBe(4)

  await openTray(parent, 'Bewegungsalarm')
  await parent.getByLabel('Alarm bei Bewegung').check()
  await parent.getByRole('radio', { name: 'Hoch ab 1 %' }).check()
  await expect(parent.getByRole('alertdialog')).toHaveAttribute('data-kind', 'motion')
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  expect(await zoom()).toBe(4)

  await parent.getByRole('button', { name: 'Ganzes Bild' }).click()
  await expect.poll(zoom).toBe(1)
  await expect.poll(() => kind(parent)).toBe('video')
  await parent.getByRole('button', { name: CLOSE }).click()
  await expect.poll(() => kind(parent)).toBe('closed')
})
