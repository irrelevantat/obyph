import type { Locator, Page } from '@playwright/test'
import { connect, expect, expectLive, pairedDevices, test } from './fixtures'

const lab = async (page: Page) => {
  await page.getByText('Nachtlabor', { exact: true }).click()
  return (name: string) => page.getByRole('group', { name })
}

type Color = [red: number, green: number, blue: number]

/** Average color of a part of the element as it is shown on screen. */
const shownColor = async (locator: Locator, side: 'left' | 'right'): Promise<Color> => {
  const image = (await locator.screenshot()).toString('base64')
  return locator.page().evaluate(
    async ([data, part]) => {
      const img = new Image()
      img.src = `data:image/png;base64,${data}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const context = canvas.getContext('2d') as CanvasRenderingContext2D
      const { width, height } = img
      const x = part === 'left' ? width * 0.1 : width * 0.6
      context.drawImage(img, x, height * 0.4, width * 0.3, height * 0.2, 0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)] as Color
    },
    [image, side] as const,
  )
}

/** Difference between the strongest and the weakest channel. Gray has none. */
const colorfulness = async (locator: Locator, side: 'left' | 'right') => {
  const color = await shownColor(locator, side)
  return Math.max(...color) - Math.min(...color)
}

test('N1 shows and applies only what the camera supports', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  const n1 = (await lab(parent))('N1')
  await expect(n1.getByText('ISO: wird von diesem Gerät nicht unterstützt')).toBeVisible()

  // Chrome's fake camera offers exposure time and exposure mode.
  await n1.getByLabel('Belichtungszeit').fill('30')
  await expect(n1.getByText(/Belichtungsmodus: Manuell · Belichtungszeit: 30/)).toBeVisible()
  const settings = () =>
    baby.locator('video.preview').evaluate((video: HTMLVideoElement) => {
      const track = (video.srcObject as MediaStream).getVideoTracks()[0]
      return track?.getSettings() as Record<string, unknown>
    })
  expect(await settings()).toMatchObject({ exposureTime: 30, width: 640, height: 480 })

  await n1.getByRole('button', { name: 'Kamera zurücksetzen' }).click()
  // The fake camera ignores this request, so only the request itself can be checked.
  await expect(parent.locator('.summary')).toContainText('Belichtungsmodus: Automatisch')
})

test('N2 lowers the frame rate that arrives', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const n2 = (await lab(parent))('N2')
  await n2.getByLabel('Bilder pro Sekunde').selectOption({ value: '5' })
  await expect(n2.getByText('Kamera liefert 5 Bilder/s')).toBeVisible()
  await expect(parent.getByText(/^Empfangen: \d+×\d+, [456] Bilder\/s$/)).toBeVisible()
})

test('N3 filters on the parent device, with split view and persistence', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const n3 = (await lab(parent))('N3')
  const canvas = parent.locator('canvas.filtered')
  await expect(canvas).toBeHidden()
  await n3.getByLabel('Einschalten').check()
  await expect(canvas).toBeVisible()
  // The fake camera picture is bright green.
  expect(await colorfulness(canvas, 'right')).toBeGreaterThan(80)

  await n3.getByLabel('Graustufen').check()
  await expect.poll(() => colorfulness(canvas, 'right')).toBeLessThan(10)
  await n3.getByLabel('Vergleich').check()
  await expect.poll(() => colorfulness(canvas, 'left')).toBeGreaterThan(80)
  expect(await colorfulness(canvas, 'right')).toBeLessThan(10)
  await expect(parent.locator('.summary')).toContainText('N3 Verstärkung 2×')

  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expect(canvas).toBeVisible()
  await expect.poll(() => colorfulness(canvas, 'right')).toBeLessThan(10)
})

test('N4 filters on the baby device, survives a camera switch and turns off', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices)
  const n4 = (await lab(parent))('N4')
  const video = parent.locator('video.live')
  await n4.getByLabel('Einschalten').check()
  await n4.getByLabel('Graustufen').check()
  await expect(n4.getByText(/Babygerät verarbeitet \d+ Bilder\/s/)).toBeVisible()
  await expect.poll(() => colorfulness(video, 'right')).toBeLessThan(15)
  await expectLive(parent)

  await baby.getByRole('button', { name: 'Kamera wechseln' }).click()
  await expect(baby.getByRole('button', { name: 'Kamera wechseln' })).toBeEnabled()
  await expectLive(parent)
  await expect(n4.getByText(/verarbeitet [1-9]\d* Bilder\/s/)).toBeVisible()
  await expect.poll(() => colorfulness(video, 'right')).toBeLessThan(15)

  await n4.getByLabel('Einschalten').uncheck()
  await expect.poll(() => colorfulness(video, 'right')).toBeGreaterThan(80)
  await expectLive(parent)
})

test('N4 is applied again for a returning parent', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  const n4 = (await lab(parent))('N4')
  await n4.getByLabel('Einschalten').check()
  await n4.getByLabel('Graustufen').check()
  await expect(n4.getByText(/Babygerät verarbeitet/)).toBeVisible()
  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expect.poll(() => colorfulness(parent.locator('video.live'), 'right')).toBeLessThan(15)
})

test('N5 turns the baby screen red, and a tap there wakes it', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  const n5 = (await lab(parent))('N5')
  const overlay = baby.getByRole('button', { name: 'Tippen zum Aufwecken' })
  await expect(overlay).toBeHidden()
  await n5.getByLabel('Einschalten').check()
  await expect(overlay).toHaveCSS('background-color', 'rgb(51, 0, 0)')
  await n5.getByLabel('Stärke').fill('100')
  await expect(overlay).toHaveCSS('background-color', 'rgb(255, 0, 0)')
  await expect(n5.getByText('Rotlicht 100 %')).toBeVisible()

  await overlay.click()
  await expect(overlay).toBeHidden()
  await expect(n5.getByText('am Babygerät weggetippt')).toBeVisible()
})

test('all night modes work together', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  const mode = await lab(parent)
  await mode('N1').getByLabel('Belichtungszeit').fill('40')
  await mode('N2').getByLabel('Bilder pro Sekunde').selectOption({ value: '10' })
  await mode('N3').getByLabel('Einschalten').check()
  await mode('N4').getByLabel('Einschalten').check()
  await mode('N5').getByLabel('Einschalten').check()
  await expect(parent.locator('.summary')).toContainText(/N1.*N2.*N3.*N4.*N5/)
  await expect(mode('N4').getByText(/verarbeitet ([5-9]|1\d) Bilder\/s/)).toBeVisible()
  await expect(baby.getByRole('button', { name: 'Tippen zum Aufwecken' })).toBeVisible()
  await expectLive(parent)
})
