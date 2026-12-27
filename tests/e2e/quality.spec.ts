import type { Page } from '@playwright/test'
import { connect, expect, expectLive, pairedDevices, startBaby, test } from './fixtures'

const width = (page: Page) =>
  page.locator('video.live').evaluate((video: HTMLVideoElement) => video.videoWidth)

const choose = (page: Page, quality: string) =>
  page.getByRole('combobox', { name: 'Qualität', exact: true }).selectOption({ value: quality })

test('the parent changes the quality, and the baby device reports what it applied', async ({
  devices,
}) => {
  const { babyDevice, baby, parent } = await pairedDevices(devices)
  await parent.getByText('Bildqualität', { exact: true }).click()
  await expect(parent.getByText('640×480, 15 Bilder/s, max. 400 kbit/s')).toBeVisible()

  await choose(parent, 'low')
  await expect(parent.getByText('320×240, 10 Bilder/s, max. 150 kbit/s')).toBeVisible()
  await expect.poll(() => width(parent)).toBe(320)

  await choose(parent, 'high')
  // Chrome's fake camera cannot do more than 20 fps at this size, and the app has to say so.
  await expect(parent.getByText('1280×720, 20 Bilder/s, max. 1200 kbit/s')).toBeVisible()
  await expect.poll(() => width(parent)).toBeGreaterThan(640)

  await choose(parent, 'audio')
  await expect(parent.locator('.placeholder')).toBeVisible()
  await expect(parent.locator('video.live')).toBeHidden()

  // The choice survives a new baby session and a reload of the parent page.
  await choose(parent, 'low')
  await baby.close()
  await startBaby(devices, babyDevice)
  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await parent.getByText('Bildqualität', { exact: true }).click()
  await expect(parent.getByText('320×240, 10 Bilder/s, max. 150 kbit/s')).toBeVisible()
})

test('switching the camera keeps the stream and the quality', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  await parent.getByText('Bildqualität', { exact: true }).click()
  await choose(parent, 'low')
  await expect(parent.getByText('sendet: 320×240')).toBeVisible()
  const track = () =>
    baby
      .locator('video.preview')
      .evaluate((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0]?.id)
  const before = await track()
  await baby.getByRole('button', { name: 'Kamera wechseln' }).click()
  await expect.poll(track).not.toBe(before)
  await expectLive(parent)
  await expect(parent.getByText('320×240, 10 Bilder/s, max. 150 kbit/s')).toBeVisible()
})
